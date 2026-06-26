const Employee = require('../models/Employee');
const Attendance = require('../models/Attendance');
const LeaveRequest = require('../models/LeaveRequest');
const CheckinRequest = require('../models/CheckinRequest');
const AdjustmentRequest = require('../models/AdjustmentRequest');
const Payment = require('../models/Payment');

// GET /api/admin/employees
const getAllEmployees = async (req, res) => {
  try {
    const { search } = req.query;
    let query = { role: 'employee' };

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { employeeId: { $regex: search, $options: 'i' } },
        { department: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
      ];
    }

    const employees = await Employee.find(query).select('-password').sort({ createdAt: -1 });

    // Attach leave summary to each employee
    const employeesWithSummary = await Promise.all(
      employees.map(async (emp) => {
        const pendingLeaves = await LeaveRequest.countDocuments({
          employeeId: emp._id,
          status: 'pending',
        });
        const todayDate = new Date().toISOString().split('T')[0];
        const todayAttendance = await Attendance.findOne({
          employeeId: emp._id,
          date: todayDate,
        });

        return {
          ...emp.toObject(),
          pendingLeaves,
          todayStatus: todayAttendance ? todayAttendance.status : 'absent',
        };
      })
    );

    res.json(employeesWithSummary);
  } catch (error) {
    console.error('Get employees error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/admin/employee
const createEmployee = async (req, res) => {
  try {
    const { employeeId, name, password, email, department, designation, monthlySalary, leaveLimit, birthday, adjustmentLimit } = req.body;

    if (!employeeId || !name || !password || !email || !department || !designation) {
      return res.status(400).json({ message: 'All required fields must be provided' });
    }

    const existingEmployee = await Employee.findOne({ $or: [{ employeeId }, { email }] });
    if (existingEmployee) {
      return res.status(400).json({ message: 'Employee with this ID or email already exists' });
    }

    const employee = new Employee({
      employeeId,
      name,
      password,
      email,
      department,
      designation,
      monthlySalary: monthlySalary || 0,
      leaveLimit: leaveLimit || 2,
      birthday: birthday || null,
      adjustmentLimit: adjustmentLimit !== undefined ? Number(adjustmentLimit) : 2,
    });

    await employee.save();

    res.status(201).json({
      message: 'Employee created successfully',
      employee: {
        ...employee.toObject(),
        password: undefined,
      },
    });
  } catch (error) {
    console.error('Create employee error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/admin/employee/:id
const updateEmployee = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, department, designation, monthlySalary, leaveLimit, password, birthday, adjustmentLimit } = req.body;

    const employee = await Employee.findById(id);
    if (!employee) return res.status(404).json({ message: 'Employee not found' });

    if (name) employee.name = name;
    if (email) employee.email = email;
    if (department) employee.department = department;
    if (designation) employee.designation = designation;
    if (monthlySalary !== undefined) employee.monthlySalary = monthlySalary;
    if (leaveLimit !== undefined) employee.leaveLimit = leaveLimit;
    if (birthday !== undefined) employee.birthday = birthday || null;
    if (adjustmentLimit !== undefined) employee.adjustmentLimit = adjustmentLimit;
    if (password) employee.password = password; // will be hashed by pre-save hook

    await employee.save();

    res.json({
      message: 'Employee updated successfully',
      employee: {
        ...employee.toObject(),
        password: undefined,
      },
    });
  } catch (error) {
    console.error('Update employee error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// DELETE /api/admin/employee/:id
const deleteEmployee = async (req, res) => {
  try {
    const { id } = req.params;
    const employee = await Employee.findById(id);
    if (!employee) return res.status(404).json({ message: 'Employee not found' });

    await Employee.findByIdAndDelete(id);
    // Also clean up their attendance and leave records
    await Attendance.deleteMany({ employeeId: id });
    await LeaveRequest.deleteMany({ employeeId: id });

    res.json({ message: 'Employee deleted successfully' });
  } catch (error) {
    console.error('Delete employee error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/admin/leaves/pending
const getPendingLeaves = async (req, res) => {
  try {
    const leaves = await LeaveRequest.find({ status: 'pending' })
      .populate('employeeId', 'name employeeId department designation')
      .sort({ appliedAt: -1 });

    res.json(leaves);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/admin/leaves/today — employees on approved leave today
const getTodayLeaves = async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];
    const leaves = await LeaveRequest.find({ status: 'approved', leaveDate: today })
      .populate('employeeId', 'name employeeId department designation')
      .sort({ appliedAt: -1 });
    // Return flat employee objects for easy display
    const result = leaves.map(l => ({
      _id: l.employeeId?._id,
      name: l.employeeId?.name,
      employeeId: l.employeeId?.employeeId,
      department: l.employeeId?.department,
      designation: l.employeeId?.designation,
      leaveId: l._id,
    }));
    res.json(result);
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/admin/leaves/:id/approve
const approveLeave = async (req, res) => {
  try {
    const { id } = req.params;
    const leaveRequest = await LeaveRequest.findById(id).populate('employeeId');

    if (!leaveRequest) return res.status(404).json({ message: 'Leave request not found' });
    if (leaveRequest.status !== 'pending') {
      return res.status(400).json({ message: 'Leave request is not pending' });
    }

    const employee = await Employee.findById(leaveRequest.employeeId._id);

    // Determine if this leave is paid or unpaid
    const isPaid = employee.leavesTaken < employee.leaveLimit;
    leaveRequest.isPaid = isPaid;
    leaveRequest.status = 'approved';
    leaveRequest.reviewedBy = req.user._id;
    leaveRequest.reviewedAt = new Date();
    await leaveRequest.save();

    // Increment leavesTaken
    employee.leavesTaken += 1;
    await employee.save();

    // Update attendance record
    let attendance = await Attendance.findOne({
      employeeId: employee._id,
      date: leaveRequest.leaveDate,
    });
    if (!attendance) {
      attendance = new Attendance({ employeeId: employee._id, date: leaveRequest.leaveDate });
    }
    attendance.status = 'leave';
    await attendance.save();

    res.json({
      message: isPaid ? 'Leave approved (paid)' : 'Leave approved (unpaid - exceeds limit)',
      leaveRequest,
      isPaid,
    });
  } catch (error) {
    console.error('Approve leave error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/admin/leaves/:id/reject
const rejectLeave = async (req, res) => {
  try {
    const { id } = req.params;
    const leaveRequest = await LeaveRequest.findById(id);

    if (!leaveRequest) return res.status(404).json({ message: 'Leave request not found' });
    if (leaveRequest.status !== 'pending') {
      return res.status(400).json({ message: 'Leave request is not pending' });
    }

    leaveRequest.status = 'rejected';
    leaveRequest.reviewedBy = req.user._id;
    leaveRequest.reviewedAt = new Date();
    await leaveRequest.save();

    // Revert attendance status for that date if it was set to leave
    const attendance = await Attendance.findOne({
      employeeId: leaveRequest.employeeId,
      date: leaveRequest.leaveDate,
    });
    if (attendance && attendance.status === 'leave') {
      attendance.status = 'absent';
      await attendance.save();
    }

    res.json({ message: 'Leave rejected', leaveRequest });
  } catch (error) {
    console.error('Reject leave error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/admin/attendance/:employeeId
const getEmployeeAttendance = async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { month, year } = req.query;

    const employee = await Employee.findById(employeeId).select('-password');
    if (!employee) return res.status(404).json({ message: 'Employee not found' });

    let query = { employeeId };

    if (month && year) {
      const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
      const endDate = `${year}-${String(month).padStart(2, '0')}-31`;
      query.date = { $gte: startDate, $lte: endDate };
    }

    const attendance = await Attendance.find(query).sort({ date: -1 });
    const leaves = await LeaveRequest.find({ employeeId }).sort({ appliedAt: -1 });

    // Salary calculation
    const unpaidLeaves = leaves.filter((l) => l.status === 'approved' && !l.isPaid).length;
    const perDaySalary = parseFloat((employee.monthlySalary / 30).toFixed(2));
    const totalDeduction = parseFloat((perDaySalary * unpaidLeaves).toFixed(2));
    const netSalary = parseFloat((employee.monthlySalary - totalDeduction).toFixed(2));

    res.json({
      employee,
      attendance,
      leaves,
      salary: {
        baseSalary: employee.monthlySalary,
        perDaySalary,
        unpaidLeaves,
        totalDeduction,
        netSalary,
      },
    });
  } catch (error) {
    console.error('Get employee attendance error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/admin/checkins/pending
const getPendingCheckins = async (req, res) => {
  try {
    const checkins = await CheckinRequest.find({ status: 'pending' })
      .populate('employeeId', 'name employeeId department designation')
      .sort({ requestedAt: -1 });
    res.json(checkins);
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/admin/checkins/:id/approve
const approveCheckin = async (req, res) => {
  try {
    const { id } = req.params;
    const checkin = await CheckinRequest.findById(id).populate('employeeId');
    if (!checkin) return res.status(404).json({ message: 'Check-in request not found' });
    if (checkin.status !== 'pending') return res.status(400).json({ message: 'Already reviewed' });

    checkin.status = 'approved';
    checkin.approvedAt = new Date();
    checkin.reviewedBy = req.user._id;
    await checkin.save();

    res.json({ message: 'Check-in approved', checkin });
  } catch (error) {
    console.error('Approve checkin error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/admin/checkins/:id/reject
const rejectCheckin = async (req, res) => {
  try {
    const { id } = req.params;
    const checkin = await CheckinRequest.findById(id);
    if (!checkin) return res.status(404).json({ message: 'Check-in request not found' });
    if (checkin.status !== 'pending') return res.status(400).json({ message: 'Already reviewed' });

    checkin.status = 'rejected';
    checkin.reviewedBy = req.user._id;
    await checkin.save();

    res.json({ message: 'Check-in rejected', checkin });
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/attendance/admin/attendance-logs
const getAttendanceLogs = async (req, res) => {
  try {
    const { date, employeeId, month, year } = req.query;
    let query = {};

    if (date) {
      query.date = date;
    } else if (month && year) {
      const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
      const endDate = `${year}-${String(month).padStart(2, '0')}-31`;
      query.date = { $gte: startDate, $lte: endDate };
    }

    if (employeeId) query.employeeId = employeeId;

    const logs = await Attendance.find(query)
      .populate('employeeId', 'name employeeId department designation')
      .sort({ date: -1, createdAt: -1 });

    res.json(logs);
  } catch (error) {
    console.error('Get attendance logs error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/attendance/admin/adjustments/pending
const getPendingAdjustments = async (req, res) => {
  try {
    const adjustments = await AdjustmentRequest.find({ status: 'pending' })
      .populate('employeeId', 'name employeeId department designation')
      .sort({ createdAt: -1 });
    res.json(adjustments);
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/attendance/admin/adjustments/:id/resolve
const resolveAdjustment = async (req, res) => {
  try {
    const { id } = req.params;
    const { decision } = req.body;

    if (!['present', 'half-day', 'absent'].includes(decision)) {
      return res.status(400).json({ message: 'Invalid decision. Use present, half-day, or absent.' });
    }

    const adj = await AdjustmentRequest.findById(id).populate('employeeId');
    if (!adj) return res.status(404).json({ message: 'Adjustment request not found' });
    if (adj.status !== 'pending') return res.status(400).json({ message: 'Already reviewed' });

    adj.status = 'resolved';
    adj.decision = decision;
    adj.reviewedBy = req.user._id;
    adj.reviewedAt = new Date();
    await adj.save();

    // Update or create the attendance record for that date
    let attendance = await Attendance.findOne({ employeeId: adj.employeeId._id, date: adj.date });
    if (!attendance) {
      attendance = new Attendance({ employeeId: adj.employeeId._id, date: adj.date });
    }

    // If the adjustment has sessions (check-in / check-out times), apply them
    if (adj.sessions && adj.sessions.length > 0) {
      const datePart = adj.date; // YYYY-MM-DD

      // Build sessionLogs from the employee-submitted HH:MM times
      const newSessionLogs = adj.sessions
        .filter(s => s.checkin && s.checkin.trim())
        .map(s => {
          const loginTime = new Date(`${datePart}T${s.checkin}:00`);
          const logoutTime = s.checkout && s.checkout.trim()
            ? new Date(`${datePart}T${s.checkout}:00`)
            : null;
          return { loginTime, logoutTime };
        });

      if (newSessionLogs.length > 0) {
        attendance.sessionLogs = newSessionLogs;
        attendance.morningEntryTime = newSessionLogs[0].loginTime;
        const lastSession = newSessionLogs[newSessionLogs.length - 1];
        attendance.nightLeavingTime = lastSession.logoutTime || null;
        attendance.sessionActive = false;
        attendance.adminAdjusted = true;
      }
    }

    attendance.status = decision;
    attendance.adminAdjusted = true;
    await attendance.save();

    res.json({ message: `Adjustment resolved: marked as ${decision}`, adjustment: adj });
  } catch (error) {
    console.error('Resolve adjustment error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/attendance/admin/adjustments/:id/reject
const rejectAdjustment = async (req, res) => {
  try {
    const { id } = req.params;
    const adj = await AdjustmentRequest.findById(id);
    if (!adj) return res.status(404).json({ message: 'Adjustment request not found' });
    if (adj.status !== 'pending') return res.status(400).json({ message: 'Already reviewed' });

    adj.status = 'rejected';
    adj.reviewedBy = req.user._id;
    adj.reviewedAt = new Date();
    await adj.save();

    res.json({ message: 'Adjustment request rejected', adjustment: adj });
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/attendance/admin/office-config
const getOfficeConfig = async (req, res) => {
  res.json({
    lat: parseFloat(process.env.OFFICE_LAT) || 0,
    lng: parseFloat(process.env.OFFICE_LNG) || 0,
    radius: parseFloat(process.env.OFFICE_RADIUS_METERS) || 100,
  });
};

// PUT /api/attendance/admin/office-config
const updateOfficeConfig = async (req, res) => {
  try {
    const { lat, lng, radius } = req.body;
    if (lat !== undefined) process.env.OFFICE_LAT = String(lat);
    if (lng !== undefined) process.env.OFFICE_LNG = String(lng);
    if (radius !== undefined) process.env.OFFICE_RADIUS_METERS = String(radius);
    res.json({
      message: 'Office config updated (runtime only — update .env to persist)',
      lat: parseFloat(process.env.OFFICE_LAT),
      lng: parseFloat(process.env.OFFICE_LNG),
      radius: parseFloat(process.env.OFFICE_RADIUS_METERS),
    });
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/admin/payments — mark salary as paid
const markPaymentDone = async (req, res) => {
  try {
    const { employeeId, paymentMethod, paymentMonth, note } = req.body;

    if (!employeeId || !paymentMonth) {
      return res.status(400).json({ message: 'employeeId and paymentMonth are required' });
    }

    const employee = await Employee.findById(employeeId).select('-password');
    if (!employee) return res.status(404).json({ message: 'Employee not found' });

    // Calculate salary details
    const leaves = await LeaveRequest.find({ employeeId: employee._id, status: 'approved' });
    const unpaidLeaves = leaves.filter((l) => !l.isPaid).length;
    const perDaySalary = parseFloat((employee.monthlySalary / 30).toFixed(2));
    const totalDeduction = parseFloat((perDaySalary * unpaidLeaves).toFixed(2));
    const netSalary = parseFloat((employee.monthlySalary - totalDeduction).toFixed(2));

    const payment = new Payment({
      employeeId: employee._id,
      amount: netSalary,
      baseSalary: employee.monthlySalary,
      deductions: totalDeduction,
      unpaidLeaves,
      paymentMethod: paymentMethod || 'Bank Transfer',
      paymentMonth,
      note: note || '',
      paidBy: req.user._id,
    });

    await payment.save();

    res.status(201).json({
      message: 'Payment recorded successfully',
      payment,
      employee: {
        name: employee.name,
        employeeId: employee.employeeId,
        department: employee.department,
        designation: employee.designation,
        email: employee.email,
      },
    });
  } catch (error) {
    console.error('Mark payment error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/admin/payments/:employeeId — get all payments for employee
const getEmployeePayments = async (req, res) => {
  try {
    const { employeeId } = req.params;
    const payments = await Payment.find({ employeeId })
      .populate('employeeId', 'name employeeId department designation email monthlySalary')
      .sort({ paymentDate: -1 });
    res.json(payments);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  getAllEmployees,
  createEmployee,
  updateEmployee,
  deleteEmployee,
  getPendingLeaves,
  getTodayLeaves,
  approveLeave,
  rejectLeave,
  getEmployeeAttendance,
  getAttendanceLogs,
  getPendingCheckins,
  approveCheckin,
  rejectCheckin,
  getPendingAdjustments,
  resolveAdjustment,
  rejectAdjustment,
  getOfficeConfig,
  updateOfficeConfig,
  markPaymentDone,
  getEmployeePayments,
};
