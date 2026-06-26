const mongoose = require('mongoose');

const sessionLogSchema = new mongoose.Schema({
  loginTime:  { type: Date, required: true },
  logoutTime: { type: Date, default: null },
}, { _id: false });

const attendanceSchema = new mongoose.Schema(
  {
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      required: true,
    },
    date: {
      type: String, // stored as YYYY-MM-DD string for easy querying
      required: true,
    },
    // Legacy flat fields — kept for backward compatibility
    morningEntryTime: {
      type: Date,
      default: null,
    },
    breakStartTime: {
      type: Date,
      default: null,
    },
    breakEndTime: {
      type: Date,
      default: null,
    },
    nightLeavingTime: {
      type: Date,
      default: null,
    },
    // Multi-session log — each check-in/check-out pair is one entry
    sessionLogs: {
      type: [sessionLogSchema],
      default: [],
    },
    totalWorkingHours: {
      type: Number, // stored in hours (decimal)
      default: 0,
    },
    status: {
      type: String,
      enum: ['present', 'leave', 'absent', 'half-day'],
      default: 'absent',
    },
    sessionActive: {
      type: Boolean,
      default: false,
    },
    lastHeartbeat: {
      type: Date,
      default: null,
    },
    // Set to true when an admin resolves an adjustment request for this record
    adminAdjusted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

// Auto-calculate totalWorkingHours before saving
attendanceSchema.pre('save', function () {
  // If we have sessionLogs, calculate from those (multi-session support)
  if (this.sessionLogs && this.sessionLogs.length > 0) {
    let totalMs = 0;
    this.sessionLogs.forEach(s => {
      if (s.loginTime && s.logoutTime) {
        totalMs += new Date(s.logoutTime) - new Date(s.loginTime);
      }
    });
    // Subtract break time
    if (this.breakStartTime && this.breakEndTime) {
      totalMs -= (this.breakEndTime - this.breakStartTime);
    }
    if (totalMs < 0) totalMs = 0;
    this.totalWorkingHours = parseFloat((totalMs / (1000 * 60 * 60)).toFixed(2));

    // Determine if all sessions are closed
    const allClosed = this.sessionLogs.every(s => s.logoutTime);
    if (allClosed && this.status !== 'leave') {
      if (this.totalWorkingHours >= 8) this.status = 'present';
      else if (this.totalWorkingHours > 0) this.status = 'half-day';
      else this.status = 'absent';
    }
    return;
  }

  // Legacy: flat morningEntryTime / nightLeavingTime
  if (this.morningEntryTime && this.nightLeavingTime) {
    let totalMs = this.nightLeavingTime - this.morningEntryTime;

    if (this.breakStartTime && this.breakEndTime) {
      totalMs -= (this.breakEndTime - this.breakStartTime);
    }
    if (totalMs < 0) totalMs = 0;

    this.totalWorkingHours = parseFloat((totalMs / (1000 * 60 * 60)).toFixed(2));

    // Only auto-set status when session is done (don't override 'leave' status)
    if (this.status !== 'leave') {
      if (this.totalWorkingHours >= 8) {
        this.status = 'present';
      } else if (this.totalWorkingHours > 0) {
        this.status = 'half-day';
      } else {
        this.status = 'absent';
      }
    }
  }
  // If session just started (morning only) — keep status as 'present' (set by sessionStart)
});

module.exports = mongoose.model('Attendance', attendanceSchema);
