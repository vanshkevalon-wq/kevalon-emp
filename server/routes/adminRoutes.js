const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { requireRole } = require('../middleware/roleMiddleware');
const {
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
} = require('../controllers/adminController');

// All routes require authentication and admin role
router.use(protect, requireRole('admin'));

router.get('/employees', getAllEmployees);
router.post('/employee', createEmployee);
router.put('/employee/:id', updateEmployee);
router.delete('/employee/:id', deleteEmployee);
router.get('/leaves/pending', getPendingLeaves);
router.put('/leaves/:id/approve', approveLeave);
router.put('/leaves/:id/reject', rejectLeave);
router.get('/attendance/:employeeId', getEmployeeAttendance);

// Check-in approval routes
router.get('/checkins/pending', getPendingCheckins);
router.put('/checkins/:id/approve', approveCheckin);
router.put('/checkins/:id/reject', rejectCheckin);

module.exports = router;
