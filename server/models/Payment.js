const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      required: true,
    },
    receiptNumber: {
      type: String,
      required: true,
      unique: true,
    },
    amount: {
      type: Number,
      required: true,
    },
    baseSalary: {
      type: Number,
      required: true,
    },
    deductions: {
      type: Number,
      default: 0,
    },
    unpaidLeaves: {
      type: Number,
      default: 0,
    },
    paymentMethod: {
      type: String,
      enum: ['Bank Transfer', 'Cash', 'Cheque', 'UPI'],
      default: 'Bank Transfer',
    },
    paymentMonth: {
      type: String, // e.g. "June 2026"
      required: true,
    },
    paymentDate: {
      type: Date,
      default: Date.now,
    },
    note: {
      type: String,
      default: '',
    },
    paidBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
    },
  },
  { timestamps: true }
);

// Auto-generate receipt number before validation
paymentSchema.pre('validate', async function () {
  if (!this.receiptNumber) {
    const count = await mongoose.model('Payment').countDocuments();
    const pad = String(count + 1).padStart(5, '0');
    const year = new Date().getFullYear();
    this.receiptNumber = `KT-PAY-${year}-${pad}`;
  }
});

module.exports = mongoose.model('Payment', paymentSchema);
