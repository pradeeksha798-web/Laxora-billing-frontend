"use client";

import PageHeader from "@/components/PageHeader";
import EstimateForm from "@/components/EstimateForm";

export default function NewEstimatePage() {
  return (
    <div>
      <PageHeader title="New Estimate" />
      <EstimateForm />
    </div>
  );
}
