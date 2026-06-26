const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { requireRole } = require('../middleware/roleMiddleware');
const {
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
} = require('../controllers/employeeController');

// Public: employee login & register (matches frontend calls at /api/attendance/employee/login)
const { faceEnroll, faceLogin, employeeLogin, employeeRegister } = require('../controllers/authController');
router.post('/login', employeeLogin);
router.post('/register', employeeRegister);

// Public: office geofence config
router.get('/office-config', (req, res) => {
  res.json({
    lat: parseFloat(process.env.OFFICE_LAT),
    lng: parseFloat(process.env.OFFICE_LNG),
    radius: parseFloat(process.env.OFFICE_RADIUS_METERS) || 1,
  });
});

// Public: holidays (employees read-only)
const { getHolidays } = require('../controllers/holidayController');
router.get('/holidays', getHolidays);

// Public: face login (no auth needed — this IS the auth)
router.post('/face-login', faceLogin);

// All routes below require authentication and employee role
router.use(protect, requireRole('employee'));

// Face enroll (requires authenticated employee token)
router.post('/face-enroll', faceEnroll);

router.get('/profile', getProfile);

// Attendance — new session-based flow
router.post('/attendance/checkin-request', requestCheckin);
router.get('/attendance/checkin-status', getCheckinStatus);
router.post('/attendance/session-start', sessionStart);
router.post('/attendance/session-heartbeat', sessionHeartbeat);
router.post('/attendance/session-end', sessionEnd);
router.post('/attendance/break-entry', breakEntry);
router.get('/attendance/history', getAttendanceHistory);

// Leave
router.post('/leave/apply', applyLeave);
router.get('/leave/status', getLeaveStatus);

// Salary
router.get('/salary', getSalary);

// Adjustment requests
router.post('/attendance/adjustment-request', submitAdjustmentRequest);
router.get('/attendance/adjustment-requests', getMyAdjustmentRequests);

// Team members
router.get('/team', getTeamMembers);

// Payments — employee views their own payment receipts
const Payment = require('../models/Payment');
router.get('/payments', async (req, res) => {
  try {
    const payments = await Payment.find({ employeeId: req.user._id })
      .populate('employeeId', 'name employeeId department designation email monthlySalary')
      .sort({ paymentDate: -1 });
    res.json(payments);
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
