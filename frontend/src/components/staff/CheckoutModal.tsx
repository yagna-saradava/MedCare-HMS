import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CreditCard, X } from 'lucide-react';
import { ApiError, apiFetch } from '../../api/client';
import { useToast } from '../../context/ToastContext';

export interface CheckoutTarget {
  appointment_id: number;
  patient_id?: number;
  patient_name: string;
  case_type: string;
  fees: number;
  appointment_status?: string;
}

export interface ReceiptData {
  invoice_no: string;
  appointment_id: number;
  patient_name: string;
  case_type: string;
  fees: number;
  payment_mode: string;
  payment_status: string;
  date?: string;
}

interface CheckoutModalProps {
  target: CheckoutTarget | null;
  onClose: () => void;
  onCompleted: (receipt: ReceiptData, shouldPrint: boolean) => void;
}

export function CheckoutModal({
  target,
  onClose,
  onCompleted,
}: CheckoutModalProps) {
  const { showToast } = useToast();
  const [mode, setMode] = useState<'cash' | 'upi' | 'card' | 'waived'>('cash');
  const [feeInput, setFeeInput] = useState('0');
  const [printAfter, setPrintAfter] = useState(true);
  const [overrideConfirm, setOverrideConfirm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!target) return;
    const isExcl = target.case_type?.toLowerCase() === 'exclusive' || target.fees === 0;
    setMode(isExcl ? 'waived' : 'cash');
    setFeeInput(String(target.fees ?? 0));
    setPrintAfter(true);
    setOverrideConfirm(false);
    setErrorMsg(null);
  }, [target]);

  if (!target) return null;

  const needsPrescriptionOverride =
    target.appointment_status !== undefined &&
    target.appointment_status !== 'done_consultation' &&
    target.appointment_status !== 'done';

  const handleModeChange = (next: 'cash' | 'upi' | 'card' | 'waived') => {
    setMode(next);
    if (next === 'waived') {
      setFeeInput('0');
    } else if (Number.parseFloat(feeInput) === 0) {
      setFeeInput(target.fees > 0 ? String(target.fees) : '600');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedFee = Number.parseFloat(feeInput);
    if (Number.isNaN(parsedFee) || parsedFee < 0 || parsedFee > 100000) {
      setErrorMsg('Fee amount must be 0 or a valid positive number.');
      return;
    }
    if (needsPrescriptionOverride && !overrideConfirm) {
      setErrorMsg(
        'Prescription not yet submitted by doctor. Confirm override below to proceed.'
      );
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<ReceiptData & { status: string }>(
        `/api/staff/patients/${target.appointment_id}/checkout`,
        {
          method: 'POST',
          body: JSON.stringify({
            payment_mode: mode,
            fees: parsedFee,
            mark_done: true,
            override_no_prescription: needsPrescriptionOverride && overrideConfirm,
          }),
        }
      );

      showToast(
        `Collected ₹${res.fees} via ${res.payment_mode.toUpperCase()} for ${res.patient_name}.`,
        'success',
        'Checkout Complete'
      );

      onCompleted(
        {
          invoice_no: res.invoice_no,
          appointment_id: res.appointment_id,
          patient_name: res.patient_name,
          case_type: target.case_type,
          fees: res.fees,
          payment_mode: res.payment_mode,
          payment_status: res.payment_status,
          date: new Date().toISOString(),
        },
        printAfter
      );
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.detail : 'Failed to process checkout.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 bg-slate-50 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700">
              <CreditCard className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900">
              Collect Payment &amp; Complete Consultation
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Patient Information
            </div>
            <div className="mt-0.5 text-lg font-extrabold text-slate-900">
              {target.patient_name}
            </div>
            <div className="mt-1 flex items-center gap-4 text-xs text-slate-600">
              <span>
                Case:{' '}
                <strong className="uppercase text-sky-700">
                  {target.case_type}
                </strong>
              </span>
              {!needsPrescriptionOverride && (
                <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Consultation Done
                </span>
              )}
            </div>
          </div>

          {needsPrescriptionOverride && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-2">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Prescription not yet submitted by doctor (Status:{' '}
                {target.appointment_status?.toUpperCase()})
              </div>
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={overrideConfirm}
                  onChange={(e) => setOverrideConfirm(e.target.checked)}
                />
                Override warning and complete checkout without doctor Rx
              </label>
            </div>
          )}

          <div className="flex items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                Amount Payable
              </div>
              <div className="text-2xl font-black text-emerald-700">
                ₹{(Number.parseFloat(feeInput) || 0).toFixed(0)}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-emerald-800 mb-1 text-right">
                Adjust Fee (₹)
              </label>
              <input
                type="number"
                min={0}
                step={10}
                value={feeInput}
                onChange={(e) => setFeeInput(e.target.value)}
                className="w-28 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-right text-sm font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
              Payment Mode *
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  ['cash', 'Cash'],
                  ['upi', 'UPI / QR'],
                  ['card', 'Card'],
                  ['waived', 'Waived'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleModeChange(val)}
                  className={`rounded-xl border py-2.5 text-xs font-bold transition cursor-pointer ${
                    mode === val
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={printAfter}
              onChange={(e) => setPrintAfter(e.target.checked)}
              className="rounded border-slate-300"
            />
            Open print dialog for payment receipt immediately after checkout
          </label>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Processing…' : 'Receive Payment & Mark Done'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
