const Employee = require('../models/Employee');
const Attendance = require('../models/Attendance');
const LeaveRequest = require('../models/LeaveRequest');
const CheckinRequest = require('../models/CheckinRequest');
const { checkGeofence } = require('../utils/geofence');

const getTodayDate = () => new Date().toISOString().split('T')[0];

const enforceGeofence = (lat, lng) => {
  if (lat === undefined || lng === undefined) {
    return { ok: false, message: 'Location data is required. Please allow location access.' };
  }
  const result = checkGeofence(parseFloat(lat), parseFloat(lng));
  if (!result.allowed) {
    return {
      ok: false,
      message: `You are not within the office premises. You are ${result.distance}m away (allowed radius: ${result.radius}m).`,
      distance: result.distance,
      radius: result.radius,
    };
  }
  return { ok: true };
};

// GET /api/employee/profile
const getProfile = async (req, res) => {
  try {
    const employee = await Employee.findById(req.user._id).select('-password');
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    res.json(employee);
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/employee/attendance/checkin-request
// Employee requests check-in — goes to admin for approval
const requestCheckin = async (req, res) => {
  try {
    const { lat, lng } = req.body;
    const geo = enforceGeofence(lat, lng);
    if (!geo.ok) return res.status(403).json({ message: geo.message, distance: geo.distance, radius: geo.radius });

    const today = getTodayDate();

    // Check if already has an active session today
    const existing = await Attendance.findOne({ employeeId: req.user._id, date: today });
    if (existing && existing.morningEntryTime) {
      return res.status(400).json({ message: 'You have already checked in today.' });
    }

    // Check if already has a pending request today
    const pendingReq = await CheckinRequest.findOne({
      employeeId: req.user._id,
      date: today,
      status: 'pending',
    });
    if (pendingReq) {
      return res.status(400).json({ message: 'Check-in request already sent. Waiting for admin approval.' });
    }

    const checkinReq = new CheckinRequest({
      employeeId: req.user._id,
      date: today,
      lat: parseFloat(lat),
      lng: parseFloat(lng),
    });
    await checkinReq.save();

    res.status(201).json({ message: 'Check-in request sent to admin. Please wait for approval.', request: checkinReq });
  } catch (error) {
    console.error('Checkin request error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/employee/attendance/checkin-status
// Poll this to know if admin approved
const getCheckinStatus = async (req, res) => {
  try {
    const today = getTodayDate();
    const checkinReq = await CheckinRequest.findOne({
      employeeId: req.user._id,
      date: today,
    }).sort({ createdAt: -1 });

    const attendance = await Attendance.findOne({ employeeId: req.user._id, date: today });

    res.json({
      checkinRequest: checkinReq || null,
      attendance: attendance || null,
    });
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/employee/attendance/session-start
// Called after admin approves — starts the timer
const sessionStart = async (req, res) => {
  try {
    const today = getTodayDate();

    // Verify admin approved
    const checkinReq = await CheckinRequest.findOne({
      employeeId: req.user._id,
      date: today,
      status: 'approved',
    });
    if (!checkinReq) {
      return res.status(403).json({ message: 'Check-in not approved by admin yet.' });
    }

    // Check if session already started
    const existing = await Attendance.findOne({ employeeId: req.user._id, date: today });
    if (existing && existing.morningEntryTime) {
      return res.status(200).json({ message: 'Session already started', attendance: existing });
    }

    const startTime = checkinReq.approvedAt || new Date();

    let attendance;
    if (existing) {
      await Attendance.updateOne(
        { _id: existing._id },
        { $set: { morningEntryTime: startTime, status: 'present', sessionActive: true, lastHeartbeat: new Date() } }
      );
      attendance = await Attendance.findById(existing._id);
    } else {
      attendance = await Attendance.create({
        employeeId: req.user._id,
        date: today,
        morningEntryTime: startTime,
        status: 'present',
        sessionActive: true,
        lastHeartbeat: new Date(),
      });
    }

    res.json({ message: 'Session started', attendance });
  } catch (error) {
    console.error('Session start error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/employee/attendance/session-heartbeat
// Called every 30s while tab is open — keeps session alive
const sessionHeartbeat = async (req, res) => {
  try {
    const today = getTodayDate();
    const attendance = await Attendance.findOne({ employeeId: req.user._id, date: today });
    if (!attendance || !attendance.morningEntryTime || attendance.nightLeavingTime) {
      return res.status(400).json({ message: 'No active session' });
    }
    // Update lastHeartbeat timestamp
    await Attendance.updateOne(
      { _id: attendance._id },
      { $set: { sessionActive: true, lastHeartbeat: new Date() } }
    );
    res.json({ ok: true });
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/employee/attendance/session-end
// Called on beforeunload (tab close) or manual checkout
const sessionEnd = async (req, res) => {
  try {
    const today = getTodayDate();
    const attendance = await Attendance.findOne({ employeeId: req.user._id, date: today });

    if (!attendance || !attendance.morningEntryTime) {
      return res.status(400).json({ message: 'No active session to end.' });
    }
    if (attendance.nightLeavingTime) {
      return res.status(400).json({ message: 'Session already ended.' });
    }

    const nightTime = new Date();

    // Calculate working hours
    let totalMs = nightTime - attendance.morningEntryTime;
    if (attendance.breakStartTime && attendance.breakEndTime) {
      totalMs -= (attendance.breakEndTime - attendance.breakStartTime);
    }
    // Ensure non-negative
    if (totalMs < 0) totalMs = 0;
    const hours = parseFloat((totalMs / (1000 * 60 * 60)).toFixed(2));
    // Status: 8h+ = present, any time worked < 8h = half-day, 0 = absent
    const status = hours >= 8 ? 'present' : hours > 0 ? 'half-day' : 'absent';

    // Use updateOne to bypass pre-save hook which might reset status
    await Attendance.updateOne(
      { _id: attendance._id },
      {
        $set: {
          nightLeavingTime: nightTime,
          sessionActive: false,
          totalWorkingHours: hours,
          status,
        },
      }
    );

    const updated = await Attendance.findById(attendance._id);
    res.json({ message: 'Session ended', attendance: updated });
  } catch (error) {
    console.error('Session end error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/employee/attendance/break-entry
const breakEntry = async (req, res) => {
  try {
    const { action } = req.body;
    const today = getTodayDate();
    const attendance = await Attendance.findOne({ employeeId: req.user._id, date: today });

    if (!attendance || !attendance.morningEntryTime) {
      return res.status(400).json({ message: 'No active session. Check in first.' });
    }

    if (action === 'start') {
      if (attendance.breakStartTime) return res.status(400).json({ message: 'Break already started' });
      attendance.breakStartTime = new Date();
    } else if (action === 'end') {
      if (!attendance.breakStartTime) return res.status(400).json({ message: 'Start break first' });
      if (attendance.breakEndTime) return res.status(400).json({ message: 'Break already ended' });
      attendance.breakEndTime = new Date();
    } else {
      return res.status(400).json({ message: 'Invalid action. Use "start" or "end"' });
    }

    await attendance.save();
    res.json({ message: `Break ${action} recorded`, attendance });
  } catch (error) {
    console.error('Break entry error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/employee/attendance/history
const getAttendanceHistory = async (req, res) => {
  try {
    const { month, year } = req.query;
    let query = { employeeId: req.user._id };

    if (month && year) {
      const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
      const endDate = `${year}-${String(month).padStart(2, '0')}-31`;
      query.date = { $gte: startDate, $lte: endDate };
    }

    const history = await Attendance.find(query).sort({ date: -1 });

    // Recalculate status for any records that may have wrong status
    const correctedHistory = history.map((rec) => {
      const obj = rec.toObject();
      // Only recalculate if session is complete
      if (obj.morningEntryTime && obj.nightLeavingTime && obj.status !== 'leave') {
        let totalMs = new Date(obj.nightLeavingTime) - new Date(obj.morningEntryTime);
        if (obj.breakStartTime && obj.breakEndTime) {
          totalMs -= (new Date(obj.breakEndTime) - new Date(obj.breakStartTime));
        }
        if (totalMs < 0) totalMs = 0;
        const hours = parseFloat((totalMs / (1000 * 60 * 60)).toFixed(2));
        obj.totalWorkingHours = hours;
        obj.status = hours >= 8 ? 'present' : hours > 0 ? 'half-day' : 'absent';
      }
      return obj;
    });

    const totalWorkingHours = correctedHistory.reduce((s, r) => s + (r.totalWorkingHours || 0), 0);
    const presentDays = correctedHistory.filter((r) => r.status === 'present').length;
    const absentDays = correctedHistory.filter((r) => r.status === 'absent').length;
    const halfDays = correctedHistory.filter((r) => r.status === 'half-day').length;

    res.json({
      history: correctedHistory,
      summary: {
        totalWorkingHours: parseFloat(totalWorkingHours.toFixed(2)),
        presentDays, absentDays, halfDays,
      },
    });
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/employee/leave/apply
const applyLeave = async (req, res) => {
  try {
    const { reason, leaveDate } = req.body;
    if (!reason || !leaveDate) return res.status(400).json({ message: 'Reason and leave date are required' });

    const existing = await LeaveRequest.findOne({
      employeeId: req.user._id,
      leaveDate,
      status: { $in: ['pending', 'approved'] },
    });
    if (existing) return res.status(400).json({ message: 'Leave already applied for this date' });

    const leaveRequest = new LeaveRequest({ employeeId: req.user._id, reason, leaveDate });
    await leaveRequest.save();

    let attendance = await Attendance.findOne({ employeeId: req.user._id, date: leaveDate });
    if (!attendance) attendance = new Attendance({ employeeId: req.user._id, date: leaveDate });
    attendance.status = 'leave';
    await attendance.save();

    res.status(201).json({ message: 'Leave application submitted', leaveRequest });
  } catch (error) {
    console.error('Apply leave error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/employee/leave/status
const getLeaveStatus = async (req, res) => {
  try {
    const employee = await Employee.findById(req.user._id);
    const leaves = await LeaveRequest.find({ employeeId: req.user._id }).sort({ appliedAt: -1 });
    const remainingLeaves = Math.max(0, employee.leaveLimit - employee.leavesTaken);
    res.json({
      leaves,
      leaveLimit: employee.leaveLimit,
      leavesTaken: employee.leavesTaken,
      remainingLeaves,
      allLeavesCompleted: employee.leavesTaken >= employee.leaveLimit,
    });
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/employee/salary
const getSalary = async (req, res) => {
  try {
    const employee = await Employee.findById(req.user._id);
    const unpaidLeaves = await LeaveRequest.countDocuments({
      employeeId: req.user._id, status: 'approved', isPaid: false,
    });
    const perDaySalary = parseFloat((employee.monthlySalary / 30).toFixed(2));
    const totalDeduction = parseFloat((perDaySalary * unpaidLeaves).toFixed(2));
    const netSalary = parseFloat((employee.monthlySalary - totalDeduction).toFixed(2));
    res.json({
      baseSalary: employee.monthlySalary, perDaySalary,
      unpaidLeaves, totalDeduction, netSalary,
      leaveLimit: employee.leaveLimit, leavesTaken: employee.leavesTaken,
    });
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  getProfile,
  requestCheckin,
  getCheckinStatus,
  sessionStart,
  sessionHeartbeat,
  sessionEnd,
  breakEntry,
  getAttendanceHistory,
  applyLeave,
  getLeaveStatus,
  getSalary,
};
