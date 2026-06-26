const mongoose = require('mongoose');

const adjustmentRequestSchema = new mongoose.Schema(
  {
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      required: true,
    },
    date: {
      type: String, // YYYY-MM-DD
      required: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    // Sessions submitted by the employee: [{checkin: 'HH:MM', checkout: 'HH:MM'}, ...]
    sessions: [
      {
        checkin: { type: String, default: '' },
        checkout: { type: String, default: '' },
      },
    ],
    status: {
      type: String,
      enum: ['pending', 'resolved', 'rejected'],
      default: 'pending',
    },
    decision: {
      type: String,
      enum: ['present', 'half-day', 'absent', null],
      default: null,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AdjustmentRequest', adjustmentRequestSchema);
