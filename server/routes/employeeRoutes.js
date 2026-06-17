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
} = require('../controllers/employeeController');

// Public: office geofence config
router.get('/office-config', (req, res) => {
  res.json({
    lat: parseFloat(process.env.OFFICE_LAT),
    lng: parseFloat(process.env.OFFICE_LNG),
    radius: parseFloat(process.env.OFFICE_RADIUS_METERS) || 1,
  });
});

// All routes below require authentication and employee role
router.use(protect, requireRole('employee'));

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

module.exports = router;
