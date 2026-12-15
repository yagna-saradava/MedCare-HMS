import type { ReceiptData } from './CheckoutModal';

export function ReceiptPrintSheet({ receipt }: { receipt: ReceiptData | null }) {
  if (!receipt) return null;

  return (
    <div className="hidden print:block print-only-root">
      <div className="mx-auto max-w-[460px] border-2 border-dashed border-black p-6 font-sans text-black">
        <div className="text-center border-b-2 border-black pb-3 mb-4">
          <h2 className="text-lg font-extrabold tracking-tight">
            SATOPATH GASTRO &amp; LIVER CLINIC
          </h2>
          <p className="text-[11px] mt-0.5">
            1st Floor, Mangala Main Road, Rajkot - 360 002
          </p>
          <p className="text-[11px]">Tel: 0281-2483771 | M: 81281 95598</p>
          <h3 className="mt-2 text-xs font-extrabold uppercase tracking-widest">
            Patient Payment Receipt
          </h3>
        </div>

        <table className="w-full text-xs mb-4">
          <tbody>
            <tr>
              <td className="py-1 font-bold">Invoice #:</td>
              <td className="py-1 text-right font-mono-code font-bold">
                {receipt.invoice_no}
              </td>
            </tr>
            <tr>
              <td className="py-1 font-bold">Date:</td>
              <td className="py-1 text-right">
                {new Date(receipt.date || Date.now()).toLocaleString('en-IN', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </td>
            </tr>
            <tr>
              <td className="py-1 font-bold">Patient:</td>
              <td className="py-1 text-right font-bold">
                {receipt.patient_name}
              </td>
            </tr>
            <tr>
              <td className="py-1 font-bold">Case Type:</td>
              <td className="py-1 text-right uppercase">
                {receipt.case_type || 'General'}
              </td>
            </tr>
            <tr>
              <td className="py-1 font-bold">Consultant:</td>
              <td className="py-1 text-right">Dr. Vimal B. Saradava</td>
            </tr>
          </tbody>
        </table>

        <div className="border-y border-black py-3 mb-5 text-xs space-y-1">
          <div className="flex justify-between font-bold text-sm">
            <span>Consultation Fees:</span>
            <span>₹{receipt.fees.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-[11px] text-neutral-700">
            <span>Payment Mode / Status:</span>
            <span>
              {receipt.payment_mode.toUpperCase()} /{' '}
              {receipt.payment_status.toUpperCase()}
            </span>
          </div>
        </div>

        <div className="flex justify-between items-end pt-6 text-[11px]">
          <span>Thank you for visiting!</span>
          <div className="w-36 border-t border-black pt-1 text-center font-bold">
            Authorized Signatory
          </div>
        </div>
      </div>
    </div>
  );
}
