import React, { useEffect, useMemo, useState } from 'react';
import { useFinance } from '../../context/FinanceContext';
import { EMICalculationMethod } from '../../types/finance';
import { formatCurrency, formatDateDisplay, getTodayISO } from '../../utils/calculations';
import { generateCustomEMISchedule } from '../../utils/customEmi';
import { BottomSheet } from '../common/BottomSheet';
import { CustomFieldsRenderer } from '../common/CustomFieldsRenderer';

interface EMIPlanModalProps {
  open: boolean;
  onClose: () => void;
  defaultPersonId?: string;
}

export const EMIPlanModal: React.FC<EMIPlanModalProps> = ({
  open,
  onClose,
  defaultPersonId,
}) => {
  const { dataset, performSyncAction } = useFinance();
  const activePeople = dataset.people.filter((p) => p.status !== 'Archived');

  const [personId, setPersonId] = useState('');
  const [planName, setPlanName] = useState('');
  const [calculationMethod, setCalculationMethod] = useState<EMICalculationMethod>('fixed_count');
  const [purchaseAmount, setPurchaseAmount] = useState('');
  const [installmentCount, setInstallmentCount] = useState('6');
  const [monthlyInstallmentAmount, setMonthlyInstallmentAmount] = useState('');
  const [currency, setCurrency] = useState(dataset.settings.defaultCurrency || 'INR');
  const [firstDueDate, setFirstDueDate] = useState(getTodayISO());
  const [dueDay, setDueDay] = useState(String(new Date().getDate()));
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<Record<string, string | number | boolean>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const pId = defaultPersonId || '';
    const p = activePeople.find((x) => x.id === pId);
    setPersonId(pId);
    setCurrency(p?.defaultCurrency || dataset.settings.defaultCurrency || 'INR');
    setPlanName('');
    setCalculationMethod('fixed_count');
    setPurchaseAmount('');
    setInstallmentCount('6');
    setMonthlyInstallmentAmount('');
    const today = getTodayISO();
    setFirstDueDate(today);
    setDueDay(String(Number(today.slice(8, 10)) || 1));
    setNotes('');
    setCustomFields({});
  }, [open, defaultPersonId]);

  const purchaseAmtNum = Number(purchaseAmount) || 0;
  const countNum = Math.max(1, Math.min(240, Math.floor(Number(installmentCount) || 1)));
  const monthlyAmtNum = Number(monthlyInstallmentAmount) || 0;

  const schedulePreview = useMemo(() => {
    if (purchaseAmtNum <= 0) return null;
    if (calculationMethod === 'fixed_monthly' && monthlyAmtNum <= 0) return null;

    const person = activePeople.find((p) => p.id === personId);
    try {
      return generateCustomEMISchedule({
        id: 'PREVIEW',
        personId,
        personName: person?.name || 'Personal Expense',
        planName: planName || 'Custom EMI',
        purchaseAmount: purchaseAmtNum,
        calculationMethod,
        installmentCount: countNum,
        monthlyInstallmentAmount: monthlyAmtNum,
        currency,
        firstDueDate,
        dueDay: Number(dueDay) || 1,
      });
    } catch {
      return null;
    }
  }, [
    purchaseAmtNum,
    calculationMethod,
    countNum,
    monthlyAmtNum,
    personId,
    planName,
    currency,
    firstDueDate,
    dueDay,
    activePeople,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!planName.trim()) return setError('Please enter an EMI name.');
    if (purchaseAmtNum <= 0) return setError('Purchase amount must be greater than zero.');
    if (calculationMethod === 'fixed_count' && countNum < 1) {
      return setError('Number of installments must be at least 1.');
    }
    if (calculationMethod === 'fixed_monthly' && monthlyAmtNum <= 0) {
      return setError('Monthly installment amount must be greater than zero.');
    }
    if (!schedulePreview || schedulePreview.installments.length === 0) {
      return setError('Schedule could not be generated. Please check your entries.');
    }

    setSaving(true);
    setError(null);
    const { planMeta, installments } = schedulePreview;
    const person = activePeople.find((p) => p.id === personId);
    const lastDue = installments[installments.length - 1]?.dueDate || firstDueDate;

    const ok = await performSyncAction(
      'createCustomEMIExpense',
      {
        personId,
        personName: person?.name || 'Personal Expense',
        planName: planName.trim(),
        description: planName.trim(),
        calculationMethod,
        planCategory: 'Expense',
        totalPrincipal: purchaseAmtNum,
        amount: purchaseAmtNum,
        installmentAmount: planMeta.monthlyInstallmentAmount,
        currency,
        date: getTodayISO(),
        startDate: getTodayISO(),
        firstDueDate,
        dueDay: Math.max(1, Math.min(31, Math.floor(Number(dueDay) || 1))),
        numberOfInstallments: planMeta.numberOfInstallments,
        endDate: lastDue,
        category: 'EMI Purchase',
        notes: notes.trim(),
        customFields,
        installments,
      },
      `Created Custom EMI "${planName.trim()}" (${planMeta.numberOfInstallments} monthly installments)`
    );
    setSaving(false);
    if (ok) onClose();
  };

  const inputClass =
    'w-full min-w-0 max-w-full rounded-full border border-[#E7EAF0] dark:border-[#30343D] bg-[#F7F8FA] dark:bg-[#101216] px-3.5 py-2 text-base sm:text-sm text-[#171A22] dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#1677FF]/40';

  const numFmt = dataset.settings.numberFormat;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Create Custom EMI"
      subtitle="Zero-interest custom monthly installments. Future expenses are only created when you pay."
      maxWidthClass="sm:max-w-2xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#747B8A] dark:text-[#9CA3AF]">
            {schedulePreview ? (
              <>
                {schedulePreview.planMeta.numberOfInstallments} monthly installments ·{' '}
                <span className="font-semibold text-[#171A22] dark:text-[#F8FAFC] tabular-nums">
                  {formatCurrency(schedulePreview.planMeta.purchaseAmount, currency, numFmt)}
                </span>
              </>
            ) : (
              'Enter purchase details to preview schedule'
            )}
          </div>
          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-[#E7EAF0] dark:border-[#30343D] text-sm font-medium text-[#747B8A]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="custom-emi-plan-form"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-brand-gradient text-sm font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
            >
              {saving ? 'Creating...' : 'Create Custom EMI'}
            </button>
          </div>
        </div>
      }
    >
      <form id="custom-emi-plan-form" onSubmit={handleSubmit} className="space-y-4 min-w-0 max-w-full">
        {error && (
          <p className="text-xs font-medium text-[#DC2626] bg-[#DC2626]/5 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className="block text-xs font-medium text-[#747B8A] mb-1">EMI Name *</label>
            <input
              type="text"
              required
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
              placeholder="e.g., MacBook Pro / Furniture"
              className={inputClass}
            />
          </div>

          <div className="min-w-0">
            <label className="block text-xs font-medium text-[#747B8A] mb-1">
              Account / Person (Optional)
            </label>
            <select
              value={personId}
              onChange={(e) => {
                setPersonId(e.target.value);
                const p = activePeople.find((x) => x.id === e.target.value);
                if (p) setCurrency(p.defaultCurrency || 'INR');
              }}
              className={inputClass}
            >
              <option value="">Personal Expense (Self)</option>
              {activePeople.map((p, idx) => (
                <option key={`${p.id || 'p'}-${idx}`} value={p.id}>
                  {p.name} ({p.id})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Purchase Amount & Currency */}
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2 min-w-0">
            <label className="block text-xs font-medium text-[#747B8A] mb-1">
              Purchase Amount *
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={purchaseAmount}
              onChange={(e) => setPurchaseAmount(e.target.value)}
              placeholder="0.00"
              className={`${inputClass} font-semibold tabular-nums`}
            />
          </div>

          <div className="min-w-0">
            <label className="block text-xs font-medium text-[#747B8A] mb-1">Currency</label>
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

        {/* Calculation Method Segmented Switch */}
        <div className="space-y-1.5 min-w-0">
          <label className="block text-xs font-medium text-[#747B8A]">
            Calculation Method *
          </label>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F7F8FA] dark:bg-[#101216] border border-[#E7EAF0] dark:border-[#30343D]">
            <button
              type="button"
              onClick={() => setCalculationMethod('fixed_count')}
              className={`py-2 px-2 text-xs font-semibold rounded-lg transition ${
                calculationMethod === 'fixed_count'
                  ? 'bg-white dark:bg-[#1A1D24] text-[#1677FF] shadow-xs'
                  : 'text-[#747B8A] dark:text-[#9CA3AF]'
              }`}
            >
              Fixed Installment Count
            </button>
            <button
              type="button"
              onClick={() => setCalculationMethod('fixed_monthly')}
              className={`py-2 px-2 text-xs font-semibold rounded-lg transition ${
                calculationMethod === 'fixed_monthly'
                  ? 'bg-white dark:bg-[#1A1D24] text-[#1677FF] shadow-xs'
                  : 'text-[#747B8A] dark:text-[#9CA3AF]'
              }`}
            >
              Fixed Monthly Amount
            </button>
          </div>
        </div>

        {/* Dynamic Method Input + Auto-calculated Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {calculationMethod === 'fixed_count' ? (
            <>
              <div className="min-w-0">
                <label className="block text-xs font-medium text-[#747B8A] mb-1">
                  Number of Installments *
                </label>
                <input
                  type="number"
                  min="1"
                  max="240"
                  required
                  value={installmentCount}
                  onChange={(e) => setInstallmentCount(e.target.value)}
                  className={`${inputClass} tabular-nums`}
                />
              </div>
              <div className="min-w-0 rounded-2xl border border-[#E7EAF0] dark:border-[#30343D] bg-[#F7F8FA] dark:bg-[#101216] px-4 py-2 flex flex-col justify-center">
                <span className="text-[11px] text-[#747B8A]">Calculated Monthly Amount</span>
                <span className="text-sm font-semibold text-[#1677FF] tabular-nums">
                  {schedulePreview
                    ? formatCurrency(schedulePreview.planMeta.monthlyInstallmentAmount, currency, numFmt)
                    : '—'}
                </span>
                {schedulePreview?.planMeta.hasUnevenFinal && (
                  <span className="text-[11px] text-[#747B8A] tabular-nums">
                    Final installment:{' '}
                    {formatCurrency(schedulePreview.planMeta.finalInstallmentAmount, currency, numFmt)}
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="min-w-0">
                <label className="block text-xs font-medium text-[#747B8A] mb-1">
                  Monthly Installment Amount *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={monthlyInstallmentAmount}
                  onChange={(e) => setMonthlyInstallmentAmount(e.target.value)}
                  placeholder="0.00"
                  className={`${inputClass} tabular-nums`}
                />
              </div>
              <div className="min-w-0 rounded-2xl border border-[#E7EAF0] dark:border-[#30343D] bg-[#F7F8FA] dark:bg-[#101216] px-4 py-2 flex flex-col justify-center">
                <span className="text-[11px] text-[#747B8A]">Calculated Installments</span>
                <span className="text-sm font-semibold text-[#1677FF] tabular-nums">
                  {schedulePreview
                    ? `${schedulePreview.planMeta.numberOfInstallments} months`
                    : '—'}
                </span>
                {schedulePreview?.planMeta.hasUnevenFinal && (
                  <span className="text-[11px] text-[#747B8A] tabular-nums">
                    Final installment:{' '}
                    {formatCurrency(schedulePreview.planMeta.finalInstallmentAmount, currency, numFmt)}
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        {/* First Installment Date & Monthly Due Day */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className="block text-xs font-medium text-[#747B8A] mb-1">
              First Installment Date *
            </label>
            <input
              type="date"
              required
              value={firstDueDate}
              onChange={(e) => {
                setFirstDueDate(e.target.value);
                if (e.target.value) {
                  setDueDay(String(Number(e.target.value.slice(8, 10)) || 1));
                }
              }}
              className={inputClass}
            />
          </div>

          <div className="min-w-0">
            <label className="block text-xs font-medium text-[#747B8A] mb-1">
              Monthly Due Day (1–31) *
            </label>
            <input
              type="number"
              min="1"
              max="31"
              required
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </div>
        </div>

        <div className="min-w-0">
          <label className="block text-xs font-medium text-[#747B8A] mb-1">
            Notes (Optional)
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Merchant, card, or purchase notes..."
            className={inputClass}
          />
        </div>

        {/* Monthly Schedule Preview */}
        {schedulePreview && schedulePreview.installments.length > 0 && (
          <div className="rounded-xl border border-[#E7EAF0] dark:border-[#30343D] bg-[#F7F8FA] dark:bg-[#101216] p-3">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-[#747B8A]">
                Monthly Schedule Preview ({schedulePreview.installments.length} installments)
              </p>
              <span className="text-[11px] font-medium text-[#16A34A]">0% Interest</span>
            </div>
            <div className="max-h-40 overflow-y-auto divide-y divide-[#E7EAF0] dark:divide-[#30343D] text-xs">
              {schedulePreview.installments.map((item, idx) => (
                <div
                  key={`${item.id || 'prev'}-${idx}`}
                  className="py-1.5 flex items-center justify-between tabular-nums"
                >
                  <span className="text-[#747B8A]">
                    #{item.installmentNumber} ·{' '}
                    {formatDateDisplay(item.dueDate, dataset.settings.dateFormat)}
                  </span>
                  <span className="font-semibold text-[#171A22] dark:text-[#F8FAFC]">
                    {formatCurrency(item.scheduledAmount, item.currency, numFmt)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <CustomFieldsRenderer
          entity="EMI Plans"
          definitions={dataset.customFields}
          values={customFields}
          onChange={setCustomFields}
        />
      </form>
    </BottomSheet>
  );
};
