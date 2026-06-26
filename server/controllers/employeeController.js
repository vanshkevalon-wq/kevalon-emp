const Employee = require('../models/Employee');
const Attendance = require('../models/Attendance');
const LeaveRequest = require('../models/LeaveRequest');
const CheckinRequest = require('../models/CheckinRequest');
const AdjustmentRequest = require('../models/AdjustmentRequest');
const { checkGeofence } = require('../utils/geofence');

const getTodayDate = () => new Date().toISOString().split('T')[0];

// Block check-ins after 7 PM (19:00) — employees must check in on the next day
const CHECKIN_CUTOFF_HOUR = 19; // 7 PM
const enforceCheckinCutoff = () => {
  const now = new Date();
  const hour = now.getHours(); // local server time
  if (hour >= CHECKIN_CUTOFF_HOUR) {
    return {
      ok: false,
      message: `Check-in is not allowed after 7:00 PM. Please check in tomorrow morning.`,
    };
  }
  return { ok: true };
};

const enforceGeofence = (lat, lng) => {
  // GEOFENCE DISABLED — uncomment the block below to re-enable distance check
  return { ok: true };

  // if (lat === undefined || lng === undefined) {
  //   return { ok: false, message: 'Location data is required. Please allow location access.' };
  // }
  // const result = checkGeofence(parseFloat(lat), parseFloat(lng));
  // if (!result.allowed) {
  //   return {
  //     ok: false,
  //     message: `You are not within the office premises. You are ${result.distance}m away (allowed radius: ${result.radius}m).`,
  //     distance: result.distance,
  //     radius: result.radius,
  //   };
  // }
  // return { ok: true };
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

    // Block check-in after 7 PM
    const cutoff = enforceCheckinCutoff();
    if (!cutoff.ok) return res.status(403).json({ message: cutoff.message });

    const geo = enforceGeofence(lat, lng);
    if (!geo.ok) return res.status(403).json({ message: geo.message, distance: geo.distance, radius: geo.radius });

    const today = getTodayDate();

    // Block if employee already has an active (open) session
    const existing = await Attendance.findOne({ employeeId: req.user._id, date: today });
    if (existing && existing.sessionActive) {
      return res.status(400).json({ message: 'You already have an active session. Check out first.' });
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
// Called after admin approves — starts the timer (supports multiple sessions per day)
const sessionStart = async (req, res) => {
  try {
    const today = getTodayDate();

    // Block re-checkin after 7 PM
    const cutoff = enforceCheckinCutoff();
    if (!cutoff.ok) return res.status(403).json({ message: cutoff.message });

    let attendance = await Attendance.findOne({ employeeId: req.user._id, date: today });

    // RE-CHECKIN: employee already has a record today with at least one completed session
    // → skip admin approval, start new session directly
    if (attendance && attendance.morningEntryTime) {
      // Block if already in an active session
      const openSession = attendance.sessionLogs.find(s => !s.logoutTime);
      if (openSession) {
        return res.status(200).json({ message: 'Session already active', attendance });
      }

      // Push new session starting now
      const startTime = new Date();
      attendance.sessionLogs.push({ loginTime: startTime, logoutTime: null });
      attendance.sessionActive = true;
      attendance.lastHeartbeat = new Date();
      attendance.status = 'present';
      attendance.nightLeavingTime = null; // clear so heartbeat works
      await attendance.save();

      return res.json({ message: 'Session started', attendance });
    }

    // FIRST CHECKIN of the day: require admin approval
    const checkinReq = await CheckinRequest.findOne({
      employeeId: req.user._id,
      date: today,
      status: 'approved',
    }).sort({ createdAt: -1 });

    if (!checkinReq) {
      return res.status(403).json({ message: 'Check-in not approved by admin yet.' });
    }

    const startTime = checkinReq.approvedAt || new Date();

    if (!attendance) {
      attendance = await Attendance.create({
        employeeId: req.user._id,
        date: today,
        morningEntryTime: startTime,
        status: 'present',
        sessionActive: true,
        lastHeartbeat: new Date(),
        sessionLogs: [{ loginTime: startTime, logoutTime: null }],
      });
    } else {
      // Record exists but no morningEntryTime yet (edge case)
      attendance.sessionLogs.push({ loginTime: startTime, logoutTime: null });
      attendance.morningEntryTime = startTime;
      attendance.sessionActive = true;
      attendance.lastHeartbeat = new Date();
      attendance.status = 'present';
      attendance.nightLeavingTime = null;
      await attendance.save();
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

    if (!attendance || !attendance.sessionActive) {
      return res.status(400).json({ message: 'No active session' });
    }
    // Verify there is actually an open session log
    const openSession = attendance.sessionLogs.find(s => !s.logoutTime);
    if (!openSession) {
      return res.status(400).json({ message: 'No active session' });
    }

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
// Called on manual checkout — closes ALL open session log entries
const sessionEnd = async (req, res) => {
  try {
    const today = getTodayDate();
    const attendance = await Attendance.findOne({ employeeId: req.user._id, date: today });

    if (!attendance || !attendance.morningEntryTime) {
      return res.status(400).json({ message: 'No active session to end.' });
    }

    // Check there is at least one open session
    const hasOpen = attendance.sessionLogs.some(s => !s.logoutTime);
    if (!hasOpen) {
      return res.status(400).json({ message: 'No active session to end.' });
    }

    const checkoutTime = new Date();

    // Close ALL open session log entries (handles phantom duplicates gracefully)
    attendance.sessionLogs.forEach(s => {
      if (!s.logoutTime) s.logoutTime = checkoutTime;
    });
    attendance.sessionActive = false;

    // Calculate total working hours across all completed sessions
    let totalMs = 0;
    attendance.sessionLogs.forEach(s => {
      if (s.loginTime && s.logoutTime) {
        const ms = new Date(s.logoutTime) - new Date(s.loginTime);
        if (ms > 0) totalMs += ms;
      }
    });
    if (attendance.breakStartTime && attendance.breakEndTime) {
      totalMs -= (attendance.breakEndTime - attendance.breakStartTime);
    }
    if (totalMs < 0) totalMs = 0;
    const hours = parseFloat((totalMs / (1000 * 60 * 60)).toFixed(2));
    const status = hours >= 8 ? 'present' : hours > 0 ? 'half-day' : 'absent';

    attendance.nightLeavingTime = checkoutTime;
    attendance.totalWorkingHours = hours;
    if (attendance.status !== 'leave') attendance.status = status;

    await attendance.save();

    res.json({ message: 'Session ended', attendance });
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
      joinedAt: employee.createdAt, // joining date for day-wise salary start
    });
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/attendance/employee/attendance/adjustment-request
const submitAdjustmentRequest = async (req, res) => {
  try {
    const { date, reason, sessions } = req.body;
    if (!date || !reason) {
      return res.status(400).json({ message: 'Date and reason are required' });
    }

    // Check adjustment limit
    const employee = await Employee.findById(req.user._id);
    if (!employee) return res.status(404).json({ message: 'Employee not found' });

    const limit = employee.adjustmentLimit ?? 2;
    const taken = employee.adjustmentsTaken ?? 0;
    if (taken >= limit) {
      return res.status(403).json({
        message: `Adjustment request limit reached (${taken}/${limit}). Contact your admin to increase your limit.`,
        limitReached: true,
        taken,
        limit,
      });
    }

    // Check for duplicate pending request
    const existing = await AdjustmentRequest.findOne({
      employeeId: req.user._id,
      date,
      status: 'pending',
    });
    if (existing) {
      return res.status(400).json({ message: 'An adjustment request for this date is already pending' });
    }

    const adj = await AdjustmentRequest.create({
      employeeId: req.user._id,
      date,
      reason,
      sessions: Array.isArray(sessions) ? sessions : [],
    });

    // Increment adjustmentsTaken
    await Employee.findByIdAndUpdate(req.user._id, { $inc: { adjustmentsTaken: 1 } });

    res.status(201).json({ message: 'Adjustment request submitted', adjustment: adj });
  } catch (error) {
    console.error('Submit adjustment request error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/attendance/employee/attendance/adjustment-requests
const getMyAdjustmentRequests = async (req, res) => {
  try {
    const adjustments = await AdjustmentRequest.find({ employeeId: req.user._id }).sort({ createdAt: -1 });
    res.json(adjustments);
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/attendance/employee/team
const getTeamMembers = async (req, res) => {
  try {
    const members = await Employee.find({ role: 'employee' })
      .select('name employeeId department designation')
      .sort({ name: 1 });
    res.json(members);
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
  submitAdjustmentRequest,
  getMyAdjustmentRequests,
  getTeamMembers,
};
