# Employee Attendance & Leave Management System

A full-stack web application with separate Employee and Admin portals.

## Tech Stack
- **Frontend**: React.js + Vite + Tailwind CSS v4 + React Router + Axios
- **Backend**: Node.js + Express.js
- **Database**: MongoDB Atlas (Mongoose)
- **Auth**: JWT + bcryptjs

## Quick Start

### Option 1: Use the batch file
Double-click `start.bat` to launch both servers automatically.

### Option 2: Manual startup

**Backend** (runs on port 5000):
```bash
cd server
node server.js
```

**Frontend** (runs on port 3000):
```bash
cd client
npm run dev
```

Then open: **http://localhost:3000**

## Seed Data (re-run anytime)
```bash
cd server
node seed.js
```

## Login Credentials

| Role     | ID       | Password  |
|----------|----------|-----------|
| Admin    | ADMIN001 | admin123  |
| Employee | EMP001   | emp123    |
| Employee | EMP002   | emp123    |
| Employee | EMP003   | emp123    |

## Features

### Employee Portal
- Morning entry / break start / break end / night leaving timestamps
- Auto-calculated total working hours per day
- Leave application with date picker and reason
- Leave status panel (pending/approved/rejected)
- Paid vs unpaid leave logic with salary deduction warnings
- Attendance history table
- Salary summary with deduction breakdown

### Admin Portal
- Employee list with search/filter
- Add/edit/delete employees (set salary, leave limit, dept, etc.)
- Pending leave requests with one-click approve/reject
- Click into any employee to see full attendance + leave + salary detail
- Toast notifications on all actions

## Business Logic
- **Working hours**: `(nightLeaving − morningEntry) − breakDuration`
- **Status**: ≥8h = Present, 4–8h = Half Day, <4h = Absent
- **Leave limit**: Default 2 per employee (admin configurable per employee)
- **Unpaid leave**: Leaves beyond limit are marked `isPaid: false`
- **Salary deduction**: `netSalary = baseSalary − (unpaidLeaves × perDaySalary)`
- **Per day rate**: `monthlySalary ÷ 30`

## Project Structure
```
├── server/
│   ├── config/db.js
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── seed.js
│   ├── server.js
│   └── .env
├── client/
│   └── src/
│       ├── components/
│       ├── context/AuthContext.jsx
│       ├── pages/
│       │   ├── Landing.jsx
│       │   ├── EmployeeLogin.jsx
│       │   ├── AdminLogin.jsx
│       │   ├── employee/EmployeeDashboard.jsx
│       │   └── admin/AdminDashboard.jsx
│       └── services/api.js
└── start.bat
```
