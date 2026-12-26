"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import {
  dayLabel,
  istToday,
  useCashBalance,
  type CashBalance,
  type CashOpening,
} from "@/lib/cashBalance";
import PageHeader from "@/components/PageHeader";
import Modal from "@/components/Modal";

const statusBadge: Record<CashOpening["status"], [string, string]> = {
  APPROVED: ["Approved", "bg-emerald-50 text-emerald-700"],
  PENDING: ["Waiting for admin", "bg-amber-50 text-amber-800"],
  REJECTED: ["Rejected", "bg-rose-50 text-rose-700"],
};

const cell = (n: number, sign: "+" | "−") => (n ? `${sign}${formatMoney(n)}` : "—");

export default function CashBalancePage() {
  const [from, setFrom] = useState(`${istToday().slice(0, 7)}-01`);
  const [to, setTo] = useState(istToday());
  const [open, setOpen] = useState(false);
  const validRange = !!from && !!to && from <= to;
  const { data, error, load } = useCashBalance(validRange ? `?from=${from}&to=${to}` : "");

  if (!data)
    return (
      <div>
        <PageHeader title="Cash Balance" />
        {error ? (
          <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
        ) : (
          <div className="p-8 text-gray-400">Loading…</div>
        )}
      </div>
    );

  const isSet = data.balance !== null;

  return (
    <div>
      <PageHeader
        title="Cash Balance"
        action={
          isSet && (
            <button className="btn-secondary" onClick={() => setOpen(true)} disabled={!!data.pending}>
              Request a change
            </button>
          )
        }
      />
      {error && <div className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

      {!isSet && (
        <div className="card max-w-xl">
          <h2 className="text-lg font-bold text-slate-800">Enter the opening cash</h2>
          <p className="mb-4 mt-1 text-sm text-slate-500">
            Count the cash in the drawer before the day&apos;s first entry. From then on the balance is
            worked out from your cash receipts, payments, expenses and bank deposits.
          </p>
          <OpeningForm first onSaved={load} />
        </div>
      )}

      {isSet && (
        <>
          {data.pending && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <b>Waiting for admin approval:</b> opening cash of {formatMoney(data.pending.amount)} for{" "}
              {dayLabel(data.pending.day)}. The balance below stays as it is until then.
            </div>
          )}
          <Today data={data} />

          <div className="mb-3 mt-8 flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-800">Day by day</h2>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="label" htmlFor="cash-from">From</label>
                <input id="cash-from" type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="cash-to">To</label>
                <input id="cash-to" type="date" className="input" value={to} max={istToday()} onChange={(e) => setTo(e.target.value)} />
              </div>
            </div>
          </div>
          {!validRange && (
            <p className="mb-3 text-sm text-red-700">Choose a start date that is not after the end date.</p>
          )}
          <div className="card overflow-x-auto p-0">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="table-th">Date</th>
                  <th className="table-th text-right">Opening</th>
                  <th className="table-th text-right">Received</th>
                  <th className="table-th text-right">Paid out</th>
                  <th className="table-th text-right">Expenses</th>
                  <th className="table-th text-right">To bank</th>
                  <th className="table-th text-right">From bank</th>
                  <th className="table-th text-right">Closing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {[...data.days].reverse().map((d) => (
                  <tr key={d.day}>
                    <td className="table-td whitespace-nowrap font-medium">
                      {dayLabel(d.day)}
                      {d.adjustment !== 0 && (
                        <div className="text-xs font-normal text-amber-700">
                          Opening changed by {d.adjustment > 0 ? "+" : "−"}
                          {formatMoney(Math.abs(d.adjustment))}
                        </div>
                      )}
                    </td>
                    <td className="table-td text-right">{formatMoney(d.opening)}</td>
                    <td className="table-td text-right text-emerald-700">{cell(d.received, "+")}</td>
                    <td className="table-td text-right text-rose-600">{cell(d.paidOut, "−")}</td>
                    <td className="table-td text-right text-rose-600">{cell(d.expenses, "−")}</td>
                    <td className="table-td text-right text-sky-700">{cell(d.deposited, "−")}</td>
                    <td className="table-td text-right text-sky-700">{cell(d.withdrawn, "+")}</td>
                    <td className="table-td text-right font-bold">{formatMoney(d.closing)}</td>
                  </tr>
                ))}
                {data.days.length === 0 && (
                  <tr>
                    <td className="table-td text-gray-400" colSpan={8}>
                      No cash movement in this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {data.history.length > 0 && (
        <>
          <h2 className="mb-3 mt-8 text-lg font-bold text-slate-800">Opening cash entries</h2>
          <div className="card overflow-x-auto p-0">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="table-th">For the start of</th>
                  <th className="table-th text-right">Cash</th>
                  <th className="table-th">Reason</th>
                  <th className="table-th">Entered by</th>
                  <th className="table-th">Entered on</th>
                  <th className="table-th">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.history.map((h) => (
                  <tr key={h.id}>
                    <td className="table-td whitespace-nowrap font-medium">{dayLabel(h.day)}</td>
                    <td className="table-td text-right font-semibold">{formatMoney(h.amount)}</td>
                    <td className="table-td text-gray-500">{h.note || "—"}</td>
                    <td className="table-td text-gray-500">{h.requestedByName ?? "—"}</td>
                    <td className="table-td whitespace-nowrap text-gray-500">{formatDate(h.createdAt)}</td>
                    <td className="table-td whitespace-nowrap">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusBadge[h.status][1]}`}>
                        {statusBadge[h.status][0]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {open && (
        <Modal title="Request a cash balance change" onClose={() => setOpen(false)}>
          <OpeningForm
            onSaved={() => {
              setOpen(false);
              load();
            }}
          />
        </Modal>
      )}
    </div>
  );
}

// Today's cash written out as a sum, ending in the cash in hand.
function Today({ data }: { data: CashBalance }) {
  const t = data.today!;
  const lines: [string, number, "+" | "−", string][] = [
    ["Cash received", t.received, "+", "text-emerald-700"],
    ["Drawn from bank", t.withdrawn, "+", "text-sky-700"],
    ["Paid to suppliers & others", t.paidOut, "−", "text-rose-600"],
    ["Expenses", t.expenses, "−", "text-rose-600"],
    ["Deposited to bank", t.deposited, "−", "text-sky-700"],
  ];
  return (
    <div className="card grid gap-6 md:grid-cols-2">
      <div>
        <p className="text-sm font-semibold text-slate-500">Cash in hand now</p>
        <p
          className={`mt-1 text-4xl font-extrabold tracking-tight ${
            data.balance! < 0 ? "text-rose-600" : "text-slate-900"
          }`}
        >
          {formatMoney(data.balance!)}
        </p>
        {data.balance! < 0 && (
          <p className="mt-2 text-sm text-rose-700">
            The balance is below zero, so a cash receipt or bank withdrawal may not have been entered.
          </p>
        )}
        {data.opening && (
          <p className="mt-3 text-sm text-slate-500">
            Counting from {formatMoney(data.opening.amount)} at the start of {dayLabel(data.opening.day)}
            {data.opening.requestedByName ? `, entered by ${data.opening.requestedByName}` : ""}.
          </p>
        )}
      </div>
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between">
          <dt className="text-slate-500">Opening today</dt>
          <dd className="font-semibold">{formatMoney(t.opening)}</dd>
        </div>
        {lines.map(([label, value, sign, tone]) => (
          <div key={label} className="flex justify-between">
            <dt className="text-slate-500">{label}</dt>
            <dd className={value ? `font-semibold ${tone}` : "text-slate-400"}>{cell(value, sign)}</dd>
          </div>
        ))}
        <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold">
          <dt>Cash in hand</dt>
          <dd>{formatMoney(t.closing)}</dd>
        </div>
      </dl>
    </div>
  );
}

function OpeningForm({ first = false, onSaved }: { first?: boolean; onSaved: () => void }) {
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState(istToday());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (
      first &&
      !confirm(
        `Set the opening cash to ${formatMoney(amount)} for the start of ${dayLabel(day)}? Any later change needs admin approval.`
      )
    )
      return;
    setSaving(true);
    setError("");
    try {
      await api("/api/cash-balance/opening", {
        method: "POST",
        body: { amount: Number(amount), day, note: note.trim() || undefined },
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="opening-amount">Cash in the drawer (₹)</label>
          <input
            id="opening-amount"
            type="number"
            min="0"
            step="0.01"
            className="input"
            placeholder="35000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="opening-day">At the start of</label>
          <input
            id="opening-day"
            type="date"
            className="input"
            max={istToday()}
            value={day}
            onChange={(e) => setDay(e.target.value)}
            required
          />
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Enter the cash held before that day&apos;s first entry. Everything recorded in cash on that day is
        added or taken off automatically.
      </p>
      <div>
        <label className="label" htmlFor="opening-note">{first ? "Note (optional)" : "Reason for the change"}</label>
        <input
          id="opening-note"
          className="input"
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          required={!first}
        />
      </div>
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? "Saving…" : first ? "Set opening cash" : "Send for approval"}
        </button>
      </div>
    </form>
  );
}
