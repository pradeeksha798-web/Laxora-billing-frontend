"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import PageHeader from "@/components/PageHeader";
import type { EstimateDto } from "@/components/EstimateForm";

type Filter = "OPEN" | "CONVERTED" | "ALL";

export default function EstimatesPage() {
  const [estimates, setEstimates] = useState<EstimateDto[] | null>(null);
  const [filter, setFilter] = useState<Filter>("OPEN");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  function load() {
    api<{ estimates: EstimateDto[] }>("/api/estimates")
      .then((r) => setEstimates(r.estimates))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Could not load estimates"));
  }
  useEffect(load, []);

  async function remove(e: EstimateDto) {
    if (!confirm(`Delete estimate ${e.estimateNumber}? This cannot be undone.`)) return;
    try {
      await api(`/api/estimates/${e.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete");
    }
  }

  const q = search.trim().toLowerCase();
  const rows = (estimates ?? []).filter(
    (e) =>
      (filter === "ALL" || e.status === filter) &&
      (!q ||
        e.estimateNumber.toLowerCase().includes(q) ||
        e.party?.name.toLowerCase().includes(q) ||
        (e.invoiceNumber ?? "").toLowerCase().includes(q))
  );
  const count = (f: Filter) =>
    (estimates ?? []).filter((e) => f === "ALL" || e.status === f).length;

  return (
    <div>
      <PageHeader
        title="Estimates"
        action={
          <Link href="/estimates/new" className="btn-primary">
            + New Estimate
          </Link>
        }
      />

      {error && <div className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(["OPEN", "CONVERTED", "ALL"] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
              filter === f ? "bg-brand text-white" : "border border-gray-300 text-gray-600"
            }`}
          >
            {f === "OPEN" ? "Open" : f === "CONVERTED" ? "Invoiced" : "All"} ({count(f)})
          </button>
        ))}
        <input
          className="input ml-auto w-full max-w-xs"
          placeholder="Search number or customer…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="w-full">
          <thead className="bg-gray-50">
            <tr>
              <th className="table-th">Estimate No</th>
              <th className="table-th">Date</th>
              <th className="table-th">Customer</th>
              <th className="table-th text-right">Amount</th>
              <th className="table-th">Status</th>
              <th className="table-th text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {estimates === null ? (
              <tr>
                <td className="table-td text-gray-400" colSpan={6}>
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td className="table-td text-gray-400" colSpan={6}>
                  No estimates here yet.
                </td>
              </tr>
            ) : (
              rows.map((e) => (
                <tr key={e.id}>
                  <td className="table-td font-semibold">
                    <Link href={`/estimates/${e.id}/print`} className="text-brand hover:underline">
                      {e.estimateNumber}
                    </Link>
                  </td>
                  <td className="table-td">{formatDate(e.estimateDate)}</td>
                  <td className="table-td">{e.party?.name}</td>
                  <td className="table-td text-right font-medium">{formatMoney(e.total)}</td>
                  <td className="table-td">
                    {e.status === "CONVERTED" ? (
                      <span className="rounded bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-700">
                        Invoiced ·{" "}
                        {e.invoiceId ? (
                          <Link href={`/invoices/${e.invoiceId}/print`} className="underline">
                            {e.invoiceNumber}
                          </Link>
                        ) : (
                          e.invoiceNumber
                        )}
                      </span>
                    ) : (
                      <span className="rounded bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
                        Open
                      </span>
                    )}
                  </td>
                  <td className="table-td whitespace-nowrap text-right text-sm">
                    <Link href={`/estimates/${e.id}/print`} className="mr-3 text-gray-600 hover:underline">
                      View
                    </Link>
                    {e.status === "OPEN" && (
                      <>
                        <Link href={`/estimates/${e.id}/edit`} className="mr-3 text-brand hover:underline">
                          Edit
                        </Link>
                        <Link
                          href={`/invoices/new?fromEstimate=${e.id}`}
                          className="mr-3 font-semibold text-green-700 hover:underline"
                        >
                          Convert to Invoice
                        </Link>
                      </>
                    )}
                    <button onClick={() => remove(e)} className="text-red-600 hover:underline">
                      Delete
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
