const mongoose = require('mongoose');

const holidaySchema = new mongoose.Schema(
  {
    date: { type: String, required: true, unique: true, trim: true }, // 'YYYY-MM-DD'
    name: { type: String, required: true, trim: true },
    // Accept both title-case (old) and lower-case (kevalon-main admin) values
    type: { type: String, default: 'national' },
    description: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Holiday', holidaySchema);
