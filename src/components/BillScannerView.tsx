import React, { useEffect, useState, useRef } from 'react';
import {
  UploadCloud,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  Download,
  Code2,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import { api, formatINR, triggerTextDownload } from '../lib/api';
import type {
  BillLineItem,
  BillRecord,
  Company,
  Ledger,
  StockItem,
  VoucherRecord,
} from '../types';

interface BillScannerViewProps {
  company: Company;
  ledgers: Ledger[];
  stockItems: StockItem[];
  onDataChanged: () => void;
}

export function BillScannerView({
  company,
  ledgers,
  stockItems,
  onDataChanged,
}: BillScannerViewProps) {
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<BillRecord | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [approving, setApproving] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [createdVoucher, setCreatedVoucher] = useState<VoucherRecord | null>(null);
  const [xmlModalOpen, setXmlModalOpen] = useState(false);
  const [manualConfirmOpen, setManualConfirmOpen] = useState(false);
  const [manualVchNum, setManualVchNum] = useState('');
  const [overrideDuplicates, setOverrideDuplicates] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function loadBills(preserveId?: number) {
    try {
      const res = await api.request<{ bills: BillRecord[] }>(
        `/api/companies/${company.id}/bills`
      );
      setBills(res.bills);
      const targetId = preserveId ?? selectedId ?? res.bills[0]?.id ?? null;
      if (targetId) {
        const found = res.bills.find((b) => b.id === targetId) || res.bills[0] || null;
        setSelectedId(found ? found.id : null);
        setDraft(found ? structuredClone(found) : null);
      } else {
        setSelectedId(null);
        setDraft(null);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    setCreatedVoucher(null);
    setBanner(null);
    setError(null);
    loadBills();
  }, [company.id]);

  // Load protected file preview into ObjectURL
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    if (!draft?.fileUrl) {
      setPreviewUrl(null);
      return;
    }
    api
      .fetchBlob(draft.fileUrl)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (active) setPreviewUrl(null);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [draft?.id, draft?.fileUrl]);

  async function handleFileUpload(file: File) {
    setError(null);
    setBanner(null);
    setCreatedVoucher(null);
    setScanning(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.request<{ bill: BillRecord }>(
        `/api/companies/${company.id}/bills/scan`,
        {
          method: 'POST',
          body: formData,
        }
      );
      setBanner(
        `Extracted "${res.bill.fileName}" via Gemini Vision OCR. Review fields and approve to queue for TallyPrime.`
      );
      await loadBills(res.bill.id);
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScanning(false);
    }
  }

  async function handleSampleBillScan() {
    setError(null);
    setBanner(null);
    setCreatedVoucher(null);
    setScanning(true);
    try {
      const res = await api.request<{ bill: BillRecord }>(
        `/api/companies/${company.id}/bills/scan`,
        {
          method: 'POST',
          body: JSON.stringify({ useSampleBill: true }),
        }
      );
      setBanner(
        `Sample GST Tax Invoice scanned with Gemini Vision OCR. Verify extracted items and GST before posting.`
      );
      await loadBills(res.bill.id);
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScanning(false);
    }
  }

  async function handleSaveEdits(clearUnclearFlags = false) {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.request<{ bill: BillRecord }>(
        `/api/companies/${company.id}/bills/${draft.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            docType: draft.docType,
            partyName: draft.partyName,
            partyGstin: draft.partyGstin,
            matchedLedgerId: draft.matchedLedgerId,
            invoiceNumber: draft.invoiceNumber,
            invoiceDate: draft.invoiceDate,
            dueDate: draft.dueDate,
            placeOfSupply: draft.placeOfSupply,
            subtotal: draft.subtotal,
            discountTotal: draft.discountTotal,
            cgstTotal: draft.cgstTotal,
            sgstTotal: draft.sgstTotal,
            igstTotal: draft.igstTotal,
            roundOff: draft.roundOff,
            grandTotal: draft.grandTotal,
            lineItems: draft.lineItems,
            clearUnclearFlags,
          }),
        }
      );
      setBanner('Changes saved and GST/math validations recalculated.');
      await loadBills(res.bill.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateSuggestedLedger() {
    if (!draft || !draft.partyName.trim()) return;
    setError(null);
    try {
      const parentGroup =
        draft.docType === 'sales' || draft.docType === 'credit_note'
          ? 'Sundry Debtors'
          : 'Sundry Creditors';
      const res = await api.request<{ ledger: Ledger }>(
        `/api/companies/${company.id}/ledgers`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: draft.partyName.trim(),
            parentGroup,
            gstin: draft.partyGstin,
            state: draft.placeOfSupply,
          }),
        }
      );
      const updatedDraft = { ...draft, matchedLedgerId: res.ledger.id };
      setDraft(updatedDraft);
      setBanner(`Created Tally ledger "${res.ledger.name}" under ${parentGroup}.`);
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleApproveAndPost() {
    if (!draft) return;
    setApproving(true);
    setError(null);
    setBanner(null);
    try {
      // Save latest edits first
      await api.request<{ bill: BillRecord }>(
        `/api/companies/${company.id}/bills/${draft.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            docType: draft.docType,
            partyName: draft.partyName,
            partyGstin: draft.partyGstin,
            matchedLedgerId: draft.matchedLedgerId,
            invoiceNumber: draft.invoiceNumber,
            invoiceDate: draft.invoiceDate,
            dueDate: draft.dueDate,
            placeOfSupply: draft.placeOfSupply,
            subtotal: draft.subtotal,
            discountTotal: draft.discountTotal,
            cgstTotal: draft.cgstTotal,
            sgstTotal: draft.sgstTotal,
            igstTotal: draft.igstTotal,
            roundOff: draft.roundOff,
            grandTotal: draft.grandTotal,
            lineItems: draft.lineItems,
            clearUnclearFlags: true,
          }),
        }
      );

      const res = await api.request<{
        bill: BillRecord;
        voucher: VoucherRecord;
        message: string;
      }>(`/api/companies/${company.id}/bills/${draft.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          overrideDuplicates,
          createLedgerIfMissing: true,
        }),
      });
      setCreatedVoucher(res.voucher);
      setManualVchNum(res.voucher.voucherNumber);
      setBanner(res.message);
      await loadBills(res.bill.id);
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setApproving(false);
    }
  }

  async function handleConfirmManualImport(e: React.FormEvent) {
    e.preventDefault();
    if (!createdVoucher) return;
    try {
      const res = await api.request<{ voucher: VoucherRecord }>(
        `/api/companies/${company.id}/vouchers/${createdVoucher.id}/confirm-manual`,
        {
          method: 'POST',
          body: JSON.stringify({ tallyVoucherNumber: manualVchNum }),
        }
      );
      setCreatedVoucher(res.voucher);
      setManualConfirmOpen(false);
      setBanner(`Voucher #${res.voucher.voucherNumber} confirmed as imported in TallyPrime.`);
      await loadBills(draft?.id);
      onDataChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function updateLineItem(idx: number, patch: Partial<BillLineItem>) {
    if (!draft) return;
    const nextItems = draft.lineItems.map((item, i) => {
      if (i !== idx) return item;
      const merged = { ...item, ...patch };
      if (
        patch.quantity !== undefined ||
        patch.rate !== undefined ||
        patch.discount !== undefined
      ) {
        merged.taxableAmount = Number(
          Math.max(0, merged.quantity * merged.rate - (merged.discount || 0)).toFixed(2)
        );
        merged.cgstAmount = Number(((merged.taxableAmount * merged.cgstRate) / 100).toFixed(2));
        merged.sgstAmount = Number(((merged.taxableAmount * merged.sgstRate) / 100).toFixed(2));
        merged.igstAmount = Number(((merged.taxableAmount * merged.igstRate) / 100).toFixed(2));
        merged.lineTotal = Number(
          (
            merged.taxableAmount +
            merged.cgstAmount +
            merged.sgstAmount +
            merged.igstAmount
          ).toFixed(2)
        );
      }
      return merged;
    });
    const subtotal = Number(nextItems.reduce((s, x) => s + x.taxableAmount, 0).toFixed(2));
    const cgstTotal = Number(nextItems.reduce((s, x) => s + x.cgstAmount, 0).toFixed(2));
    const sgstTotal = Number(nextItems.reduce((s, x) => s + x.sgstAmount, 0).toFixed(2));
    const igstTotal = Number(nextItems.reduce((s, x) => s + x.igstAmount, 0).toFixed(2));
    const grandTotal = Number(
      (subtotal + cgstTotal + sgstTotal + igstTotal + (draft.roundOff || 0)).toFixed(2)
    );
    setDraft({
      ...draft,
      lineItems: nextItems,
      subtotal,
      cgstTotal,
      sgstTotal,
      igstTotal,
      grandTotal,
    });
  }

  function addLineItem() {
    if (!draft) return;
    setDraft({
      ...draft,
      lineItems: [
        ...draft.lineItems,
        {
          itemName: 'New Item',
          matchedStockItemId: null,
          hsnCode: '',
          quantity: 1,
          unit: 'Nos',
          rate: 0,
          discount: 0,
          taxableAmount: 0,
          cgstRate: 9,
          cgstAmount: 0,
          sgstRate: 9,
          sgstAmount: 0,
          igstRate: 0,
          igstAmount: 0,
          lineTotal: 0,
          confidence: 'medium',
        },
      ],
    });
  }

  function removeLineItem(idx: number) {
    if (!draft) return;
    const nextItems = draft.lineItems.filter((_, i) => i !== idx);
    setDraft({ ...draft, lineItems: nextItems });
  }

  return (
    <div className="space-y-6">
      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const f = e.dataTransfer.files?.[0];
          if (f) handleFileUpload(f);
        }}
        className={`bg-white border-2 border-dashed rounded-xl p-6 transition-colors ${
          dragActive ? 'border-[#1D4ED8] bg-blue-50/40' : 'border-slate-300'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
              {scanning ? (
                <RefreshCw className="w-5 h-5 animate-spin" />
              ) : (
                <UploadCloud className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                {scanning
                  ? 'Extracting Invoice Details with Gemini Vision OCR...'
                  : 'Upload Purchase or Sales Bill (Photo, Scan, or PDF)'}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Drag and drop JPG, PNG, WEBP, or PDF invoices. AI extracts party GSTIN, HSN codes,
                tax splits, validates math & duplicates, and prepares TallyPrime XML.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileUpload(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={scanning}
              onClick={handleSampleBillScan}
              className="px-3.5 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>Scan Sample GST Bill</span>
            </button>
            <button
              type="button"
              disabled={scanning}
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 text-xs font-medium bg-[#0B1F3A] hover:bg-[#13325C] text-white rounded-lg whitespace-nowrap disabled:opacity-60"
            >
              {scanning ? 'Processing Bill...' : 'Upload Bill File'}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="font-medium underline">
            Dismiss
          </button>
        </div>
      )}

      {banner && (
        <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-[#0B1F3A] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>{banner}</span>
          {createdVoucher && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setXmlModalOpen(true)}
                className="px-2.5 py-1 bg-white border border-blue-200 rounded text-xs font-medium text-[#1D4ED8] hover:bg-blue-50"
              >
                Inspect Tally XML
              </button>
              {!createdVoucher.tallyConfirmed && (
                <button
                  type="button"
                  onClick={() => setManualConfirmOpen(true)}
                  className="px-2.5 py-1 bg-[#0B1F3A] text-white rounded text-xs font-medium"
                >
                  Confirm Manual Import
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main Split Workspace: Bills Queue + Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Queue */}
        <div className="xl:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800">
              Uploaded Bills ({bills.length})
            </span>
          </div>
          {bills.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No bills scanned yet. Click &ldquo;Scan Sample GST Bill&rdquo; or upload an invoice.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {bills.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(b.id);
                    setDraft(structuredClone(b));
                    setCreatedVoucher(null);
                    setError(null);
                  }}
                  className={`w-full text-left p-3.5 transition-colors ${
                    b.id === selectedId ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {b.partyName || b.fileName}
                    </span>
                    <span className="font-mono tabular-nums text-xs font-semibold text-slate-900 shrink-0">
                      {formatINR(b.grandTotal)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="uppercase">{b.docType.replace('_', ' ')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{b.invoiceNumber || 'No Inv #'}</span>
                  </div>
                  <div className="mt-1 text-[11px] font-medium">
                    {b.status === 'posted_to_tally' ? (
                      <span className="text-emerald-700">Confirmed in Tally ({b.tallyVoucherNumber})</span>
                    ) : b.isDuplicate ? (
                      <span className="text-red-600">Duplicate Flagged</span>
                    ) : b.status === 'approved' ? (
                      <span className="text-amber-700">Approved · Queued for Tally</span>
                    ) : (
                      <span className="text-[#1D4ED8]">Pending Review</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Side-by-Side Document + Editable Extraction */}
        {draft ? (
          <div className="xl:col-span-9 space-y-5">
            {/* Validation Banner */}
            {(draft.validationIssues.length > 0 || draft.isDuplicate) && (
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <span>
                      Validation Checks ({draft.validationIssues.length} item
                      {draft.validationIssues.length === 1 ? '' : 's'} to verify)
                    </span>
                  </div>
                  {draft.isDuplicate && (
                    <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={overrideDuplicates}
                        onChange={(e) => setOverrideDuplicates(e.target.checked)}
                      />
                      <span>Allow duplicate override</span>
                    </label>
                  )}
                </div>
                <ul className="space-y-1 text-xs">
                  {draft.validationIssues.map((issue, idx) => (
                    <li
                      key={idx}
                      className={
                        issue.severity === 'error'
                          ? 'text-red-700'
                          : issue.severity === 'warning'
                            ? 'text-amber-700'
                            : 'text-slate-600'
                      }
                    >
                      <span className="font-semibold uppercase mr-1.5">[{issue.severity}]</span>
                      {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Document Preview */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-700 truncate">
                    <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="truncate">{draft.fileName}</span>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">Original Document</span>
                </div>
                <div className="bg-slate-100 min-h-[460px] flex items-center justify-center p-3">
                  {previewUrl ? (
                    draft.fileMime === 'application/pdf' ? (
                      <iframe
                        src={previewUrl}
                        title={draft.fileName}
                        className="w-full h-[520px] rounded border border-slate-200 bg-white"
                      />
                    ) : (
                      <img
                        src={previewUrl}
                        alt={draft.fileName}
                        className="max-h-[540px] w-auto object-contain rounded border border-slate-200 bg-white"
                      />
                    )
                  ) : (
                    <span className="text-xs text-slate-500">Loading document preview...</span>
                  )}
                </div>
              </div>

              {/* Editable Accounting Extraction Form */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Editable Tally Voucher Preview
                    </h3>
                    <p className="text-xs text-slate-500">
                      Verify party ledger, GSTIN, and line items before approving
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveEdits(true)}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {saving ? 'Saving...' : 'Save & Re-validate'}
                    </button>
                    {draft.status !== 'posted_to_tally' && (
                      <button
                        type="button"
                        disabled={approving}
                        onClick={handleApproveAndPost}
                        className="px-3.5 py-1.5 text-xs font-medium bg-[#0B1F3A] hover:bg-[#13325C] text-white rounded-lg whitespace-nowrap disabled:opacity-60"
                      >
                        {approving ? 'Queueing...' : 'Approve & Queue for Tally'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Header Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Voucher Type</label>
                    <select
                      value={draft.docType}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          docType: e.target.value as BillRecord['docType'],
                        })
                      }
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-900"
                    >
                      <option value="purchase">Purchase Invoice</option>
                      <option value="sales">Sales Invoice</option>
                      <option value="debit_note">Debit Note</option>
                      <option value="credit_note">Credit Note</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Invoice Number</label>
                    <input
                      type="text"
                      value={draft.invoiceNumber}
                      onChange={(e) => setDraft({ ...draft, invoiceNumber: e.target.value })}
                      className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      Supplier / Customer Name
                    </label>
                    <input
                      type="text"
                      value={draft.partyName}
                      onChange={(e) => setDraft({ ...draft, partyName: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Party GSTIN</label>
                    <input
                      type="text"
                      value={draft.partyGstin}
                      onChange={(e) =>
                        setDraft({ ...draft, partyGstin: e.target.value.toUpperCase() })
                      }
                      className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-medium text-slate-600 mb-1">
                      Mapped Tally Ledger
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={draft.matchedLedgerId ?? ''}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            matchedLedgerId: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="flex-1 px-3 py-2 border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="">
                          Auto-create "{draft.partyName || 'Party'}" on Approval
                        </option>
                        {ledgers.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name} ({l.parentGroup})
                          </option>
                        ))}
                      </select>
                      {!draft.matchedLedgerId && draft.partyName && (
                        <button
                          type="button"
                          onClick={handleCreateSuggestedLedger}
                          className="px-3 py-2 text-xs font-medium border border-blue-200 bg-blue-50 text-[#1D4ED8] rounded-lg hover:bg-blue-100 whitespace-nowrap"
                        >
                          + Create Ledger
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Invoice Date</label>
                    <input
                      type="date"
                      value={draft.invoiceDate}
                      onChange={(e) => setDraft({ ...draft, invoiceDate: e.target.value })}
                      className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Place of Supply</label>
                    <input
                      type="text"
                      value={draft.placeOfSupply}
                      onChange={(e) => setDraft({ ...draft, placeOfSupply: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                {/* Line Items */}
                <div className="pt-2">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-800">
                      Line Items ({draft.lineItems.length})
                    </span>
                    <button
                      type="button"
                      onClick={addLineItem}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Item</span>
                    </button>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                          <th className="py-2 px-2.5">Item Description</th>
                          <th className="py-2 px-2">HSN</th>
                          <th className="py-2 px-2 text-right">Qty</th>
                          <th className="py-2 px-2 text-right">Rate</th>
                          <th className="py-2 px-2 text-right">Taxable</th>
                          <th className="py-2 px-2 text-right">GST</th>
                          <th className="py-2 px-2"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {draft.lineItems.map((item, idx) => {
                          const matchedItem = stockItems.find(
                            (s) => s.id === item.matchedStockItemId
                          );
                          return (
                            <tr key={idx}>
                              <td className="p-2 min-w-[160px]">
                                <input
                                  type="text"
                                  value={item.itemName}
                                  onChange={(e) =>
                                    updateLineItem(idx, { itemName: e.target.value })
                                  }
                                  className="w-full px-2 py-1 border border-slate-200 rounded text-xs"
                                />
                                <div className="mt-0.5 text-[10px] text-slate-500">
                                  {matchedItem
                                    ? `Matched: ${matchedItem.name}`
                                    : 'New stock item'}
                                </div>
                              </td>
                              <td className="p-2 w-20">
                                <input
                                  type="text"
                                  value={item.hsnCode}
                                  onChange={(e) =>
                                    updateLineItem(idx, { hsnCode: e.target.value })
                                  }
                                  className="w-full px-2 py-1 font-mono border border-slate-200 rounded text-xs"
                                />
                              </td>
                              <td className="p-2 w-16">
                                <input
                                  type="number"
                                  value={item.quantity}
                                  onChange={(e) =>
                                    updateLineItem(idx, { quantity: Number(e.target.value) })
                                  }
                                  className="w-full px-2 py-1 text-right font-mono tabular-nums border border-slate-200 rounded text-xs"
                                />
                              </td>
                              <td className="p-2 w-24">
                                <input
                                  type="number"
                                  value={item.rate}
                                  onChange={(e) =>
                                    updateLineItem(idx, { rate: Number(e.target.value) })
                                  }
                                  className="w-full px-2 py-1 text-right font-mono tabular-nums border border-slate-200 rounded text-xs"
                                />
                              </td>
                              <td className="p-2 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                                {formatINR(item.taxableAmount)}
                              </td>
                              <td className="p-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                {formatINR(item.cgstAmount + item.sgstAmount + item.igstAmount)}
                              </td>
                              <td className="p-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => removeLineItem(idx)}
                                  className="text-slate-400 hover:text-red-600"
                                  title="Remove item"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Totals */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-100 text-xs">
                  <div>
                    <label className="block text-slate-500 mb-1">Subtotal</label>
                    <input
                      type="number"
                      step="0.01"
                      value={draft.subtotal}
                      onChange={(e) => setDraft({ ...draft, subtotal: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">CGST</label>
                    <input
                      type="number"
                      step="0.01"
                      value={draft.cgstTotal}
                      onChange={(e) => setDraft({ ...draft, cgstTotal: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">SGST</label>
                    <input
                      type="number"
                      step="0.01"
                      value={draft.sgstTotal}
                      onChange={(e) => setDraft({ ...draft, sgstTotal: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">IGST</label>
                    <input
                      type="number"
                      step="0.01"
                      value={draft.igstTotal}
                      onChange={(e) => setDraft({ ...draft, igstTotal: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-semibold mb-1">Grand Total</label>
                    <input
                      type="number"
                      step="0.01"
                      value={draft.grandTotal}
                      onChange={(e) => setDraft({ ...draft, grandTotal: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums font-semibold border border-[#0B1F3A] rounded-lg bg-slate-50"
                    />
                  </div>
                </div>

                {draft.status === 'posted_to_tally' && (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Confirmed in TallyPrime — Voucher #{draft.tallyVoucherNumber} (GUID:{' '}
                      {draft.tallyVoucherGuid})
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="xl:col-span-9 bg-white border border-slate-200 rounded-xl p-12 text-center">
            <p className="text-sm font-medium text-slate-800">No bill selected</p>
            <p className="text-xs text-slate-500 mt-1">
              Upload an invoice photo/PDF or click &ldquo;Scan Sample GST Bill&rdquo; above to test
              AI extraction.
            </p>
          </div>
        )}
      </div>

      {/* Tally XML Inspector Modal */}
      {xmlModalOpen && createdVoucher && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-3xl w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#1D4ED8]" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  TallyPrime Import XML — {createdVoucher.voucherNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setXmlModalOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>
            <pre className="bg-slate-900 text-slate-100 p-4 rounded-lg text-[11px] font-mono overflow-auto max-h-96">
              {createdVoucher.tallyXml}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  triggerTextDownload(
                    `tally-voucher-${createdVoucher.voucherNumber}.xml`,
                    createdVoucher.tallyXml,
                    'application/xml'
                  )
                }
                className="px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download XML for TallyPrime</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Tally Import Confirmation Modal */}
      {manualConfirmOpen && createdVoucher && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmManualImport}
            className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-4"
          >
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Confirm Manual TallyPrime Import
            </h3>
            <p className="text-xs text-slate-600">
              After importing the downloaded XML into TallyPrime (Gateway of Tally &rarr; Import
              &rarr; Vouchers), enter the confirmed TallyPrime Voucher Number below.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Confirmed Tally Voucher Number
              </label>
              <input
                type="text"
                required
                value={manualVchNum}
                onChange={(e) => setManualVchNum(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualConfirmOpen(false)}
                className="px-3.5 py-2 text-xs font-medium border border-slate-200 rounded-lg text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-2 text-xs font-medium bg-[#0B1F3A] text-white rounded-lg"
              >
                Mark Confirmed in TallyPrime
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
