const jwt = require('jsonwebtoken');
const Employee = require('../models/Employee');
const Admin = require('../models/Admin');

// Helper — must be defined first
const generateToken = (id, role) => {
  return jwt.sign({ id, role }, process.env.JWT_SECRET, { expiresIn: '7d' });
};

// POST /api/auth/employee/register
const employeeRegister = async (req, res) => {
  try {
    const { employeeId, name, email, password, department, designation } = req.body;

    if (!employeeId || !name || !email || !password || !department || !designation) {
      return res.status(400).json({ message: 'All fields are required' });
    }

    const upperEmpId = employeeId.toUpperCase();

    if (!/^[A-Z0-9_-]{3,20}$/.test(upperEmpId)) {
      return res.status(400).json({ message: 'Employee ID must be 3–20 characters (letters, numbers, _ or -)' });
    }

    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const existing = await Employee.findOne({
      $or: [{ employeeId: upperEmpId }, { email: email.toLowerCase() }],
    });

    if (existing) {
      if (existing.employeeId === upperEmpId) {
        return res.status(400).json({ message: 'Employee ID already taken. Please choose another.' });
      }
      return res.status(400).json({ message: 'Email already registered.' });
    }

    const employee = new Employee({
      employeeId: upperEmpId,
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password,
      department: department.trim(),
      designation: designation.trim(),
      monthlySalary: 0,
      leaveLimit: 2,
    });

    await employee.save();

    const token = generateToken(employee._id, 'employee');

    res.status(201).json({
      message: 'Account created successfully',
      token,
      user: {
        id: employee._id,
        employeeId: employee.employeeId,
        name: employee.name,
        email: employee.email,
        department: employee.department,
        designation: employee.designation,
        role: employee.role,
      },
    });
  } catch (error) {
    console.error('Employee register error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/auth/employee/login
const employeeLogin = async (req, res) => {
  try {
    const { employeeId, password } = req.body;

    if (!employeeId || !password) {
      return res.status(400).json({ message: 'Please provide employee ID and password' });
    }

    const employee = await Employee.findOne({ employeeId: employeeId.toUpperCase() });
    if (!employee) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const isMatch = await employee.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const token = generateToken(employee._id, 'employee');

    res.json({
      token,
      user: {
        id: employee._id,
        employeeId: employee.employeeId,
        name: employee.name,
        email: employee.email,
        department: employee.department,
        designation: employee.designation,
        role: employee.role,
      },
    });
  } catch (error) {
    console.error('Employee login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/auth/admin/login
const adminLogin = async (req, res) => {
  try {
    const { adminId, password } = req.body;

    if (!adminId || !password) {
      return res.status(400).json({ message: 'Please provide admin ID and password' });
    }

    const admin = await Admin.findOne({
      $or: [{ adminId }, { email: adminId }],
    });

    if (!admin) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const isMatch = await admin.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const token = generateToken(admin._id, 'admin');

    res.json({
      token,
      user: {
        id: admin._id,
        adminId: admin.adminId,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      },
    });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { employeeLogin, adminLogin, employeeRegister };
