import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  getAllEmployees, createEmployee, updateEmployee, deleteEmployee,
  getPendingLeaves, approveLeave, rejectLeave, getEmployeeAttendance,
  getOfficeConfig, getPendingCheckins, approveCheckin, rejectCheckin,
} from '../../services/api';
import StatusBadge from '../../components/StatusBadge';
import Spinner from '../../components/Spinner';

const formatDate = (d) => {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatTime = (d) => {
  if (!d) return '—';
  return new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
};

const emptyForm = {
  employeeId: '', name: '', email: '', password: '',
  department: '', designation: '', monthlySalary: '', leaveLimit: 2
};

const AdminDashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState('employees');
  const [employees, setEmployees] = useState([]);
  const [pendingLeaves, setPendingLeaves] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editEmployee, setEditEmployee] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [empDetail, setEmpDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [officeConfig, setOfficeConfig] = useState(null);
  const [pendingCheckins, setPendingCheckins] = useState([]);

  const loadEmployees = async () => {
    try {
      const { data } = await getAllEmployees({ search });
      setEmployees(data);
    } catch { toast.error('Failed to load employees'); }
  };

  const loadPendingLeaves = async () => {
    try {
      const { data } = await getPendingLeaves();
      setPendingLeaves(data);
    } catch { toast.error('Failed to load leaves'); }
  };

  const loadPendingCheckins = async () => {
    try {
      const { data } = await getPendingCheckins();
      setPendingCheckins(data);
    } catch { /* silent */ }
  };

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      await Promise.all([loadEmployees(), loadPendingLeaves(), loadPendingCheckins()]);
      try { const { data } = await getOfficeConfig(); setOfficeConfig(data); } catch { /* non-fatal */ }
      setLoading(false);
    };
    init();
    // Poll checkin requests every 8s so admin sees requests fast
    const poll = setInterval(loadPendingCheckins, 8000);
    return () => clearInterval(poll);
  }, []);

  useEffect(() => {
    if (activeSection === 'employees') loadEmployees();
    if (activeSection === 'checkins') loadPendingCheckins();
    if (activeSection === 'leaves') loadPendingLeaves();
  }, [search, activeSection]);

  const loadEmpDetail = async (empId) => {
    setDetailLoading(true);
    try {
      const { data } = await getEmployeeAttendance(empId);
      setEmpDetail(data);
    } catch { toast.error('Failed to load employee details'); }
    finally { setDetailLoading(false); }
  };

  const openAddModal = () => {
    setEditEmployee(null);
    setForm(emptyForm);
    setShowModal(true);
  };

  const openEditModal = (emp) => {
    setEditEmployee(emp);
    setForm({
      employeeId: emp.employeeId, name: emp.name, email: emp.email,
      password: '', department: emp.department, designation: emp.designation,
      monthlySalary: emp.monthlySalary, leaveLimit: emp.leaveLimit
    });
    setShowModal(true);
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setActionLoading('form');
    try {
      if (editEmployee) {
        const payload = { ...form };
        if (!payload.password) delete payload.password;
        await updateEmployee(editEmployee._id, payload);
        toast.success('Employee updated!');
      } else {
        await createEmployee(form);
        toast.success('Employee created!');
      }
      setShowModal(false);
      await loadEmployees();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Operation failed');
    } finally { setActionLoading(''); }
  };

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Delete employee ${name}? This cannot be undone.`)) return;
    setActionLoading(`del-${id}`);
    try {
      await deleteEmployee(id);
      toast.success('Employee deleted');
      await loadEmployees();
    } catch { toast.error('Failed to delete'); }
    finally { setActionLoading(''); }
  };

  const handleApprove = async (id) => {
    setActionLoading(`approve-${id}`);
    try {
      const { data } = await approveLeave(id);
      toast.success(data.message);
      await Promise.all([loadPendingLeaves(), loadEmployees()]);
    } catch (err) { toast.error(err.response?.data?.message || 'Failed'); }
    finally { setActionLoading(''); }
  };

  const handleReject = async (id) => {
    setActionLoading(`reject-${id}`);
    try {
      await rejectLeave(id);
      toast.success('Leave rejected');
      await loadPendingLeaves();
    } catch { toast.error('Failed to reject'); }
    finally { setActionLoading(''); }
  };

  const viewEmployee = async (emp) => {
    setSelectedEmployee(emp);
    setActiveSection('detail');
    await loadEmpDetail(emp._id);
  };

  const handleLogout = () => { logout(); navigate('/admin'); toast.success('Logged out'); };

  const handleApproveCheckin = async (id) => {
    setActionLoading(`acheckin-${id}`);
    try {
      await approveCheckin(id);
      toast.success('Check-in approved! Employee session will start.');
      await loadPendingCheckins();
      await loadEmployees();
    } catch (err) { toast.error(err.response?.data?.message || 'Failed'); }
    finally { setActionLoading(''); }
  };

  const handleRejectCheckin = async (id) => {
    setActionLoading(`rcheckin-${id}`);
    try {
      await rejectCheckin(id);
      toast.success('Check-in rejected');
      await loadPendingCheckins();
    } catch { toast.error('Failed to reject'); }
    finally { setActionLoading(''); }
  };

  const navItems = [
    { key: 'employees', label: 'Employees', icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z' },
    { key: 'checkins', label: `Check-in Requests${pendingCheckins.length > 0 ? ` (${pendingCheckins.length})` : ''}`, icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z' },
    { key: 'leaves', label: `Leave Requests${pendingLeaves.length > 0 ? ` (${pendingLeaves.length})` : ''}`, icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2' },
    { key: 'settings', label: 'Office Settings', icon: 'M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z M15 11a3 3 0 11-6 0 3 3 0 016 0z' },
  ];

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center"><Spinner size="lg" /></div>;
  }

  return (
    <div className="min-h-screen bg-gray-50 flex">
      {/* Sidebar */}
      <aside className={`fixed inset-y-0 left-0 z-50 w-64 bg-white shadow-xl transform transition-transform duration-300 lg:relative lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="p-6 border-b border-gray-100">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 bg-purple-600 rounded-xl flex items-center justify-center">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            </div>
            <span className="text-lg font-bold text-gray-800">Admin Panel</span>
          </div>
          <p className="text-xs text-gray-500 mt-2">{user?.name}</p>
        </div>
        <nav className="p-4 space-y-1">
          {navItems.map((item) => (
            <button key={item.key} onClick={() => { setActiveSection(item.key); setSidebarOpen(false); }}
              className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl text-sm font-medium transition ${
                activeSection === item.key || (activeSection === 'detail' && item.key === 'employees')
                  ? 'bg-purple-50 text-purple-700' : 'text-gray-600 hover:bg-gray-50'
              }`}>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={item.icon} />
              </svg>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="absolute bottom-4 left-4 right-4">
          <button onClick={handleLogout}
            className="w-full flex items-center space-x-3 px-4 py-3 rounded-xl text-sm font-medium text-red-500 hover:bg-red-50 transition">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Overlay for mobile */}
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)} />
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="bg-white shadow-sm border-b border-gray-100 px-6 h-16 flex items-center justify-between">
          <button onClick={() => setSidebarOpen(true)} className="lg:hidden p-2 rounded-lg hover:bg-gray-100">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <div className="hidden lg:flex items-center space-x-2">
            <h1 className="text-xl font-bold text-gray-800">
              {activeSection === 'employees' ? 'Employee Management'
                : activeSection === 'checkins' ? 'Check-in Requests'
                : activeSection === 'leaves' ? 'Leave Requests'
                : activeSection === 'settings' ? 'Office Settings'
                : activeSection === 'detail' ? `${selectedEmployee?.name} — Details` : ''}
            </h1>
            {pendingCheckins.length > 0 && activeSection !== 'checkins' && (
              <span className="px-2 py-0.5 bg-indigo-100 text-indigo-800 text-xs font-medium rounded-full">
                {pendingCheckins.length} check-in{pendingCheckins.length > 1 ? 's' : ''}
              </span>
            )}
            {pendingLeaves.length > 0 && activeSection !== 'leaves' && (
              <span className="px-2 py-0.5 bg-yellow-100 text-yellow-800 text-xs font-medium rounded-full">
                {pendingLeaves.length} leave{pendingLeaves.length > 1 ? 's' : ''}
              </span>
            )}
          </div>
          <div className="flex items-center space-x-3">
            <span className="text-sm text-gray-500 hidden sm:block">{user?.adminId}</span>
          </div>
        </header>

        <main className="flex-1 p-6 overflow-auto">

          {/* EMPLOYEES SECTION */}
          {activeSection === 'employees' && (
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search employees..."
                  className="w-full sm:w-72 px-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 text-sm" />
                <button onClick={openAddModal}
                  className="flex items-center space-x-2 bg-purple-600 hover:bg-purple-700 text-white px-4 py-2.5 rounded-xl text-sm font-medium transition">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                  <span>Add Employee</span>
                </button>
              </div>

              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        {['Employee', 'Department', 'Designation', 'Salary', 'Leaves', "Today", 'Actions'].map((h) => (
                          <th key={h} className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {employees.length === 0 ? (
                        <tr><td colSpan={7} className="px-6 py-12 text-center text-gray-400">No employees found</td></tr>
                      ) : employees.map((emp) => (
                        <tr key={emp._id} className="hover:bg-gray-50 transition">
                          <td className="px-6 py-4">
                            <button onClick={() => viewEmployee(emp)} className="text-left hover:underline">
                              <p className="font-medium text-gray-800">{emp.name}</p>
                              <p className="text-xs text-gray-500">{emp.employeeId} • {emp.email}</p>
                            </button>
                          </td>
                          <td className="px-6 py-4 text-gray-600">{emp.department}</td>
                          <td className="px-6 py-4 text-gray-600">{emp.designation}</td>
                          <td className="px-6 py-4 font-medium text-gray-800">₹{emp.monthlySalary?.toLocaleString('en-IN')}</td>
                          <td className="px-6 py-4">
                            <span className="text-gray-700">{emp.leavesTaken}/{emp.leaveLimit}</span>
                            {emp.pendingLeaves > 0 && (
                              <span className="ml-2 px-1.5 py-0.5 bg-yellow-100 text-yellow-700 text-xs rounded-full">{emp.pendingLeaves} pending</span>
                            )}
                          </td>
                          <td className="px-6 py-4"><StatusBadge status={emp.todayStatus} /></td>
                          <td className="px-6 py-4">
                            <div className="flex items-center space-x-2">
                              <button onClick={() => openEditModal(emp)}
                                className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition">
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                </svg>
                              </button>
                              <button onClick={() => handleDelete(emp._id, emp.name)}
                                disabled={actionLoading === `del-${emp._id}`}
                                className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition disabled:opacity-40">
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* CHECK-IN REQUESTS SECTION */}
          {activeSection === 'checkins' && (
            <div>
              <div className="flex items-center gap-3 mb-6">
                <h2 className="text-lg font-bold text-gray-800">Check-in Requests</h2>
                <span className="px-2 py-0.5 bg-indigo-100 text-indigo-800 text-sm rounded-full font-normal">
                  {pendingCheckins.length} pending
                </span>
                <span className="text-xs text-gray-400 ml-1">(auto-refreshes every 10s)</span>
              </div>

              {pendingCheckins.length === 0 ? (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-16 text-center">
                  <div className="w-14 h-14 bg-green-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                    <svg className="w-7 h-7 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <p className="text-gray-500 font-medium">No pending check-in requests</p>
                  <p className="text-gray-400 text-sm mt-1">All employees are handled</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {pendingCheckins.map((req) => (
                    <div key={req._id} className="bg-white rounded-2xl shadow-sm border border-indigo-100 p-6">
                      <div className="flex items-start justify-between mb-4">
                        <div>
                          <p className="font-bold text-gray-800">{req.employeeId?.name}</p>
                          <p className="text-xs text-gray-500 mt-0.5">
                            {req.employeeId?.employeeId} · {req.employeeId?.department}
                          </p>
                        </div>
                        <span className="px-2.5 py-0.5 bg-yellow-100 text-yellow-800 text-xs font-medium rounded-full">
                          Pending
                        </span>
                      </div>

                      <div className="space-y-2 mb-5">
                        <div className="flex items-center gap-2 text-sm text-gray-600">
                          <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          <span>Requested at <strong>{new Date(req.requestedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}</strong></span>
                        </div>
                        <div className="flex items-center gap-2 text-sm text-gray-600">
                          <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          <span>Date: <strong>{req.date}</strong></span>
                        </div>
                        {req.lat && (
                          <div className="flex items-center gap-2 text-xs text-gray-500">
                            <svg className="w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                            </svg>
                            <span>GPS: {req.lat.toFixed(4)}, {req.lng.toFixed(4)}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex gap-2">
                        <button
                          onClick={() => handleApproveCheckin(req._id)}
                          disabled={!!actionLoading}
                          className="flex-1 bg-green-500 hover:bg-green-600 text-white text-sm font-semibold py-2.5 rounded-xl transition disabled:opacity-60"
                        >
                          {actionLoading === `acheckin-${req._id}` ? '…' : '✓ Approve'}
                        </button>
                        <button
                          onClick={() => handleRejectCheckin(req._id)}
                          disabled={!!actionLoading}
                          className="flex-1 bg-red-500 hover:bg-red-600 text-white text-sm font-semibold py-2.5 rounded-xl transition disabled:opacity-60"
                        >
                          {actionLoading === `rcheckin-${req._id}` ? '…' : '✕ Reject'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* LEAVES SECTION */}
          {activeSection === 'leaves' && (
            <div>
              <h2 className="text-lg font-bold text-gray-800 mb-6">
                Pending Leave Requests
                <span className="ml-2 px-2 py-0.5 bg-yellow-100 text-yellow-800 text-sm rounded-full font-normal">{pendingLeaves.length}</span>
              </h2>
              {pendingLeaves.length === 0 ? (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-16 text-center">
                  <svg className="w-12 h-12 text-gray-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                  </svg>
                  <p className="text-gray-400 font-medium">No pending leave requests</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {pendingLeaves.map((leave) => (
                    <div key={leave._id} className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                      <div className="flex items-start justify-between mb-4">
                        <div>
                          <p className="font-bold text-gray-800">{leave.employeeId?.name}</p>
                          <p className="text-xs text-gray-500">{leave.employeeId?.employeeId} • {leave.employeeId?.department}</p>
                        </div>
                        <StatusBadge status="pending" />
                      </div>
                      <div className="space-y-2 mb-4">
                        <div className="flex items-center space-x-2 text-sm">
                          <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          <span className="text-gray-600">Leave Date: <strong>{formatDate(leave.leaveDate)}</strong></span>
                        </div>
                        <div className="flex items-start space-x-2 text-sm">
                          <svg className="w-4 h-4 text-gray-400 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
                          </svg>
                          <span className="text-gray-600">{leave.reason}</span>
                        </div>
                        <p className="text-xs text-gray-400">Applied: {formatDate(leave.appliedAt)}</p>
                      </div>
                      <div className="flex space-x-2">
                        <button onClick={() => handleApprove(leave._id)}
                          disabled={!!actionLoading}
                          className="flex-1 bg-green-500 hover:bg-green-600 text-white text-sm font-medium py-2 rounded-lg transition disabled:opacity-60">
                          {actionLoading === `approve-${leave._id}` ? '...' : 'Approve'}
                        </button>
                        <button onClick={() => handleReject(leave._id)}
                          disabled={!!actionLoading}
                          className="flex-1 bg-red-500 hover:bg-red-600 text-white text-sm font-medium py-2 rounded-lg transition disabled:opacity-60">
                          {actionLoading === `reject-${leave._id}` ? '...' : 'Reject'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SETTINGS SECTION */}
          {activeSection === 'settings' && (
            <div className="max-w-lg">
              <h2 className="text-lg font-bold text-gray-800 mb-6">Office Geofence Settings</h2>
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
                <div className="flex items-start gap-4 p-4 bg-indigo-50 rounded-xl">
                  <div className="w-10 h-10 bg-indigo-100 rounded-xl flex items-center justify-center flex-shrink-0">
                    <svg className="w-5 h-5 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                  </div>
                  <div>
                    <p className="font-semibold text-indigo-800">Geofence Active</p>
                    <p className="text-indigo-600 text-sm mt-1">
                      Employees can only record attendance when they are physically within the
                      office radius. Location is verified via browser GPS on every check-in.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-gray-50 rounded-xl p-4">
                    <p className="text-xs text-gray-500 mb-1">Office Latitude</p>
                    <p className="font-mono font-semibold text-gray-800">
                      {officeConfig ? officeConfig.lat : '—'}
                    </p>
                  </div>
                  <div className="bg-gray-50 rounded-xl p-4">
                    <p className="text-xs text-gray-500 mb-1">Office Longitude</p>
                    <p className="font-mono font-semibold text-gray-800">
                      {officeConfig ? officeConfig.lng : '—'}
                    </p>
                  </div>
                </div>
                <div className="bg-gray-50 rounded-xl p-4">
                  <p className="text-xs text-gray-500 mb-1">Allowed Radius</p>
                  <p className="font-semibold text-gray-800 text-lg">
                    {officeConfig ? `${officeConfig.radius} metre${officeConfig.radius === 1 ? '' : 's'}` : '—'}
                  </p>
                  <p className="text-xs text-gray-400 mt-1">
                    To change the radius or office location, update <code className="bg-gray-200 px-1 rounded">server/.env</code> and restart the server.
                  </p>
                </div>
                <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4 text-sm text-yellow-800">
                  <strong>Note:</strong> Location spoofing is browser-side. For production use, consider
                  server-side IP cross-checking or hardware-based verification.
                </div>
              </div>
            </div>
          )}

          {/* EMPLOYEE DETAIL SECTION */}
          {activeSection === 'detail' && (
            <div>
              <button onClick={() => setActiveSection('employees')}
                className="flex items-center space-x-2 text-purple-600 hover:text-purple-700 text-sm font-medium mb-6">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
                <span>Back to Employees</span>
              </button>

              {detailLoading ? <Spinner /> : empDetail && (
                <div className="space-y-6">
                  {/* Employee Info */}
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                      <div>
                        <h2 className="text-xl font-bold text-gray-800">{empDetail.employee.name}</h2>
                        <p className="text-gray-500">{empDetail.employee.employeeId} • {empDetail.employee.email}</p>
                        <p className="text-sm text-gray-500 mt-1">{empDetail.employee.department} — {empDetail.employee.designation}</p>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="bg-indigo-50 rounded-xl p-3 text-center">
                          <p className="text-lg font-bold text-indigo-600">₹{empDetail.salary.netSalary.toLocaleString('en-IN')}</p>
                          <p className="text-xs text-gray-500">Net Salary</p>
                        </div>
                        <div className="bg-purple-50 rounded-xl p-3 text-center">
                          <p className="text-lg font-bold text-purple-600">{empDetail.employee.leavesTaken}/{empDetail.employee.leaveLimit}</p>
                          <p className="text-xs text-gray-500">Leaves Used</p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Salary Breakdown */}
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                    <h3 className="font-bold text-gray-800 mb-4">Salary Breakdown</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <div className="text-center p-3 bg-gray-50 rounded-xl">
                        <p className="font-bold text-gray-800">₹{empDetail.salary.baseSalary.toLocaleString('en-IN')}</p>
                        <p className="text-xs text-gray-500">Base</p>
                      </div>
                      <div className="text-center p-3 bg-gray-50 rounded-xl">
                        <p className="font-bold text-gray-800">₹{empDetail.salary.perDaySalary}</p>
                        <p className="text-xs text-gray-500">Per Day</p>
                      </div>
                      <div className="text-center p-3 bg-red-50 rounded-xl">
                        <p className="font-bold text-red-600">– ₹{empDetail.salary.totalDeduction.toLocaleString('en-IN')}</p>
                        <p className="text-xs text-gray-500">Deduction</p>
                      </div>
                      <div className="text-center p-3 bg-green-50 rounded-xl">
                        <p className="font-bold text-green-600">₹{empDetail.salary.netSalary.toLocaleString('en-IN')}</p>
                        <p className="text-xs text-gray-500">Net</p>
                      </div>
                    </div>
                  </div>

                  {/* Attendance Table */}
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                    <div className="p-6 border-b border-gray-100">
                      <h3 className="font-bold text-gray-800">Attendance Records</h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-gray-50">
                          <tr>
                            {['Date', 'Morning In', 'Break', 'Night Out', 'Hours', 'Status'].map((h) => (
                              <th key={h} className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {empDetail.attendance.length === 0 ? (
                            <tr><td colSpan={6} className="px-6 py-8 text-center text-gray-400">No records</td></tr>
                          ) : empDetail.attendance.map((rec) => (
                            <tr key={rec._id} className="hover:bg-gray-50">
                              <td className="px-6 py-3 font-medium text-gray-800">{formatDate(rec.date)}</td>
                              <td className="px-6 py-3 text-gray-600">{formatTime(rec.morningEntryTime)}</td>
                              <td className="px-6 py-3 text-gray-600">{formatTime(rec.breakStartTime)} – {formatTime(rec.breakEndTime)}</td>
                              <td className="px-6 py-3 text-gray-600">{formatTime(rec.nightLeavingTime)}</td>
                              <td className="px-6 py-3 font-medium text-indigo-600">{rec.totalWorkingHours || 0}h</td>
                              <td className="px-6 py-3"><StatusBadge status={rec.status} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Leave Records */}
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                    <div className="p-6 border-b border-gray-100">
                      <h3 className="font-bold text-gray-800">Leave History</h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-gray-50">
                          <tr>
                            {['Leave Date', 'Reason', 'Applied', 'Status', 'Paid'].map((h) => (
                              <th key={h} className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {empDetail.leaves.length === 0 ? (
                            <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-400">No leave records</td></tr>
                          ) : empDetail.leaves.map((lv) => (
                            <tr key={lv._id} className="hover:bg-gray-50">
                              <td className="px-6 py-3 font-medium text-gray-800">{formatDate(lv.leaveDate)}</td>
                              <td className="px-6 py-3 text-gray-600 max-w-xs truncate">{lv.reason}</td>
                              <td className="px-6 py-3 text-gray-500 text-xs">{formatDate(lv.appliedAt)}</td>
                              <td className="px-6 py-3"><StatusBadge status={lv.status} /></td>
                              <td className="px-6 py-3">
                                {lv.status === 'approved' ? (
                                  lv.isPaid
                                    ? <span className="text-green-600 text-xs font-medium">Paid</span>
                                    : <span className="text-red-500 text-xs font-medium">Unpaid</span>
                                ) : <span className="text-gray-400 text-xs">—</span>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* ADD / EDIT EMPLOYEE MODAL */}
      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-screen overflow-y-auto">
            <div className="p-6 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-lg font-bold text-gray-800">
                {editEmployee ? 'Edit Employee' : 'Add New Employee'}
              </h3>
              <button onClick={() => setShowModal(false)}
                className="p-2 hover:bg-gray-100 rounded-lg transition">
                <svg className="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Employee ID *</label>
                  <input value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                    placeholder="EMP004" required disabled={!!editEmployee}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 disabled:bg-gray-50" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Full Name *</label>
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="John Doe" required
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Email *</label>
                <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="john@company.com" required
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Password {editEmployee ? '(leave blank to keep current)' : '*'}
                </label>
                <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder={editEmployee ? 'Leave blank to keep current' : 'Set initial password'}
                  required={!editEmployee}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Department *</label>
                  <input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}
                    placeholder="Engineering" required
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Designation *</label>
                  <input value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })}
                    placeholder="Software Developer" required
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Monthly Salary (₹)</label>
                  <input type="number" value={form.monthlySalary} onChange={(e) => setForm({ ...form, monthlySalary: e.target.value })}
                    placeholder="50000" min="0"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Leave Limit</label>
                  <input type="number" value={form.leaveLimit} onChange={(e) => setForm({ ...form, leaveLimit: e.target.value })}
                    min="0" max="30"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500" />
                </div>
              </div>
              <div className="flex space-x-3 pt-2">
                <button type="button" onClick={() => setShowModal(false)}
                  className="flex-1 border border-gray-200 text-gray-600 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-50 transition">
                  Cancel
                </button>
                <button type="submit" disabled={actionLoading === 'form'}
                  className="flex-1 bg-purple-600 hover:bg-purple-700 text-white py-2.5 rounded-xl text-sm font-medium transition disabled:opacity-60">
                  {actionLoading === 'form' ? 'Saving...' : editEmployee ? 'Update Employee' : 'Create Employee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
