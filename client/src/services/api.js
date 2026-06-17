import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
});

// Attach token from localStorage to every request
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Auth APIs
export const employeeLogin = (data) => api.post('/auth/employee/login', data);
export const employeeRegister = (data) => api.post('/auth/employee/register', data);
export const adminLogin = (data) => api.post('/auth/admin/login', data);

// Employee APIs
export const getProfile = () => api.get('/employee/profile');
export const getOfficeConfig = () => api.get('/employee/office-config');
export const requestCheckin = (loc) => api.post('/employee/attendance/checkin-request', loc);
export const getCheckinStatus = () => api.get('/employee/attendance/checkin-status');
export const sessionStart = () => api.post('/employee/attendance/session-start');
export const sessionHeartbeat = () => api.post('/employee/attendance/session-heartbeat');
export const sessionEnd = () => api.post('/employee/attendance/session-end');
export const recordBreakEntry = (action) => api.post('/employee/attendance/break-entry', { action });
export const getAttendanceHistory = (params) => api.get('/employee/attendance/history', { params });
export const applyLeave = (data) => api.post('/employee/leave/apply', data);
export const getLeaveStatus = () => api.get('/employee/leave/status');
export const getSalary = () => api.get('/employee/salary');

// Admin APIs
export const getAllEmployees = (params) => api.get('/admin/employees', { params });
export const createEmployee = (data) => api.post('/admin/employee', data);
export const updateEmployee = (id, data) => api.put(`/admin/employee/${id}`, data);
export const deleteEmployee = (id) => api.delete(`/admin/employee/${id}`);
export const getPendingLeaves = () => api.get('/admin/leaves/pending');
export const approveLeave = (id) => api.put(`/admin/leaves/${id}/approve`);
export const rejectLeave = (id) => api.put(`/admin/leaves/${id}/reject`);
export const getEmployeeAttendance = (employeeId, params) =>
  api.get(`/admin/attendance/${employeeId}`, { params });
export const getPendingCheckins = () => api.get('/admin/checkins/pending');
export const approveCheckin = (id) => api.put(`/admin/checkins/${id}/approve`);
export const rejectCheckin = (id) => api.put(`/admin/checkins/${id}/reject`);

export default api;
