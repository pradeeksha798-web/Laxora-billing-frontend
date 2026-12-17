"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import ItemPicker from "@/components/ItemPicker";

type Party = { id: string; name: string; type: string };
type Item = {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  unit?: string | null;
  salePrice: string;
  taxRate: string;
  stockQty: string;
  isService: boolean;
};
type Line = { itemId: string; description: string; quantity: number; rate: number; taxRate: number };

// What the API returns for a saved estimate.
export type EstimateLineDto = {
  itemId: string | null;
  description: string;
  quantity: number;
  rate: number; // ex-GST
  enteredRate?: number; // as typed
  taxRate: number;
  amount: number;
};
export type EstimateDto = {
  id: string;
  estimateNumber: string;
  estimateDate: string;
  validUntil?: string | null;
  partyId: string;
  party: {
    id: string;
    name: string;
    phone?: string | null;
    email?: string | null;
    gstin?: string | null;
    billingAddress?: string | null;
  };
  items: EstimateLineDto[];
  subtotal: string;
  discount: string;
  taxAmount: string;
  total: string;
  taxInclusive: boolean;
  notes?: string | null;
  status: "OPEN" | "CONVERTED";
  invoiceId?: string | null;
  invoiceNumber?: string | null;
  createdAt: string;
};

const blankLine: Line = { itemId: "", description: "", quantity: 1, rate: 0, taxRate: 0 };
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const dateOnly = (v?: string | null) => (v ? new Date(v).toISOString().slice(0, 10) : "");
const today = () => new Date().toISOString().slice(0, 10);

// The rate as the user typed it: incl. GST when the estimate was entered that way.
export function enteredRateOf(l: EstimateLineDto, taxInclusive: boolean): number {
  if (l.enteredRate != null) return Number(l.enteredRate);
  return taxInclusive ? round2(Number(l.rate) * (1 + Number(l.taxRate) / 100)) : Number(l.rate);
}

// Stock situation of one estimate / invoice line, used to flag products that
// can't be billed straight away:
//   "out"    – a stocked product with nothing on hand
//   "short"  – a stocked product with less on hand than quoted
//   "custom" – typed in by hand, not a product in the stock list at all
// null when the line is fine (in stock, a service, or empty).
export type StockIssue =
  | { kind: "out"; stock: number }
  | { kind: "short"; stock: number; short: number }
  | { kind: "custom" };

export function stockIssueOf(
  line: { itemId: string; description: string; quantity: number },
  stock: number | null
): StockIssue | null {
  if (!line.itemId) return line.description.trim() ? { kind: "custom" } : null;
  if (stock === null) return null;
  if (stock <= 0) return { kind: "out", stock };
  if (line.quantity > stock) return { kind: "short", stock, short: round2(line.quantity - stock) };
  return null;
}

export function stockIssueLabel(issue: StockIssue): string {
  if (issue.kind === "custom") return "Not in stock list";
  if (issue.kind === "out") return "Out of stock";
  return `Short by ${issue.short} (only ${issue.stock} in stock)`;
}

