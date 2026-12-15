import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, IndianRupee, Printer, Search, X } from 'lucide-react';
import { apiFetch } from '../../api/client';
import type {
  FinanceSummaryResponse,
  FinanceTransaction,
} from '../../types/hms';
import { StatusBadge } from '../common/StatusBadge';
import type { CheckoutTarget, ReceiptData } from './CheckoutModal';

interface FinanceModalProps {
  open: boolean;
  onClose: () => void;
  onCollect: (target: CheckoutTarget) => void;
  onPrintReceipt: (receipt: ReceiptData) => void;
}

export function FinanceModal({
  open,
  onClose,
  onCollect,
  onPrintReceipt,
}: FinanceModalProps) {
  const [timeframe, setTimeframe] = useState<'all' | 'month' | 'week' | 'today'>(
    'all'
  );
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<FinanceSummaryResponse | null>(null);

  const loadSummary = useCallback(async (tf: 'all' | 'month' | 'week' | 'today') => {
    setLoading(true);
    try {
      const res = await apiFetch<FinanceSummaryResponse>(
        `/api/staff/finance/summary?timeframe=${tf}`
      );
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadSummary(timeframe);
    }
  }, [open, timeframe, loadSummary]);

  const filteredTx = useMemo(() => {
    const txs = data?.transactions || [];
    const term = search.trim().toLowerCase();
    if (!term) return txs;
    return txs.filter(
      (tx) =>
        tx.patient_name.toLowerCase().includes(term) ||
        tx.invoice_no.toLowerCase().includes(term) ||
        tx.case_type.toLowerCase().includes(term) ||
        tx.payment_mode.toLowerCase().includes(term)
    );
  }, [data, search]);

  if (!open) return null;

  const summary = data?.summary;
  const modes = summary?.payment_modes || {};

  const exportCsv = () => {
    const headers = [
      'Invoice',
      'Date',
      'Patient',
      'Case',
      'Fees',
      'Mode',
      'PaymentStatus',
      'ApptStatus',
    ];
    const rows = filteredTx.map((tx: FinanceTransaction) => [
      tx.invoice_no,
      tx.date,
      `"${tx.patient_name.replace(/"/g, '""')}"`,
      tx.case_type,
      tx.fees.toFixed(2),
      tx.payment_mode,
      tx.payment_status,
      tx.appointment_status,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medcare-finance-${timeframe}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="no-print fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
      <div className="w-full max-w-6xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700">
              <IndianRupee className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                Clinic Finance &amp; Revenue Ledger
              </h2>
              <p className="text-xs text-slate-500">
                Real-time collections across Cash, UPI, Card, and Waived cases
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

        <div className="p-6 overflow-y-auto space-y-5">
          {/* KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 p-4 text-white shadow-sm">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-100">
                Selected Period Revenue
              </div>
              <div className="mt-1 text-2xl font-black">
                ₹{(summary?.total_revenue ?? 0).toLocaleString('en-IN')}
              </div>
              <div className="mt-1 text-xs text-emerald-100">
                {summary?.total_transactions ?? 0} Cases
                {(summary?.pending_revenue ?? 0) > 0
                  ? ` • ₹${summary?.pending_revenue.toLocaleString('en-IN')} Due`
                  : ''}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Today&apos;s Collection
              </div>
              <div className="mt-1 text-2xl font-black text-emerald-600">
                ₹{(summary?.today_revenue ?? 0).toLocaleString('en-IN')}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                30-Day: ₹{(summary?.month_revenue ?? 0).toLocaleString('en-IN')}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Case Breakdown
              </div>
              <div className="mt-1 text-sm font-extrabold text-slate-900">
                New: {summary?.new_cases.count ?? 0} | Old:{' '}
                {summary?.old_cases.count ?? 0} | Excl:{' '}
                {summary?.exclusive_cases.count ?? 0}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                New ₹{(summary?.new_cases.revenue ?? 0).toLocaleString('en-IN')} •
                Old ₹{(summary?.old_cases.revenue ?? 0).toLocaleString('en-IN')}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Payment Channels
              </div>
              <div className="mt-1 text-xs font-bold text-slate-800 space-y-0.5">
                <div>
                  Cash: ₹{(modes.cash?.amount ?? 0).toLocaleString('en-IN')} • UPI: ₹
                  {(modes.upi?.amount ?? 0).toLocaleString('en-IN')}
                </div>
                <div className="text-slate-500 font-medium">
                  Card: ₹{(modes.card?.amount ?? 0).toLocaleString('en-IN')} •
                  Pending: {modes.pending?.count ?? 0}
                </div>
              </div>
            </div>
          </div>

          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'All Time'],
                  ['month', 'This Month'],
                  ['week', 'This Week'],
                  ['today', 'Today'],
                ] as const
              ).map(([tf, label]) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    timeframe === tf
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search patient or INV#…"
                  className="rounded-xl border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={exportCsv}
                disabled={filteredTx.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="rounded-xl border border-slate-200 overflow-x-auto max-h-[45vh]">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-3.5 py-2.5">Invoice #</th>
                  <th className="px-3.5 py-2.5">Date &amp; Time</th>
                  <th className="px-3.5 py-2.5">Patient</th>
                  <th className="px-3.5 py-2.5">Case</th>
                  <th className="px-3.5 py-2.5">Fee</th>
                  <th className="px-3.5 py-2.5">Mode</th>
                  <th className="px-3.5 py-2.5">Payment</th>
                  <th className="px-3.5 py-2.5">Appt Status</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      Loading transactions…
                    </td>
                  </tr>
                ) : filteredTx.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      No billing transactions in this period.
                    </td>
                  </tr>
                ) : (
                  filteredTx.map((tx) => (
                    <tr key={tx.appointment_id} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2.5 font-mono-code font-bold text-sky-700">
                        {tx.invoice_no}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-500 whitespace-nowrap">
                        {new Date(tx.date).toLocaleString('en-IN', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="px-3.5 py-2.5 font-bold text-slate-900">
                        {tx.patient_name}
                      </td>
                      <td className="px-3.5 py-2.5 capitalize font-semibold">
                        {tx.case_type}
                      </td>
                      <td className="px-3.5 py-2.5 font-extrabold text-slate-900">
                        ₹{tx.fees.toFixed(2)}
                      </td>
                      <td className="px-3.5 py-2.5 uppercase font-semibold text-slate-600">
                        {tx.payment_mode}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            tx.payment_status === 'paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : tx.payment_status === 'waived'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {tx.payment_status}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <StatusBadge status={tx.appointment_status} />
                      </td>
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1.5">
                        {tx.payment_status === 'pending' &&
                          tx.appointment_status === 'done_consultation' && (
                            <button
                              type="button"
                              onClick={() =>
                                onCollect({
                                  appointment_id: tx.appointment_id,
                                  patient_id: tx.patient_id,
                                  patient_name: tx.patient_name,
                                  case_type: tx.case_type,
                                  fees: tx.fees,
                                  appointment_status: tx.appointment_status,
                                })
                              }
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              Collect
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() =>
                            onPrintReceipt({
                              invoice_no: tx.invoice_no,
                              appointment_id: tx.appointment_id,
                              patient_name: tx.patient_name,
                              case_type: tx.case_type,
                              fees: tx.fees,
                              payment_mode: tx.payment_mode,
                              payment_status: tx.payment_status,
                              date: tx.date,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Printer className="h-3 w-3" /> Receipt
                        </button>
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
