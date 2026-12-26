"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, downloadFile } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import PageHeader from "@/components/PageHeader";

// Daily closing report: bills closed each day, how each was paid, and every
// movement of money, with an Excel download. The same file is used in the shop
// app and the admin panel; the backend works out every figure.

const MODES = ["CASH", "BANK", "UPI", "CARD", "CHEQUE", "OTHER"] as const;
type Mode = (typeof MODES)[number];
type ByMode = Record<Mode, number>;
const modeLabel: Record<Mode, string> = {
  CASH: "Cash",
  BANK: "Bank",
  UPI: "UPI",
  CARD: "Card",
  CHEQUE: "Cheque",
  OTHER: "Other",
};

type Totals = {
  closedCount: number;
  closedValue: number;
  received: ByMode;
  receivedTotal: number;
  paidOut: number;
  expenses: number;
};
type Day = Totals & { day: string };
type ClosedBill = {
  invoiceId: string;
  invoiceNumber: string;
  invoiceDate: string;
  closedAt: string;
  party: string;
  total: number;
  returned: number;
  charges: number;
  receivedTotal: number;
  refunded: number;
  payments: { date: string; mode: Mode; amount: number }[];
};
type Txn = {
  id: string;
  date: string;
  kind: "RECEIPT" | "PAYMENT" | "EXPENSE" | "DEPOSIT" | "WITHDRAWAL";
  mode: Mode;
  party: string | null;
  bills: { number: string; amount: number }[];
  onAccount: number;
  purpose: string | null;
  notes: string | null;
  in: number;
  out: number;
  transfer: number;
};
type Audit = {
  shop: string;
  from: string;
  to: string;
  days: Day[];
  totals: Totals;
  closedBills: ClosedBill[];
  transactions: Txn[];
};
type View = "days" | "bills" | "receipts" | "all";

const kindLabel: Record<Txn["kind"], string> = {
  RECEIPT: "Received",
  PAYMENT: "Paid out",
  EXPENSE: "Expense",
  DEPOSIT: "Cash → Bank",
  WITHDRAWAL: "Bank → Cash",
};

// Calendar days in Indian time, the way the report groups them.
const istDay = (offset = 0) =>
  new Date(Date.now() + 5.5 * 3600_000 + offset * 86400_000).toISOString().slice(0, 10);
const dayText = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const dateText = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
const timeText = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
const money = (n: number) => (n ? formatMoney(n) : "—");

function billsText(t: Txn): string {
  const many = t.bills.length > 1 || (t.bills.length > 0 && t.onAccount > 0);
  return [
    ...t.bills.map((b) => (many ? `${b.number} (${formatMoney(b.amount)})` : b.number)),
    ...(t.onAccount > 0 ? [many ? `On account (${formatMoney(t.onAccount)})` : "On account"] : []),
  ].join(", ");
}

