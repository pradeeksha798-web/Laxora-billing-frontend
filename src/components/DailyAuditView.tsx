"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, downloadFile } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import PageHeader from "@/components/PageHeader";

// Daily closing sheet: the cash account and the bank account from opening to
// closing, their entries with a running balance, the receipts and the bills
// closed, with an Excel download. The same file is used in the shop app and the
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
type Account = {
  opening: number | null;
  received: number;
  transferIn: number;
  paidOut: number;
  expenses: number;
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
  closedBills: ClosedBill[];
  transactions: Txn[];
};
type View = "cash" | "bank" | "receipts" | "bills" | "days";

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
        if (!r.cash || !r.bank) throw new Error("This page needs the latest backend. Deploy the backend, then reload.");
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
            <h2 className="text-lg font-bold text-slate-800">
              {data.shop} · {from === to ? dayText(from) : `${dayText(from)} to ${dayText(to)}`}
            </h2>
            <p className="text-sm text-slate-500">
              Received <b className="text-slate-800">{formatMoney(data.totals.receivedTotal)}</b> · Paid out{" "}
              <b className="text-slate-800">{formatMoney(data.totals.paidOut + data.totals.expenses)}</b> ·{" "}
              <b className="text-slate-800">{data.totals.closedCount}</b>{" "}
              {data.totals.closedCount === 1 ? "bill" : "bills"} closed, worth{" "}
              <b className="text-slate-800">{formatMoney(data.totals.closedValue)}</b>
            </p>
          </div>

          <div className="mb-8 grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
            <AccountCard
              title="Cash account"
              subtitle="Notes in the shop drawer"
              account={data.cash}
              received={[["Cash received", data.totals.received.CASH]]}
              transferInLabel="Drawn from bank"
              transferOutLabel="Deposited to bank"
              note={
                data.cashCountedFrom === null ? (
                  <>
                    Opening cash has not been entered, so the balance cannot be shown.
                    {setupLinks && <SetupLink href="/cash-balance">Enter opening cash</SetupLink>}
                  </>
                ) : data.cash.opening === null && data.cashCountedFrom <= to ? (
                  <>Cash is counted from {dayText(data.cashCountedFrom)}; earlier entries have no balance.</>
                ) : data.cash.opening === null ? (
                  <>Cash is counted from {dayText(data.cashCountedFrom)}, after this period.</>
                ) : null
              }
            />
            <AccountCard
              title="Bank account"
              subtitle="UPI, card, cheque and bank transfer"
              account={data.bank}
              received={MODES.filter((m) => m !== "CASH" && (m === "UPI" || m === "BANK" || data.totals.received[m])).map(
                (m) => [m === "BANK" ? "Bank transfer received" : `${modeLabel[m]} received`, data.totals.received[m]]
              )}
              transferInLabel="Cash deposited"
              transferOutLabel="Drawn as cash"
              note={
                data.bankOpeningSet ? null : (
                  <>
                    No opening bank balance has been entered, so this starts from zero.
                    {setupLinks && <SetupLink href="/settings">Enter it in Settings</SetupLink>}
                  </>
                )
              }
            />
          </div>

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
                        <WhenCell iso={b.closedAt} />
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

// One account written as a statement: opening, money in, money out, closing.
function AccountCard({
  title,
  subtitle,
  account: a,
  received,
  transferInLabel,
  transferOutLabel,
  note,
}: {
  title: string;
  subtitle: string;
  account: Account;
  received: [string, number][];
  transferInLabel: string;
  transferOutLabel: string;
  note: React.ReactNode;
}) {
  const lines: [string, number, "+" | "−"][] = [
    ...received.map(([label, n]): [string, number, "+"] => [label, n, "+"]),
    [transferInLabel, a.transferIn, "+"],
    ["Paid to suppliers & others", a.paidOut, "−"],
    ["Expenses", a.expenses, "−"],
    [transferOutLabel, a.transferOut, "−"],
  ];
  if (a.correction)
    lines.push(["Opening cash corrected", Math.abs(a.correction), a.correction > 0 ? "+" : "−"]);
  return (
    <section className="card flex flex-col p-0">
      <header className="border-b border-slate-100 px-5 py-4">
        <h3 className="font-bold text-slate-800">{title}</h3>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </header>
      <dl className="flex-1 space-y-2.5 px-5 py-4 text-sm">
        <div className="flex justify-between font-semibold text-slate-800">
          <dt>Opening balance</dt>
          <dd className="tabular-nums">{a.opening === null ? "—" : formatMoney(a.opening)}</dd>
        </div>
        {lines.map(([label, n, sign]) => (
          <div key={label} className="flex justify-between">
            <dt className="text-slate-500">{label}</dt>
            <dd
              className={`tabular-nums ${
                !n ? "text-slate-400" : sign === "+" ? "text-green-700" : "text-red-600"
              }`}
            >
              {n ? `${sign}${formatMoney(n)}` : "—"}
            </dd>
          </div>
        ))}
      </dl>
      <footer className="rounded-b-2xl border-t border-slate-200 bg-slate-50 px-5 py-4">
        <div className="flex items-baseline justify-between">
          <span className="font-bold text-slate-800">Closing balance</span>
          <span
            className={`text-2xl font-extrabold tabular-nums tracking-tight ${
              (a.closing ?? 0) < 0 ? "text-red-600" : "text-slate-900"
            }`}
          >
            {a.closing === null ? "—" : formatMoney(a.closing)}
          </span>
        </div>
        {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
      </footer>
    </section>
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
              <td className="table-td whitespace-nowrap">{kindLabel[t.kind]}</td>
              {bank && <td className="table-td">{t.transfer ? "—" : modeLabel[t.mode]}</td>}
              <td className="table-td text-right text-green-700">{money(e.in)}</td>
              <td className="table-td text-right text-red-600">{money(e.out)}</td>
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
