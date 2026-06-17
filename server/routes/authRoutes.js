const express = require('express');
const router = express.Router();
const { employeeLogin, adminLogin, employeeRegister } = require('../controllers/authController');

router.post('/employee/login', employeeLogin);
router.post('/employee/register', employeeRegister);
router.post('/admin/login', adminLogin);

module.exports = router;
