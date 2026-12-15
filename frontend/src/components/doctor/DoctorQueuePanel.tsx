import { useMemo, useState } from 'react';
import { Clock, Search, Stethoscope, Users } from 'lucide-react';
import type { AppointmentStatus, PatientQueueItem } from '../../types/hms';
import { CaseBadge, StatusBadge } from '../common/StatusBadge';

interface DoctorQueuePanelProps {
  queue: PatientQueueItem[];
  activeAppointmentId: number | null;
  onSelectPatient: (patient: PatientQueueItem) => void;
}

export function DoctorQueuePanel({
  queue,
  activeAppointmentId,
  onSelectPatient,
}: DoctorQueuePanelProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AppointmentStatus>('all');

  const counts = useMemo(() => {
    const c = { all: queue.length, waiting: 0, called: 0, ongoing: 0 };
    for (const p of queue) {
      if (p.appointment_status === 'waiting') c.waiting += 1;
      else if (p.appointment_status === 'called') c.called += 1;
      else if (p.appointment_status === 'ongoing') c.ongoing += 1;
    }
    return c;
  }, [queue]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return queue.filter((p) => {
      if (statusFilter !== 'all' && p.appointment_status !== statusFilter) return false;
      if (!term) return true;
      return (
        p.full_name.toLowerCase().includes(term) ||
        (p.complaints || '').toLowerCase().includes(term) ||
        (p.location || '').toLowerCase().includes(term)
      );
    });
  }, [queue, search, statusFilter]);

  return (
    <aside className="no-print flex flex-col bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden h-full">
      {/* Header */}
      <div className="bg-gradient-to-r from-slate-900 via-sky-950 to-slate-900 px-4 py-4 text-white">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-sky-300" />
            <h2 className="text-sm font-extrabold tracking-wide uppercase">
              Today&apos;s Queue
            </h2>
          </div>
          <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-bold text-sky-100">
            {queue.length} Active
          </span>
        </div>

        {/* Search input */}
        <div className="relative mt-3">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter queue by name or complaint…"
            className="w-full rounded-xl bg-white/10 border border-white/15 py-2 pl-8 pr-3 text-xs text-white placeholder:text-slate-300 focus:bg-white/15 focus:border-sky-300 focus:outline-none"
          />
        </div>

        {/* Filter chips */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(
            [
              ['all', `All (${counts.all})`],
              ['waiting', `Waiting (${counts.waiting})`],
              ['called', `Called (${counts.called})`],
              ['ongoing', `Ongoing (${counts.ongoing})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                statusFilter === key
                  ? 'bg-sky-500 text-white shadow-xs'
                  : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Patient List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 px-4 text-center">
            <Stethoscope className="h-9 w-9 text-slate-300 mb-2" />
            <p className="text-sm font-semibold text-slate-600">
              No patients in this view
            </p>
            <p className="text-xs text-slate-400 mt-1">
              New arrivals registered by reception appear automatically.
            </p>
          </div>
        ) : (
          filtered.map((patient, idx) => {
            const isActive = activeAppointmentId === patient.appointment_id;
            const timeLabel = patient.appointment_date
              ? new Date(patient.appointment_date).toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : null;

            return (
              <button
                key={patient.appointment_id ?? patient.id}
                type="button"
                onClick={() => onSelectPatient(patient)}
                className={`w-full text-left px-4 py-3.5 transition flex flex-col gap-1.5 cursor-pointer border-l-4 ${
                  isActive
                    ? 'bg-sky-50/90 border-l-sky-600'
                    : 'bg-white hover:bg-slate-50 border-l-transparent'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-400">
                        #{idx + 1}
                      </span>
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {patient.full_name}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                      <span>
                        {patient.age} yrs •{' '}
                        <span className="capitalize">{patient.gender}</span>
                      </span>
                      {timeLabel && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <Clock className="h-3 w-3" /> {timeLabel}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StatusBadge status={patient.appointment_status} />
                    <CaseBadge caseType={patient.case_type} />
                  </div>
                </div>
                <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                  {patient.complaints || 'No complaints noted'}
                </p>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
