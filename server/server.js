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
app.use(cors({
  origin: ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:5173'],
  credentials: true,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Beacon endpoint (MUST be before employee router — no auth header needed) ──
// sendBeacon on tab close can't set Authorization headers, so token is in body
app.post('/api/employee/attendance/session-end-beacon', async (req, res) => {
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
      nightLeavingTime: null,
      morningEntryTime: { $ne: null },
    });

    if (!attendance) {
      return res.status(200).json({ message: 'No active session' });
    }

    const nightTime = new Date();
    let totalMs = nightTime - attendance.morningEntryTime;
    if (attendance.breakStartTime && attendance.breakEndTime) {
      totalMs -= (attendance.breakEndTime - attendance.breakStartTime);
    }
    if (totalMs < 0) totalMs = 0;
    const hours = parseFloat((totalMs / (1000 * 60 * 60)).toFixed(2));
    // Status: 8h+ = present, any time worked < 8h = half-day, 0h = absent
    const status = hours >= 8 ? 'present' : hours > 0 ? 'half-day' : 'absent';

    await Attendance.updateOne(
      { _id: attendance._id },
      { $set: { nightLeavingTime: nightTime, sessionActive: false, totalWorkingHours: hours, status } }
    );

    console.log(`[Beacon] Auto-checkout: emp=${decoded.id} | ${hours}h | ${status}`);
    res.status(200).json({ message: 'Session ended via beacon' });
  } catch (e) {
    console.error('Beacon endpoint error:', e.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// ── Main Routes ──
app.use('/api/auth', authRoutes);
app.use('/api/employee', employeeRoutes);
app.use('/api/admin', adminRoutes);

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

const PORT = process.env.PORT || 5000;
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
        nightLeavingTime: null,
        morningEntryTime: { $ne: null },
        $or: [
          { lastHeartbeat: { $lt: threeMinutesAgo } },
          { lastHeartbeat: null },
        ],
      });

      for (const session of staleSessions) {
        const nightTime = new Date();
        let totalMs = nightTime - session.morningEntryTime;
        if (session.breakStartTime && session.breakEndTime) {
          totalMs -= (session.breakEndTime - session.breakStartTime);
        }
        if (totalMs < 0) totalMs = 0;
        const hours = parseFloat((totalMs / (1000 * 60 * 60)).toFixed(2));
        const status = hours >= 8 ? 'present' : hours > 0 ? 'half-day' : 'absent';

        await Attendance.updateOne(
          { _id: session._id },
          { $set: { nightLeavingTime: nightTime, sessionActive: false, totalWorkingHours: hours, status } }
        );
        console.log(`[AutoEnd] Stale session: emp=${session.employeeId} | ${hours}h | ${status}`);
      }
    } catch (e) {
      console.error('Auto-end sessions error:', e.message);
    }
  };

  setInterval(autoEndStaleSessions, 30 * 1000);
});
