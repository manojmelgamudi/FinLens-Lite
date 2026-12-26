import React, { useEffect, useMemo, useState } from 'react';
import { Archive, ChartNoAxesCombined, Edit3, Plus } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { Investment } from '../types/finance';
import {
  computeInvestmentMetrics,
  convertCurrency,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
} from '../utils/calculations';
import { BottomSheet } from '../components/common/BottomSheet';
import { CustomFieldsRenderer } from '../components/common/CustomFieldsRenderer';

interface InvestmentsPageProps {
  autoOpenAddKey?: number;
  onAutoOpenHandled?: () => void;
}

export const InvestmentsPage: React.FC<InvestmentsPageProps> = ({
  autoOpenAddKey = 0,
  onAutoOpenHandled,
}) => {
  const { dataset, displayCurrency, performSyncAction } = useFinance();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Investment | null>(null);
  const [selectedInvestment, setSelectedInvestment] = useState<Investment | null>(null);

  const [name, setName] = useState('');
  const [investmentDate, setInvestmentDate] = useState(getTodayISO());
  const [amountInvested, setAmountInvested] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [currentValue, setCurrentValue] = useState('');
  const [currentValueCurrency, setCurrentValueCurrency] = useState('INR');
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<Record<string, string | number | boolean>>({});
  const [saving, setSaving] = useState(false);

  const rates = dataset.settings.exchangeRatesToINR;
  const numFmt = dataset.settings.numberFormat;

  const metrics = useMemo(
    () => computeInvestmentMetrics(dataset.investments, displayCurrency, rates),
    [dataset.investments, displayCurrency, rates]
  );

  const activeInvestments = dataset.investments.filter((i) => i.status !== 'Archived');

  const openAdd = () => {
    setEditing(null);
    setName('');
    setInvestmentDate(getTodayISO());
    setAmountInvested('');
    setCurrency(dataset.settings.defaultCurrency || 'INR');
    setCurrentValue('');
    setCurrentValueCurrency(dataset.settings.defaultCurrency || 'INR');
    setNotes('');
    setCustomFields({});
    setModalOpen(true);
  };

  useEffect(() => {
    if (autoOpenAddKey > 0) {
      openAdd();
      onAutoOpenHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenAddKey]);

  const openEdit = (inv: Investment) => {
    setEditing(inv);
    setName(inv.name);
    setInvestmentDate(inv.investmentDate);
    setAmountInvested(String(inv.amountInvested));
    setCurrency(inv.currency);
    setCurrentValue(inv.currentValue !== null ? String(inv.currentValue) : '');
    setCurrentValueCurrency(inv.currentValueCurrency || inv.currency);
    setNotes(inv.notes);
    setCustomFields(inv.customFields || {});
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || Number(amountInvested) <= 0) return;
    setSaving(true);
    const ok = await performSyncAction(
      editing ? 'updateInvestment' : 'addInvestment',
      {
        id: editing?.id,
        name: name.trim(),
        category: editing?.category || '',
        investmentDate,
        amountInvested: Number(amountInvested),
        currency,
        currentValue: currentValue === '' ? null : Number(currentValue),
        currentValueCurrency,
        notes: notes.trim(),
        customFields,
      },
      editing ? `Updated investment ${name.trim()}` : `Added investment ${name.trim()}`
    );
    setSaving(false);
    if (ok) setModalOpen(false);
  };

  const inputClass = 'apple-input';

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93]">
          Tracked independently from lending receivables · Supports INR, USD &amp; multi-currency
        </p>

        <button
          type="button"
          onClick={openAdd}
          className="apple-btn-primary shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Investment</span>
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
        <div className="sm:col-span-5 apple-card p-5 flex flex-col justify-center">
          <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93]">
            Total Invested
          </p>
          <p className="mt-1.5 text-[24px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
            {formatCurrency(metrics.totalInvested, displayCurrency, numFmt)}
          </p>
          <p className="mt-1 text-[12px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
            {metrics.count} holdings
          </p>
        </div>

        <div className="sm:col-span-7 apple-card grid grid-cols-2 divide-x divide-[#E5E5EA] dark:divide-[#38383A]">
          <div className="p-5 flex flex-col justify-center min-w-0">
            <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93] truncate">
              Current Value
            </p>
            <p className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums truncate">
              {formatCurrency(metrics.totalCurrentValue, displayCurrency, numFmt)}
            </p>
            <p className="mt-1 text-[12px] text-[#86868B] dark:text-[#8E8E93] tabular-nums truncate">
              {metrics.valuedCount} valued
            </p>
          </div>
          <div className="p-5 flex flex-col justify-center min-w-0">
            <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93] truncate">
              Profit / Loss
            </p>
            <p
              className={`mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-tight tabular-nums truncate ${
                metrics.profitLoss >= 0
                  ? 'text-[#34C759] dark:text-[#30D158]'
                  : 'text-[#FF3B30] dark:text-[#FF453A]'
              }`}
            >
              {metrics.profitLoss >= 0 ? '+' : ''}
              {formatCurrency(metrics.profitLoss, displayCurrency, numFmt)}
            </p>
            <p className="mt-1 text-[12px] text-[#86868B] dark:text-[#8E8E93] tabular-nums truncate">
              {metrics.returnPct}% return
            </p>
          </div>
        </div>
      </div>

      {/* Investment List */}
      <div className="apple-card p-5 sm:p-6">
        {activeInvestments.length === 0 ? (
          <div className="py-10 text-center">
            <ChartNoAxesCombined className="w-8 h-8 text-[#86868B]/60 mx-auto mb-2.5" />
            <p className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              No investments recorded yet
            </p>
            <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93] mt-0.5">
              Track Business, Store, Fixed Deposits, Stocks, Mutual Funds, Gold, or Real Estate here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
            {activeInvestments.map((inv, idx) => {
              const currentConv =
                inv.currentValue !== null
                  ? convertCurrency(
                      inv.currentValue,
                      inv.currentValueCurrency || inv.currency,
                      inv.currency,
                      rates
                    )
                  : inv.amountInvested;
              const pl = currentConv - inv.amountInvested;
              return (
                <div
                  key={`${inv.id || 'inv'}-${idx}`}
                  className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedInvestment(inv)}
                    className="flex items-center gap-3.5 min-w-0 flex-1 text-left group cursor-pointer"
                  >
                    <div className="h-9 w-9 rounded-full bg-[#34C759]/10 dark:bg-[#30D158]/15 flex items-center justify-center shrink-0">
                      <ChartNoAxesCombined className="w-4 h-4 text-[#34C759] dark:text-[#30D158]" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] group-hover:text-[#007AFF] dark:group-hover:text-[#0A84FF] transition truncate">
                        {inv.name}
                      </p>
                      <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                        {formatDateDisplay(inv.investmentDate, dataset.settings.dateFormat)}
                        {inv.currentValue !== null && (
                          <span
                            className={`ml-2 font-medium ${
                              pl >= 0
                                ? 'text-[#34C759] dark:text-[#30D158]'
                                : 'text-[#FF3B30] dark:text-[#FF453A]'
                            }`}
                          >
                            {pl >= 0 ? '+' : ''}
                            {formatCurrency(pl, inv.currency, numFmt)}
                          </span>
                        )}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0 pl-2">
                    <button
                      type="button"
                      onClick={() => setSelectedInvestment(inv)}
                      className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:text-[#007AFF] dark:hover:text-[#0A84FF] tabular-nums transition mr-1"
                    >
                      {inv.currentValue !== null
                        ? formatCurrency(inv.currentValue, inv.currentValueCurrency || inv.currency, numFmt)
                        : formatCurrency(inv.amountInvested, inv.currency, numFmt)}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(inv)}
                      className="apple-btn-icon h-8 w-8"
                      aria-label="Edit investment"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        performSyncAction('archiveInvestment', { id: inv.id }, `Archived ${inv.name}`)
                      }
                      className="apple-btn-icon h-8 w-8 hover:text-[#FF3B30] dark:hover:text-[#FF453A]"
                      aria-label="Archive investment"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Investment Details Modal */}
      <BottomSheet
        open={Boolean(selectedInvestment)}
        onClose={() => setSelectedInvestment(null)}
        title={selectedInvestment ? selectedInvestment.name : 'Investment Details'}
        subtitle={selectedInvestment ? selectedInvestment.status : undefined}
        footer={
          selectedInvestment && (
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={async () => {
                  const inv = selectedInvestment;
                  setSelectedInvestment(null);
                  await performSyncAction('archiveInvestment', { id: inv.id }, `Archived ${inv.name}`);
                }}
                className="apple-btn-danger-outline h-10 px-4 text-[13px]"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Archive</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedInvestment(null)}
                  className="apple-btn-secondary h-10 px-4 text-[13px]"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const inv = selectedInvestment;
                    setSelectedInvestment(null);
                    openEdit(inv);
                  }}
                  className="apple-btn-primary h-10 px-4 text-[13px]"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              </div>
            </div>
          )
        }
      >
        {selectedInvestment && (() => {
          const inv = selectedInvestment;
          const valCur = inv.currentValueCurrency || inv.currency;
          const currentNative =
            inv.currentValue !== null
              ? convertCurrency(inv.currentValue, valCur, inv.currency, rates)
              : inv.amountInvested;
          const pl = currentNative - inv.amountInvested;
          const returnPct =
            inv.amountInvested > 0 ? Math.round((pl / inv.amountInvested) * 10000) / 100 : 0;
          const customEntries = Object.entries(inv.customFields || {}).filter(
            ([, v]) => v !== '' && v !== null && v !== undefined
          );
          const customFieldLabel = (key: string) =>
            dataset.customFields.find((f) => f.key === key)?.label || key;

          return (
            <div className="space-y-4">
              <div className="apple-subsurface p-4 grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">Amount Invested</p>
                  <p className="mt-0.5 text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                    {formatCurrency(inv.amountInvested, inv.currency, numFmt)}
                  </p>
                  {inv.currency !== displayCurrency && (
                    <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                      ≈{' '}
                      {formatCurrency(
                        convertCurrency(inv.amountInvested, inv.currency, displayCurrency, rates),
                        displayCurrency,
                        numFmt
                      )}
                    </p>
                  )}
                </div>

                <div>
                  <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">Current Value</p>
                  <p className="mt-0.5 text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                    {inv.currentValue !== null
                      ? formatCurrency(inv.currentValue, valCur, numFmt)
                      : 'Not updated'}
                  </p>
                  {inv.currentValue !== null && valCur !== displayCurrency && (
                    <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                      ≈{' '}
                      {formatCurrency(
                        convertCurrency(inv.currentValue, valCur, displayCurrency, rates),
                        displayCurrency,
                        numFmt
                      )}
                    </p>
                  )}
                </div>

                <div>
                  <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">Profit / Loss</p>
                  <p
                    className={`mt-0.5 text-[14px] font-semibold tabular-nums ${
                      inv.currentValue === null
                        ? 'text-[#86868B] dark:text-[#8E8E93]'
                        : pl >= 0
                        ? 'text-[#34C759] dark:text-[#30D158]'
                        : 'text-[#FF3B30] dark:text-[#FF453A]'
                    }`}
                  >
                    {inv.currentValue === null
                      ? '—'
                      : `${pl >= 0 ? '+' : ''}${formatCurrency(pl, inv.currency, numFmt)} (${returnPct}%)`}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">Investment Date</p>
                  <p className="mt-0.5 text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {formatDateDisplay(inv.investmentDate, dataset.settings.dateFormat)}
                  </p>
                </div>
              </div>

              <div className="rounded-[16px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] text-[13px]">
                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#86868B] dark:text-[#8E8E93]">Status</span>
                  <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {inv.status}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#86868B] dark:text-[#8E8E93]">Currencies</span>
                  <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {inv.currency}
                    {valCur !== inv.currency ? ` → ${valCur}` : ''}
                  </span>
                </div>
                {inv.notes && (
                  <div className="px-4 py-2.5 space-y-1">
                    <span className="text-[#86868B] dark:text-[#8E8E93] block">Notes</span>
                    <p className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-pre-wrap">
                      {inv.notes}
                    </p>
                  </div>
                )}
                {customEntries.map(([k, v]) => (
                  <div key={k} className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#86868B] dark:text-[#8E8E93]">{customFieldLabel(k)}</span>
                    <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}
                    </span>
                  </div>
                ))}
                {inv.createdAt && (
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#86868B] dark:text-[#8E8E93]">Created</span>
                    <span className="font-medium text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                      {formatDateDisplay(inv.createdAt, dataset.settings.dateFormat)}
                    </span>
                  </div>
                )}
                {inv.updatedAt && (
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#86868B] dark:text-[#8E8E93]">Last Updated</span>
                    <span className="font-medium text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                      {formatDateDisplay(inv.updatedAt, dataset.settings.dateFormat)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </BottomSheet>

      <BottomSheet
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add Investment'}
        footer={
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="apple-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="inv-form"
              disabled={saving}
              className="apple-btn-primary"
            >
              {saving ? 'Saving...' : 'Save Investment'}
            </button>
          </div>
        }
      >
        <form id="inv-form" onSubmit={handleSave} className="space-y-4 min-w-0 max-w-full">
          <div className="min-w-0">
            <label className="apple-label">Investment Name *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="min-w-0">
              <label className="apple-label">Amount Invested *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amountInvested}
                onChange={(e) => setAmountInvested(e.target.value)}
                className={`${inputClass} tabular-nums`}
              />
            </div>
            <div className="min-w-0">
              <label className="apple-label">Currency</label>
              <select
                value={currency}
                onChange={(e) => {
                  setCurrency(e.target.value);
                  setCurrentValueCurrency(e.target.value);
                }}
                className={inputClass}
              >
                {dataset.lists.currencies.map((c, idx) => (
                  <option key={`${c}-${idx}`} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2 sm:col-span-1 min-w-0">
              <label className="apple-label">Date *</label>
              <input
                type="date"
                required
                max={getTodayISO()}
                value={investmentDate}
                onChange={(e) => {
                  const next = e.target.value;
                  const today = getTodayISO();
                  setInvestmentDate(next && next > today ? today : next);
                }}
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="apple-label">Current Value (Optional)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={currentValue}
                onChange={(e) => setCurrentValue(e.target.value)}
                placeholder="Leave blank if unvalued"
                className={`${inputClass} tabular-nums`}
              />
            </div>
            <div className="min-w-0">
              <label className="apple-label">Valuation Currency</label>
              <select
                value={currentValueCurrency}
                onChange={(e) => setCurrentValueCurrency(e.target.value)}
                className={inputClass}
              >
                {dataset.lists.currencies.map((c, idx) => (
                  <option key={`${c}-${idx}`} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="min-w-0">
            <label className="apple-label">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="apple-textarea"
            />
          </div>

          <CustomFieldsRenderer
            entity="Investments"
            definitions={dataset.customFields}
            values={customFields}
            onChange={setCustomFields}
          />
        </form>
      </BottomSheet>
    </div>
  );
};
