import type { AppointmentStatus, CaseType } from '../../types/hms';

const STATUS_STYLES: Record<AppointmentStatus, { label: string; cls: string }> = {
  waiting: {
    label: 'Waiting',
    cls: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  called: {
    label: 'Called',
    cls: 'bg-violet-100 text-violet-800 border-violet-200',
  },
  ongoing: {
    label: 'Ongoing',
    cls: 'bg-orange-100 text-orange-800 border-orange-200',
  },
  done_consultation: {
    label: 'Done Consultation',
    cls: 'bg-teal-100 text-teal-800 border-teal-200',
  },
  done: {
    label: 'Completed',
    cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  future: {
    label: 'Scheduled (Future)',
    cls: 'bg-sky-100 text-sky-800 border-sky-200',
  },
};

export function StatusBadge({ status }: { status: AppointmentStatus | string }) {
  const key = (status || '').toLowerCase() as AppointmentStatus;
  const cfg = STATUS_STYLES[key] || {
    label: status || 'Unknown',
    cls: 'bg-slate-100 text-slate-700 border-slate-200',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide capitalize ${cfg.cls}`}
    >
      {key === 'ongoing' && (
        <span className="h-1.5 w-1.5 rounded-full bg-orange-500 animate-pulse" />
      )}
      {cfg.label}
    </span>
  );
}

const CASE_STYLES: Record<CaseType, string> = {
  new: 'bg-blue-50 text-blue-700 border-blue-200',
  old: 'bg-slate-100 text-slate-700 border-slate-200',
  exclusive: 'bg-purple-50 text-purple-700 border-purple-200',
};

export function CaseBadge({ caseType }: { caseType: CaseType | string }) {
  const key = (caseType || '').toLowerCase() as CaseType;
  const cls = CASE_STYLES[key] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase ${cls}`}
    >
      {caseType}
    </span>
  );
}
