"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, downloadFile } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import PageHeader from "@/components/PageHeader";

// Daily closing sheet: what was collected less commission, returns and expenses,
// the cash and bank accounts from opening to closing, their entries with a
// running balance, the receipts and the bills closed, with an Excel download. The same file is used in the shop app and the
// admin panel; the backend works out every figure.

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
  commission: number;
  returns: number;
  expenses: number;
  netCollection: number;
  paidOut: number;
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
  commission: number;
  expenses: number;
  net: number;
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
type Account = {
  opening: number | null;
  received: number;
  transferIn: number;
  commission: number;
  returns: number;
  expenses: number;
  paidOut: number;
  transferOut: number;
  correction: number;
  closing: number | null;
  entries: {
    txnId: string | null;
    date: string;
    in: number;
    out: number;
    balance: number | null;
  }[];
};
// `paid` left the cash or bank; `adjusted` only came off the customer's bill.
type Deduction = {
  id: string;
  date: string;
  group: "COMMISSION" | "RETURN" | "EXPENSE";
  label: string;
  party: string | null;
  bill: string | null;
  notes: string | null;
  mode: Mode | null;
  paid: number;
  adjusted: number;
};
type Audit = {
  shop: string;
  from: string;
  to: string;
  days: Day[];
  totals: Totals;
  cash: Account;
  bank: Account;
  cashCountedFrom: string | null;
  bankOpeningSet: boolean;
  adjusted: { returns: number; charges: number };
  deductions: Deduction[];
  closedBills: ClosedBill[];
  transactions: Txn[];
};
type View = "cash" | "bank" | "receipts" | "deductions" | "bills" | "days";

