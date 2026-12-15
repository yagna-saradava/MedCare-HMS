import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  IndianRupee,
  Play,
  Printer,
  Search,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { ApiError, apiFetch, buildWsUrl, getStoredToken } from '../api/client';
import { Navbar } from '../components/common/Navbar';
import { CaseBadge, StatusBadge } from '../components/common/StatusBadge';
import { AddPatientModal } from '../components/staff/AddPatientModal';
import {
  CheckoutModal,
  type CheckoutTarget,
  type ReceiptData,
} from '../components/staff/CheckoutModal';
import { FinanceModal } from '../components/staff/FinanceModal';
import { LogsModal } from '../components/staff/LogsModal';
import { ReceiptPrintSheet } from '../components/staff/ReceiptPrintSheet';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { AppointmentStatus, StaffAppointmentItem } from '../types/hms';

type FilterTab = 'all' | AppointmentStatus;

export function StaffDashboard() {
  const { logout } = useAuth();
  const { showToast } = useToast();

  const [appointments, setAppointments] = useState<StaffAppointmentItem[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');

  // Modals
  const [addPatientOpen, setAddPatientOpen] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const [checkoutTarget, setCheckoutTarget] = useState<CheckoutTarget | null>(
    null
  );
  const [receiptToPrint, setReceiptToPrint] = useState<ReceiptData | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const fetchApptsFallback = useCallback(async () => {
    try {
      const res = await apiFetch<{ appts: StaffAppointmentItem[] }>(
        '/api/staff/patients'
      );
      setAppointments(res.appts || []);
    } catch {
      // 401 handled globally
    }
  }, []);

  useEffect(() => {
    fetchApptsFallback();
    let unmounted = false;
    let attempt = 0;

    const connect = () => {
      const token = getStoredToken();
      if (!token || unmounted) return;

      const ws = new WebSocket(buildWsUrl('/api/staff/patients'));
      socketRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setWsConnected(true);
        ws.send(JSON.stringify({ type: 'authenticate', token }));
        ws.send(JSON.stringify({ query: 'getAppts' }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.query === 'error' && msg.detail) {
            showToast(msg.detail, 'error', 'Action Blocked');
            return;
          }
          if (msg.query === 'updatedAppts' || Array.isArray(msg.appts)) {
            setAppointments(msg.appts || []);
          }
        } catch {
          // ignore malformed messages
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
  }, [fetchApptsFallback, logout, showToast]);

  const counts = useMemo(() => {
    const map: Record<FilterTab, number> = {
      all: appointments.length,
      waiting: 0,
      called: 0,
      ongoing: 0,
      done_consultation: 0,
      done: 0,
      future: 0,
    };
    for (const a of appointments) {
      if (a.appointment_status in map) {
        map[a.appointment_status] += 1;
      }
    }
    return map;
  }, [appointments]);

  const filteredAppointments = useMemo(() => {
    const term = search.trim().toLowerCase();
    return appointments.filter((item) => {
      if (filter !== 'all') {
        if (filter === 'done') {
          if (item.appointment_status !== 'done') return false;
        } else if (item.appointment_status !== filter) {
          return false;
        }
      }
      if (!term) return true;
      return (
        item.full_name.toLowerCase().includes(term) ||
        (item.contact || '').toLowerCase().includes(term) ||
        (item.complaints || '').toLowerCase().includes(term) ||
        (item.location || '').toLowerCase().includes(term)
      );
    });
  }, [appointments, filter, search]);

  const triggerPrintReceipt = useCallback((receipt: ReceiptData) => {
    setReceiptToPrint(receipt);
    window.setTimeout(() => {
      window.print();
    }, 100);
  }, []);

  const handleStatusUpdate = async (
    appointmentId: number | null,
    newStatus: AppointmentStatus
  ) => {
    if (!appointmentId) return;
    try {
      await apiFetch(`/api/staff/patients/${appointmentId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus }),
      });
      await fetchApptsFallback();
      showToast(`Appointment updated to ${newStatus.replace('_', ' ')}.`, 'success');
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : 'Failed to update status.',
        'error'
      );
    }
  };

  const handleWaivedComplete = async (item: StaffAppointmentItem) => {
    if (!item.appointment_id) return;
    try {
      await apiFetch(`/api/staff/patients/${item.appointment_id}/checkout`, {
        method: 'POST',
        body: JSON.stringify({
          payment_mode: 'waived',
          fees: 0,
          mark_done: true,
        }),
      });
      await fetchApptsFallback();
      showToast(`Completed waived consultation for ${item.full_name}.`, 'success');
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.detail : 'Failed to complete appointment.',
        'error'
      );
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      <Navbar
        wsConnected={wsConnected}
        subtitle="Reception Queue, Patient Registration & Billing"
      />

      <main className="no-print mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-6 space-y-5">
        {/* Top KPI Cards */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex items-center justify-between">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Total Active Queue
              </div>
              <div className="mt-1 text-2xl font-black text-slate-900">
                {counts.waiting + counts.called + counts.ongoing}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-sky-50 text-sky-600">
              <Users className="h-5 w-5" />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex items-center justify-between">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                With Doctor / Called
              </div>
              <div className="mt-1 text-2xl font-black text-orange-600">
                {counts.ongoing + counts.called}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-orange-50 text-orange-600">
              <UserCheck className="h-5 w-5" />
            </div>
          </div>

          <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 shadow-xs flex items-center justify-between">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-teal-800">
                Ready for Checkout
              </div>
              <div className="mt-1 text-2xl font-black text-teal-700">
                {counts.done_consultation}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-teal-100 text-teal-700">
              <CreditCard className="h-5 w-5" />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex items-center justify-between">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Future / Completed
              </div>
              <div className="mt-1 text-2xl font-black text-emerald-700">
                {counts.future} <span className="text-sm font-bold text-slate-400">/ {counts.done}</span>
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600">
              <Clock className="h-5 w-5" />
            </div>
          </div>
        </section>

        {/* Controls Panel */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setAddPatientOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-sky-700 transition cursor-pointer"
              >
                <UserPlus className="h-4 w-4" /> Add New Patient
              </button>

              <button
                type="button"
                onClick={() => setFinanceOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-emerald-700 transition cursor-pointer"
              >
                <IndianRupee className="h-4 w-4" /> Finance &amp; Billing
              </button>

              <button
                type="button"
                onClick={() => setLogsOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                <ClipboardList className="h-4 w-4 text-indigo-600" /> Consultation Logs
              </button>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, phone, city, complaint…"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-xs sm:text-sm focus:border-sky-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <span className="text-xs font-bold text-slate-500 mr-1">
              Filter Queue:
            </span>
            {(
              [
                ['all', `All (${counts.all})`],
                ['waiting', `Waiting (${counts.waiting})`],
                ['called', `Called (${counts.called})`],
                ['ongoing', `Ongoing (${counts.ongoing})`],
                ['done_consultation', `Ready for Checkout (${counts.done_consultation})`],
                ['done', `Completed (${counts.done})`],
                ['future', `Future (${counts.future})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  filter === key
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </section>

        {/* Appointments Table */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3 w-14">No.</th>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Age / Sex</th>
                  <th className="px-4 py-3">Case</th>
                  <th className="px-4 py-3">Fee / Payment</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Chief Complaints</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredAppointments.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-14 text-center text-sm text-slate-400"
                    >
                      No matching appointments found.
                    </td>
                  </tr>
                ) : (
                  filteredAppointments.map((item, idx) => {
                    const st = item.appointment_status;
                    const pStatus = (item.payment_status || 'pending').toLowerCase();
                    const feeNum = item.fees ?? 0;

                    return (
                      <tr
                        key={item.appointment_id ?? `${item.id}-${idx}`}
                        className="hover:bg-slate-50/80 transition"
                      >
                        <td className="px-4 py-3.5 text-xs font-bold text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-bold text-slate-900">
                            {item.full_name}
                          </div>
                          {(item.contact || item.location) && (
                            <div className="text-xs text-slate-400 mt-0.5">
                              {[item.contact, item.location]
                                .filter(Boolean)
                                .join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs font-medium text-slate-600 capitalize whitespace-nowrap">
                          {item.age} yrs
                          {item.gender ? ` / ${item.gender}` : ''}
                        </td>
                        <td className="px-4 py-3.5">
                          <CaseBadge caseType={item.case_type} />
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-slate-900">
                              ₹{feeNum.toFixed(0)}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                pStatus === 'paid'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : pStatus === 'waived'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {pStatus === 'paid'
                                ? `Paid (${(item.payment_mode || 'cash').toUpperCase()})`
                                : pStatus}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={st} />
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600 max-w-xs truncate">
                          {item.complaints || '--'}
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap space-x-1.5">
                          {st === 'called' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleStatusUpdate(item.appointment_id, 'ongoing')
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer"
                            >
                              <Play className="h-3 w-3" /> Mark Ongoing
                            </button>
                          )}

                          {st === 'done_consultation' &&
                            (pStatus === 'waived' ||
                            item.case_type === 'exclusive' ? (
                              <button
                                type="button"
                                onClick={() => handleWaivedComplete(item)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                                (Waived)
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  item.appointment_id &&
                                  setCheckoutTarget({
                                    appointment_id: item.appointment_id,
                                    patient_id: item.id,
                                    patient_name: item.full_name,
                                    case_type: item.case_type,
                                    fees: feeNum,
                                    appointment_status: st,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                <CreditCard className="h-3.5 w-3.5" /> Pay (₹
                                {feeNum.toFixed(0)}) &amp; Done
                              </button>
                            ))}

                          {st === 'future' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleStatusUpdate(item.appointment_id, 'waiting')
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              Mark Arrived
                            </button>
                          )}

                          {(st === 'waiting' || st === 'ongoing') && (
                            <button
                              type="button"
                              onClick={() =>
                                item.appointment_id &&
                                setCheckoutTarget({
                                  appointment_id: item.appointment_id,
                                  patient_id: item.id,
                                  patient_name: item.full_name,
                                  case_type: item.case_type,
                                  fees: feeNum,
                                  appointment_status: st,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-200 cursor-pointer"
                              title="Checkout early (requires override confirmation)"
                            >
                              Early Checkout
                            </button>
                          )}

                          {st === 'done' && pStatus === 'pending' && (
                            <button
                              type="button"
                              onClick={() =>
                                item.appointment_id &&
                                setCheckoutTarget({
                                  appointment_id: item.appointment_id,
                                  patient_id: item.id,
                                  patient_name: item.full_name,
                                  case_type: item.case_type,
                                  fees: feeNum,
                                  appointment_status: st,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
                            >
                              Collect ₹{feeNum.toFixed(0)}
                            </button>
                          )}

                          {st === 'done' && pStatus !== 'pending' && item.appointment_id && (
                            <button
                              type="button"
                              onClick={() =>
                                triggerPrintReceipt({
                                  invoice_no: `INV-${String(
                                    item.appointment_id
                                  ).padStart(4, '0')}`,
                                  appointment_id: item.appointment_id!,
                                  patient_name: item.full_name,
                                  case_type: item.case_type,
                                  fees: feeNum,
                                  payment_mode: item.payment_mode || 'cash',
                                  payment_status: pStatus,
                                  date: item.appointment_date || undefined,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <Printer className="h-3.5 w-3.5" /> Receipt
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Modals */}
      <AddPatientModal
        open={addPatientOpen}
        onClose={() => setAddPatientOpen(false)}
        onRegistered={fetchApptsFallback}
      />

      <CheckoutModal
        target={checkoutTarget}
        onClose={() => setCheckoutTarget(null)}
        onCompleted={(receipt, shouldPrint) => {
          fetchApptsFallback();
          if (shouldPrint) triggerPrintReceipt(receipt);
        }}
      />

      <FinanceModal
        open={financeOpen}
        onClose={() => setFinanceOpen(false)}
        onCollect={(target) => setCheckoutTarget(target)}
        onPrintReceipt={triggerPrintReceipt}
      />

      <LogsModal open={logsOpen} onClose={() => setLogsOpen(false)} />

      {/* Printable Receipt */}
      <ReceiptPrintSheet receipt={receiptToPrint} />
    </div>
  );
}
