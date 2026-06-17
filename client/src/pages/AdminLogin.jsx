import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { adminLogin } from '../services/api';
import toast from 'react-hot-toast';

const AdminLogin = () => {
  const [form, setForm] = useState({ adminId: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const { login, user } = useAuth();
  const navigate = useNavigate();

  if (user) {
    if (user.role === 'admin') navigate('/admin/dashboard');
    else navigate('/dashboard');
  }

  const validate = () => {
    const errs = {};
    if (!form.adminId.trim()) errs.adminId = 'Admin ID is required';
    if (!form.password) errs.password = 'Password is required';
    return errs;
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: '' }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = validate();
    if (Object.keys(errs).length > 0) { setErrors(errs); return; }
    setLoading(true);
    setErrors({});
    try {
      const { data } = await adminLogin(form);
      login(data.user, data.token);
      toast.success(`Welcome, ${data.user.name}!`);
      navigate('/admin/dashboard');
    } catch (err) {
      if (err.response?.status === 401) {
        setErrors({ credentials: 'Invalid Admin ID or password.' });
      } else {
        toast.error(err.response?.data?.message || 'Login failed. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center px-4">
      {/* Background decoration */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-slate-900 via-purple-950 to-slate-900" />
        <div className="absolute top-1/4 left-1/4 w-64 h-64 bg-purple-600 rounded-full opacity-5 blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 w-64 h-64 bg-indigo-600 rounded-full opacity-5 blur-3xl" />
      </div>

      <div className="relative w-full max-w-md">
        <div className="bg-slate-800 border border-slate-700 rounded-3xl shadow-2xl overflow-hidden">
          {/* Top accent */}
          <div className="h-1.5 bg-gradient-to-r from-purple-500 via-violet-500 to-indigo-500" />

          <div className="px-8 pt-8 pb-10">
            {/* Header */}
            <div className="flex items-center space-x-4 mb-8">
              <div className="w-12 h-12 bg-purple-600 rounded-2xl flex items-center justify-center flex-shrink-0">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
              </div>
              <div>
                <h1 className="text-2xl font-bold text-white leading-tight">AttendTrack</h1>
                <p className="text-slate-400 text-sm">Admin Portal</p>
              </div>
            </div>

            <h2 className="text-xl font-semibold text-slate-200 mb-1">Administrator Sign In</h2>
            <p className="text-slate-500 text-sm mb-7">Restricted access — authorized personnel only</p>

            {/* Credential error */}
            {errors.credentials && (
              <div className="mb-5 flex items-start space-x-3 bg-red-900/30 border border-red-700/50 rounded-xl px-4 py-3">
                <svg className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p className="text-red-400 text-sm">{errors.credentials}</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              {/* Admin ID */}
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">Admin ID</label>
                <input
                  type="text"
                  name="adminId"
                  value={form.adminId}
                  onChange={handleChange}
                  placeholder="Enter your admin ID"
                  autoComplete="username"
                  className={`w-full px-4 py-3 rounded-xl border text-slate-200 placeholder-slate-500 text-sm bg-slate-700/50
                    focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent transition
                    ${errors.adminId ? 'border-red-500/70' : 'border-slate-600 hover:border-slate-500'}`}
                />
                {errors.adminId && (
                  <p className="mt-1.5 text-xs text-red-400 flex items-center space-x-1">
                    <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                    </svg>
                    <span>{errors.adminId}</span>
                  </p>
                )}
              </div>

              {/* Password */}
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">Password</label>
                <input
                  type="password"
                  name="password"
                  value={form.password}
                  onChange={handleChange}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className={`w-full px-4 py-3 rounded-xl border text-slate-200 placeholder-slate-500 text-sm bg-slate-700/50
                    focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent transition
                    ${errors.password ? 'border-red-500/70' : 'border-slate-600 hover:border-slate-500'}`}
                />
                {errors.password && (
                  <p className="mt-1.5 text-xs text-red-400 flex items-center space-x-1">
                    <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                    </svg>
                    <span>{errors.password}</span>
                  </p>
                )}
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center space-x-2 bg-purple-600 hover:bg-purple-700
                  active:bg-purple-800 text-white font-semibold py-3 rounded-xl transition-all mt-2
                  disabled:opacity-60 disabled:cursor-not-allowed shadow-lg shadow-purple-900/40"
              >
                {loading ? (
                  <>
                    <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In</span>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                    </svg>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        <p className="text-center text-slate-600 text-xs mt-6">
          &copy; {new Date().getFullYear()} Kevalon. All rights reserved.
        </p>
      </div>
    </div>
  );
};

export default AdminLogin;
