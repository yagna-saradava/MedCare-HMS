import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  Stethoscope,
  User,
} from 'lucide-react';
import { ApiError, consumeSessionNotice } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  useEffect(() => {
    const notice = consumeSessionNotice();
    if (notice) setNoticeMsg(notice);
  }, []);

  useEffect(() => {
    if (user) {
      navigate(user.role === 'doctor' ? '/doctor' : '/staff', { replace: true });
    }
  }, [user, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);

    if (!username.trim() || !password) {
      setErrorMsg('Please enter both username and password.');
      return;
    }

    setSubmitting(true);
    try {
      const loggedIn = await login(username, password);
      navigate(loggedIn.role === 'doctor' ? '/doctor' : '/staff', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.detail);
      } else {
        setErrorMsg('Unable to reach server. Please verify backend connection.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-100">
      {/* Left Clinical Hero Panel */}
      <div className="relative lg:w-5/12 xl:w-1/2 min-h-[260px] lg:min-h-screen flex flex-col justify-between p-8 sm:p-12 text-white overflow-hidden bg-slate-900">
        <img
          src="/doctor.png"
          alt="Clinical care background"
          className="absolute inset-0 h-full w-full object-cover opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-sky-900/90 via-slate-900/85 to-indigo-950/95" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 backdrop-blur-md border border-white/25">
            <Activity className="h-6 w-6 text-sky-300" />
          </div>
          <div>
            <div className="text-lg font-extrabold tracking-tight">MedCare HMS</div>
            <div className="text-xs text-sky-200 font-medium">
              Satopath Gastro &amp; Liver Hospital
            </div>
          </div>
        </div>

        <div className="relative z-10 my-8 lg:my-0 space-y-5 max-w-lg">
          <div className="inline-flex items-center gap-2 rounded-full bg-sky-500/20 border border-sky-400/30 px-3 py-1 text-xs font-semibold text-sky-200">
            <Stethoscope className="h-3.5 w-3.5" /> Real-Time Clinical &amp; Queue Portal
          </div>
          <h2 className="text-3xl sm:text-4xl xl:text-5xl font-extrabold leading-tight tracking-tight">
            Clinical Excellence &amp; Safer Prescribing.
          </h2>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Unified doctor consultation queue, OpenFDA-backed drug catalog with
            cache-aware suggestions, automated clinical safety checks, and live
            reception billing.
          </p>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400 border-t border-white/10 pt-5">
          <span>© {new Date().getFullYear()} MedCare Health Systems</span>
          <span className="flex items-center gap-1.5 text-emerald-300 font-medium">
            <ShieldCheck className="h-4 w-4" /> Role-Protected Access
          </span>
        </div>
      </div>

      {/* Right Sign-In Form */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 bg-gradient-to-br from-slate-50 via-sky-50/40 to-slate-100">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 sm:p-10 shadow-xl shadow-slate-200/70 border border-slate-200/80">
          <div className="mb-7">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Welcome Back
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Sign in with your doctor or reception staff credentials.
            </p>
          </div>

          {noticeMsg && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-800">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
              <span>{noticeMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="username"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-2"
              >
                Username
              </label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="username"
                  type="text"
                  autoComplete="username"
                  placeholder="Enter username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-3 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-sky-500/10 transition"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-2"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-3 pl-10 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-sky-500/10 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-sky-600 py-3 text-sm font-bold text-white shadow-md shadow-sky-600/20 hover:bg-sky-700 disabled:opacity-60 disabled:cursor-not-allowed transition cursor-pointer"
            >
              {submitting ? 'Signing In…' : 'Sign In to Portal'}
            </button>
          </form>

          <div className="mt-7 pt-5 border-t border-slate-100 flex items-center justify-center gap-2 text-xs font-medium text-slate-500">
            <ShieldCheck className="h-4 w-4 text-sky-600" />
            <span>Authorized Hospital Personnel Only</span>
          </div>
        </div>
      </div>
    </div>
  );
}
