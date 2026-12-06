"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";
import PageHeader from "@/components/PageHeader";
import EstimateForm, { type EstimateDto } from "@/components/EstimateForm";

export default function EditEstimatePage() {
  const { id } = useParams<{ id: string }>();
  const [estimate, setEstimate] = useState<EstimateDto | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ estimate: EstimateDto }>(`/api/estimates/${id}`)
      .then((r) => setEstimate(r.estimate))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Could not load the estimate"));
  }, [id]);

  if (error) return <div className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</div>;
  if (!estimate) return <div className="p-8 text-gray-400">Loading estimate…</div>;

  if (estimate.status === "CONVERTED")
    return (
      <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800">
        {estimate.estimateNumber} is already invoiced as{" "}
        {estimate.invoiceId ? (
          <Link className="font-semibold underline" href={`/invoices/${estimate.invoiceId}/print`}>
            {estimate.invoiceNumber}
          </Link>
        ) : (
          estimate.invoiceNumber
        )}
        . Edit the invoice instead.
      </div>
    );

  return (
    <div>
      <PageHeader title={`Edit Estimate ${estimate.estimateNumber}`} />
      <EstimateForm existing={estimate} />
    </div>
  );
}