// Create / edit an estimate. Same line entry as a sale invoice, but nothing is
// taken out of stock — and products that are out of stock, short, or not in
// the stock list at all can still be quoted. They are flagged here and again
// when the estimate is converted to an invoice.
export default function EstimateForm({ existing }: { existing?: EstimateDto }) {
  const router = useRouter();
  const [parties, setParties] = useState<Party[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [partyId, setPartyId] = useState(existing?.partyId ?? "");
  const [estimateDate, setEstimateDate] = useState(dateOnly(existing?.estimateDate) || today());
  const [validUntil, setValidUntil] = useState(dateOnly(existing?.validUntil));
  const [discount, setDiscount] = useState(Number(existing?.discount ?? 0));
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [taxInclusive, setTaxInclusive] = useState(existing?.taxInclusive ?? false);
  const [lines, setLines] = useState<Line[]>(
    existing
      ? existing.items.map((l) => ({
          itemId: l.itemId ?? "",
          description: l.description,
          quantity: Number(l.quantity),
          rate: enteredRateOf(l, existing.taxInclusive),
          taxRate: Number(l.taxRate),
        }))
      : [{ ...blankLine }]
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Quick-add customer.
  const [showNewParty, setShowNewParty] = useState(false);
  const [newPartyName, setNewPartyName] = useState("");
  const [newPartyPhone, setNewPartyPhone] = useState("");

  useEffect(() => {
    api<{ parties: Party[] }>("/api/parties").then((r) =>
      setParties(r.parties.filter((p) => p.type === "CUSTOMER"))
    );
    api<{ items: Item[] }>("/api/items").then((r) => setItems(r.items));
  }, []);

  function updateLine(i: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }

  function pickItem(i: number, itemId: string) {
    const it = items.find((x) => x.id === itemId);
    if (!it) return updateLine(i, { itemId: "" });
    updateLine(i, {
      itemId,
      description: it.name,
      rate: Number(it.salePrice),
      taxRate: Number(it.taxRate),
    });
  }

  function stockOf(itemId: string): number | null {
    const it = items.find((x) => x.id === itemId);
    if (!it || it.isService) return null;
    return Number(it.stockQty);
  }

  const issues = lines.map((l) => stockIssueOf(l, l.itemId ? stockOf(l.itemId) : null));
  const issueCount = issues.filter(Boolean).length;

  // Quote a product that isn't in the stock list: a free-text line.
  function addCustomLine() {
    setLines((prev) => {
      // Reuse a trailing untouched line instead of leaving it empty.
      const last = prev[prev.length - 1];
      const base = last && !last.itemId && !last.description ? prev.slice(0, -1) : prev;
      return [...base, { ...blankLine }];
    });
    setTimeout(() => {
      const inputs = document.querySelectorAll<HTMLInputElement>("input[data-desc]");
      inputs[inputs.length - 1]?.focus();
    }, 0);
  }

  const netRate = (l: Line) => round2(l.rate / (taxInclusive ? 1 + l.taxRate / 100 : 1));
  const lineAmount = (l: Line) => round2(l.quantity * netRate(l));
  const subtotal = round2(lines.reduce((s, l) => s + lineAmount(l), 0));
  const taxAmount = round2(lines.reduce((s, l) => s + (lineAmount(l) * l.taxRate) / 100, 0));
  const total = round2(subtotal - discount + taxAmount);

  async function addParty(e: React.FormEvent) {
    e.preventDefault();
    try {
      const r = await api<{ party: Party }>("/api/parties", {
        method: "POST",
        body: {
          name: newPartyName.trim(),
          phone: newPartyPhone || undefined,
          type: "CUSTOMER",
          force: true,
        },
      });
      setParties((p) => [r.party, ...p]);
      setPartyId(r.party.id);
      setShowNewParty(false);
      setNewPartyName("");
      setNewPartyPhone("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add customer");
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!partyId) return setError("Please select a customer.");
    const valid = lines.filter((l) => l.description && l.quantity > 0);
    if (valid.length === 0) return setError("Add at least one product.");
    setSaving(true);
    try {
      const body = {
        partyId,
        estimateDate: estimateDate || undefined,
        validUntil: validUntil || null,
        discount: Number(discount) || 0,
        notes: notes || null,
        taxInclusive,
        items: valid.map((l) => ({
          itemId: l.itemId || undefined,
          description: l.description,
          quantity: Number(l.quantity),
          rate: Number(l.rate),
          taxRate: Number(l.taxRate),
        })),
      };
      const r = existing
        ? await api<{ estimate: EstimateDto }>(`/api/estimates/${existing.id}`, { method: "PUT", body })
        : await api<{ estimate: EstimateDto }>("/api/estimates", { method: "POST", body });
      router.push(`/estimates/${r.estimate.id}/print`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save estimate");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-6">
      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

      <div className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800">
        An estimate is only a quotation — stock is <b>not</b> reduced and nothing goes to the
        ledger. You can quote products that are <b>out of stock</b> or <b>not in your stock
        list</b>; they are highlighted when you <b>Convert to Invoice</b>.
      </div>

      <div className="card grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="md:col-span-2">
          <div className="flex items-center justify-between">
            <label className="label">Customer</label>
            <button
              type="button"
              onClick={() => setShowNewParty((v) => !v)}
              className="text-xs font-medium text-brand hover:underline"
            >
              + New customer
            </button>
          </div>
          <select className="input" value={partyId} onChange={(e) => setPartyId(e.target.value)} required>
            <option value="">Select customer…</option>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {showNewParty && (
            <div className="mt-2 flex flex-wrap gap-2 rounded-lg border border-gray-200 p-2">
              <input
                className="input flex-1"
                placeholder="Customer name"
                value={newPartyName}
                onChange={(e) => setNewPartyName(e.target.value)}
              />
              <input
                className="input w-40"
                placeholder="Phone"
                value={newPartyPhone}
                onChange={(e) => setNewPartyPhone(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary"
                disabled={!newPartyName.trim()}
                onClick={addParty}
              >
                Add
              </button>
            </div>
          )}
        </div>
        <div>
          <label className="label">Estimate Date</label>
          <input
            type="date"
            className="input"
            value={estimateDate}
            onChange={(e) => setEstimateDate(e.target.value)}
          />
        </div>
        <div>
          <label className="label">Valid Until (optional)</label>
          <input
            type="date"
            className="input"
            value={validUntil}
            onChange={(e) => setValidUntil(e.target.value)}
          />
        </div>
      </div>

      <div className="card p-0">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50">
              <tr>
                <th className="table-th w-1/3">Product / Description</th>
                <th className="table-th text-right">Qty</th>
                <th className="table-th text-right">Rate</th>
                <th className="table-th text-right">Tax %</th>
                <th className="table-th text-right">Amount</th>
                <th className="table-th"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {lines.map((l, i) => {
                const stock = l.itemId ? stockOf(l.itemId) : null;
                const issue = issues[i];
                return (
                  <tr
                    key={i}
                    className={
                      issue?.kind === "custom"
                        ? "bg-amber-50/60"
                        : issue
                        ? "bg-red-50/60"
                        : undefined
                    }
                  >
                    <td className="table-td">
                      <div className="mb-1">
                        <ItemPicker
                          items={items.map((it) => ({
                            id: it.id,
                            name: it.name,
                            sku: it.sku,
                            barcode: it.barcode,
                            unit: it.unit,
                            price: Number(it.salePrice),
                            stock: it.isService ? null : Number(it.stockQty),
                            low: !it.isService && Number(it.stockQty) <= 0,
                          }))}
                          value={l.itemId}
                          onSelect={(id) => pickItem(i, id)}
                        />
                      </div>
                      <input
                        className="input"
                        data-desc
                        placeholder={l.itemId ? "Description" : "Product name (not in stock list)"}
                        value={l.description}
                        onChange={(e) => updateLine(i, { description: e.target.value })}
                      />
                      {issue && (
                        <span
                          className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            issue.kind === "custom"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-red-100 text-red-700"
                          }`}
                        >
                          ⚠ {stockIssueLabel(issue)}
                        </span>
                      )}
                    </td>
                    <td className="table-td">
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        className="input w-24 text-right"
                        value={l.quantity}
                        onChange={(e) => updateLine(i, { quantity: Number(e.target.value) })}
                      />
                      {stock !== null && (
                        <div
                          className={`mt-1 text-right text-xs ${
                            l.quantity > stock ? "text-amber-600" : "text-gray-400"
                          }`}
                        >
                          {stock} in stock{l.quantity > stock ? " — short" : ""}
                        </div>
                      )}
                    </td>
                    <td className="table-td">
                      <input
                        type="number"
                        step="0.01"
                        className="input w-28 text-right"
                        value={l.rate}
                        onChange={(e) => updateLine(i, { rate: Number(e.target.value) })}
                      />
                    </td>
                    <td className="table-td">
                      <input
                        type="number"
                        step="0.01"
                        className="input w-20 text-right"
                        value={l.taxRate}
                        onChange={(e) => updateLine(i, { taxRate: Number(e.target.value) })}
                      />
                    </td>
                    <td className="table-td text-right font-medium">{formatMoney(lineAmount(l))}</td>
                    <td className="table-td text-right">
                      <button
                        type="button"
                        onClick={() => setLines(lines.filter((_, idx) => idx !== i))}
                        className="text-red-600 hover:underline"
                        disabled={lines.length === 1}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 p-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setLines([...lines, { ...blankLine }])}
              className="btn-secondary"
            >
              + Add Line
            </button>
            <button
              type="button"
              onClick={addCustomLine}
              className="btn-secondary"
              title="Quote a product you don't have in stock or in your product list"
            >
              + Add product not in stock
            </button>
          </div>
          <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 ring-1 ring-amber-200">
            <input
              type="checkbox"
              className="h-4 w-4 accent-amber-600"
              checked={taxInclusive}
              onChange={(e) => setTaxInclusive(e.target.checked)}
            />
            Prices include GST
          </label>
        </div>
      </div>

      {issueCount > 0 && (
        <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">
          {issueCount} product{issueCount > 1 ? "s" : ""} on this estimate{" "}
          {issueCount > 1 ? "are" : "is"} not in stock. You can still save and send the quote —
          they will be highlighted when you convert it to an invoice.
        </div>
      )}

      <div className="flex flex-col gap-6 md:flex-row md:justify-between">
        <div className="card flex-1">
          <label className="label">Notes / Terms</label>
          <textarea
            className="input"
            rows={3}
            placeholder="e.g. Prices valid for 15 days. Installation extra."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <div className="card w-full md:w-80">
          <div className="flex justify-between py-1 text-sm">
            <span className="text-gray-500">Subtotal</span>
            <span>{formatMoney(subtotal)}</span>
          </div>
          <div className="flex items-center justify-between py-1 text-sm">
            <span className="text-gray-500">Discount</span>
            <input
              type="number"
              step="0.01"
              className="input w-28 text-right"
              value={discount}
              onChange={(e) => setDiscount(Number(e.target.value))}
            />
          </div>
          <div className="flex justify-between py-1 text-sm">
            <span className="text-gray-500">Tax</span>
            <span>{formatMoney(taxAmount)}</span>
          </div>
          <div className="mt-2 flex justify-between border-t border-gray-200 pt-2 text-lg font-bold">
            <span>Total</span>
            <span>{formatMoney(total)}</span>
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-3">
        <button type="button" className="btn-secondary" onClick={() => router.push("/estimates")}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? "Saving…" : existing ? "Save Changes" : "Save Estimate"}
        </button>
      </div>
    </form>
  );
}
