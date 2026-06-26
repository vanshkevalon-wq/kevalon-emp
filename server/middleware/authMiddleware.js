const jwt = require('jsonwebtoken');
const Employee = require('../models/Employee');
const Admin = require('../models/Admin');

const protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      // Support both `id` (attendance JWT) and `sub` (kevalon-main JWT)
      const userId = decoded.id || decoded.sub;

      if (decoded.role === 'employee') {
        req.user = await Employee.findById(userId).select('-password');
      } else if (decoded.role === 'admin') {
        req.user = await Admin.findById(userId).select('-password');
        // If not found in attendance Admin model, still allow access for cross-system admin tokens
        if (!req.user) {
          req.user = { _id: userId, role: 'admin' };
        }
      }

      if (!req.user) {
        return res.status(401).json({ message: 'User not found' });
      }

      req.userRole = decoded.role;
      next();
    } catch (error) {
      console.error('Auth error:', error);
      return res.status(401).json({ message: 'Not authorized, token failed' });
    }
  } else {
    return res.status(401).json({ message: 'Not authorized, no token' });
  }
};

module.exports = { protect };
