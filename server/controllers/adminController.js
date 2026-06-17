const Employee = require('../models/Employee');
const Attendance = require('../models/Attendance');
const LeaveRequest = require('../models/LeaveRequest');
const CheckinRequest = require('../models/CheckinRequest');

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
    const { employeeId, name, password, email, department, designation, monthlySalary, leaveLimit } = req.body;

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
    const { name, email, department, designation, monthlySalary, leaveLimit, password } = req.body;

    const employee = await Employee.findById(id);
    if (!employee) return res.status(404).json({ message: 'Employee not found' });

    if (name) employee.name = name;
    if (email) employee.email = email;
    if (department) employee.department = department;
    if (designation) employee.designation = designation;
    if (monthlySalary !== undefined) employee.monthlySalary = monthlySalary;
    if (leaveLimit !== undefined) employee.leaveLimit = leaveLimit;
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

module.exports = {
  getAllEmployees,
  createEmployee,
  updateEmployee,
  deleteEmployee,
  getPendingLeaves,
  approveLeave,
  rejectLeave,
  getEmployeeAttendance,
  getPendingCheckins,
  approveCheckin,
  rejectCheckin,
};
