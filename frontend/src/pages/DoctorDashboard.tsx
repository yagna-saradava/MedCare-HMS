import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  History,
  PhoneCall,
  Play,
  Printer,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { ApiError, apiFetch, buildWsUrl, getStoredToken } from '../api/client';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Navbar } from '../components/common/Navbar';
import { CaseBadge, StatusBadge } from '../components/common/StatusBadge';
import { DoctorQueuePanel } from '../components/doctor/DoctorQueuePanel';
import { DosageBuilder } from '../components/doctor/DosageBuilder';
import { DrugSearchAutocomplete } from '../components/doctor/DrugSearchAutocomplete';
import { PrescriptionSheet } from '../components/doctor/PrescriptionSheet';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type {
  DosageCategory,
  DrugPresetResponse,
  DrugSearchItem,
  PatientHistoryEntry,
  PatientQueueItem,
  PrescribedDrug,
  SafetyWarning,
} from '../types/hms';
import { evaluateClientSafetyWarnings } from '../utils/prescriptionSafety';

function defaultCategoryForAge(age: number): DosageCategory {
  if (age < 3) return 'child';
  if (age <= 17) return 'teen';
  if (age >= 65) return 'senior';
  return 'adult';
}

export function DoctorDashboard() {
  const { logout } = useAuth();
  const { showToast } = useToast();

  const [queue, setQueue] = useState<PatientQueueItem[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [activePatient, setActivePatient] = useState<PatientQueueItem | null>(null);
  const [history, setHistory] = useState<PatientHistoryEntry[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  // Prescription Editor State
  const [diagnosis, setDiagnosis] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [drugQuery, setDrugQuery] = useState('');
  const [category, setCategory] = useState<DosageCategory>('adult');
  const [presetData, setPresetData] = useState<DrugPresetResponse | null>(null);
  const [prescribedDrugs, setPrescribedDrugs] = useState<PrescribedDrug[]>([]);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [serverWarnings, setServerWarnings] = useState<SafetyWarning[]>([]);
  const [saving, setSaving] = useState(false);

  // Confirmation modals
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [pendingSwitchPatient, setPendingSwitchPatient] =
    useState<PatientQueueItem | null>(null);
  const [safetyAckOpen, setSafetyAckOpen] = useState(false);

  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const activeApptIdRef = useRef<number | null>(null);
  activeApptIdRef.current = activePatient?.appointment_id ?? null;

  const isOngoing = activePatient?.appointment_status === 'ongoing';
  const hasUnsavedDraft =
    isOngoing &&
    (prescribedDrugs.length > 0 ||
      diagnosis.trim().length > 0 ||
      additionalNotes.trim().length > 0);

  const resetDraft = useCallback(() => {
    setDiagnosis('');
    setAdditionalNotes('');
    setDrugQuery('');
    setPresetData(null);
    setPrescribedDrugs([]);
    setEditingIndex(null);
    setServerWarnings([]);
  }, []);

  const fetchQueueFallback = useCallback(async () => {
    try {
      const res = await apiFetch<{ queue: PatientQueueItem[] }>('/api/doctor/queue');
      setQueue(res.queue || []);
    } catch {
      // handled by apiFetch on 401
    }
  }, []);

  useEffect(() => {
    fetchQueueFallback();
    let unmounted = false;
    let attempt = 0;

    const connect = () => {
      const token = getStoredToken();
      if (!token || unmounted) return;

      const ws = new WebSocket(buildWsUrl('/api/doctor/queue'));
      socketRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setWsConnected(true);
        ws.send(JSON.stringify({ type: 'authenticate', token }));
        ws.send(JSON.stringify({ query: 'getQueue' }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.query === 'error' && msg.detail) {
            showToast(msg.detail, 'error', 'Workflow Guard');
            return;
          }
          if (msg.query === 'updatedQueue' || Array.isArray(msg.queue)) {
            const nextQueue: PatientQueueItem[] = msg.queue || [];
            setQueue(nextQueue);
            if (activeApptIdRef.current !== null) {
              const updated = nextQueue.find(
                (p) => p.appointment_id === activeApptIdRef.current
              );
              if (updated) {
                setActivePatient(updated);
              }
            }
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = (event) => {
        setWsConnected(false);
        if (event.code === 1008) {
          logout(event.reason || 'Session expired. Please sign in again.');
          return;
        }
        if (!unmounted) {
          const delay = Math.min(5000, 1000 * Math.pow(1.5, attempt));
          attempt += 1;
          reconnectTimerRef.current = window.setTimeout(connect, delay);
        }
      };
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (socketRef.current) socketRef.current.close();
    };
  }, [fetchQueueFallback, logout, showToast]);

  const applyPatientSelection = useCallback(
    async (patient: PatientQueueItem) => {
      resetDraft();
      setActivePatient(patient);
      setCategory(defaultCategoryForAge(patient.age));
      setShowHistory(false);
      setHistory([]);

      if (patient.diagnosis) setDiagnosis(patient.diagnosis);
      if (patient.additional_notes) setAdditionalNotes(patient.additional_notes);
      if (patient.prescribed_medicines?.length) {
        setPrescribedDrugs(patient.prescribed_medicines);
      }

      try {
        const hist = await apiFetch<{ history: PatientHistoryEntry[] }>(
          `/api/doctor/patients/${patient.id}/history`
        );
        setHistory(hist.history || []);
      } catch {
        setHistory([]);
      }
    },
    [resetDraft]
  );

  const handleSelectPatient = (patient: PatientQueueItem) => {
    if (
      activePatient &&
      activePatient.appointment_id !== patient.appointment_id &&
      hasUnsavedDraft
    ) {
      setPendingSwitchPatient(patient);
      return;
    }
    applyPatientSelection(patient);
  };

  const handleStatusChange = async (newStatus: 'called' | 'ongoing') => {
    if (!activePatient?.appointment_id) return;
    try {
      await apiFetch(
        `/api/doctor/appointments/${activePatient.appointment_id}/status`,
        {
          method: 'POST',
          body: JSON.stringify({ status: newStatus }),
        }
      );
      setActivePatient((prev) =>
        prev ? { ...prev, appointment_status: newStatus } : prev
      );
      showToast(
        newStatus === 'called'
          ? `Called ${activePatient.full_name} to consultation room.`
          : `Started consultation for ${activePatient.full_name}.`,
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.detail : 'Failed to update patient status.';
      showToast(msg, 'error', 'Workflow Blocked');
    }
  };

  const handleSelectDrugFromSearch = async (item: DrugSearchItem) => {
    try {
      const res = await apiFetch<DrugPresetResponse>(
        `/api/doctor/drugs/presets?drug_name=${encodeURIComponent(item.drug_name)}`
      );
      setPresetData(res);
    } catch {
      setPresetData(null);
    }
  };

  // Real-time clinical safety evaluation (instant client + backend sync)
  const clientWarnings = useMemo(
    () =>
      evaluateClientSafetyWarnings(
        prescribedDrugs,
        activePatient?.age,
        category
      ),
    [prescribedDrugs, activePatient?.age, category]
  );

  useEffect(() => {
    if (!activePatient || prescribedDrugs.length === 0) {
      setServerWarnings([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<{ warnings: SafetyWarning[] }>(
          '/api/doctor/prescription/safety-check',
          {
            method: 'POST',
            body: JSON.stringify({
              patient_id: activePatient.id,
              dosage_category: category,
              prescriptions: prescribedDrugs,
            }),
          }
        );
        setServerWarnings(res.warnings || []);
      } catch {
        // client warnings already cover offline fallback
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [activePatient, prescribedDrugs, category]);

  const combinedWarnings = useMemo(() => {
    const map = new Map<string, SafetyWarning>();
    for (const w of [...clientWarnings, ...serverWarnings]) {
      map.set(w.code, w);
    }
    return Array.from(map.values());
  }, [clientWarnings, serverWarnings]);

  const hasHighRiskWarnings = combinedWarnings.some(
    (w) => w.severity === 'high'
  );

  const handleAddOrUpdateDrug = (
    drug: PrescribedDrug,
    editIdx: number | null
  ) => {
    setPrescribedDrugs((prev) => {
      if (editIdx !== null && editIdx >= 0 && editIdx < prev.length) {
        const copy = [...prev];
        copy[editIdx] = drug;
        return copy;
      }
      return [...prev, drug];
    });
    setEditingIndex(null);
    setDrugQuery('');
    setPresetData(null);
    showToast(
      editIdx !== null
        ? `Updated ${drug.drug_name}`
        : `Added ${drug.drug_name} to prescription`,
      'success'
    );
  };

  const handleEditDrug = (idx: number) => {
    const target = prescribedDrugs[idx];
    if (!target) return;
    setEditingIndex(idx);
    setDrugQuery(target.drug_name);
    setPresetData(null);
  };

  const handleRemoveDrug = (idx: number) => {
    const removed = prescribedDrugs[idx];
    setPrescribedDrugs((prev) => prev.filter((_, i) => i !== idx));
    if (editingIndex === idx) {
      setEditingIndex(null);
      setDrugQuery('');
    }
    if (removed) {
      showToast(`Removed ${removed.drug_name}`, 'info');
    }
  };

  const handleMoveDrug = (idx: number, direction: -1 | 1) => {
    const nextIdx = idx + direction;
    if (nextIdx < 0 || nextIdx >= prescribedDrugs.length) return;
    setPrescribedDrugs((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const executeSavePrescription = async () => {
    if (!activePatient) return;
    setSaving(true);
    try {
      await apiFetch('/api/doctor/prescription', {
        method: 'POST',
        body: JSON.stringify({
          patient_id: activePatient.id,
          appointment_id: activePatient.appointment_id,
          diagnosis: diagnosis.trim(),
          prescriptions: prescribedDrugs,
          additional_comments: additionalNotes.trim(),
        }),
      });
      showToast(
        `Prescription saved for ${activePatient.full_name}. Sent to reception checkout.`,
        'success',
        'Consultation Finished'
      );
      resetDraft();
      setActivePatient(null);
      setHistory([]);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.detail : 'Failed to save prescription.';
      showToast(msg, 'error', 'Save Blocked');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClick = () => {
    if (!activePatient) {
      showToast('Select a patient from the queue first.', 'warning');
      return;
    }
    if (activePatient.appointment_status !== 'ongoing') {
      showToast(
        `Current status is "${activePatient.appointment_status.toUpperCase()}". Call the patient and click "Start Consultation" first.`,
        'warning',
        'Consultation Not Started'
      );
      return;
    }
    if (!diagnosis.trim() && prescribedDrugs.length === 0) {
      showToast(
        'Enter a clinical diagnosis or add at least one medication before saving.',
        'error',
        'Incomplete Consultation'
      );
      return;
    }
    if (hasHighRiskWarnings) {
      setSafetyAckOpen(true);
      return;
    }
    executeSavePrescription();
  };

  const handlePrint = () => {
    if (!activePatient) {
      showToast('Select a patient before printing a prescription.', 'warning');
      return;
    }
    if (!diagnosis.trim() && prescribedDrugs.length === 0) {
      showToast(
        'Add a diagnosis or at least one medication before printing.',
        'warning'
      );
      return;
    }
    window.print();
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      <Navbar
        wsConnected={wsConnected}
        subtitle="Doctor Consultation & Smart Prescribing Console"
      />

      <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Queue Panel */}
          <div className="lg:col-span-4 xl:col-span-3 lg:sticky lg:top-20 lg:h-[calc(100vh-6.5rem)]">
            <DoctorQueuePanel
              queue={queue}
              activeAppointmentId={activePatient?.appointment_id ?? null}
              onSelectPatient={handleSelectPatient}
            />
          </div>

          {/* Right Consultation + Print Preview */}
          <div className="lg:col-span-8 xl:col-span-9 space-y-5">
            {/* Patient Context & Workflow Action Card */}
            <section className="no-print rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              {!activePatient ? (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4 py-2">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-600 border border-sky-100">
                      <UserCheck className="h-6 w-6" />
                    </div>
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">
                        Select a Patient from Today&apos;s Queue
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Call a waiting patient, start consultation, search the
                        650+ drug library, and verify safety alerts before
                        saving.
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h2 className="text-xl font-extrabold text-slate-900">
                          {activePatient.full_name}
                        </h2>
                        <StatusBadge status={activePatient.appointment_status} />
                        <CaseBadge caseType={activePatient.case_type} />
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-slate-600">
                        <span>
                          Age / Gender:{' '}
                          <strong className="text-slate-900 capitalize">
                            {activePatient.age} yrs / {activePatient.gender}
                          </strong>
                        </span>
                        {activePatient.location && (
                          <span>
                            Location:{' '}
                            <strong className="text-slate-900">
                              {activePatient.location}
                            </strong>
                          </span>
                        )}
                        {activePatient.contact && (
                          <span>
                            Phone:{' '}
                            <strong className="font-mono-code text-slate-900">
                              {activePatient.contact}
                            </strong>
                          </span>
                        )}
                      </div>
                      <div className="mt-2 rounded-xl bg-slate-50 border border-slate-200/70 px-3.5 py-2 text-xs text-slate-700">
                        <span className="font-bold text-slate-900">
                          Chief Complaints:{' '}
                        </span>
                        {activePatient.complaints || 'None recorded'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {history.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowHistory((p) => !p)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <History className="h-3.5 w-3.5 text-sky-600" />
                          History ({history.length})
                        </button>
                      )}

                      {activePatient.appointment_status === 'waiting' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange('called')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 cursor-pointer"
                        >
                          <PhoneCall className="h-3.5 w-3.5" /> Call Patient
                        </button>
                      )}

                      {activePatient.appointment_status === 'called' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange('ongoing')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5" /> Start Consultation
                        </button>
                      )}

                      {isOngoing && (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700">
                          <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                          In Consultation (Prescription Unlocked)
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Past Visits Accordion */}
                  {showHistory && history.length > 0 && (
                    <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3.5 space-y-2">
                      <div className="text-xs font-extrabold uppercase tracking-wider text-sky-900">
                        Previous Consultation Logs
                      </div>
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {history.map((h) => (
                          <div
                            key={h.id}
                            className="rounded-lg bg-white border border-sky-100 p-2.5 text-xs"
                          >
                            <div className="flex justify-between font-bold text-slate-800">
                              <span>{h.diagnosis || 'No diagnosis noted'}</span>
                              <span className="text-slate-400">
                                {new Date(h.log_date).toLocaleDateString('en-IN')}
                              </span>
                            </div>
                            {h.prescribed_medicines?.length > 0 && (
                              <p className="mt-1 text-slate-600">
                                Rx:{' '}
                                {h.prescribed_medicines
                                  .map((m) => m.drug_name)
                                  .join(', ')}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Editor Controls (Disabled until status === 'ongoing') */}
            <section
              className={`no-print space-y-4 transition ${
                !isOngoing ? 'opacity-65' : ''
              }`}
            >
              {/* Diagnosis Input */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
                <label
                  htmlFor="diagnosis-input"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
                >
                  Clinical Diagnosis / Findings
                </label>
                <input
                  id="diagnosis-input"
                  type="text"
                  disabled={!isOngoing}
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  placeholder="e.g., Acute Gastritis, GERD Grade A, Fatty Liver Grade 2…"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-sky-500/10 disabled:cursor-not-allowed"
                />
              </div>

              {/* Drug Search Autocomplete */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
                <DrugSearchAutocomplete
                  value={drugQuery}
                  disabled={!isOngoing}
                  onChange={setDrugQuery}
                  onSelectDrug={handleSelectDrugFromSearch}
                />
              </div>

              {/* Dosage Matrix Builder */}
              <DosageBuilder
                drugName={drugQuery}
                presetData={presetData}
                category={category}
                onCategoryChange={setCategory}
                disabled={!isOngoing}
                existingDrugs={prescribedDrugs}
                editingIndex={editingIndex}
                editingDrug={
                  editingIndex !== null ? prescribedDrugs[editingIndex] : null
                }
                onCancelEdit={() => {
                  setEditingIndex(null);
                  setDrugQuery('');
                }}
                onSubmitDrug={handleAddOrUpdateDrug}
              />

              {/* Clinical Safety Alerts Banner */}
              {combinedWarnings.length > 0 ? (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-900">
                    <ShieldAlert className="h-4 w-4 text-rose-600" />
                    Clinical Safety Alerts ({combinedWarnings.length})
                  </div>
                  <div className="space-y-2">
                    {combinedWarnings.map((w) => (
                      <div
                        key={w.code}
                        className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                          w.severity === 'high'
                            ? 'border-rose-200 bg-rose-50 text-rose-900'
                            : 'border-amber-200 bg-white text-amber-900'
                        }`}
                      >
                        <AlertTriangle
                          className={`h-4 w-4 shrink-0 mt-0.5 ${
                            w.severity === 'high'
                              ? 'text-rose-600'
                              : 'text-amber-600'
                          }`}
                        />
                        <div>
                          <div className="font-bold">
                            [{w.severity.toUpperCase()}] {w.title}
                          </div>
                          <div className="mt-0.5 opacity-90">{w.message}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : prescribedDrugs.length > 0 ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  No drug-drug interactions, class duplications, or age mismatches
                  detected for current medication list.
                </div>
              ) : null}

              {/* Additional Advice */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
                <label
                  htmlFor="additional-notes"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
                >
                  Additional Advice / Follow-up Notes / Investigations
                </label>
                <textarea
                  id="additional-notes"
                  rows={3}
                  disabled={!isOngoing}
                  value={additionalNotes}
                  onChange={(e) => setAdditionalNotes(e.target.value)}
                  placeholder="e.g., Avoid spicy/oily food. Review after 5 days with USG Abdomen & LFT report."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-sky-500/10 disabled:cursor-not-allowed"
                />
              </div>

              {/* Action Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                <button
                  type="button"
                  disabled={!isOngoing || (!hasUnsavedDraft && prescribedDrugs.length === 0)}
                  onClick={() => setClearModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs sm:text-sm font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-45 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" /> Clear Draft
                </button>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!activePatient}
                    onClick={handlePrint}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    <Printer className="h-4 w-4" /> Print A4 Rx
                  </button>

                  <button
                    type="button"
                    disabled={!isOngoing || saving}
                    onClick={handleSaveClick}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    <Save className="h-4 w-4" />
                    {saving ? 'Saving…' : 'Save & Finish Consultation'}
                  </button>
                </div>
              </div>
            </section>

            {/* Live A4 Printable Preview */}
            <section className="space-y-3">
              <div className="no-print flex items-center gap-3 text-xs font-extrabold tracking-widest text-slate-400 uppercase">
                <div className="h-px flex-1 bg-slate-300" />
                <span>Live A4 Prescription Preview</span>
                <div className="h-px flex-1 bg-slate-300" />
              </div>

              <div className="print-only-root">
                <PrescriptionSheet
                  patient={activePatient}
                  diagnosis={diagnosis}
                  drugs={prescribedDrugs}
                  additionalNotes={additionalNotes}
                  onEditDrug={isOngoing ? handleEditDrug : undefined}
                  onRemoveDrug={isOngoing ? handleRemoveDrug : undefined}
                  onMoveDrug={isOngoing ? handleMoveDrug : undefined}
                />
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Modals */}
      <ConfirmModal
        open={clearModalOpen}
        title="Clear Current Prescription Draft?"
        description="This will remove all drafted medications, diagnosis, and notes for the current consultation."
        confirmLabel="Clear Draft"
        tone="danger"
        onConfirm={() => {
          resetDraft();
          setClearModalOpen(false);
          showToast('Prescription draft cleared.', 'info');
        }}
        onCancel={() => setClearModalOpen(false)}
      />

      <ConfirmModal
        open={pendingSwitchPatient !== null}
        title="Unsaved Prescription Draft"
        description={`You have unsaved prescription changes for ${activePatient?.full_name}. Switching to ${pendingSwitchPatient?.full_name} will discard this draft.`}
        confirmLabel="Discard & Switch"
        tone="warning"
        onConfirm={() => {
          if (pendingSwitchPatient) {
            applyPatientSelection(pendingSwitchPatient);
          }
          setPendingSwitchPatient(null);
        }}
        onCancel={() => setPendingSwitchPatient(null)}
      />

      <ConfirmModal
        open={safetyAckOpen}
        title="High-Risk Clinical Safety Alert"
        description={`High-severity medication alerts were flagged:\n\n${combinedWarnings
          .filter((w) => w.severity === 'high')
          .map((w) => `• ${w.title}: ${w.message}`)
          .join('\n')}\n\nProceed only if clinically verified.`}
        confirmLabel="Acknowledge & Save Rx"
        tone="danger"
        onConfirm={() => {
          setSafetyAckOpen(false);
          executeSavePrescription();
        }}
        onCancel={() => setSafetyAckOpen(false)}
      />
    </div>
  );
}
