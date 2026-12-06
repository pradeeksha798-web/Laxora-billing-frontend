"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import { amountInWords } from "@/lib/numberToWords";
import type { Business } from "@/components/InvoiceSheet";
import type { EstimateDto } from "@/components/EstimateForm";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const qtyText = (n: number) =>
  Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, "");

export default function EstimatePrintPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [estimate, setEstimate] = useState<EstimateDto | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ estimate: EstimateDto }>(`/api/estimates/${id}`)
      .then((r) => setEstimate(r.estimate))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Could not load the estimate"));
    api<{ business: Business }>("/api/business")
      .then((r) => setBusiness(r.business))
      .catch(() => {});
  }, [id]);

  if (error) return <div className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</div>;
  if (!estimate || !business) return <div className="p-8 text-gray-400">Loading estimate…</div>;

  const tax = Number(estimate.taxAmount);
  const exactTotal = Number(estimate.total);
  const total = Math.round(exactTotal);
  const roundOff = round2(total - exactTotal);
  const rateSet = new Set(estimate.items.map((l) => Number(l.taxRate)));
  const halfRate = rateSet.size === 1 ? [...rateSet][0] / 2 : null;
  const open = estimate.status === "OPEN";

  const shareText = [
    `*${business.name}*`,
    `Estimate ${estimate.estimateNumber} · ${formatDate(estimate.estimateDate)}`,
    `Amount: ${formatMoney(total)}`,
    estimate.validUntil ? `Valid until ${formatDate(estimate.validUntil)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const phone = (estimate.party?.phone ?? "").replace(/\D/g, "");
  const waLink = `https://wa.me/${phone.length === 10 ? "91" + phone : phone}?text=${encodeURIComponent(shareText)}`;

  return (
    <div className="mx-auto max-w-3xl">
      <style>{`
        @media print {
          aside, .no-print { display: none !important; }
          main { padding: 0 !important; }
          body { background: white !important; }
          .invoice-sheet { border: none !important; box-shadow: none !important; }
        }
      `}</style>

      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <button onClick={() => router.push("/estimates")} className="btn-secondary">
          ← Estimates
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {open ? (
            <>
              <Link href={`/estimates/${estimate.id}/edit`} className="btn-secondary">
                ✏️ Edit
              </Link>
              <Link href={`/invoices/new?fromEstimate=${estimate.id}`} className="btn-secondary">
                🧾 Convert to Invoice
              </Link>
            </>
          ) : (
            <span className="rounded bg-green-50 px-2 py-1 text-sm font-semibold text-green-700">
              Invoiced as{" "}
              {estimate.invoiceId ? (
                <Link href={`/invoices/${estimate.invoiceId}/print`} className="underline">
                  {estimate.invoiceNumber}
                </Link>
              ) : (
                estimate.invoiceNumber
              )}
            </span>
          )}
          {phone && (
            <a href={waLink} target="_blank" rel="noreferrer" className="btn-secondary">
              WhatsApp
            </a>
          )}
          <button onClick={() => window.print()} className="btn-primary">
            🖨️ Print / Save as PDF
          </button>
        </div>
      </div>

      <div className="invoice-sheet rounded-xl border border-gray-300 bg-white p-8 text-[13px] leading-relaxed text-gray-900">
        <div className="border-b-2 border-gray-800 pb-4 text-center">
          <h1 className="text-2xl font-extrabold uppercase tracking-wide">{business.name}</h1>
          {business.address && <p className="mt-1">{business.address}</p>}
          <p>
            {business.phone && <>Ph: {business.phone}</>}
            {business.phone && business.email && " · "}
            {business.email}
          </p>
          {business.gstin && <p className="font-semibold">GSTIN: {business.gstin}</p>}
        </div>

        <p className="border-b border-gray-300 py-1.5 text-center text-sm font-bold uppercase tracking-widest">
          Estimate / Quotation
        </p>

        <div className="flex justify-between gap-6 border-b border-gray-300 py-3">
          <div>
            <p className="text-xs font-semibold uppercase text-gray-500">Estimate For</p>
            <p className="text-base font-bold">{estimate.party?.name}</p>
            {estimate.party?.billingAddress && <p>{estimate.party.billingAddress}</p>}
            {estimate.party?.phone && <p>Ph: {estimate.party.phone}</p>}
            {estimate.party?.gstin && <p>GSTIN: {estimate.party.gstin}</p>}
          </div>
          <div className="text-right">
            <p>
              <span className="text-gray-500">Estimate No: </span>
              <span className="font-bold">{estimate.estimateNumber}</span>
            </p>
            <p>
              <span className="text-gray-500">Date: </span>
              <span className="font-semibold">{formatDate(estimate.estimateDate)}</span>
            </p>
            {estimate.validUntil && (
              <p>
                <span className="text-gray-500">Valid Until: </span>
                <span className="font-semibold">{formatDate(estimate.validUntil)}</span>
              </p>
            )}
          </div>
        </div>

        <table className="mt-3 w-full border-collapse text-[11px]">
          <thead>
            <tr className="border-b-2 border-gray-800 text-left uppercase">
              <th className="py-2 pr-1">#</th>
              <th className="py-2 pr-2">Description</th>
              <th className="py-2 pr-2 text-center">GST</th>
              <th className="py-2 pr-2 text-right">Qty</th>
              <th className="py-2 pr-2 text-right">
                Rate<br />
                <span className="font-normal normal-case">(Incl. Tax)</span>
              </th>
              <th className="py-2 pr-2 text-right">Rate</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {estimate.items.map((l, i) => {
              const exRate = Number(l.rate);
              const gst = Number(l.taxRate);
              return (
                <tr key={i} className="border-b border-gray-200 align-top">
                  <td className="py-1.5 pr-1">{i + 1}</td>
                  <td className="py-1.5 pr-2 font-medium">{l.description}</td>
                  <td className="py-1.5 pr-2 text-center">{gst}%</td>
                  <td className="py-1.5 pr-2 text-right">{qtyText(Number(l.quantity))}</td>
                  <td className="py-1.5 pr-2 text-right">{formatMoney(round2(exRate * (1 + gst / 100)))}</td>
                  <td className="py-1.5 pr-2 text-right">{formatMoney(exRate)}</td>
                  <td className="py-1.5 text-right">{formatMoney(l.amount)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="mt-3 flex justify-end">
          <table className="w-80 text-sm">
            <tbody>
              <tr>
                <td className="py-0.5 text-gray-500">Taxable Value</td>
                <td className="py-0.5 text-right">{formatMoney(estimate.subtotal)}</td>
              </tr>
              {Number(estimate.discount) > 0 && (
                <tr>
                  <td className="py-0.5 text-gray-500">Discount</td>
                  <td className="py-0.5 text-right">− {formatMoney(estimate.discount)}</td>
                </tr>
              )}
              {tax > 0 && (
                <>
                  <tr>
                    <td className="py-0.5 text-gray-500">CGST{halfRate != null ? ` @ ${halfRate}%` : ""}</td>
                    <td className="py-0.5 text-right">{formatMoney(tax / 2)}</td>
                  </tr>
                  <tr>
                    <td className="py-0.5 text-gray-500">SGST{halfRate != null ? ` @ ${halfRate}%` : ""}</td>
                    <td className="py-0.5 text-right">{formatMoney(tax / 2)}</td>
                  </tr>
                </>
              )}
              {Math.abs(roundOff) >= 0.005 && (
                <tr>
                  <td className="py-0.5 text-gray-500">Round Off</td>
                  <td className="py-0.5 text-right">
                    {roundOff > 0 ? "+" : "−"} {formatMoney(Math.abs(roundOff))}
                  </td>
                </tr>
              )}
              <tr className="border-t-2 border-gray-800 text-base font-extrabold">
                <td className="py-1.5">Estimated Total</td>
                <td className="py-1.5 text-right">{formatMoney(total)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="mt-3 border-t border-gray-300 pt-2 text-sm">
          <span className="text-gray-500">Amount in words: </span>
          <span className="font-semibold italic">{amountInWords(total)}</span>
        </p>

        {estimate.notes && (
          <p className="mt-2 text-sm">
            <span className="text-gray-500">Notes: </span>
            {estimate.notes}
          </p>
        )}

        <div className="mt-10 flex items-end justify-between">
          <p className="text-xs text-gray-500">
            This is an estimate, not a tax invoice. Prices and availability are subject to change.
          </p>
          <div className="text-center">
            <div className="mb-1 h-10 w-44 border-b border-gray-400" />
            <p className="text-xs font-semibold">For {business.name}</p>
            <p className="text-[10px] text-gray-500">Authorised Signatory</p>
          </div>
        </div>
      </div>
    </div>
  );
}
