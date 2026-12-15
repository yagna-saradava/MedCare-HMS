import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import type { MealTiming, PatientQueueItem, PrescribedDrug } from '../../types/hms';

interface PrescriptionSheetProps {
  patient: PatientQueueItem | null;
  diagnosis: string;
  drugs: PrescribedDrug[];
  additionalNotes: string;
  onEditDrug?: (index: number) => void;
  onRemoveDrug?: (index: number) => void;
  onMoveDrug?: (index: number, direction: -1 | 1) => void;
}

function formatMealTiming(val: MealTiming | null | undefined): string {
  if (val === 'before') return 'Before meal';
  if (val === 'after') return 'After meal';
  if (val === 'any') return 'Any time';
  return '--';
}

export function PrescriptionSheet({
  patient,
  diagnosis,
  drugs,
  additionalNotes,
  onEditDrug,
  onRemoveDrug,
  onMoveDrug,
}: PrescriptionSheetProps) {
  const todayFormatted = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const combinedNotes = [
    diagnosis.trim() ? `Diagnosis: ${diagnosis.trim()}` : '',
    additionalNotes.trim(),
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <div className="prescription-sheet mx-auto w-full max-w-[210mm] rounded-xl border-2 border-slate-900 bg-white p-6 sm:p-8 text-slate-950 shadow-md">
      {/* Letterhead */}
      <header className="flex flex-col sm:flex-row justify-between gap-4 pb-3 border-b-2 border-slate-900">
        <div className="sm:w-1/2">
          <h2 className="text-lg font-extrabold underline decoration-1 underline-offset-4 mb-1.5">
            Satopath Gastro &amp; Liver Clinic
          </h2>
          <p className="text-[11px] leading-relaxed text-slate-700">
            &apos;Smile Building&apos;, 1st Floor, Mangala Main Road,
            <br />
            Manhar Plot - 5 Corner, Near Rashtriya Shala,
            <br />
            Rajkot - 360 002, Gujarat.
            <br />
            Contact: 0281 - 2483771, M. 81281 95598
            <br />
            Email: vimaldhara2005@gmail.com
          </p>
        </div>
        <div className="sm:w-1/2 sm:text-right">
          <h1 className="text-xl font-black tracking-tight text-slate-950">
            Dr. Vimal B. Saradava
          </h1>
          <p className="text-xs font-bold text-slate-800 mb-2">
            M.D. (Medicine), D.M. (Gastro), FISG, FINASL
          </p>
          <p className="text-[11px] leading-relaxed text-slate-700">
            Reg. No. G - 32106
            <br />
            Consultant Gastroenterologist, Hepatologist
            <br />
            &amp; Gastro - Intestinal Endoscopist
          </p>
        </div>
      </header>

      {/* Patient Meta */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-b border-slate-900 text-xs">
        <div className="col-span-2">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Patient Name
          </span>
          <span className="block border-b border-slate-400 pb-0.5 text-sm font-extrabold">
            {patient?.full_name || '--'}
          </span>
        </div>
        <div>
          <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Date
          </span>
          <span className="block border-b border-slate-400 pb-0.5 text-sm font-bold">
            {todayFormatted}
          </span>
        </div>
        <div>
          <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Sex / Age
          </span>
          <span className="block border-b border-slate-400 pb-0.5 text-sm font-bold capitalize">
            {patient ? `${patient.gender} / ${patient.age} yrs` : '-- / --'}
          </span>
        </div>
      </section>

      {/* Chief Complaints */}
      <section className="mt-4">
        <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700 mb-1">
          Chief Complaints
        </h3>
        <div className="min-h-[42px] rounded border border-slate-900 px-3 py-2 text-xs whitespace-pre-wrap">
          {patient?.complaints || '--'}
        </div>
      </section>

      {/* Rx Medication Table */}
      <section className="mt-4">
        <div className="flex items-baseline justify-between mb-2">
          <h3 className="font-serif italic text-2xl font-bold leading-none">
            Rx
          </h3>
          <span className="no-print text-[11px] font-semibold text-slate-500">
            {drugs.length} {drugs.length === 1 ? 'medication' : 'medications'}
          </span>
        </div>

        {drugs.length === 0 ? (
          <div className="min-h-[120px] flex items-center justify-center rounded border border-dashed border-slate-300 text-xs italic text-slate-400">
            No medications added to prescription yet.
          </div>
        ) : (
          <div className="space-y-4">
            {drugs.map((item, idx) => (
              <article
                key={`${item.drug_name}-${idx}`}
                className="prescription-drug-card"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-extrabold text-slate-950">
                      {idx + 1}. {item.drug_name}
                    </span>
                    <span className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                      {item.form}
                    </span>
                    {item.duration_days && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        × {item.duration_days} {item.duration_days === 1 ? 'day' : 'days'}
                      </span>
                    )}
                  </div>

                  {/* Interactive Edit / Reorder / Remove controls (hidden when printing) */}
                  {(onEditDrug || onRemoveDrug || onMoveDrug) && (
                    <div className="no-print flex items-center gap-1">
                      {onMoveDrug && (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onMoveDrug(idx, -1)}
                            title="Move up"
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === drugs.length - 1}
                            onClick={() => onMoveDrug(idx, 1)}
                            title="Move down"
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      {onEditDrug && (
                        <button
                          type="button"
                          onClick={() => onEditDrug(idx)}
                          title="Edit dosage"
                          className="rounded p-1 text-sky-600 hover:bg-sky-50 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {onRemoveDrug && (
                        <button
                          type="button"
                          onClick={() => onRemoveDrug(idx)}
                          title="Remove medication"
                          className="rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <table className="w-full border-collapse text-center text-xs table-fixed">
                  <thead>
                    <tr className="bg-slate-50">
                      <th className="w-32 border border-slate-900 px-2 py-1.5 text-left font-bold">
                        Schedule
                      </th>
                      <th className="border border-slate-900 px-2 py-1.5 font-bold">
                        Morning
                      </th>
                      <th className="border border-slate-900 px-2 py-1.5 font-bold">
                        Afternoon
                      </th>
                      <th className="border border-slate-900 px-2 py-1.5 font-bold">
                        Evening
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th className="border border-slate-900 px-2 py-1.5 text-left font-bold bg-slate-50/50">
                        Take / Not Take
                      </th>
                      <td className="border border-slate-900 px-2 py-1.5 font-bold">
                        {item.morning.take ? '1 (Take)' : '0'}
                      </td>
                      <td className="border border-slate-900 px-2 py-1.5 font-bold">
                        {item.afternoon.take ? '1 (Take)' : '0'}
                      </td>
                      <td className="border border-slate-900 px-2 py-1.5 font-bold">
                        {item.evening.take ? '1 (Take)' : '0'}
                      </td>
                    </tr>
                    <tr>
                      <th className="border border-slate-900 px-2 py-1.5 text-left font-bold bg-slate-50/50">
                        When
                      </th>
                      <td className="border border-slate-900 px-2 py-1.5">
                        {item.morning.take ? formatMealTiming(item.morning.when) : '--'}
                      </td>
                      <td className="border border-slate-900 px-2 py-1.5">
                        {item.afternoon.take
                          ? formatMealTiming(item.afternoon.when)
                          : '--'}
                      </td>
                      <td className="border border-slate-900 px-2 py-1.5">
                        {item.evening.take ? formatMealTiming(item.evening.when) : '--'}
                      </td>
                    </tr>
                    <tr>
                      <th className="border border-slate-900 px-2 py-1.5 text-left font-bold bg-slate-50/50">
                        Dosage
                      </th>
                      <td className="border border-slate-900 px-2 py-1.5 font-semibold">
                        {item.morning.take ? item.morning.dosage || '--' : '--'}
                      </td>
                      <td className="border border-slate-900 px-2 py-1.5 font-semibold">
                        {item.afternoon.take ? item.afternoon.dosage || '--' : '--'}
                      </td>
                      <td className="border border-slate-900 px-2 py-1.5 font-semibold">
                        {item.evening.take ? item.evening.dosage || '--' : '--'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Diagnosis & Additional Notes */}
      <section className="mt-4">
        <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700 mb-1">
          Diagnosis &amp; Additional Instructions
        </h3>
        <div className="min-h-[60px] rounded border border-slate-900 px-3 py-2 text-xs whitespace-pre-wrap">
          {combinedNotes || '--'}
        </div>
      </section>

      {/* Signature Footer */}
      <footer className="mt-6 pt-4 border-t border-slate-900 flex items-end justify-between gap-6">
        <p className="text-[11px] text-slate-600 max-w-[60%]">
          Please take medicines as advised. Bring previous reports on follow-up.
        </p>
        <div className="w-48 pt-9 border-t border-slate-900 text-center text-xs font-bold">
          Doctor&apos;s Signature
        </div>
      </footer>
    </div>
  );
}
