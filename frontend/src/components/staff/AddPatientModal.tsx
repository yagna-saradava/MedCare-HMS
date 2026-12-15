import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Search, UserPlus, X } from 'lucide-react';
import { ApiError, apiFetch } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import type { DetectCaseResponse } from '../../types/hms';

interface AddPatientModalProps {
  open: boolean;
  onClose: () => void;
  onRegistered: () => void;
}

export function AddPatientModal({
  open,
  onClose,
  onRegistered,
}: AddPatientModalProps) {
  const { showToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | 'other'>('male');
  const [age, setAge] = useState('');
  const [contact, setContact] = useState('');
  const [location, setLocation] = useState('');
  const [apptTiming, setApptTiming] = useState<'today' | 'future'>('today');
  const [appointmentDate, setAppointmentDate] = useState('');
  const [complaints, setComplaints] = useState('');
  const [caseCategory, setCaseCategory] = useState<
    'auto' | 'old' | 'new' | 'exclusive'
  >('auto');
  const [feeInput, setFeeInput] = useState('1200');
  const [detectInfo, setDetectInfo] = useState<DetectCaseResponse | null>(null);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const timerRef = useRef<number | null>(null);

  const resetForm = () => {
    setFullName('');
    setGender('male');
    setAge('');
    setContact('');
    setLocation('');
    setApptTiming('today');
    setAppointmentDate('');
    setComplaints('');
    setCaseCategory('auto');
    setFeeInput('1200');
    setDetectInfo(null);
    setAllowDuplicate(false);
    setErrorMsg(null);
  };

  useEffect(() => {
    if (!open) return;
    if (caseCategory !== 'auto') {
      setDetectInfo(null);
      return;
    }
    const cleanPhone = contact.trim();
    const cleanName = fullName.trim();
    if (!cleanPhone && !cleanName) {
      setDetectInfo(null);
      setFeeInput('1200');
      return;
    }

    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(async () => {
      try {
        const res = await apiFetch<DetectCaseResponse>(
          `/api/staff/patients/detect-case?contact=${encodeURIComponent(
            cleanPhone
          )}&full_name=${encodeURIComponent(cleanName)}`
        );
        setDetectInfo(res);
        setFeeInput(String(res.fee));
        if (res.found) {
          if (!fullName.trim() && res.full_name) setFullName(res.full_name);
          if (!age && res.age !== undefined) setAge(String(res.age));
          if (res.gender) setGender(res.gender);
          if (!location.trim() && res.location) setLocation(res.location);
        }
      } catch {
        // ignore lookup errors while typing
      }
    }, 350);

    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [open, contact, fullName, caseCategory, age, location]);

  if (!open) return null;

  const handleCategoryChange = (
    next: 'auto' | 'old' | 'new' | 'exclusive'
  ) => {
    setCaseCategory(next);
    if (next === 'new') setFeeInput('1200');
    else if (next === 'old') setFeeInput('600');
    else if (next === 'exclusive') setFeeInput('0');
  };

  const handleTimingChange = (next: 'today' | 'future') => {
    setApptTiming(next);
    if (next === 'future' && !appointmentDate) {
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
      tomorrow.setMinutes(tomorrow.getMinutes() - tomorrow.getTimezoneOffset());
      setAppointmentDate(tomorrow.toISOString().slice(0, 16));
    }
  };

  const validate = (): string | null => {
    if (fullName.trim().length < 2) {
      return 'Patient full name must be at least 2 characters.';
    }
    const parsedAge = Number.parseInt(age, 10);
    if (Number.isNaN(parsedAge) || parsedAge < 0 || parsedAge > 130) {
      return 'Age must be a valid whole number between 0 and 130.';
    }
    const cleanedPhone = contact.replace(/[\s\-()]+/g, '');
    if (cleanedPhone && !/^\+?\d{10,15}$/.test(cleanedPhone)) {
      return 'Contact phone must contain 10 to 15 digits (optional leading +).';
    }
    const parsedFee = Number.parseFloat(feeInput);
    if (Number.isNaN(parsedFee) || parsedFee < 0 || parsedFee > 100000) {
      return 'Consultation fee must be 0 or a positive amount.';
    }
    if (apptTiming === 'future') {
      if (!appointmentDate) {
        return 'Scheduled date & time is required for a future booking.';
      }
      const chosen = new Date(appointmentDate);
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      if (Number.isNaN(chosen.getTime()) || chosen < todayStart) {
        return 'Future appointment date cannot be in the past.';
      }
    }
    if (detectInfo?.has_active_appointment && apptTiming === 'today' && !allowDuplicate) {
      return `This patient already has an active appointment (${detectInfo.active_status?.toUpperCase()}). Check "Allow duplicate visit" below if a second same-day visit is intentional.`;
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validate();
    if (err) {
      setErrorMsg(err);
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    const isExclusive = caseCategory === 'exclusive';
    const isFuture = apptTiming === 'future';
    const feeVal = Number.parseFloat(feeInput) || 0;

    try {
      const result = await apiFetch<{
        full_name: string;
        appointment_id: number;
        case_type: string;
        fees: number;
      }>('/api/staff/patients', {
        method: 'POST',
        body: JSON.stringify({
          full_name: fullName.trim(),
          age: Number.parseInt(age, 10),
          gender,
          contact: contact.trim(),
          location: location.trim(),
          case_category: caseCategory,
          is_exclusive: isExclusive,
          is_future: isFuture,
          appointment_date: isFuture
            ? new Date(appointmentDate).toISOString()
            : null,
          complaints: complaints.trim(),
          fee_override: feeVal,
          payment_mode: isExclusive ? 'waived' : 'pending',
          payment_status: isExclusive ? 'waived' : 'pending',
          allow_duplicate: allowDuplicate,
        }),
      });

      showToast(
        `${result.full_name} registered (${result.case_type.toUpperCase()} • ₹${result.fees}) • INV-${String(result.appointment_id).padStart(4, '0')}`,
        'success',
        'Patient Registered'
      );
      resetForm();
      onRegistered();
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.detail : 'Failed to register patient.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200 flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-100 text-sky-700">
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                Patient Registration &amp; Billing
              </h2>
              <p className="text-xs text-slate-500">
                Auto-detects returning cases (≤3 months Old ₹600 / Renewal ₹1200)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              resetForm();
              onClose();
            }}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Section 1 */}
          <div className="space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-sky-700 border-b border-sky-100 pb-1">
              1. Personal Information
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Ramesh Patel"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Gender *
                </label>
                <select
                  value={gender}
                  onChange={(e) =>
                    setGender(e.target.value as 'male' | 'female' | 'other')
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white focus:border-sky-500 focus:outline-none"
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Age (Years) *
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  max={130}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="e.g. 38"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Contact Number
                </label>
                <input
                  type="tel"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Location / City
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Rajkot"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 2 */}
          <div className="space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-sky-700 border-b border-sky-100 pb-1">
              2. Appointment &amp; Clinical Context
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Appointment Schedule
                </label>
                <select
                  value={apptTiming}
                  onChange={(e) =>
                    handleTimingChange(e.target.value as 'today' | 'future')
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white focus:border-sky-500 focus:outline-none"
                >
                  <option value="today">Today (Immediate Waiting Queue)</option>
                  <option value="future">Future Date Booking</option>
                </select>
              </div>
              {apptTiming === 'future' && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Scheduled Date &amp; Time *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={appointmentDate}
                    onChange={(e) => setAppointmentDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Chief Complaints / Reason for Visit
                </label>
                <textarea
                  rows={2}
                  value={complaints}
                  onChange={(e) => setComplaints(e.target.value)}
                  placeholder="e.g. Epigastric pain, acidity since 4 days"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Section 3 */}
          <div className="space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-sky-700 border-b border-sky-100 pb-1">
              3. Case Billing &amp; Duplicate Guard
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Case Category *
                </label>
                <select
                  value={caseCategory}
                  onChange={(e) =>
                    handleCategoryChange(
                      e.target.value as 'auto' | 'old' | 'new' | 'exclusive'
                    )
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white focus:border-sky-500 focus:outline-none"
                >
                  <option value="auto">Auto-detect (≤3 mo Old)</option>
                  <option value="old">Old Case (₹600)</option>
                  <option value="new">New Case (₹1200)</option>
                  <option value="exclusive">Exclusive (Waived ₹0)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Consultation Fee (₹) *
                </label>
                <input
                  type="number"
                  min={0}
                  step={10}
                  required
                  value={feeInput}
                  onChange={(e) => setFeeInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div
                className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                  caseCategory === 'exclusive'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {caseCategory === 'exclusive'
                  ? 'Waived (Exclusive Patient)'
                  : 'Pending (Collect post-consultation)'}
              </div>
            </div>

            {detectInfo && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900 flex items-center gap-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                <span>{detectInfo.reason}</span>
              </div>
            )}

            {detectInfo?.has_active_appointment && apptTiming === 'today' && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Duplicate Active Appointment Warning ({detectInfo.active_status?.toUpperCase()})
                </div>
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowDuplicate}
                    onChange={(e) => setAllowDuplicate(e.target.checked)}
                    className="rounded border-amber-400"
                  />
                  Confirm intentional duplicate same-day registration
                </label>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                resetForm();
                onClose();
              }}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-sky-600 px-5 py-2 text-sm font-bold text-white shadow-sm hover:bg-sky-700 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Registering…' : 'Register Patient'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
