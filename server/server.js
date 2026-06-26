require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');

const authRoutes = require('./routes/authRoutes');
const employeeRoutes = require('./routes/employeeRoutes');
const adminRoutes = require('./routes/adminRoutes');

// Connect to MongoDB
connectDB();

const app = express();

// Middleware
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim())
  : ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:4173', 'http://localhost:5173'];

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Beacon endpoint (MUST be before employee router — no auth header needed) ──
// sendBeacon on tab close can't set Authorization headers, so token is in body
app.post('/api/attendance/employee/attendance/session-end-beacon', async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json({ message: 'No token' });

    const jwt = require('jsonwebtoken');
    const Attendance = require('./models/Attendance');

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ message: 'Invalid token' });
    }

    if (decoded.role !== 'employee') {
      return res.status(403).json({ message: 'Not an employee' });
    }

    const today = new Date().toISOString().split('T')[0];
    const attendance = await Attendance.findOne({
      employeeId: decoded.id,
      date: today,
      sessionActive: true,
      morningEntryTime: { $ne: null },
    });

    if (!attendance) {
      return res.status(200).json({ message: 'No active session' });
    }

    // Close ALL open session log entries (handles phantom duplicates gracefully)
    const checkoutTime = new Date();
    attendance.sessionLogs.forEach(s => {
      if (!s.logoutTime) s.logoutTime = checkoutTime;
    });
    attendance.sessionActive = false;
    attendance.nightLeavingTime = checkoutTime;

    let totalMs = 0;
    attendance.sessionLogs.forEach(s => {
      if (s.loginTime && s.logoutTime) {
        const ms = new Date(s.logoutTime) - new Date(s.loginTime);
        if (ms > 0) totalMs += ms;
      }
    });
    if (attendance.breakStartTime && attendance.breakEndTime) {
      totalMs -= (attendance.breakEndTime - attendance.breakStartTime);
    }
    if (totalMs < 0) totalMs = 0;
    const hours = parseFloat((totalMs / (1000 * 60 * 60)).toFixed(2));
    const status = hours >= 8 ? 'present' : hours > 0 ? 'half-day' : 'absent';
    attendance.totalWorkingHours = hours;
    if (attendance.status !== 'leave') attendance.status = status;

    await attendance.save();

    console.log(`[Beacon] Auto-checkout: emp=${decoded.id} | ${hours}h | ${status}`);
    res.status(200).json({ message: 'Session ended via beacon' });
  } catch (e) {
    console.error('Beacon endpoint error:', e.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// ── Main Routes ──
// Auth uses its own prefix; employee + admin are mounted under /attendance
// to match the frontend API calls at /api/attendance/employee/* and /api/attendance/admin/*
app.use('/api/auth', authRoutes);
app.use('/api/attendance/employee', employeeRoutes);
app.use('/api/attendance/admin', adminRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Server is running' });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ message: 'Internal server error' });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);

  // Background job: auto-end sessions with no heartbeat for 3 minutes
  const Attendance = require('./models/Attendance');

  const autoEndStaleSessions = async () => {
    try {
      const threeMinutesAgo = new Date(Date.now() - 3 * 60 * 1000);
      const today = new Date().toISOString().split('T')[0];

      const staleSessions = await Attendance.find({
        date: today,
        sessionActive: true,
        morningEntryTime: { $ne: null },
        $or: [
          { lastHeartbeat: { $lt: threeMinutesAgo } },
          { lastHeartbeat: null },
        ],
      });

      for (const session of staleSessions) {
        // Close the open session log entry
        const openIdx = session.sessionLogs.findIndex(s => !s.logoutTime);
        if (openIdx === -1) {
          // No open log — just mark inactive
          await Attendance.updateOne({ _id: session._id }, { $set: { sessionActive: false } });
          continue;
        }

        const checkoutTime = new Date();

        // Close ALL open session log entries
        session.sessionLogs.forEach(s => {
          if (!s.logoutTime) s.logoutTime = checkoutTime;
        });
        session.sessionActive = false;
        session.nightLeavingTime = checkoutTime;

        let totalMs = 0;
        session.sessionLogs.forEach(s => {
          if (s.loginTime && s.logoutTime) {
            const ms = new Date(s.logoutTime) - new Date(s.loginTime);
            if (ms > 0) totalMs += ms;
          }
        });
        if (session.breakStartTime && session.breakEndTime) {
          totalMs -= (session.breakEndTime - session.breakStartTime);
        }
        if (totalMs < 0) totalMs = 0;
        const hours = parseFloat((totalMs / (1000 * 60 * 60)).toFixed(2));
        const status = hours >= 8 ? 'present' : hours > 0 ? 'half-day' : 'absent';
        session.totalWorkingHours = hours;
        if (session.status !== 'leave') session.status = status;

        await session.save();
        console.log(`[AutoEnd] Stale session: emp=${session.employeeId} | ${hours}h | ${status}`);
      }
    } catch (e) {
      console.error('Auto-end sessions error:', e.message);
    }
  };

  setInterval(autoEndStaleSessions, 30 * 1000);

  // ── 7 PM cutoff: force-checkout all still-active sessions at 19:00 ──
  const autoCheckoutAt7PM = async () => {
    const now = new Date();
    if (now.getHours() !== 19 || now.getMinutes() !== 0) return;
    try {
      const today = now.toISOString().split('T')[0];
      const activeSessions = await Attendance.find({
        date: today,
        sessionActive: true,
        morningEntryTime: { $ne: null },
      });
      const checkoutTime = new Date();
      for (const session of activeSessions) {
        session.sessionLogs.forEach(s => { if (!s.logoutTime) s.logoutTime = checkoutTime; });
        session.sessionActive = false;
        session.nightLeavingTime = checkoutTime;
        let totalMs = 0;
        session.sessionLogs.forEach(s => {
          if (s.loginTime && s.logoutTime) {
            const ms = new Date(s.logoutTime) - new Date(s.loginTime);
            if (ms > 0) totalMs += ms;
          }
        });
        if (session.breakStartTime && session.breakEndTime) {
          totalMs -= (new Date(session.breakEndTime) - new Date(session.breakStartTime));
        }
        if (totalMs < 0) totalMs = 0;
        const hours = parseFloat((totalMs / (1000 * 60 * 60)).toFixed(2));
        session.totalWorkingHours = hours;
        if (session.status !== 'leave') {
          session.status = hours >= 8 ? 'present' : hours > 0 ? 'half-day' : 'absent';
        }
        await session.save();
        console.log(`[7PM Cutoff] Auto-checkout: emp=${session.employeeId} | ${hours}h | ${session.status}`);
      }
    } catch (e) {
      console.error('[7PM Cutoff] Error:', e.message);
    }
  };
  // Check every minute if it's 7 PM
  setInterval(autoCheckoutAt7PM, 60 * 1000);
});
