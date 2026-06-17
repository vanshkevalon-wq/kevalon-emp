import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  requestCheckin, getCheckinStatus, sessionStart, sessionHeartbeat,
  sessionEnd, recordBreakEntry, getAttendanceHistory, applyLeave,
  getLeaveStatus, getSalary, getOfficeConfig,
} from '../../services/api';
import StatusBadge from '../../components/StatusBadge';
import Spinner from '../../components/Spinner';
import useGeofence from '../../hooks/useGeofence';

const formatTime = (d) => {
  if (!d) return '—';
  return new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
};
const formatDate = (d) => {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};
const fmtDuration = (secs) => {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const EmployeeDashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { getLocation, locating } = useGeofence();

  const [activeTab, setActiveTab] = useState('attendance');
  const [pageLoading, setPageLoading] = useState(true);

  // Attendance / session state
  const [checkinReq, setCheckinReq] = useState(null);   // today's CheckinRequest doc
  const [attendance, setAttendance] = useState(null);    // today's Attendance doc
  const [sessionSecs, setSessionSecs] = useState(0);     // live counter in seconds
  const [sessionRunning, setSessionRunning] = useState(false);

  // Other data
  const [attendanceHistory, setAttendanceHistory] = useState([]);
  const [attendanceSummary, setAttendanceSummary] = useState({});
  const [leaveData, setLeaveData] = useState(null);
  const [salaryData, setSalaryData] = useState(null);
  const [officeConfig, setOfficeConfig] = useState(null);
  const [leaveForm, setLeaveForm] = useState({ reason: '', leaveDate: '' });
  const [loadingAction, setLoadingAction] = useState('');
  const [sessionAbandoned, setSessionAbandoned] = useState(false); // tab was closed mid-session

  const timerRef = useRef(null);
  const heartbeatRef = useRef(null);
  const pollRef = useRef(null);
  const sessionStartTimeRef = useRef(null);
  const sessionRunningRef = useRef(false); // ref mirror of sessionRunning for use in event handlers

  const today = new Date().toISOString().split('T')[0];

  // ── helpers ──────────────────────────────────────────
  const loadHistory = async () => {
    try {
      const { data } = await getAttendanceHistory();
      setAttendanceHistory(data.history);
      setAttendanceSummary(data.summary);
    } catch { /* silent */ }
  };
  const loadLeave = async () => {
    try { const { data } = await getLeaveStatus(); setLeaveData(data); } catch { /* silent */ }
  };
  const loadSalary = async () => {
    try { const { data } = await getSalary(); setSalaryData(data); } catch { /* silent */ }
  };

  // ── start live timer ──────────────────────────────────
  const startTimer = useCallback((startTime) => {
    if (timerRef.current) clearInterval(timerRef.current);
    sessionStartTimeRef.current = new Date(startTime);
    setSessionRunning(true);
    sessionRunningRef.current = true;
    timerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - sessionStartTimeRef.current.getTime()) / 1000);
      setSessionSecs(elapsed);
    }, 1000);
  }, []);

  // ── heartbeat every 15s ───────────────────────────────
  const startHeartbeat = useCallback(() => {
    if (heartbeatRef.current) clearInterval(heartbeatRef.current);
    // Send immediately on start so lastHeartbeat is set right away
    sessionHeartbeat().catch(() => {});
    heartbeatRef.current = setInterval(async () => {
      try { await sessionHeartbeat(); } catch { /* silent */ }
    }, 15000); // every 15s — server auto-ends after 90s of no heartbeat
  }, []);

  // ── stop timer + heartbeat ────────────────────────────
  const stopSession = useCallback(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (heartbeatRef.current) { clearInterval(heartbeatRef.current); heartbeatRef.current = null; }
    setSessionRunning(false);
    sessionRunningRef.current = false;
  }, []);

  // ── poll admin approval (every 5s) ────────────────────
  const startPolling = useCallback(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    let sessionStarting = false; // guard against double-call
    pollRef.current = setInterval(async () => {
      try {
        const { data } = await getCheckinStatus();
        setCheckinReq(data.checkinRequest);
        setAttendance(data.attendance);

        if (data.attendance?.morningEntryTime && !data.attendance?.nightLeavingTime) {
          // Session already active (approved + started)
          clearInterval(pollRef.current);
          pollRef.current = null;
          if (!sessionStartTimeRef.current) {
            startTimer(data.attendance.morningEntryTime);
            startHeartbeat();
          }
        } else if (data.checkinRequest?.status === 'approved' && !data.attendance?.morningEntryTime && !sessionStarting) {
          // Admin just approved, session not yet started
          sessionStarting = true;
          clearInterval(pollRef.current);
          pollRef.current = null;
          try {
            const { data: sessData } = await sessionStart();
            setAttendance(sessData.attendance);
            startTimer(sessData.attendance.morningEntryTime);
            startHeartbeat();
            toast.success('Admin approved! Your session has started ✓');
          } catch (e) {
            // If session-start fails (race condition), just reload status
            const { data: fresh } = await getCheckinStatus();
            if (fresh.attendance?.morningEntryTime) {
              setAttendance(fresh.attendance);
              startTimer(fresh.attendance.morningEntryTime);
              startHeartbeat();
            }
          }
        } else if (data.checkinRequest?.status === 'rejected') {
          clearInterval(pollRef.current);
          pollRef.current = null;
          toast.error('Your check-in request was rejected by admin.');
        }
      } catch { /* silent */ }
    }, 4000);
  }, [startTimer, startHeartbeat]);

  // ── INSTANT auto-checkout on tab/browser CLOSE only ──
  // Registered ONCE on mount — uses ref to check if session is active.
  // Distinguishes close vs refresh via sessionStorage flag.
  useEffect(() => {
    let isRefreshing = false;

    // Keyboard refresh detection (F5, Ctrl+R, Cmd+R)
    const handleKeyDown = (e) => {
      if (
        e.key === 'F5' ||
        (e.ctrlKey && (e.key === 'r' || e.key === 'R')) ||
        (e.metaKey && (e.key === 'r' || e.key === 'R'))
      ) {
        isRefreshing = true;
        sessionStorage.setItem('pageReloading', '1');
      }
    };

    const handleBeforeUnload = () => {
      // Skip if no active session
      if (!sessionRunningRef.current) return;

      // Skip if keyboard refresh was detected
      if (isRefreshing) return;

      // Skip if marked as reload in sessionStorage
      if (sessionStorage.getItem('pageReloading')) return;

      // This is a genuine tab/browser close — send instant checkout beacon
      const token = localStorage.getItem('token');
      if (!token) return;

      navigator.sendBeacon(
        '/api/employee/attendance/session-end-beacon',
        new Blob([JSON.stringify({ token })], { type: 'application/json' })
      );
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []); // ← empty deps — registered once, reads from ref

  // ── initial load ──────────────────────────────────────
  useEffect(() => {
    // Clear the reloading flag after a short delay
    // This gives beforeunload time to read it on the PREVIOUS unload cycle
    // and clears it cleanly for the current session
    const t = setTimeout(() => sessionStorage.removeItem('pageReloading'), 500);

    const init = async () => {
      setPageLoading(true);
      try {
        const [statusRes, cfgRes] = await Promise.all([
          getCheckinStatus(),
          getOfficeConfig().catch(() => ({ data: null })),
        ]);
        const { checkinRequest: cr, attendance: att } = statusRes.data;
        setCheckinReq(cr);
        setAttendance(att);
        setOfficeConfig(cfgRes.data);

        if (att?.morningEntryTime && !att?.nightLeavingTime) {
          // Check if the session heartbeat is stale (tab was closed before)
          // If lastHeartbeat is older than 3 min, DON'T resume — server will auto-end it
          const lastHB = att.lastHeartbeat ? new Date(att.lastHeartbeat) : null;
          const threeMinAgo = new Date(Date.now() - 3 * 60 * 1000);
          const isStale = !lastHB || lastHB < threeMinAgo;

          if (isStale) {
            // Session was abandoned — server will auto-end within 3 min
            setSessionAbandoned(true);
            // Poll until server ends it
            const pollStale = setInterval(async () => {
              try {
                const { data: fresh } = await getCheckinStatus();
                if (fresh.attendance?.nightLeavingTime) {
                  clearInterval(pollStale);
                  setAttendance(fresh.attendance);
                  setSessionAbandoned(false);
                  await Promise.all([loadHistory(), loadSalary()]);
                }
              } catch { /* silent */ }
            }, 10000);
            pollRef.current = pollStale;
          } else {
            // Recent heartbeat — this is a genuine refresh, resume timer
            startTimer(att.morningEntryTime);
            startHeartbeat();
          }
        } else if (att?.nightLeavingTime) {
          // Session already ended today — just show the result
          // nothing to do
        } else if (cr?.status === 'approved' && !att?.morningEntryTime) {
          // Approved but session not started yet (e.g. page refreshed after approval)
          try {
            const { data: sessData } = await sessionStart();
            setAttendance(sessData.attendance);
            startTimer(sessData.attendance.morningEntryTime);
            startHeartbeat();
          } catch {
            // session-start may fail if already started — re-fetch
            const { data: fresh } = await getCheckinStatus();
            if (fresh.attendance?.morningEntryTime) {
              setAttendance(fresh.attendance);
              startTimer(fresh.attendance.morningEntryTime);
              startHeartbeat();
            }
          }
        } else if (cr?.status === 'pending') {
          // Still waiting for admin approval — start polling
          startPolling();
        }
      } catch { /* silent */ }

      await Promise.all([loadHistory(), loadLeave(), loadSalary()]);
      setPageLoading(false);
    };
    init();
    return () => {
      clearTimeout(t);
      stopSession();
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // ── CHECK IN button ───────────────────────────────────
  const handleCheckinRequest = async () => {
    setLoadingAction('checkin');
    let loc;
    try { loc = await getLocation(); }
    catch (e) { toast.error(e); setLoadingAction(''); return; }

    try {
      const { data } = await requestCheckin(loc);
      setCheckinReq(data.request);
      toast.success('Check-in request sent! Waiting for admin approval…');
      startPolling();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to send request';
      const dist = err.response?.data?.distance;
      const rad = err.response?.data?.radius;
      if (err.response?.status === 403) {
        toast.error(`📍 Outside office: ${dist}m away (limit: ${rad}m)`, { duration: 6000 });
      } else {
        toast.error(msg);
      }
    } finally { setLoadingAction(''); }
  };

  // ── CHECK OUT button ──────────────────────────────────
  const handleCheckout = async () => {
    setLoadingAction('checkout');
    try {
      const { data } = await sessionEnd();
      stopSession();
      setAttendance(data.attendance);
      await Promise.all([loadHistory(), loadLeave(), loadSalary()]);
      const hrs = data.attendance.totalWorkingHours;
      const status = data.attendance.status;
      const statusLabel = status === 'present' ? 'Full Day ✓'
        : status === 'half-day' ? 'Half Day'
        : 'Absent (< 4h)';
      toast.success(`Checked out! ${hrs}h worked — ${statusLabel}`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Checkout failed');
    } finally { setLoadingAction(''); }
  };

  // ── BREAK ─────────────────────────────────────────────
  const handleBreak = async (action) => {
    setLoadingAction(`break-${action}`);
    try {
      await recordBreakEntry(action);
      toast.success(`Break ${action} recorded`);
      const { data } = await getCheckinStatus();
      setAttendance(data.attendance);
    } catch (err) { toast.error(err.response?.data?.message || 'Failed'); }
    finally { setLoadingAction(''); }
  };

  // ── LEAVE ─────────────────────────────────────────────
  const handleApplyLeave = async (e) => {
    e.preventDefault();
    setLoadingAction('leave');
    try {
      await applyLeave(leaveForm);
      toast.success('Leave application submitted!');
      setLeaveForm({ reason: '', leaveDate: '' });
      await loadLeave();
    } catch (err) { toast.error(err.response?.data?.message || 'Failed'); }
    finally { setLoadingAction(''); }
  };

  const handleLogout = () => {
    logout();
    navigate('/');
    toast.success('Logged out');
  };

  if (pageLoading) return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <Spinner size="lg" />
    </div>
  );

  // Derived state
  const sessionDone = !!attendance?.nightLeavingTime;
  const sessionActive = !!attendance?.morningEntryTime && !sessionDone && !sessionAbandoned;
  const waitingApproval = checkinReq?.status === 'pending';
  const rejectedToday = checkinReq?.status === 'rejected';
  const canCheckin = !checkinReq || rejectedToday;
  const hoursWorked = sessionDone ? attendance.totalWorkingHours : (sessionSecs / 3600);
  const progressPct = Math.min(100, (hoursWorked / 8) * 100);

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Navbar */}
      <nav className="bg-white shadow-sm border-b border-gray-100 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <span className="text-xl font-bold text-gray-800">AttendTrack</span>
          </div>
          <div className="flex items-center space-x-4">
            <div className="text-right hidden sm:block">
              <p className="text-sm font-semibold text-gray-800">{user?.name}</p>
              <p className="text-xs text-gray-500">{user?.employeeId} · {user?.department}</p>
            </div>
            <button onClick={handleLogout}
              className="flex items-center space-x-1 text-gray-500 hover:text-red-500 transition text-sm">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              <span>Logout</span>
            </button>
          </div>
        </div>
      </nav>

      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Tabs */}
        <div className="flex space-x-1 bg-gray-100 rounded-xl p-1 mb-8 w-fit">
          {['attendance', 'leave', 'history', 'salary'].map((tab) => (
            <button key={tab} onClick={() => {
              setActiveTab(tab);
              // Reload fresh data when switching tabs
              if (tab === 'salary') loadSalary();
              if (tab === 'history') loadHistory();
              if (tab === 'leave') loadLeave();
            }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition capitalize ${
                activeTab === tab ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}>
              {tab === 'attendance' ? 'Today' : tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        {/* ── TODAY TAB ── */}
        {activeTab === 'attendance' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

            {/* Session Card */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-bold text-gray-800">Today's Session</h2>
                <span className="text-sm text-gray-400">{formatDate(today)}</span>
              </div>

              {/* Live timer */}
              <div className="flex flex-col items-center py-6">
                <div className={`text-5xl font-mono font-bold tracking-widest mb-2 ${
                  sessionActive ? 'text-indigo-600'
                  : sessionAbandoned ? 'text-orange-400'
                  : sessionDone && attendance.status === 'present' ? 'text-green-600'
                  : sessionDone && attendance.status === 'half-day' ? 'text-orange-500'
                  : sessionDone ? 'text-gray-400'
                  : 'text-gray-300'
                }`}>
                  {sessionDone
                    ? fmtDuration(Math.round((attendance.totalWorkingHours || 0) * 3600))
                    : sessionAbandoned
                    ? fmtDuration(Math.floor((Date.now() - new Date(attendance.morningEntryTime)) / 1000))
                    : fmtDuration(sessionSecs)}
                </div>
                <p className="text-xs text-gray-400 mb-4">
                  {sessionActive ? 'Session running…'
                    : sessionAbandoned ? 'Finalizing session…'
                    : sessionDone ? `Session ended · ${attendance.totalWorkingHours}h worked`
                    : waitingApproval ? 'Waiting for admin approval…'
                    : 'Not started'}
                </p>

                {/* Progress bar toward 8hr */}
                <div className="w-full bg-gray-100 rounded-full h-3 mb-2">
                  <div
                    className={`h-3 rounded-full transition-all duration-1000 ${
                      progressPct >= 100 ? 'bg-green-500'
                      : sessionDone ? 'bg-gray-400'
                      : 'bg-indigo-500'
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <p className="text-xs text-gray-400">
                  {sessionDone
                    ? attendance.status === 'present'
                      ? '8h target reached ✓'
                      : attendance.status === 'half-day'
                      ? `Half Day (${attendance.totalWorkingHours}h of 8h)`
                      : `Absent — no time recorded`
                    : progressPct >= 100
                    ? '8h target reached ✓'
                    : `${(8 - hoursWorked).toFixed(2)}h left for full day`
                  }
                </p>
              </div>

              {/* Status / Actions */}
              <div className="space-y-3 mt-2">
                {/* SESSION ABANDONED (tab was closed) */}
                {sessionAbandoned && !sessionDone && (
                  <div className="flex items-start gap-3 bg-orange-50 border border-orange-200 rounded-xl px-4 py-3">
                    <svg className="w-5 h-5 text-orange-500 animate-pulse flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <div>
                      <p className="text-orange-800 font-semibold text-sm">Session closing…</p>
                      <p className="text-orange-600 text-xs mt-0.5">
                        Your previous session was not properly closed. The server is finalizing it automatically. This page will update in a moment.
                      </p>
                    </div>
                  </div>
                )}
                {/* WAITING FOR APPROVAL */}
                {waitingApproval && (
                  <div className="flex items-center gap-3 bg-yellow-50 border border-yellow-200 rounded-xl px-4 py-3">
                    <svg className="w-5 h-5 text-yellow-500 animate-pulse flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <div>
                      <p className="text-yellow-800 font-semibold text-sm">Waiting for admin approval</p>
                      <p className="text-yellow-600 text-xs mt-0.5">Your check-in request has been sent. This page will update automatically.</p>
                    </div>
                  </div>
                )}

                {/* REJECTED */}
                {rejectedToday && (
                  <div className="flex items-center gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
                    <svg className="w-5 h-5 text-red-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <div>
                      <p className="text-red-700 font-semibold text-sm">Check-in rejected</p>
                      <p className="text-red-500 text-xs mt-0.5">Your request was rejected by admin. Contact your manager.</p>
                    </div>
                  </div>
                )}

                {/* SESSION ENDED */}
                {sessionDone && (
                  <div className={`flex items-center gap-3 rounded-xl px-4 py-3 ${
                    attendance.status === 'present'
                      ? 'bg-green-50 border border-green-200'
                      : attendance.status === 'half-day'
                      ? 'bg-orange-50 border border-orange-200'
                      : 'bg-red-50 border border-red-200'
                  }`}>
                    <svg className={`w-5 h-5 flex-shrink-0 ${
                      attendance.status === 'present' ? 'text-green-500'
                      : attendance.status === 'half-day' ? 'text-orange-500'
                      : 'text-red-400'
                    }`} fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                    <div>
                      <p className={`font-semibold text-sm ${
                        attendance.status === 'present' ? 'text-green-700'
                        : attendance.status === 'half-day' ? 'text-orange-700'
                        : 'text-red-700'
                      }`}>
                        {attendance.status === 'present' ? 'Full Day Completed ✓'
                          : attendance.status === 'half-day' ? 'Half Day recorded'
                          : `Session ended (${attendance.totalWorkingHours}h — counted as Absent)`}
                      </p>
                      <p className={`text-xs mt-0.5 ${
                        attendance.status === 'present' ? 'text-green-600'
                        : attendance.status === 'half-day' ? 'text-orange-600'
                        : 'text-red-500'
                      }`}>
                        {attendance.totalWorkingHours}h worked · {formatTime(attendance.morningEntryTime)} – {formatTime(attendance.nightLeavingTime)}
                        {attendance.status === 'absent' && ' · No time recorded'}
                      </p>
                    </div>
                  </div>
                )}

                {/* CHECK IN button */}
                {canCheckin && !sessionDone && (
                  <button onClick={handleCheckinRequest}
                    disabled={loadingAction === 'checkin' || locating}
                    className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-3 rounded-xl transition disabled:opacity-60">
                    {loadingAction === 'checkin' || locating
                      ? <><svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/></svg><span>Getting location…</span></>
                      : <><svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1"/></svg><span>Request Check In</span></>
                    }
                  </button>
                )}

                {/* BREAK buttons (only while session active) */}
                {sessionActive && (
                  <div className="grid grid-cols-2 gap-3">
                    <button onClick={() => handleBreak('start')}
                      disabled={!!attendance?.breakStartTime || loadingAction === 'break-start'}
                      className="flex items-center justify-center gap-2 bg-yellow-500 hover:bg-yellow-600 text-white text-sm font-medium py-2.5 rounded-xl transition disabled:opacity-40">
                      {loadingAction === 'break-start' ? '…' : attendance?.breakStartTime ? 'Break Started ✓' : '☕ Start Break'}
                    </button>
                    <button onClick={() => handleBreak('end')}
                      disabled={!attendance?.breakStartTime || !!attendance?.breakEndTime || loadingAction === 'break-end'}
                      className="flex items-center justify-center gap-2 bg-orange-500 hover:bg-orange-600 text-white text-sm font-medium py-2.5 rounded-xl transition disabled:opacity-40">
                      {loadingAction === 'break-end' ? '…' : attendance?.breakEndTime ? 'Break Ended ✓' : '▶ End Break'}
                    </button>
                  </div>
                )}

                {/* CHECK OUT (manual) */}
                {sessionActive && (
                  <button onClick={handleCheckout}
                    disabled={loadingAction === 'checkout'}
                    className="w-full flex items-center justify-center gap-2 bg-red-500 hover:bg-red-600 text-white font-semibold py-3 rounded-xl transition disabled:opacity-60">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                    </svg>
                    {loadingAction === 'checkout' ? 'Checking out…' : 'Check Out'}
                  </button>
                )}
              </div>

              {officeConfig && (
                <p className="text-xs text-gray-400 text-center mt-4">
                  📍 Must be within {officeConfig.radius}m of office to check in
                </p>
              )}
            </div>

            {/* Stats */}
            <div className="space-y-4">
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                <h3 className="font-bold text-gray-800 mb-4">This Month</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-green-50 rounded-xl p-4 text-center">
                    <p className="text-2xl font-bold text-green-600">{attendanceSummary.presentDays || 0}</p>
                    <p className="text-xs text-gray-500 mt-1">Present</p>
                  </div>
                  <div className="bg-red-50 rounded-xl p-4 text-center">
                    <p className="text-2xl font-bold text-red-500">{attendanceSummary.absentDays || 0}</p>
                    <p className="text-xs text-gray-500 mt-1">Absent</p>
                  </div>
                  <div className="bg-orange-50 rounded-xl p-4 text-center">
                    <p className="text-2xl font-bold text-orange-500">{attendanceSummary.halfDays || 0}</p>
                    <p className="text-xs text-gray-500 mt-1">Half Days</p>
                  </div>
                  <div className="bg-indigo-50 rounded-xl p-4 text-center">
                    <p className="text-2xl font-bold text-indigo-600">{attendanceSummary.totalWorkingHours || 0}h</p>
                    <p className="text-xs text-gray-500 mt-1">Total Hours</p>
                  </div>
                </div>
              </div>

              {leaveData && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                  <h3 className="font-bold text-gray-800 mb-3">Leave Balance</h3>
                  {leaveData.allLeavesCompleted ? (
                    <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 font-medium">
                      All your paid leaves are completed.
                    </div>
                  ) : (
                    <div className="bg-green-50 border border-green-200 rounded-xl p-3">
                      <p className="text-sm text-green-700 font-medium">{leaveData.remainingLeaves} leave{leaveData.remainingLeaves !== 1 ? 's' : ''} remaining</p>
                      <div className="mt-2 bg-gray-200 rounded-full h-2">
                        <div className="bg-green-500 h-2 rounded-full transition-all"
                          style={{ width: `${Math.max(0, (leaveData.remainingLeaves / leaveData.leaveLimit) * 100)}%` }} />
                      </div>
                      <p className="text-xs text-gray-500 mt-1">{leaveData.leavesTaken} of {leaveData.leaveLimit} used</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── LEAVE TAB ── */}
        {activeTab === 'leave' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
              <h2 className="text-lg font-bold text-gray-800 mb-6">Apply for Leave</h2>
              {leaveData?.allLeavesCompleted && (
                <div className="mb-4 bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">
                  All paid leaves exhausted. Additional leaves will be salary-deducted.
                </div>
              )}
              <form onSubmit={handleApplyLeave} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Leave Date</label>
                  <input type="date" value={leaveForm.leaveDate} min={today}
                    onChange={(e) => setLeaveForm({ ...leaveForm, leaveDate: e.target.value })} required
                    className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 transition" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Reason</label>
                  <textarea value={leaveForm.reason}
                    onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                    rows={4} placeholder="Describe your reason…" required
                    className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 transition resize-none" />
                </div>
                <button type="submit" disabled={loadingAction === 'leave'}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-3 rounded-xl transition disabled:opacity-60">
                  {loadingAction === 'leave' ? 'Submitting…' : 'Submit Application'}
                </button>
              </form>
            </div>

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
              <h2 className="text-lg font-bold text-gray-800 mb-6">Leave History</h2>
              {!leaveData?.leaves?.length ? (
                <p className="text-center py-12 text-gray-400">No leave applications yet</p>
              ) : (
                <div className="space-y-3 max-h-96 overflow-y-auto">
                  {leaveData.leaves.map((lv) => (
                    <div key={lv._id} className="border border-gray-100 rounded-xl p-4">
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="text-sm font-medium text-gray-800">{formatDate(lv.leaveDate)}</p>
                          <p className="text-xs text-gray-500 mt-1">{lv.reason}</p>
                          {lv.status === 'approved' && !lv.isPaid && (
                            <p className="text-xs text-red-600 mt-1 font-medium">⚠ Salary deduction applied</p>
                          )}
                        </div>
                        <StatusBadge status={lv.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── HISTORY TAB ── */}
        {activeTab === 'history' && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="p-6 border-b border-gray-100">
              <h2 className="text-lg font-bold text-gray-800">Attendance History</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4">
                {[['Present', attendanceSummary.presentDays || 0, 'text-green-600', 'bg-green-50'],
                  ['Absent', attendanceSummary.absentDays || 0, 'text-red-500', 'bg-red-50'],
                  ['Half Day', attendanceSummary.halfDays || 0, 'text-orange-500', 'bg-orange-50'],
                  ['Total Hours', `${attendanceSummary.totalWorkingHours || 0}h`, 'text-indigo-600', 'bg-indigo-50'],
                ].map(([label, val, textCls, bgCls]) => (
                  <div key={label} className={`${bgCls} rounded-xl p-3 text-center`}>
                    <p className={`text-xl font-bold ${textCls}`}>{val}</p>
                    <p className="text-xs text-gray-500">{label}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    {['Date', 'Check In', 'Break', 'Check Out', 'Hours', 'Status'].map((h) => (
                      <th key={h} className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {attendanceHistory.length === 0 ? (
                    <tr><td colSpan={6} className="px-6 py-12 text-center text-gray-400">No records</td></tr>
                  ) : attendanceHistory.map((rec) => (
                    <tr key={rec._id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 font-medium text-gray-800">{formatDate(rec.date)}</td>
                      <td className="px-6 py-4 text-gray-600">{formatTime(rec.morningEntryTime)}</td>
                      <td className="px-6 py-4 text-gray-600">{formatTime(rec.breakStartTime)} – {formatTime(rec.breakEndTime)}</td>
                      <td className="px-6 py-4 text-gray-600">{formatTime(rec.nightLeavingTime)}</td>
                      <td className="px-6 py-4 font-medium text-indigo-600">{rec.totalWorkingHours || 0}h</td>
                      <td className="px-6 py-4"><StatusBadge status={rec.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── SALARY TAB ── */}
        {activeTab === 'salary' && salaryData && (
          <div className="max-w-2xl">
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
              <h2 className="text-lg font-bold text-gray-800 mb-6">Salary Summary</h2>
              <div className="space-y-4">
                {[
                  ['Base Monthly Salary', `₹${salaryData.baseSalary.toLocaleString('en-IN')}`, 'text-gray-800'],
                  ['Per Day Rate (÷30)', `₹${salaryData.perDaySalary.toLocaleString('en-IN')}`, 'text-gray-700'],
                  ['Unpaid Leaves', `${salaryData.unpaidLeaves} day${salaryData.unpaidLeaves !== 1 ? 's' : ''}`, 'text-orange-600'],
                ].map(([label, val, cls]) => (
                  <div key={label} className="flex justify-between py-3 border-b border-gray-100">
                    <p className="text-gray-700">{label}</p>
                    <p className={`font-medium ${cls}`}>{val}</p>
                  </div>
                ))}
                {salaryData.totalDeduction > 0 && (
                  <div className="flex justify-between py-3 border-b border-gray-100">
                    <p className="text-red-600 font-medium">Deduction</p>
                    <p className="text-red-600 font-bold">– ₹{salaryData.totalDeduction.toLocaleString('en-IN')}</p>
                  </div>
                )}
                <div className="flex items-center justify-between py-4 bg-indigo-50 rounded-xl px-4">
                  <div>
                    <p className="font-bold text-gray-800 text-lg">Net Salary</p>
                    <p className="text-xs text-gray-500">After deductions</p>
                  </div>
                  <p className="text-2xl font-bold text-indigo-600">₹{salaryData.netSalary.toLocaleString('en-IN')}</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default EmployeeDashboard;