export default function DailyAuditView({
  endpoint,
  billHref,
}: {
  // API path of the report, without the query string.
  endpoint: string;
  billHref: (invoiceId: string) => string;
}) {
  const [from, setFrom] = useState(istDay());
  const [to, setTo] = useState(istDay());
  const [view, setView] = useState<View>("bills");
  const [data, setData] = useState<Audit | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const rangeError = !from || !to ? "Choose both dates." : to < from ? "The end date is before the start date." : "";
  const query = `from=${from}&to=${to}`;

  useEffect(() => {
    if (rangeError) return;
    // Ignore a slow reply for dates (or a shop) that are no longer selected.
    let current = true;
    setLoading(true);
    setError("");
    setData(null);
    api<Audit>(`${endpoint}?${query}`)
      .then((r) => current && setData(r))
      .catch((e) => current && setError(e instanceof Error ? e.message : "Could not load the report"))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [endpoint, query, rangeError]);

  async function download() {
    if (!data) return;
    setDownloading(true);
    setError("");
    try {
      const shop = data.shop.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "shop";
      const period = from === to ? from : `${from}-to-${to}`;
      await downloadFile(`${endpoint}?${query}&format=xlsx`, `Daily-Closing-${shop}-${period}.xlsx`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not download the Excel file");
    } finally {
      setDownloading(false);
    }
  }

  const monthStart = `${istDay().slice(0, 7)}-01`;
  const presets: [string, string, string][] = [
    ["Today", istDay(), istDay()],
    ["Yesterday", istDay(-1), istDay(-1)],
    ["Last 7 days", istDay(-6), istDay()],
    ["This month", monthStart, istDay()],
  ];

  const receipts = data?.transactions.filter((t) => t.kind === "RECEIPT") ?? [];
  const tabs: [View, string][] = [
    ["bills", `Closed bills (${data?.closedBills.length ?? 0})`],
    ["receipts", `Payments received (${receipts.length})`],
    ["all", `All transactions (${data?.transactions.length ?? 0})`],
    ["days", "Day by day"],
  ];
  // Cash is always shown; other modes only when they were used.
  const usedModes = MODES.filter((m) => m === "CASH" || data?.totals.received[m]);

  const empty = (cols: number, text: string) => (
    <tr>
      <td className="table-td text-gray-400" colSpan={cols}>
        {text}
      </td>
    </tr>
  );

  return (
    <div>
      <PageHeader
        title="Daily Closing"
        action={
          <button className="btn-primary" onClick={download} disabled={!data || downloading}>
            {downloading ? "Preparing…" : "⬇ Download Excel"}
          </button>
        }
      />

      <div className="card mb-6 flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="audit-from">From</label>
          <input id="audit-from" type="date" className="input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="audit-to">To</label>
          <input id="audit-to" type="date" className="input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          {presets.map(([label, f, t]) => (
            <button
              key={label}
              onClick={() => {
                setFrom(f);
                setTo(t);
              }}
              className={`rounded-lg px-3 py-2 text-sm font-medium ${
                from === f && to === t ? "bg-brand text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {(rangeError || error) && (
        <div className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{rangeError || error}</div>
      )}
      {loading && <div className="p-8 text-gray-400">Loading…</div>}

      {data && !rangeError && (
        <>
          <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="card">
              <p className="text-sm text-gray-500">Bills closed</p>
              <p className="mt-1 text-2xl font-bold">{data.totals.closedCount}</p>
              <p className="text-sm text-gray-500">worth {formatMoney(data.totals.closedValue)}</p>
            </div>
            <div className="card">
              <p className="text-sm text-gray-500">Payments received</p>
              <p className="mt-1 text-2xl font-bold text-green-700">{formatMoney(data.totals.receivedTotal)}</p>
              <p className="text-sm text-gray-500">
                {usedModes.map((m) => `${modeLabel[m]} ${formatMoney(data.totals.received[m])}`).join(" · ")}
              </p>
            </div>
            <div className="card">
              <p className="text-sm text-gray-500">Money paid out</p>
              <p className="mt-1 text-2xl font-bold text-red-600">
                {formatMoney(data.totals.paidOut + data.totals.expenses)}
              </p>
              <p className="text-sm text-gray-500">
                Payments {formatMoney(data.totals.paidOut)} · Expenses {formatMoney(data.totals.expenses)}
              </p>
            </div>
          </div>

          <div className="mb-3 flex flex-wrap gap-2">
            {tabs.map(([v, label]) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                  view === v ? "bg-brand text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {view === "bills" && (
            <p className="mb-3 text-sm text-gray-500">
              Sale bills whose balance became zero in this period. “How it was paid” lists every
              payment on the bill, including any taken on earlier days.
            </p>
          )}

          <div className="card overflow-x-auto p-0">
            <table className="w-full">
              {view === "bills" && (
                <>
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="table-th">Closed</th>
                      <th className="table-th">Bill</th>
                      <th className="table-th">Customer</th>
                      <th className="table-th text-right">Bill value</th>
                      <th className="table-th text-right">Received</th>
                      <th className="table-th">How it was paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.closedBills.length === 0 && empty(6, "No bills were closed in this period.")}
                    {data.closedBills.map((b) => (
                      <tr key={b.invoiceId} className="align-top">
                        <td className="table-td whitespace-nowrap">
                          {dateText(b.closedAt)}
                          <div className="text-xs text-gray-400">{timeText(b.closedAt)}</div>
                        </td>
                        <td className="table-td whitespace-nowrap">
                          <Link href={billHref(b.invoiceId)} className="font-semibold text-brand hover:underline">
                            {b.invoiceNumber}
                          </Link>
                          <div className="text-xs text-gray-400">dated {dateText(b.invoiceDate)}</div>
                        </td>
                        <td className="table-td">{b.party}</td>
                        <td className="table-td text-right">
                          {formatMoney(b.total)}
                          {b.returned > 0 && (
                            <div className="text-xs text-gray-400">Returned {formatMoney(b.returned)}</div>
                          )}
                          {b.charges > 0 && (
                            <div className="text-xs text-gray-400">Charges {formatMoney(b.charges)}</div>
                          )}
                        </td>
                        <td className="table-td text-right font-semibold text-green-700">
                          {formatMoney(b.receivedTotal)}
                          {b.refunded > 0 && (
                            <div className="text-xs font-normal text-red-600">Refunded {formatMoney(b.refunded)}</div>
                          )}
                        </td>
                        <td className="table-td whitespace-nowrap">
                          {b.payments.length === 0 && <span className="text-gray-400">No payment</span>}
                          {b.payments.map((p, i) => (
                            <div key={i}>
                              <span className="font-medium">{modeLabel[p.mode]}</span> {formatMoney(p.amount)}
                              <span className="text-xs text-gray-400"> · {dateText(p.date)}</span>
                            </div>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}

              {(view === "receipts" || view === "all") && (
                <>
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="table-th">Date</th>
                      {view === "all" && <th className="table-th">Type</th>}
                      <th className="table-th">{view === "all" ? "Party" : "Received from"}</th>
                      <th className="table-th">Bill</th>
                      <th className="table-th">Mode</th>
                      <th className="table-th">Details</th>
                      <th className="table-th text-right">{view === "all" ? "Money in" : "Amount"}</th>
                      {view === "all" && <th className="table-th text-right">Money out</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {(view === "all" ? data.transactions : receipts).length === 0 &&
                      empty(view === "all" ? 8 : 6, "Nothing recorded in this period.")}
                    {(view === "all" ? data.transactions : receipts).map((t) => (
                      <tr key={t.id} className="align-top">
                        <td className="table-td whitespace-nowrap">
                          {dateText(t.date)}
                          <div className="text-xs text-gray-400">{timeText(t.date)}</div>
                        </td>
                        {view === "all" && <td className="table-td whitespace-nowrap">{kindLabel[t.kind]}</td>}
                        <td className="table-td">{t.party ?? "—"}</td>
                        <td className="table-td">{billsText(t) || "—"}</td>
                        <td className="table-td">{t.transfer ? "—" : modeLabel[t.mode]}</td>
                        <td className="table-td text-gray-500">
                          {[t.transfer ? `${formatMoney(t.transfer)} moved` : t.purpose, t.notes]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </td>
                        <td className="table-td text-right font-semibold text-green-700">{money(t.in)}</td>
                        {view === "all" && (
                          <td className="table-td text-right font-semibold text-red-600">{money(t.out)}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </>
              )}

              {view === "days" && (
                <>
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="table-th">Date</th>
                      <th className="table-th text-right">Bills closed</th>
                      <th className="table-th text-right">Closed value</th>
                      {usedModes.map((m) => (
                        <th key={m} className="table-th text-right">{modeLabel[m]}</th>
                      ))}
                      <th className="table-th text-right">Total received</th>
                      <th className="table-th text-right">Paid out</th>
                      <th className="table-th text-right">Expenses</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.days.length === 0 && empty(6 + usedModes.length, "Nothing recorded in this period.")}
                    {data.days.length > 0 &&
                      [...data.days, { ...data.totals, day: "" }].map((d) => (
                        <tr key={d.day || "total"} className={d.day ? "" : "bg-gray-50 font-semibold"}>
                          <td className="table-td whitespace-nowrap">{d.day ? dayText(d.day) : "Total"}</td>
                          <td className="table-td text-right">{d.closedCount}</td>
                          <td className="table-td text-right">{money(d.closedValue)}</td>
                          {usedModes.map((m) => (
                            <td key={m} className="table-td text-right">{money(d.received[m])}</td>
                          ))}
                          <td className="table-td text-right font-semibold text-green-700">{money(d.receivedTotal)}</td>
                          <td className="table-td text-right text-red-600">{money(d.paidOut)}</td>
                          <td className="table-td text-right text-red-600">{money(d.expenses)}</td>
                        </tr>
                      ))}
                  </tbody>
                </>
              )}
            </table>
          </div>
        </>
      )}
    </div>
  );
}
