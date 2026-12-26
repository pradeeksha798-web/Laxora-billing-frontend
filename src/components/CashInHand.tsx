"use client";

import Link from "next/link";
import { formatMoney } from "@/lib/format";
import { dayLabel, useCashBalance } from "@/lib/cashBalance";

// Dashboard panel: the cash that should be in the drawer right now and how
// today got there. Hidden if the figures cannot be loaded.
export default function CashInHand() {
  const { data } = useCashBalance();
  if (!data) return null;
  const t = data.today;

  if (!t || data.balance === null)
    return (
      <Link
        href="/cash-balance"
        className="card flex flex-wrap items-center justify-between gap-4 transition hover:shadow-md"
      >
        <div className="flex items-center gap-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-xl">💵</span>
          <div>
            <p className="font-bold text-slate-800">Cash in hand is not set up yet</p>
            <p className="text-sm text-slate-500">
              Enter the cash in the drawer once — the balance then runs by itself.
            </p>
          </div>
        </div>
        <span className="btn-primary">Enter opening cash</span>
      </Link>
    );

  const steps: { label: string; value: number; sign: "" | "+" | "−"; tone: string }[] = [
    { label: "Opening today", value: t.opening, sign: "", tone: "text-slate-800" },
    { label: "Cash received", value: t.received, sign: "+", tone: "text-emerald-600" },
    { label: "Paid & expenses", value: t.paidOut + t.expenses, sign: "−", tone: "text-rose-600" },
    { label: "Deposited to bank", value: t.deposited, sign: "−", tone: "text-sky-700" },
    ...(t.withdrawn
      ? [{ label: "From bank", value: t.withdrawn, sign: "+" as const, tone: "text-sky-700" }]
      : []),
  ];

  return (
    <section className="card p-0">
      <div className="flex flex-col lg:flex-row">
        <div className="border-b border-slate-100 p-5 lg:w-72 lg:shrink-0 lg:border-b-0 lg:border-r">
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-500">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-base">💵</span>
            Cash in hand
          </p>
          <p
            className={`mt-2 text-3xl font-extrabold tracking-tight ${
              data.balance < 0 ? "text-rose-600" : "text-slate-900"
            }`}
          >
            {formatMoney(data.balance)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {data.balance < 0
              ? "Below zero — a cash entry may be missing"
              : data.opening && `Counting from ${dayLabel(data.opening.day)}`}
          </p>
        </div>
        <div className="flex flex-1 flex-col justify-between gap-4 p-5">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {steps.map((s) => (
              <div key={s.label}>
                <dt className="text-xs text-slate-500">{s.label}</dt>
                <dd className={`mt-1 text-lg font-bold ${s.value ? s.tone : "text-slate-400"}`}>
                  {s.value ? s.sign : ""}
                  {formatMoney(s.value)}
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            {data.pending ? (
              <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                Change to {formatMoney(data.pending.amount)} is waiting for admin approval
              </span>
            ) : (
              <span />
            )}
            <Link href="/cash-balance" className="font-semibold text-brand hover:underline">
              View cash statement
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
