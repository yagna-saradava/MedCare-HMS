import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Search, X } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { ConsultationLog } from '../../types/hms';

interface LogsModalProps {
  open: boolean;
  onClose: () => void;
}

export function LogsModal({ open, onClose }: LogsModalProps) {
  const [logs, setLogs] = useState<ConsultationLog[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);

  const fetchLogs = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ logs: ConsultationLog[] }>(
        `/api/staff/logs?limit=100&q=${encodeURIComponent(q)}`
      );
      setLogs(res.logs || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => fetchLogs(query), 200);
    return () => window.clearTimeout(t);
  }, [open, query, fetchLogs]);

  if (!open) return null;

  return (
    <div className="no-print fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                Completed Consultation Logs &amp; Audit Trail
              </h2>
              <p className="text-xs text-slate-500">
                Immutable historical record written on consultation completion
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-6 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search patient name or diagnosis…"
              className="w-full rounded-xl border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <span className="text-xs font-semibold text-slate-500">
            {logs.length} record{logs.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          <div className="rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-3.5 py-2.5">Date &amp; Time</th>
                  <th className="px-3.5 py-2.5">Patient</th>
                  <th className="px-3.5 py-2.5">Diagnosis</th>
                  <th className="px-3.5 py-2.5">Medicines Prescribed</th>
                  <th className="px-3.5 py-2.5">Fee</th>
                  <th className="px-3.5 py-2.5">Notes / Advice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      Loading consultation logs…
                    </td>
                  </tr>
                ) : logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      No completed consultation logs found.
                    </td>
                  </tr>
                ) : (
                  logs.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50 align-top">
                      <td className="px-3.5 py-2.5 text-slate-500 whitespace-nowrap">
                        {new Date(entry.log_date).toLocaleString('en-IN', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="px-3.5 py-2.5 font-bold text-slate-900">
                        {entry.patient_name}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-700">
                        {entry.diagnosis || '--'}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-700">
                        {entry.prescribed_medicines &&
                        entry.prescribed_medicines.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {entry.prescribed_medicines.map((m, i) => (
                              <span
                                key={i}
                                className="rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-[11px] font-semibold text-sky-900"
                              >
                                {m.drug_name}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="italic text-slate-400">None</span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <span className="font-extrabold text-emerald-700">
                          ₹{entry.fees.toFixed(0)}
                        </span>{' '}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                          {entry.payment_mode}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-600">
                        {entry.tests_or_procedures || '--'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
