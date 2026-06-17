require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const Admin = require('./models/Admin');
const Employee = require('./models/Employee');

const seedData = async () => {
  await connectDB();

  try {
    // Clear existing data
    await Admin.deleteMany({});
    await Employee.deleteMany({});

    console.log('Cleared existing admin and employee data...');

    // Create Admin
    const admin = new Admin({
      adminId: 'ADMIN001',
      name: 'Super Admin',
      email: 'admin@kevalon.com',
      password: 'admin123',
    });
    await admin.save();
    console.log('Admin created: adminId=ADMIN001, password=admin123');

    // Create Employees
    const employees = [
      {
        employeeId: 'EMP001',
        name: 'Rahul Sharma',
        email: 'rahul@kevalon.com',
        password: 'emp123',
        department: 'Engineering',
        designation: 'Software Developer',
        monthlySalary: 75000,
        leaveLimit: 2,
      },
      {
        employeeId: 'EMP002',
        name: 'Priya Patel',
        email: 'priya@kevalon.com',
        password: 'emp123',
        department: 'Design',
        designation: 'UI/UX Designer',
        monthlySalary: 65000,
        leaveLimit: 3,
      },
      {
        employeeId: 'EMP003',
        name: 'Arjun Mehta',
        email: 'arjun@kevalon.com',
        password: 'emp123',
        department: 'Marketing',
        designation: 'Marketing Manager',
        monthlySalary: 80000,
        leaveLimit: 2,
      },
    ];

    for (const empData of employees) {
      const emp = new Employee(empData);
      await emp.save();
      console.log(`Employee created: employeeId=${empData.employeeId}, password=${empData.password}`);
    }

    console.log('\n✅ Seed data inserted successfully!');
    console.log('\n--- Login Credentials ---');
    console.log('ADMIN: adminId=ADMIN001, password=admin123');
    console.log('EMPLOYEE 1: employeeId=EMP001, password=emp123');
    console.log('EMPLOYEE 2: employeeId=EMP002, password=emp123');
    console.log('EMPLOYEE 3: employeeId=EMP003, password=emp123');

    process.exit(0);
  } catch (error) {
    console.error('Seed error:', error);
    process.exit(1);
  }
};

seedData();
