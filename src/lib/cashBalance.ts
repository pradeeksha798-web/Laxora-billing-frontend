import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

export type CashDay = {
  day: string;
  opening: number;
  received: number;
  withdrawn: number;
  paidOut: number;
  expenses: number;
  deposited: number;
  closing: number;
  adjustment: number;
};

export type CashOpening = {
  id: string;
  amount: string | number;
  day: string;
  note?: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  requestedByName?: string | null;
  createdAt: string;
  reviewedAt?: string | null;
};

export type CashBalance = {
  // Null until the shop has entered its opening cash.
  balance: number | null;
  today: CashDay | null;
  opening: CashOpening | null;
  pending: CashOpening | null;
  days: CashDay[];
  history: CashOpening[];
};

// Today's date in Indian time, YYYY-MM-DD.
export const istToday = () =>
  new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

// "2026-12-21" → "Mon, 21 Dec 2026"
export const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

// The shop's cash balance, refreshed whenever the user comes back to the tab.
export function useCashBalance(query = "") {
  const [data, setData] = useState<CashBalance | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await api<CashBalance>(`/api/cash-balance${query}`));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the cash balance");
    }
  }, [query]);
  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);
  return { data, error, load };
}
