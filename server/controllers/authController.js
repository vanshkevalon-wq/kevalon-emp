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
    const { employeeId, name, email, password, department, designation, birthday } = req.body;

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
      birthday: birthday || null,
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
    // Accept either 'adminId' or 'email' as the identifier field
    const identifier = req.body.adminId || req.body.email;
    const { password } = req.body;

    if (!identifier || !password) {
      return res.status(400).json({ message: 'Please provide admin ID/email and password' });
    }

    const admin = await Admin.findOne({
      $or: [{ adminId: identifier }, { email: identifier }],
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

// POST /api/attendance/employee/face-enroll
// Saves the face descriptor for the authenticated employee
const faceEnroll = async (req, res) => {
  try {
    const { descriptor } = req.body;
    if (!descriptor || !Array.isArray(descriptor) || descriptor.length !== 128) {
      return res.status(400).json({ message: 'Invalid face descriptor — must be a 128-element array' });
    }
    const employee = await Employee.findByIdAndUpdate(
      req.user._id,
      { faceDescriptor: descriptor },
      { new: true }
    ).select('-password');
    if (!employee) return res.status(404).json({ message: 'Employee not found' });
    res.json({ message: 'Face enrolled successfully' });
  } catch (error) {
    console.error('Face enroll error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/attendance/employee/face-login
// Compares submitted descriptor against all enrolled faces, logs in best match
const faceLogin = async (req, res) => {
  try {
    const { descriptor } = req.body;
    if (!descriptor || !Array.isArray(descriptor) || descriptor.length !== 128) {
      return res.status(400).json({ message: 'Invalid face descriptor' });
    }

    // Load all employees that have a face enrolled
    const employees = await Employee.find({ faceDescriptor: { $ne: null, $exists: true } }).select('-password');
    if (employees.length === 0) {
      return res.status(404).json({ message: 'No face data enrolled. Please log in with your password first.' });
    }

    // Euclidean distance between two 128-d vectors
    const euclidean = (a, b) => {
      let sum = 0;
      for (let i = 0; i < 128; i++) sum += (a[i] - b[i]) ** 2;
      return Math.sqrt(sum);
    };

    const THRESHOLD = 0.6; // face-api.js recommended: 0.5–0.6; use 0.6 for better real-world tolerance
    let best = null;
    let bestDist = Infinity;

    for (const emp of employees) {
      const dist = euclidean(descriptor, emp.faceDescriptor);
      if (dist < bestDist) { bestDist = dist; best = emp; }
    }

    if (!best || bestDist > THRESHOLD) {
      return res.status(401).json({ message: `Face not recognized (distance: ${bestDist.toFixed(3)})` });
    }

    const token = generateToken(best._id, 'employee');
    res.json({
      message: 'Face login successful',
      token,
      user: {
        _id: best._id,
        name: best.name,
        email: best.email,
        employeeId: best.employeeId,
        department: best.department,
        designation: best.designation,
        role: best.role,
      },
    });
  } catch (error) {
    console.error('Face login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { employeeLogin, adminLogin, employeeRegister, faceEnroll, faceLogin };
