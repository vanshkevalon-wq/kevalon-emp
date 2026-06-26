const Holiday = require('../models/Holiday');

// GET /api/attendance/holidays  (public — employees + admin)
const getHolidays = async (req, res) => {
  try {
    const { year } = req.query;
    const query = year
      ? { date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } }
      : {};
    const holidays = await Holiday.find(query).sort({ date: 1 });
    res.json(holidays);
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/attendance/admin/holidays  (admin only)
const createHoliday = async (req, res) => {
  try {
    const { date, name, type } = req.body;
    if (!date || !name) return res.status(400).json({ message: 'Date and name are required' });

    const existing = await Holiday.findOne({ date });
    if (existing) return res.status(400).json({ message: `A holiday already exists on ${date}` });

    const holiday = await Holiday.create({ date, name, type: type || 'Festival' });
    res.status(201).json(holiday);
  } catch (err) {
    if (err.code === 11000) return res.status(400).json({ message: 'A holiday already exists on that date' });
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/attendance/admin/holidays/:id  (admin only)
const updateHoliday = async (req, res) => {
  try {
    const { date, name, type } = req.body;
    if (!date || !name) return res.status(400).json({ message: 'Date and name are required' });

    // Check duplicate date on a different doc
    const conflict = await Holiday.findOne({ date, _id: { $ne: req.params.id } });
    if (conflict) return res.status(400).json({ message: `Another holiday already exists on ${date}` });

    const holiday = await Holiday.findByIdAndUpdate(
      req.params.id,
      { date, name, type: type || 'Festival' },
      { new: true, runValidators: true }
    );
    if (!holiday) return res.status(404).json({ message: 'Holiday not found' });
    res.json(holiday);
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

// DELETE /api/attendance/admin/holidays/:id  (admin only)
const deleteHoliday = async (req, res) => {
  try {
    const holiday = await Holiday.findByIdAndDelete(req.params.id);
    if (!holiday) return res.status(404).json({ message: 'Holiday not found' });
    res.json({ message: 'Holiday deleted' });
  } catch {
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { getHolidays, createHoliday, updateHoliday, deleteHoliday };
