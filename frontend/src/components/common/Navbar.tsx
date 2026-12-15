import { Activity, LogOut, ShieldCheck, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface NavbarProps {
  wsConnected?: boolean;
  subtitle?: string;
}

export function Navbar({ wsConnected, subtitle }: NavbarProps) {
  const { user, logout } = useAuth();

  return (
    <header className="no-print sticky top-0 z-40 border-b border-slate-200/80 bg-white/85 backdrop-blur-md shadow-xs">
      <div className="mx-auto flex max-w-[1600px] items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-600 to-indigo-700 text-white shadow-sm">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900">
                Satopath Gastro &amp; Liver Hospital
              </h1>
              <span className="hidden md:inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-sky-700 border border-sky-200">
                <ShieldCheck className="h-3 w-3" /> MedCare HMS
              </span>
            </div>
            {subtitle && (
              <p className="text-xs font-medium text-slate-500">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          {wsConnected !== undefined && (
            <div
              className={`hidden sm:flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border ${
                wsConnected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}
            >
              {wsConnected ? (
                <>
                  <Wifi className="h-3.5 w-3.5" />
                  <span>Live Sync</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5 animate-pulse" />
                  <span>Reconnecting…</span>
                </>
              )}
            </div>
          )}

          {user && (
            <div className="hidden md:flex flex-col items-end text-right pr-1">
              <span className="text-xs font-bold text-slate-800">
                {user.qualifications || user.username}
              </span>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {user.role} Portal
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => logout()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs sm:text-sm font-semibold text-rose-700 hover:bg-rose-600 hover:text-white transition cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
}