const kindLabel: Record<Txn["kind"], string> = {
  RECEIPT: "Received",
  PAYMENT: "Paid out",
  EXPENSE: "Expense",
  DEPOSIT: "Deposited to bank",
  WITHDRAWAL: "Drawn from bank",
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
// Commission and refunds are named as such, not as a plain expense or payment.
const typeText = (t: Txn) =>
  /commission/i.test(t.purpose ?? "")
    ? "Commission"
    : t.purpose === "Sales Return Refund"
    ? "Return refund"
    : t.purpose === "Expense"
    ? "Expense"
    : kindLabel[t.kind];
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
  setupLinks = false,
}: {
  // API path of the report, without the query string.
  endpoint: string;
  billHref: (invoiceId: string) => string;
  // Shop app only: link to the pages where the opening balances are entered.
  setupLinks?: boolean;
}) {
  const [from, setFrom] = useState(istDay());
  const [to, setTo] = useState(istDay());
  const [view, setView] = useState<View>("cash");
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
      .then((r) => {
        if (!r.cash || !r.bank || !r.deductions) throw new Error("This page needs the latest backend. Deploy the backend, then reload.");
        if (current) setData(r);
      })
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
  const tabs: [View, string, number | null][] = [
    ["cash", "Cash book", data?.cash.entries.length ?? 0],
    ["bank", "Bank book", data?.bank.entries.length ?? 0],
    ["receipts", "Payments received", receipts.length],
    ["deductions", "Commission, returns & expenses", data?.deductions.length ?? 0],
    ["bills", "Closed bills", data?.closedBills.length ?? 0],
    ["days", "Day by day", null],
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
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-800">{data.shop}</h2>
            <p className="text-sm font-medium text-slate-500">
              {from === to ? dayText(from) : `${dayText(from)} to ${dayText(to)}`}
            </p>
          </div>

          <NetCollection data={data} />

          <Statement
            data={data}
            cashNote={
              data.cashCountedFrom === null ? (
                <>
                  Opening cash has not been entered, so the cash balance cannot be shown.
                  {setupLinks && <SetupLink href="/cash-balance">Enter opening cash</SetupLink>}
                </>
              ) : data.cash.opening === null && data.cashCountedFrom <= to ? (
                <>Cash is counted from {dayText(data.cashCountedFrom)}; earlier entries have no balance.</>
              ) : data.cash.opening === null ? (
                <>Cash is counted from {dayText(data.cashCountedFrom)}, after this period.</>
              ) : null
            }
            bankNote={
              !data.bankOpeningSet ? (
                <>
                  No opening bank balance has been entered, so the bank starts from zero.
                  {setupLinks && <SetupLink href="/settings">Enter it in Settings</SetupLink>}
                </>
              ) : (data.bank.closing ?? 0) < 0 ? (
                <>
                  The bank balance is below zero: more has been recorded as paid from the bank than received
                  into it. Check the opening bank balance and any missing bank receipts.
                  {setupLinks && <SetupLink href="/settings">Open Settings</SetupLink>}
                </>
              ) : null
            }
          />

          <div className="flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist">
            {tabs.map(([v, label, count]) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold ${
                  view === v
                    ? "border-brand text-brand"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {label}
                {count !== null && <span className="ml-1.5 font-normal text-slate-400">{count}</span>}
              </button>
            ))}
          </div>

          {view === "bills" && (
            <p className="mt-3 text-sm text-gray-500">
              Sale bills whose balance became zero in this period. “How it was paid” lists every
              payment on the bill, including any taken on earlier days.
            </p>
          )}

          <div className="card mt-4 overflow-x-auto p-0">
            <table className="w-full">
              {(view === "cash" || view === "bank") && (
                <BookRows book={view} account={data[view]} transactions={data.transactions} />
              )}

              {view === "deductions" && <DeductionRows rows={data.deductions} />}

              {view === "bills" && (
                <>
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="table-th">Closed</th>
                      <th className="table-th">Bill</th>
                      <th className="table-th">Customer</th>
                      <th className="table-th text-right">Bill value</th>
                      <th className="table-th text-right">Received</th>
                      <th className="table-th text-right">Given from bill</th>
                      <th className="table-th text-right">Net</th>
                      <th className="table-th">How it was paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.closedBills.length === 0 && empty(8, "No bills were closed in this period.")}
                    {data.closedBills.map((b) => (
                      <tr key={b.invoiceId} className="align-top">
                        <WhenCell iso={b.closedAt} />
                        <td className="table-td whitespace-nowrap">
                          <Link href={billHref(b.invoiceId)} className="font-semibold text-brand hover:underline">
                            {b.invoiceNumber}
                          </Link>
                          <div className="text-xs text-gray-400">dated {dateText(b.invoiceDate)}</div>
                        </td>
                        <td className="table-td">{b.party}</td>
                        <td className="table-td whitespace-nowrap text-right">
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
                        </td>
                        <td className="table-td whitespace-nowrap text-right">
                          {!b.commission && !b.refunded && !b.expenses && <span className="text-slate-300">—</span>}
                          {(
                            [["Commission", b.commission], ["Return refund", b.refunded], ["Expenses", b.expenses]] as const
                          ).map(([label, n]) =>
                            n ? (
                              <div key={label}>
                                <span className="text-xs text-gray-400">{label}</span>{" "}
                                <span className="text-red-600">−{formatMoney(n)}</span>
                              </div>
                            ) : null
                          )}
                        </td>
                        <td className="table-td text-right font-semibold">{formatMoney(b.net)}</td>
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

              {view === "receipts" && (
                <>
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="table-th">Date</th>
                      <th className="table-th">Received from</th>
                      <th className="table-th">Against bill</th>
                      <th className="table-th">Mode</th>
                      <th className="table-th">Details</th>
                      <th className="table-th text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {receipts.length === 0 && empty(6, "No payments were received in this period.")}
                    {receipts.map((t) => (
                      <tr key={t.id} className="align-top">
                        <WhenCell iso={t.date} />
                        <td className="table-td font-medium">{t.party ?? "—"}</td>
                        <td className="table-td">{billsText(t) || "—"}</td>
                        <td className="table-td">{modeLabel[t.mode]}</td>
                        <td className="table-td text-gray-500">
                          {[t.purpose, t.notes].filter(Boolean).join(" · ") || "—"}
                        </td>
                        <td className="table-td text-right font-semibold text-green-700">{formatMoney(t.in)}</td>
                      </tr>
                    ))}
                    {receipts.length > 0 && (
                      <tr className="bg-gray-50 font-semibold">
                        <td className="table-td" colSpan={5}>Total received</td>
                        <td className="table-td text-right">{formatMoney(data.totals.receivedTotal)}</td>
                      </tr>
                    )}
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
                      <th className="table-th text-right">Commission</th>
                      <th className="table-th text-right">Returns</th>
                      <th className="table-th text-right">Other expenses</th>
                      <th className="table-th text-right">Net collection</th>
                      <th className="table-th text-right">Suppliers & others</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.days.length === 0 && empty(9 + usedModes.length, "Nothing recorded in this period.")}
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
                          <Amount n={d.commission} out />
                          <Amount n={d.returns} out />
                          <Amount n={d.expenses} out />
                          <td className="table-td text-right font-semibold">{formatMoney(d.netCollection)}</td>
                          <Amount n={d.paidOut} out />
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

function WhenCell({ iso }: { iso: string }) {
  return (
    <td className="table-td whitespace-nowrap">
      {dateText(iso)}
      <div className="text-xs text-gray-400">{timeText(iso)}</div>
    </td>
  );
}

function SetupLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="ml-1 font-semibold text-brand hover:underline">
      {children}
    </Link>
  );
}

function Amount({ n, out = false }: { n: number; out?: boolean }) {
  return (
    <td className={`table-td text-right ${!n ? "text-slate-300" : out ? "text-red-600" : "text-green-700"}`}>
      {money(n)}
    </td>
  );
}

// Received, less commission, returns and expenses, is what the shop kept.
function NetCollection({ data }: { data: Audit }) {
  const t = data.totals;
  const less: [string, number][] = [
    ["Commission", t.commission],
    ["Returns refunded", t.returns],
    ["Other expenses", t.expenses],
  ];
  const adjusted = [
    data.adjusted.returns > 0 && `returns ${formatMoney(data.adjusted.returns)}`,
    data.adjusted.charges > 0 && `charges ${formatMoney(data.adjusted.charges)}`,
  ].filter(Boolean);
  return (
    <section className="card mb-4 overflow-hidden p-0" aria-label="Net collection">
      <dl className="grid grid-cols-2 gap-px bg-slate-100 lg:grid-cols-5">
        <div className="col-span-2 bg-white px-5 py-4 lg:col-span-1">
          <dt className="text-xs font-medium text-slate-500">Payments received</dt>
          <dd className="mt-1 text-lg font-bold tabular-nums text-slate-900">{formatMoney(t.receivedTotal)}</dd>
        </div>
        {less.map(([label, n], i) => (
          <div key={label} className={`bg-white px-5 py-4 ${i === 2 ? "col-span-2 lg:col-span-1" : ""}`}>
            <dt className="text-xs font-medium text-slate-500">Less: {label}</dt>
            <dd className={`mt-1 text-lg font-bold tabular-nums ${n ? "text-red-600" : "text-slate-300"}`}>
              {n ? `−${formatMoney(n)}` : formatMoney(0)}
            </dd>
          </div>
        ))}
        <div className="col-span-2 bg-slate-900 px-5 py-4 lg:col-span-1">
          <dt className="text-xs font-medium text-slate-300">Net collection</dt>
          <dd className="mt-1 text-xl font-extrabold tabular-nums text-white">{formatMoney(t.netCollection)}</dd>
        </div>
      </dl>
      <p className="border-t border-slate-100 px-5 py-2.5 text-xs text-slate-500">
        {t.closedCount} {t.closedCount === 1 ? "bill" : "bills"} closed, worth {formatMoney(t.closedValue)}.
        {adjusted.length > 0 &&
          ` Taken off customers’ bills without any money moving: ${adjusted.join(", ")} (not deducted again here).`}
      </p>
    </section>
  );
}

// Cash and bank side by side, from opening to closing balance.
function Statement({
  data,
  cashNote,
  bankNote,
}: {
  data: Audit;
  cashNote: React.ReactNode;
  bankNote: React.ReactNode;
}) {
  const { cash, bank, totals } = data;
  const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
  type Row = [label: string, cash: number, bank: number];
  const moneyIn: Row[] = [
    ...MODES.filter((m) => m === "CASH" || totals.received[m]).map((m): Row => [
      m === "BANK" ? "Bank transfer received" : `${modeLabel[m]} received`,
      m === "CASH" ? totals.received.CASH : 0,
      m === "CASH" ? 0 : totals.received[m],
    ]),
  ];
  const deducted: Row[] = [
    ["Commission", -cash.commission, -bank.commission],
    ["Returns refunded", -cash.returns, -bank.returns],
    ["Other expenses", -cash.expenses, -bank.expenses],
  ];
  const others: Row[] = [["Paid to suppliers & others", -cash.paidOut, -bank.paidOut]];
  if (cash.transferOut || bank.transferIn) others.push(["Cash deposited to bank", -cash.transferOut, bank.transferIn]);
  if (cash.transferIn || bank.transferOut) others.push(["Cash drawn from bank", cash.transferIn, -bank.transferOut]);
  if (cash.correction) others.push(["Opening cash corrected", cash.correction, 0]);

  const cell = (n: number, key: string, small = false) => (
    <td
      key={key}
      className={`px-4 py-2 text-right ${small ? "hidden sm:table-cell" : ""} ${
        !n ? "text-slate-300" : n > 0 ? "text-green-700" : "text-red-600"
      }`}
    >
      {n ? `${n > 0 ? "+" : "−"}${formatMoney(Math.abs(n))}` : "—"}
    </td>
  );
  const section = (title: string, rows: Row[]) => (
    <>
      <tr>
        <th colSpan={4} scope="colgroup" className="px-5 pb-1 pt-4 text-left text-xs font-semibold text-slate-400">
          {title}
        </th>
      </tr>
      {rows.map(([label, c, b]) => (
        <tr key={label}>
          <th scope="row" className="px-5 py-2 text-left font-normal text-slate-600">{label}</th>
          {cell(c, "c")}
          {cell(b, "b")}
          {cell(c + b, "t", true)}
        </tr>
      ))}
    </>
  );
  const balance = (n: number | null, small = false) => (
    <td className={`px-4 py-3 text-right ${small ? "hidden sm:table-cell" : ""} ${(n ?? 0) < 0 ? "text-red-600" : ""}`}>
      {n === null ? "—" : n < 0 ? `−${formatMoney(-n)}` : formatMoney(n)}
    </td>
  );
  return (
    <section className="card mb-8 p-0">
      <header className="border-b border-slate-100 px-5 py-4">
        <h3 className="font-bold text-slate-800">Cash and bank statement</h3>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="border-b border-slate-100 text-right text-slate-800">
              <th className="px-5 py-3 text-left font-medium text-slate-400">Particulars</th>
              <th className="px-4 py-3 font-semibold">Cash account</th>
              <th className="px-4 py-3 font-semibold">Bank account</th>
              <th className="hidden px-4 py-3 font-semibold sm:table-cell">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-slate-100 font-semibold text-slate-800">
              <th scope="row" className="px-5 py-3 text-left font-semibold">Opening balance</th>
              {balance(cash.opening)}
              {balance(bank.opening)}
              {balance(sum(cash.opening, bank.opening), true)}
            </tr>
            {section("Money received", moneyIn)}
            {section("Less: commission, returns and expenses", deducted)}
            {section("Suppliers and transfers", others)}
            <tr aria-hidden="true"><td className="h-3" /></tr>
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 text-base font-extrabold text-slate-900">
              <th scope="row" className="px-5 py-3 text-left font-bold">Closing balance</th>
              {balance(cash.closing)}
              {balance(bank.closing)}
              {balance(sum(cash.closing, bank.closing), true)}
            </tr>
          </tfoot>
        </table>
      </div>
      {(cashNote || bankNote) && (
        <div className="space-y-1 rounded-b-2xl border-t border-amber-100 bg-amber-50 px-5 py-3 text-sm text-amber-900">
          {cashNote && <p>{cashNote}</p>}
          {bankNote && <p>{bankNote}</p>}
        </div>
      )}
    </section>
  );
}

function DeductionRows({ rows }: { rows: Deduction[] }) {
  const total = (key: "paid" | "adjusted") => rows.reduce((sum, d) => sum + d[key], 0);
  return (
    <>
      <thead className="bg-gray-50">
        <tr>
          <th className="table-th">Date</th>
          <th className="table-th">Type</th>
          <th className="table-th">Party</th>
          <th className="table-th">Bill</th>
          <th className="table-th">Paid by</th>
          <th className="table-th text-right">Paid out</th>
          <th className="table-th text-right">Adjusted in bill</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100 tabular-nums">
        {rows.length === 0 && (
          <tr>
            <td className="table-td text-gray-400" colSpan={7}>
              No commission, returns or expenses in this period.
            </td>
          </tr>
        )}
        {rows.map((d) => (
          <tr key={d.id} className="align-top">
            <WhenCell iso={d.date} />
            <td className="table-td">
              <div className="font-medium">{d.label}</div>
              {d.notes && <div className="text-xs text-gray-500">{d.notes}</div>}
            </td>
            <td className="table-td">{d.party ?? "—"}</td>
            <td className="table-td whitespace-nowrap">{d.bill ?? "—"}</td>
            <td className="table-td">{d.mode ? modeLabel[d.mode] : "Adjusted"}</td>
            <Amount n={d.paid} out />
            <td className={`table-td text-right ${d.adjusted ? "" : "text-slate-300"}`}>{money(d.adjusted)}</td>
          </tr>
        ))}
        {rows.length > 0 && (
          <tr className="bg-gray-50 font-bold">
            <td className="table-td" colSpan={5}>Total</td>
            <td className="table-td text-right">{money(total("paid"))}</td>
            <td className="table-td text-right">{money(total("adjusted"))}</td>
          </tr>
        )}
      </tbody>
    </>
  );
}

// The cash or bank book: every entry in time order with the balance after it.
function BookRows({
  book,
  account: a,
  transactions,
}: {
  book: "cash" | "bank";
  account: Account;
  transactions: Txn[];
}) {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const bank = book === "bank";
  const lead = bank ? 5 : 4;
  const balance = (n: number | null) => (n === null ? "—" : formatMoney(n));
  const total = (key: "in" | "out") => a.entries.reduce((sum, e) => sum + e[key], 0);
  return (
    <>
      <thead className="bg-gray-50">
        <tr>
          <th className="table-th">Date</th>
          <th className="table-th">Particulars</th>
          <th className="table-th">Bill</th>
          <th className="table-th">Type</th>
          {bank && <th className="table-th">Mode</th>}
          <th className="table-th text-right">In</th>
          <th className="table-th text-right">Out</th>
          <th className="table-th text-right">Balance</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100 tabular-nums">
        <tr className="bg-gray-50/60 font-semibold">
          <td className="table-td" colSpan={lead + 2}>Opening balance</td>
          <td className="table-td text-right">{balance(a.opening)}</td>
        </tr>
        {a.entries.map((e, i) => {
          const t = e.txnId ? byId.get(e.txnId) : undefined;
          if (!t)
            return (
              <tr key={`opening-${i}`} className="bg-amber-50/60">
                <td className="table-td whitespace-nowrap">{dateText(e.date)}</td>
                <td className="table-td font-medium" colSpan={lead + 1}>Opening cash entered by the shop</td>
                <td className="table-td text-right font-semibold">{balance(e.balance)}</td>
              </tr>
            );
          const details = [t.transfer ? null : t.purpose, t.notes].filter(Boolean).join(" · ");
          return (
            <tr key={t.id} className="align-top">
              <WhenCell iso={t.date} />
              <td className="table-td">
                <div className="font-medium">{t.party ?? (details || (t.kind === "DEPOSIT" ? "Shop cash to bank" : t.kind === "WITHDRAWAL" ? "Bank to shop cash" : "—"))}</div>
                {t.party && details && <div className="text-xs text-gray-500">{details}</div>}
              </td>
              <td className="table-td">{billsText(t) || "—"}</td>
              <td className="table-td whitespace-nowrap">{typeText(t)}</td>
              {bank && <td className="table-td">{t.transfer ? "—" : modeLabel[t.mode]}</td>}
              <Amount n={e.in} />
              <Amount n={e.out} out />
              <td className="table-td text-right font-semibold">{balance(e.balance)}</td>
            </tr>
          );
        })}
        {a.entries.length === 0 && (
          <tr>
            <td className="table-td text-gray-400" colSpan={lead + 3}>
              No {book} entries in this period.
            </td>
          </tr>
        )}
        <tr className="bg-gray-50 font-bold">
          <td className="table-td" colSpan={lead}>Closing balance</td>
          <td className="table-td text-right">{money(total("in"))}</td>
          <td className="table-td text-right">{money(total("out"))}</td>
          <td className="table-td text-right">{balance(a.closing)}</td>
        </tr>
      </tbody>
    </>
  );
}
