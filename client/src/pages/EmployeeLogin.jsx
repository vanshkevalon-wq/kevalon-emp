import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { employeeLogin, employeeRegister } from '../services/api';
import toast from 'react-hot-toast';

/* ── small reusable input ── */
const Field = ({ label, name, type = 'text', value, onChange, error, placeholder, autoComplete }) => (
  <div>
    <label className="block text-sm font-medium text-slate-700 mb-1.5">{label}</label>
    <input
      type={type}
      name={name}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      autoComplete={autoComplete}
      className={`w-full px-4 py-3 rounded-xl border text-slate-800 placeholder-slate-400 text-sm
        focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition
        ${error ? 'border-red-400 bg-red-50' : 'border-slate-200 bg-slate-50 hover:border-slate-300'}`}
    />
    {error && (
      <p className="mt-1.5 text-xs text-red-500 flex items-center gap-1">
        <svg className="w-3.5 h-3.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
          <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
        </svg>
        {error}
      </p>
    )}
  </div>
);

const emptyLogin = { employeeId: '', password: '' };
const emptyRegister = {
  employeeId: '', name: '', email: '',
  password: '', confirmPassword: '',
  department: '', designation: '',
};

const EmployeeLogin = () => {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [loginForm, setLoginForm] = useState(emptyLogin);
  const [regForm, setRegForm] = useState(emptyRegister);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const { login, user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (user) navigate(user.role === 'admin' ? '/admin/dashboard' : '/dashboard');
  }, [user, navigate]);

  const switchMode = (m) => {
    setMode(m);
    setErrors({});
  };

  /* ── LOGIN ── */
  const handleLoginChange = (e) => {
    const { name, value } = e.target;
    setLoginForm((p) => ({ ...p, [name]: value }));
    if (errors[name]) setErrors((p) => ({ ...p, [name]: '' }));
  };

  const validateLogin = () => {
    const e = {};
    if (!loginForm.employeeId.trim()) e.employeeId = 'Employee ID is required';
    if (!loginForm.password) e.password = 'Password is required';
    return e;
  };

  const handleLogin = async (ev) => {
    ev.preventDefault();
    const e = validateLogin();
    if (Object.keys(e).length) { setErrors(e); return; }
    setLoading(true); setErrors({});
    try {
      const { data } = await employeeLogin(loginForm);
      login(data.user, data.token);
      toast.success(`Welcome back, ${data.user.name}!`);
      navigate('/dashboard');
    } catch (err) {
      if (err.response?.status === 401) {
        setErrors({ credentials: 'Incorrect Employee ID or password. Please try again.' });
      } else {
        toast.error(err.response?.data?.message || 'Login failed');
      }
    } finally { setLoading(false); }
  };

  /* ── REGISTER ── */
  const handleRegChange = (e) => {
    const { name, value } = e.target;
    setRegForm((p) => ({ ...p, [name]: value }));
    if (errors[name]) setErrors((p) => ({ ...p, [name]: '' }));
  };

  const validateRegister = () => {
    const e = {};
    if (!regForm.employeeId.trim()) e.employeeId = 'Employee ID is required';
    else if (!/^[A-Za-z0-9_-]{3,20}$/.test(regForm.employeeId))
      e.employeeId = 'Use 3–20 letters, numbers, _ or - only';
    if (!regForm.name.trim()) e.name = 'Full name is required';
    if (!regForm.email.trim()) e.email = 'Email is required';
    else if (!/^\S+@\S+\.\S+$/.test(regForm.email)) e.email = 'Enter a valid email address';
    if (!regForm.password) e.password = 'Password is required';
    else if (regForm.password.length < 6) e.password = 'Password must be at least 6 characters';
    if (!regForm.confirmPassword) e.confirmPassword = 'Please confirm your password';
    else if (regForm.password !== regForm.confirmPassword) e.confirmPassword = 'Passwords do not match';
    if (!regForm.department.trim()) e.department = 'Department is required';
    if (!regForm.designation.trim()) e.designation = 'Designation is required';
    return e;
  };

  const handleRegister = async (ev) => {
    ev.preventDefault();
    const e = validateRegister();
    if (Object.keys(e).length) { setErrors(e); return; }
    setLoading(true); setErrors({});
    try {
      const { data } = await employeeRegister({
        employeeId: regForm.employeeId.toUpperCase(),
        name: regForm.name,
        email: regForm.email,
        password: regForm.password,
        department: regForm.department,
        designation: regForm.designation,
      });
      login(data.user, data.token);
      toast.success('Account created! Welcome aboard 🎉');
      navigate('/dashboard');
    } catch (err) {
      const msg = err.response?.data?.message || 'Registration failed';
      // Field-level error for duplicate ID / email
      if (msg.toLowerCase().includes('id')) setErrors({ employeeId: msg });
      else if (msg.toLowerCase().includes('email')) setErrors({ email: msg });
      else toast.error(msg);
    } finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4 py-8">
      {/* Background blobs */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-blue-100 rounded-full opacity-50" />
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-indigo-100 rounded-full opacity-50" />
      </div>

      <div className="relative w-full max-w-md">
        <div className="bg-white rounded-3xl shadow-xl shadow-slate-200 overflow-hidden">
          {/* Top bar */}
          <div className="h-1.5 bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-500" />

          <div className="px-8 pt-8 pb-10">
            {/* Brand */}
            <div className="flex items-center space-x-3 mb-7">
              <div className="w-11 h-11 bg-indigo-600 rounded-2xl flex items-center justify-center flex-shrink-0">
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <div>
                <h1 className="text-xl font-bold text-slate-800 leading-none">AttendTrack</h1>
                <p className="text-slate-400 text-xs mt-0.5">Employee Portal</p>
              </div>
            </div>

            {/* Mode toggle tabs */}
            <div className="flex bg-slate-100 rounded-xl p-1 mb-7">
              <button onClick={() => switchMode('login')}
                className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                  mode === 'login' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}>
                Sign In
              </button>
              <button onClick={() => switchMode('register')}
                className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                  mode === 'register' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}>
                Create Account
              </button>
            </div>

            {/* ── LOGIN FORM ── */}
            {mode === 'login' && (
              <>
                <div className="mb-6">
                  <h2 className="text-lg font-semibold text-slate-800">Welcome back</h2>
                  <p className="text-slate-400 text-sm mt-0.5">Sign in with your employee credentials</p>
                </div>

                {errors.credentials && (
                  <div className="mb-5 flex items-start gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                    <svg className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <p className="text-red-600 text-sm">{errors.credentials}</p>
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-5" noValidate>
                  <Field label="Employee ID" name="employeeId" value={loginForm.employeeId}
                    onChange={handleLoginChange} error={errors.employeeId}
                    placeholder="e.g. EMP001" autoComplete="username" />
                  <Field label="Password" name="password" type="password" value={loginForm.password}
                    onChange={handleLoginChange} error={errors.password}
                    placeholder="Enter your password" autoComplete="current-password" />
                  <button type="submit" disabled={loading}
                    className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700
                      text-white font-semibold py-3 rounded-xl transition disabled:opacity-60
                      disabled:cursor-not-allowed shadow-md shadow-indigo-200">
                    {loading
                      ? <><svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/></svg><span>Signing in...</span></>
                      : <><span>Sign In</span><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6"/></svg></>
                    }
                  </button>
                </form>

                <p className="text-center text-sm text-slate-500 mt-5">
                  Don&apos;t have an account?{' '}
                  <button onClick={() => switchMode('register')}
                    className="text-indigo-600 font-semibold hover:underline">
                    Create one
                  </button>
                </p>
              </>
            )}

            {/* ── REGISTER FORM ── */}
            {mode === 'register' && (
              <>
                <div className="mb-6">
                  <h2 className="text-lg font-semibold text-slate-800">Create your account</h2>
                  <p className="text-slate-400 text-sm mt-0.5">Fill in your details to get started</p>
                </div>

                <form onSubmit={handleRegister} className="space-y-4" noValidate>
                  {/* Employee ID */}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Employee ID
                      <span className="ml-1.5 text-xs text-slate-400 font-normal">(you choose this)</span>
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        name="employeeId"
                        value={regForm.employeeId}
                        onChange={handleRegChange}
                        placeholder="e.g. EMP004 or JOHN01"
                        className={`w-full px-4 py-3 rounded-xl border text-slate-800 placeholder-slate-400 text-sm
                          focus:outline-none focus:ring-2 focus:ring-indigo-500 transition uppercase
                          ${errors.employeeId ? 'border-red-400 bg-red-50' : 'border-slate-200 bg-slate-50 hover:border-slate-300'}`}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md">
                        ID
                      </span>
                    </div>
                    {errors.employeeId
                      ? <p className="mt-1.5 text-xs text-red-500 flex items-center gap-1"><svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd"/></svg>{errors.employeeId}</p>
                      : <p className="mt-1 text-xs text-slate-400">Letters, numbers, _ or - · 3–20 chars · auto uppercased</p>
                    }
                  </div>

                  <Field label="Full Name" name="name" value={regForm.name}
                    onChange={handleRegChange} error={errors.name}
                    placeholder="Your full name" autoComplete="name" />

                  <Field label="Email Address" name="email" type="email" value={regForm.email}
                    onChange={handleRegChange} error={errors.email}
                    placeholder="you@example.com" autoComplete="email" />

                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Department" name="department" value={regForm.department}
                      onChange={handleRegChange} error={errors.department}
                      placeholder="e.g. Engineering" />
                    <Field label="Designation" name="designation" value={regForm.designation}
                      onChange={handleRegChange} error={errors.designation}
                      placeholder="e.g. Developer" />
                  </div>

                  <Field label="Password" name="password" type="password" value={regForm.password}
                    onChange={handleRegChange} error={errors.password}
                    placeholder="Min. 6 characters" autoComplete="new-password" />

                  <Field label="Confirm Password" name="confirmPassword" type="password"
                    value={regForm.confirmPassword} onChange={handleRegChange}
                    error={errors.confirmPassword} placeholder="Re-enter password"
                    autoComplete="new-password" />

                  <button type="submit" disabled={loading}
                    className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700
                      text-white font-semibold py-3 rounded-xl transition disabled:opacity-60
                      disabled:cursor-not-allowed shadow-md shadow-indigo-200 mt-1">
                    {loading
                      ? <><svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/></svg><span>Creating account...</span></>
                      : <><span>Create Account</span><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z"/></svg></>
                    }
                  </button>
                </form>

                <p className="text-center text-sm text-slate-500 mt-5">
                  Already have an account?{' '}
                  <button onClick={() => switchMode('login')}
                    className="text-indigo-600 font-semibold hover:underline">
                    Sign in
                  </button>
                </p>
              </>
            )}

          </div>
        </div>

        <p className="text-center text-slate-400 text-xs mt-5">
          &copy; {new Date().getFullYear()} Kevalon. All rights reserved.
        </p>
      </div>
    </div>
  );
};

export default EmployeeLogin;
