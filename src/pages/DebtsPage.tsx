import React, { useEffect, useMemo, useState } from 'react';
import { Archive, CheckCircle2, Edit3, Landmark, Plus } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { Debt, PeopleEMIMethod, PeopleRepaymentType } from '../types/finance';
import {
  computeDebtMetrics,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  roundCurrency,
} from '../utils/calculations';
import { addMonthsWithDueDay } from '../utils/customEmi';
import { calculateMonthlyInterest, calculatePeopleEMI } from '../utils/peopleModel';
import { BottomSheet } from '../components/common/BottomSheet';
import { CustomFieldsRenderer } from '../components/common/CustomFieldsRenderer';
import { RepaymentTypeSection } from '../components/modals/RepaymentTypeSection';

interface DebtsPageProps {
  autoOpenAddKey?: number;
  onAutoOpenHandled?: () => void;
}

export const DebtsPage: React.FC<DebtsPageProps> = ({
  autoOpenAddKey = 0,
  onAutoOpenHandled,
}) => {
  const { dataset, displayCurrency, performSyncAction } = useFinance();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Debt | null>(null);

  const [creditor, setCreditor] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [dueDate, setDueDate] = useState('');
  const [amount, setAmount] = useState('');
  const [amountPaid, setAmountPaid] = useState('0');
  const [currency, setCurrency] = useState('INR');
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<Record<string, string | number | boolean>>({});

  // Repayment options (One-time / EMI / Interest)
  const [repaymentType, setRepaymentType] = useState<PeopleRepaymentType>('One-time');
  const [emiMethod, setEmiMethod] = useState<PeopleEMIMethod>('fixed_count');
  const [emiInstallmentCount, setEmiInstallmentCount] = useState('12');
  const [emiMonthlyAmount, setEmiMonthlyAmount] = useState('');
  const [monthlyInterestRate, setMonthlyInterestRate] = useState('2');
  const [firstPaymentDate, setFirstPaymentDate] = useState(addMonthsWithDueDay(getTodayISO(), 1));

  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const rates = dataset.settings.exchangeRatesToINR;
  const numFmt = dataset.settings.numberFormat;
  const metrics = useMemo(
    () => computeDebtMetrics(dataset.debts, displayCurrency, rates),
    [dataset.debts, displayCurrency, rates]
  );
  const activeDebts = dataset.debts.filter((d) => d.status !== 'Archived');

  const numericPrincipal = Math.max(
    0,
    roundCurrency((Number(amount) || 0) - (Number(amountPaid) || 0))
  );

  const emiPreview = useMemo(() => {
    if (repaymentType !== 'EMI' || numericPrincipal <= 0) return { calc: null, err: '' };
    try {
      const calc = calculatePeopleEMI({
        principalAmount: numericPrincipal,
        emiMethod,
        emiInstallmentCount: emiMethod === 'fixed_count' ? Number(emiInstallmentCount) : undefined,
        emiMonthlyAmount: emiMethod === 'fixed_monthly' ? Number(emiMonthlyAmount) : undefined,
      });
      return { calc, err: '' };
    } catch (e) {
      return { calc: null, err: e instanceof Error ? e.message : 'Invalid EMI configuration.' };
    }
  }, [repaymentType, numericPrincipal, emiMethod, emiInstallmentCount, emiMonthlyAmount]);

  const interestPreview = useMemo(() => {
    if (repaymentType !== 'Interest' || numericPrincipal <= 0) return 0;
    return calculateMonthlyInterest(numericPrincipal, Number(monthlyInterestRate) || 0);
  }, [repaymentType, numericPrincipal, monthlyInterestRate]);

  const openAdd = () => {
    const today = getTodayISO();
    setEditing(null);
    setCreditor('');
    setDescription('');
    setDate(today);
    setDueDate('');
    setAmount('');
    setAmountPaid('0');
    setCurrency(dataset.settings.defaultCurrency || 'INR');
    setNotes('');
    setCustomFields({});
    setRepaymentType('One-time');
    setEmiMethod('fixed_count');
    setEmiInstallmentCount('12');
    setEmiMonthlyAmount('');
    setMonthlyInterestRate('2');
    setFirstPaymentDate(addMonthsWithDueDay(today, 1));
    setFormError(null);
    setModalOpen(true);
  };

  useEffect(() => {
    if (autoOpenAddKey > 0) {
      openAdd();
      onAutoOpenHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenAddKey]);

  const openEdit = (d: Debt) => {
    const baseDate = d.date || getTodayISO();
    setEditing(d);
    setCreditor(d.creditor);
    setDescription(d.description);
    setDate(baseDate);
    setDueDate(d.dueDate || '');
    setAmount(String(d.amount));
    setAmountPaid(String(d.amountPaid));
    setCurrency(d.currency);
    setNotes(d.notes);
    setCustomFields(d.customFields || {});
    setRepaymentType(d.repaymentType || 'One-time');
    setEmiMethod(d.emiMethod || 'fixed_count');
    setEmiInstallmentCount(d.emiInstallmentCount ? String(d.emiInstallmentCount) : '12');
    setEmiMonthlyAmount(d.emiMonthlyAmount ? String(d.emiMonthlyAmount) : '');
    setMonthlyInterestRate(d.monthlyInterestRate ? String(d.monthlyInterestRate) : '2');
    setFirstPaymentDate(d.firstPaymentDate || addMonthsWithDueDay(baseDate, 1));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);

    if (!creditor.trim()) {
      setFormError('Creditor name is required.');
      return;
    }
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      setFormError('Amount must be greater than zero.');
      return;
    }

    const effectiveFirstDate = firstPaymentDate || addMonthsWithDueDay(date || getTodayISO(), 1);
    if (repaymentType === 'EMI' && numericPrincipal > 0) {
      if (emiPreview.err || !emiPreview.calc) {
        setFormError(emiPreview.err || 'Enter valid EMI terms.');
        return;
      }
    }
    if (repaymentType === 'Interest') {
      const rate = Number(monthlyInterestRate);
      if (!Number.isFinite(rate) || rate <= 0) {
        setFormError('Monthly interest percentage must be greater than zero.');
        return;
      }
    }

    const payload: Record<string, unknown> = {
      id: editing?.id,
      creditor: creditor.trim(),
      description: description.trim(),
      date,
      dueDate: dueDate || undefined,
      amount: Number(amount),
      amountPaid: Number(amountPaid) || 0,
      currency,
      notes: notes.trim(),
      repaymentType,
      customFields,
    };

    if (repaymentType === 'EMI') {
      payload.emiMethod = emiMethod;
      payload.emiInstallmentCount = emiPreview.calc?.installmentCount ?? (Number(emiInstallmentCount) || undefined);
      payload.emiMonthlyAmount = emiPreview.calc?.monthlyInstallmentAmount ?? (Number(emiMonthlyAmount) || undefined);
      payload.firstPaymentDate = effectiveFirstDate;
    } else if (repaymentType === 'Interest') {
      payload.monthlyInterestRate = Number(monthlyInterestRate);
      payload.firstPaymentDate = effectiveFirstDate;
    }

    setSaving(true);
    const ok = await performSyncAction(
      editing ? 'updateDebt' : 'addDebt',
      payload,
      editing ? `Updated debt (${creditor.trim()})` : `Added debt (${creditor.trim()})`
    );
    setSaving(false);
    if (ok) setModalOpen(false);
  };

  const inputClass = 'apple-input';

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93]">
          Independent liabilities tracker
        </p>

        <button
          type="button"
          onClick={openAdd}
          className="apple-btn-primary shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Debt</span>
        </button>
      </div>

      {/* Total Liabilities + Combined Total Paid & Remaining Card */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
        <div className="sm:col-span-5 apple-card p-5 flex flex-col justify-center">
          <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93]">
            Total Liabilities
          </p>
          <p className="mt-1.5 text-[24px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
            {formatCurrency(metrics.totalLiabilities, displayCurrency, numFmt)}
          </p>
        </div>

        <div className="sm:col-span-7 apple-card grid grid-cols-2 divide-x divide-[#E5E5EA] dark:divide-[#38383A]">
          <div className="p-5 flex flex-col justify-center min-w-0">
            <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93] truncate">
              Total Paid
            </p>
            <p className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-tight text-[#34C759] dark:text-[#30D158] tabular-nums truncate">
              {formatCurrency(metrics.totalPaid, displayCurrency, numFmt)}
            </p>
          </div>
          <div className="p-5 flex flex-col justify-center min-w-0">
            <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93] truncate">
              Total Remaining
            </p>
            <p className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-tight text-[#FF3B30] dark:text-[#FF453A] tabular-nums truncate">
              {formatCurrency(metrics.remainingLiabilities, displayCurrency, numFmt)}
            </p>
          </div>
        </div>
      </div>

      <div className="apple-card p-5 sm:p-6">
        {activeDebts.length === 0 ? (
          <div className="py-10 text-center">
            <Landmark className="w-8 h-8 text-[#86868B]/60 mx-auto mb-2.5" />
            <p className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Zero outstanding liabilities
            </p>
            <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93] mt-0.5">
              Add a liability to track one-time, EMI, or interest-based debt here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
            {activeDebts.map((d, idx) => (
              <div
                key={`${d.id || 'debt'}-${idx}`}
                className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="h-9 w-9 rounded-full bg-[#FF3B30]/10 dark:bg-[#FF453A]/15 flex items-center justify-center shrink-0">
                    <Landmark className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {d.creditor}
                    </p>
                    <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] truncate">
                      {d.description || 'Liability'}
                      {d.repaymentType && d.repaymentType !== 'One-time' ? ` · ${d.repaymentType}` : ''}
                    </p>
                    <p
                      className={`text-[11px] tabular-nums ${
                        d.status === 'Settled'
                          ? 'text-[#34C759] dark:text-[#30D158] font-medium'
                          : 'text-[#86868B] dark:text-[#8E8E93]'
                      }`}
                    >
                      {formatDateDisplay(d.date, dataset.settings.dateFormat)} · {d.status}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 pl-2">
                  <span className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mr-1">
                    {formatCurrency(d.outstandingAmount, d.currency, numFmt)}
                  </span>
                  {d.status !== 'Settled' && (
                    <button
                      type="button"
                      onClick={() =>
                        performSyncAction('settleDebt', { id: d.id }, `Settled debt ${d.creditor}`)
                      }
                      className="apple-btn-icon h-8 w-8 text-[#34C759] dark:text-[#30D158] hover:bg-[#34C759]/10"
                      title="Mark settled"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEdit(d)}
                    className="apple-btn-icon h-8 w-8"
                    aria-label="Edit debt"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      performSyncAction('archiveDebt', { id: d.id }, `Archived debt ${d.creditor}`)
                    }
                    className="apple-btn-icon h-8 w-8 hover:text-[#FF3B30] dark:hover:text-[#FF453A]"
                    aria-label="Archive debt"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <BottomSheet
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Debt (${editing.creditor})` : 'Add Debt'}
        maxWidthClass="sm:max-w-lg"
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
              form="debt-form"
              disabled={saving}
              className="apple-btn-primary"
            >
              {saving ? 'Saving...' : 'Save Debt'}
            </button>
          </div>
        }
      >
        <form id="debt-form" onSubmit={handleSave} className="space-y-4 min-w-0 max-w-full">
          {formError && (
            <p className="text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/8 border border-[#FF3B30]/20 rounded-[12px] px-3.5 py-2.5">
              {formError}
            </p>
          )}

          <div className="min-w-0">
            <label className="apple-label">
              Creditor <span className="text-[#FF3B30]">*</span>
            </label>
            <input
              type="text"
              required
              value={creditor}
              onChange={(e) => setCreditor(e.target.value)}
              placeholder="e.g., HDFC Bank"
              className={inputClass}
            />
          </div>

          <div className="min-w-0">
            <label className="apple-label">
              Transaction Name <span className="text-[#FF3B30]">*</span>
            </label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g., Car loan / Credit card"
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="min-w-0">
              <label className="apple-label">
                Amount <span className="text-[#FF3B30]">*</span>
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className={`${inputClass} font-semibold tabular-nums`}
              />
            </div>
            <div className="min-w-0">
              <label className="apple-label">Amount Paid</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={amountPaid}
                onChange={(e) => setAmountPaid(e.target.value)}
                className={`${inputClass} tabular-nums`}
              />
            </div>
            <div className="min-w-0">
              <label className="apple-label">Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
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

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="apple-label">Transaction Date</label>
              <input
                type="date"
                required
                max={getTodayISO()}
                value={date}
                onChange={(e) => {
                  const next = e.target.value;
                  const today = getTodayISO();
                  setDate(next && next > today ? today : next);
                }}
                className={inputClass}
              />
            </div>
            <div className="min-w-0">
              <label className="apple-label">Due Date (Optional)</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="min-w-0">
            <label className="apple-label">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes..."
              className="apple-textarea"
            />
          </div>

          <RepaymentTypeSection
            repaymentType={repaymentType}
            onRepaymentTypeChange={(next) => {
              setRepaymentType(next);
              setFormError(null);
              if (next !== 'One-time' && !firstPaymentDate) {
                setFirstPaymentDate(addMonthsWithDueDay(date || getTodayISO(), 1));
              }
            }}
            currency={currency}
            numberFormat={numFmt}
            emiMethod={emiMethod}
            onEmiMethodChange={setEmiMethod}
            emiInstallmentCount={emiInstallmentCount}
            onEmiInstallmentCountChange={setEmiInstallmentCount}
            emiMonthlyAmount={emiMonthlyAmount}
            onEmiMonthlyAmountChange={setEmiMonthlyAmount}
            monthlyInterestRate={monthlyInterestRate}
            onMonthlyInterestRateChange={setMonthlyInterestRate}
            firstPaymentDate={firstPaymentDate}
            onFirstPaymentDateChange={setFirstPaymentDate}
            emiPreview={emiPreview}
            interestPreview={interestPreview}
          />

          <CustomFieldsRenderer
            entity="Debts"
            definitions={dataset.customFields}
            values={customFields}
            onChange={setCustomFields}
          />
        </form>
      </BottomSheet>
    </div>
  );
};
