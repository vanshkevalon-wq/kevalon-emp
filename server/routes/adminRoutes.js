const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { requireRole } = require('../middleware/roleMiddleware');
const {
  getAllEmployees, createEmployee, updateEmployee, deleteEmployee,
  getPendingLeaves, getTodayLeaves, approveLeave, rejectLeave, getEmployeeAttendance,
  getAttendanceLogs, getPendingCheckins, approveCheckin, rejectCheckin,
  getPendingAdjustments, resolveAdjustment, rejectAdjustment,
  getOfficeConfig, updateOfficeConfig,
  markPaymentDone, getEmployeePayments,
} = require('../controllers/adminController');
const {
  createHoliday, updateHoliday, deleteHoliday,
} = require('../controllers/holidayController');

// All routes require authentication and admin role
router.use(protect, requireRole('admin'));

router.get('/employees', getAllEmployees);
router.post('/employee', createEmployee);
router.put('/employee/:id', updateEmployee);
router.delete('/employee/:id', deleteEmployee);
router.get('/leaves/pending', getPendingLeaves);
router.get('/leaves/today', getTodayLeaves);
router.put('/leaves/:id/approve', approveLeave);
router.put('/leaves/:id/reject', rejectLeave);
router.get('/attendance/:employeeId', getEmployeeAttendance);

// Check-in approval routes
router.get('/checkins/pending', getPendingCheckins);
router.put('/checkins/:id/approve', approveCheckin);
router.put('/checkins/:id/reject', rejectCheckin);

// Attendance logs
router.get('/attendance-logs', getAttendanceLogs);

// Adjustment requests
router.get('/adjustments/pending', getPendingAdjustments);
router.put('/adjustments/:id/resolve', resolveAdjustment);
router.put('/adjustments/:id/reject', rejectAdjustment);

// Office settings
router.get('/office-config', getOfficeConfig);
router.put('/office-config', updateOfficeConfig);

// Holidays (admin full CRUD)
router.post('/holidays', createHoliday);
router.put('/holidays/:id', updateHoliday);
router.delete('/holidays/:id', deleteHoliday);

// Payments
router.post('/payments', markPaymentDone);
router.get('/payments/:employeeId', getEmployeePayments);

module.exports = router;
