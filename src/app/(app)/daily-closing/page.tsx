"use client";

import DailyAuditView from "@/components/DailyAuditView";

export default function DailyClosingPage() {
  return (
    <DailyAuditView
      endpoint="/api/reports/daily-audit"
      billHref={(id) => `/invoices/${id}/print`}
      setupLinks
    />
  );
}
