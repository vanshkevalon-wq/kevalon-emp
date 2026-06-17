const mongoose = require('mongoose');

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
  },
  { timestamps: true }
);

// Auto-calculate totalWorkingHours before saving
attendanceSchema.pre('save', function () {
  // Only recalculate when session is complete (both check-in and check-out recorded)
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
