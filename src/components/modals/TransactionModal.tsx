import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, CalendarDays } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { EMICalculationMethod, EMIInstallment, Transaction, TransactionType } from '../../types/finance';
import {
  computeInstallmentStatus,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
} from '../../utils/calculations';
import { generateCustomEMISchedule } from '../../utils/customEmi';
import { BottomSheet } from '../common/BottomSheet';
import { CustomFieldsRenderer } from '../common/CustomFieldsRenderer';

interface TransactionModalProps {
  open: boolean;
  onClose: () => void;
  editingTransaction?: Transaction | null;
  defaultPersonId?: string;
  onOpenNewEMIPlan: (personId?: string) => void;
  onSelectInstallmentForPayment: (inst: EMIInstallment) => void;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  open,
  onClose,
  editingTransaction,
  defaultPersonId,
  onOpenNewEMIPlan,
  onSelectInstallmentForPayment,
}) => {
  const { dataset, performSyncAction } = useFinance();
  const activePeople = dataset.people.filter((p) => p.status !== 'Archived');

  const [modeStep, setModeStep] = useState<'choose' | 'one_time' | 'emi_choose'>('choose');
  const [personId, setPersonId] = useState('');
  const [transactionType, setTransactionType] = useState<TransactionType>('Expense');
  const [date, setDate] = useState(getTodayISO());
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(dataset.settings.defaultCurrency || 'INR');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(dataset.lists.categories[0] || 'Other');
  const [paymentMethod, setPaymentMethod] = useState(dataset.lists.paymentMethods[0] || 'UPI');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [reducesPrincipal, setReducesPrincipal] = useState(true);
  const [customFields, setCustomFields] = useState<Record<string, string | number | boolean>>({});
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Custom EMI inline creation inside Expense transaction
  const [enableCustomEmi, setEnableCustomEmi] = useState(false);
  const [emiName, setEmiName] = useState('');
  const [calculationMethod, setCalculationMethod] = useState<EMICalculationMethod>('fixed_count');
  const [installmentCount, setInstallmentCount] = useState('6');
  const [monthlyInstallmentAmount, setMonthlyInstallmentAmount] = useState('');
  const [firstDueDate, setFirstDueDate] = useState(getTodayISO());
  const [dueDay, setDueDay] = useState(String(new Date().getDate()));

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const today = getTodayISO();
    if (editingTransaction) {
      setModeStep('one_time');
      setPersonId(editingTransaction.personId);
      setTransactionType(editingTransaction.transactionType);
      setDate(editingTransaction.date || '');
      setAmount(String(editingTransaction.amount));
      setCurrency(editingTransaction.currency || 'INR');
      setDescription(editingTransaction.description || '');
      setCategory(editingTransaction.category || 'Personal Loan');
      setPaymentMethod(editingTransaction.paymentMethod || '');
      setReferenceNumber(editingTransaction.referenceNumber || '');
      setNotes(editingTransaction.notes || '');
      setReducesPrincipal(Boolean(editingTransaction.reducesPrincipal));
      setCustomFields(editingTransaction.customFields || {});
      setShowAdvanced(true);
      setEnableCustomEmi(false);
    } else {
      setModeStep('choose');
      const pId = defaultPersonId || '';
      const p = activePeople.find((x) => x.id === pId);
      setPersonId(pId);
      setTransactionType(defaultPersonId ? 'Lending' : 'Expense');
      setDate(today);
      setAmount('');
      setCurrency(p?.defaultCurrency || dataset.settings.defaultCurrency || 'INR');
      setDescription('');
      setCategory(defaultPersonId ? 'Personal Loan' : 'Other');
      setPaymentMethod(dataset.lists.paymentMethods[0] || 'UPI');
      setReferenceNumber('');
      setNotes('');
      setReducesPrincipal(true);
      setCustomFields({});
      setShowAdvanced(false);

      setEnableCustomEmi(false);
      setEmiName('');
      setCalculationMethod('fixed_count');
      setInstallmentCount('6');
      setMonthlyInstallmentAmount('');
      setFirstDueDate(today);
      setDueDay(String(Number(today.slice(8, 10)) || 1));
    }
  }, [open, editingTransaction, defaultPersonId]);

  const numAmt = Number(amount) || 0;
  const countNum = Math.max(1, Math.min(240, Math.floor(Number(installmentCount) || 1)));
  const monthlyAmtNum = Number(monthlyInstallmentAmount) || 0;
  const resolvedEmiName = (emiName || description).trim();

  const emiPreview = useMemo(() => {
    if (!enableCustomEmi || transactionType !== 'Expense' || editingTransaction) return null;
    if (numAmt <= 0) return null;
    if (calculationMethod === 'fixed_monthly' && monthlyAmtNum <= 0) return null;
    const person = activePeople.find((p) => p.id === personId);
    try {
      return generateCustomEMISchedule({
        id: 'PREVIEW',
        personId,
        personName: person?.name || 'Personal Expense',
        planName: resolvedEmiName || 'Custom EMI',
        purchaseAmount: numAmt,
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
    enableCustomEmi,
    transactionType,
    editingTransaction,
    numAmt,
    calculationMethod,
    monthlyAmtNum,
    countNum,
    personId,
    resolvedEmiName,
    currency,
    firstDueDate,
    dueDay,
    activePeople,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    if (transactionType !== 'Expense' && !personId) {
      return setError('Please select a person.');
    }
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      return setError('Amount must be a positive number.');
    }
    if (!description.trim() && !(enableCustomEmi && emiName.trim())) {
      return setError('Description is required.');
    }

    const isCustomEmiCreation = !editingTransaction && transactionType === 'Expense' && enableCustomEmi;

    if (isCustomEmiCreation) {
      if (!resolvedEmiName) return setError('EMI name is required.');
      if (calculationMethod === 'fixed_monthly' && monthlyAmtNum <= 0) {
        return setError('Preferred monthly installment amount must be positive.');
      }
      if (!emiPreview || emiPreview.installments.length === 0) {
        return setError('Could not generate Custom EMI schedule.');
      }

      setSaving(true);
      setError(null);
      const person = activePeople.find((p) => p.id === personId);
      const { planMeta, installments } = emiPreview;
      const lastDue = installments[installments.length - 1]?.dueDate || firstDueDate;

      const ok = await performSyncAction(
        'createCustomEMIExpense',
        {
          personId,
          personName: person?.name || 'Personal Expense',
          date: date || getTodayISO(),
          startDate: date || getTodayISO(),
          planName: resolvedEmiName,
          description: description.trim() || resolvedEmiName,
          calculationMethod,
          planCategory: 'Expense',
          totalPrincipal: numAmt,
          amount: numAmt,
          installmentAmount: planMeta.monthlyInstallmentAmount,
          currency,
          category: category || 'EMI Purchase',
          paymentMethod,
          referenceNumber: referenceNumber.trim(),
          notes: notes.trim(),
          firstDueDate,
          dueDay: Math.max(1, Math.min(31, Math.floor(Number(dueDay) || 1))),
          numberOfInstallments: planMeta.numberOfInstallments,
          endDate: lastDue,
          customFields,
          installments,
        },
        `Created Expense + Custom EMI "${resolvedEmiName}" (${planMeta.numberOfInstallments} months)`
      );
      setSaving(false);
      if (ok) onClose();
      return;
    }

    setSaving(true);
    setError(null);
    const person = activePeople.find((p) => p.id === personId);
    const ok = await performSyncAction(
      editingTransaction ? 'updateTransaction' : 'addTransaction',
      {
        id: editingTransaction?.id,
        personId,
        personName: person?.name || (transactionType === 'Expense' ? 'Personal Expense' : ''),
        transactionType,
        transactionMode: editingTransaction?.transactionMode || 'One-time',
        date,
        amount: numAmt,
        currency,
        description: description.trim(),
        category,
        paymentMethod,
        referenceNumber: referenceNumber.trim(),
        notes: notes.trim(),
        reducesPrincipal: transactionType === 'Interest Adjustment' ? reducesPrincipal : false,
        customFields,
      },
      editingTransaction
        ? `Updated transaction ${editingTransaction.id}`
        : `Added ${transactionType} (${formatCurrency(numAmt, currency)})`
    );
    setSaving(false);
    if (ok) onClose();
  };

  const unpaidInstallments = dataset.emiSchedule
    .map((i) => ({ ...i, status: computeInstallmentStatus(i) }))
    .filter((i) => i.remainingAmount > 0.01 && i.status !== 'Skipped')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const inputClass =
    'w-full min-w-0 max-w-full rounded-full border border-[#E7EAF0] dark:border-[#30343D] bg-[#F7F8FA] dark:bg-[#101216] px-4 py-2.5 text-base sm:text-sm text-[#171A22] dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#1677FF]/40';

  const numFmt = dataset.settings.numberFormat;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={
        editingTransaction
          ? `Edit Transaction ${editingTransaction.id}`
          : modeStep === 'choose'
          ? 'New Transaction'
          : modeStep === 'emi_choose'
          ? 'Custom EMI Actions'
          : enableCustomEmi && transactionType === 'Expense'
          ? 'Expense + Custom EMI'
          : 'Record Transaction'
      }
      subtitle={
        editingTransaction
          ? `Original currency ${editingTransaction.currency} is preserved`
          : 'Record an expense, Custom EMI, or ledger entry'
      }
      footer={
        modeStep === 'one_time' ? (
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            {!editingTransaction && (
              <button
                type="button"
                onClick={() => setModeStep('choose')}
                className="px-4 py-2.5 rounded-xl border border-[#E7EAF0] dark:border-[#30343D] text-sm font-medium text-[#747B8A]"
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-[#E7EAF0] dark:border-[#30343D] text-sm font-medium text-[#747B8A]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="tx-form"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-brand-gradient text-sm font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
            >
              {saving
                ? 'Saving...'
                : editingTransaction
                ? 'Update Transaction'
                : enableCustomEmi && transactionType === 'Expense'
                ? 'Save Expense & Custom EMI'
                : 'Save Transaction'}
            </button>
          </div>
        ) : undefined
      }
    >
      {modeStep === 'choose' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
          <button
            type="button"
            onClick={() => setModeStep('one_time')}
            className="text-left rounded-2xl border border-[#E7EAF0] dark:border-[#30343D] bg-[#F7F8FA] dark:bg-[#101216] p-5 hover:border-[#1677FF] transition group"
          >
            <div className="h-10 w-10 rounded-xl bg-[#1677FF]/10 text-[#1677FF] flex items-center justify-center mb-3">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <p className="text-base font-semibold text-[#171A22] dark:text-[#F8FAFC]">
              Expense or Entry
            </p>
            <p className="mt-1 text-xs text-[#747B8A] dark:text-[#9CA3AF]">
              Record an Expense (with optional zero-interest Custom EMI), lending, repayment, or adjustment.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setModeStep('emi_choose')}
            className="text-left rounded-2xl border border-[#E7EAF0] dark:border-[#30343D] bg-[#F7F8FA] dark:bg-[#101216] p-5 hover:border-[#1677FF] transition group"
          >
            <div className="h-10 w-10 rounded-xl bg-[#38BDF8]/15 text-[#1677FF] flex items-center justify-center mb-3">
              <CalendarDays className="w-5 h-5" />
            </div>
            <p className="text-base font-semibold text-[#171A22] dark:text-[#F8FAFC]">
              Custom EMI Payment
            </p>
            <p className="mt-1 text-xs text-[#747B8A] dark:text-[#9CA3AF]">
              Create a new zero-interest Custom EMI plan or pay an existing monthly installment.
            </p>
          </button>
        </div>
      )}

      {modeStep === 'emi_choose' && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenNewEMIPlan(defaultPersonId);
            }}
            className="w-full text-left rounded-2xl border border-[#1677FF]/30 bg-[#1677FF]/5 p-4 hover:bg-[#1677FF]/10 transition"
          >
            <p className="text-sm font-semibold text-[#1677FF]">+ Create Custom EMI Plan</p>
            <p className="mt-0.5 text-xs text-[#747B8A] dark:text-[#9CA3AF]">
              Splits purchase amount into custom zero-interest monthly installments.
            </p>
          </button>

          <div>
            <p className="text-xs font-semibold text-[#747B8A] mb-2">
              Or Record Payment Against an Installment
            </p>
            {unpaidInstallments.length === 0 ? (
              <p className="text-xs text-[#747B8A] py-4 text-center rounded-xl border border-[#E7EAF0] dark:border-[#30343D]">
                No unpaid EMI installments found. Create a Custom EMI plan above first.
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-[#E7EAF0] dark:divide-[#30343D] rounded-xl border border-[#E7EAF0] dark:border-[#30343D]">
                {unpaidInstallments.slice(0, 15).map((inst, idx) => (
                  <button
                    key={`${inst.id || 'inst'}-${idx}`}
                    type="button"
                    onClick={() => {
                      onClose();
                      onSelectInstallmentForPayment(inst);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-[#F7F8FA] dark:hover:bg-[#101216]"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#171A22] dark:text-[#F8FAFC]">
                        {inst.personName || 'Custom EMI'} · #{inst.installmentNumber}
                      </p>
                      <p className="text-xs text-[#747B8A]">
                        Due {formatDateDisplay(inst.dueDate, dataset.settings.dateFormat)} · {inst.status}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-[#1677FF] tabular-nums">
                      {formatCurrency(inst.remainingAmount, inst.currency, numFmt)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setModeStep('choose')}
            className="text-xs font-medium text-[#747B8A] hover:underline"
          >
            ← Back to transaction type
          </button>
        </div>
      )}

      {modeStep === 'one_time' && (
        <form id="tx-form" onSubmit={handleSubmit} className="space-y-4 min-w-0 max-w-full">
          {error && (
            <p className="text-xs font-medium text-[#DC2626] bg-[#DC2626]/5 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-medium text-[#747B8A] mb-1">
                Transaction Type *
              </label>
              <select
                value={transactionType}
                disabled={Boolean(editingTransaction)}
                onChange={(e) => {
                  const nextType = e.target.value as TransactionType;
                  setTransactionType(nextType);
                  if (nextType !== 'Expense') {
                    setEnableCustomEmi(false);
                    if (!personId && activePeople[0]?.id) {
                      setPersonId(activePeople[0].id);
                    }
                  }
                }}
                className={inputClass}
              >
                {dataset.lists.transactionTypes.map((t, idx) => (
                  <option key={`${t}-${idx}`} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label className="block text-xs font-medium text-[#747B8A] mb-1">
                {transactionType === 'Expense' ? 'Account / Person (Optional)' : 'Person *'}
              </label>
              <select
                required={transactionType !== 'Expense'}
                disabled={Boolean(editingTransaction)}
                value={personId}
                onChange={(e) => {
                  setPersonId(e.target.value);
                  const p = activePeople.find((x) => x.id === e.target.value);
                  if (p) setCurrency(p.defaultCurrency || 'INR');
                }}
                className={inputClass}
              >
                {transactionType === 'Expense' ? (
                  <option value="">Personal Expense (Self)</option>
                ) : (
                  <option value="">Select person</option>
                )}
                {activePeople.map((p, idx) => (
                  <option key={`${p.id || 'p'}-${idx}`} value={p.id}>
                    {p.name} ({p.id})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-medium text-[#747B8A] mb-1">
                {enableCustomEmi ? 'Purchase Amount *' : 'Amount *'}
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
              <label className="block text-xs font-medium text-[#747B8A] mb-1">Currency</label>
              <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputClass}>
                {dataset.lists.currencies.map((c, idx) => (
                  <option key={`${c}-${idx}`} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-2 sm:col-span-1 min-w-0">
              <label className="block text-xs font-medium text-[#747B8A] mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          {transactionType === 'Interest Adjustment' && (
            <label className="flex items-center gap-2.5 text-xs text-[#171A22] dark:text-[#F8FAFC] cursor-pointer">
              <input
                type="checkbox"
                checked={reducesPrincipal}
                onChange={(e) => setReducesPrincipal(e.target.checked)}
                className="h-4 w-4 rounded border-[#E7EAF0] text-[#1677FF]"
              />
              <span>Treat as reduction in principal balance (matches workbook T005 accounting)</span>
            </label>
          )}

          <div className="min-w-0">
            <label className="block text-xs font-medium text-[#747B8A] mb-1">Description *</label>
            <input
              type="text"
              required={!enableCustomEmi}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                transactionType === 'Expense'
                  ? 'e.g., Laptop purchase / Appliance'
                  : 'e.g., Bank transfer / Loan repayment'
              }
              className={inputClass}
            />
          </div>

          {/* Enable Custom EMI toggle inside Expense creation */}
          {!editingTransaction && transactionType === 'Expense' && (
            <div className="rounded-2xl border border-[#E7EAF0] dark:border-[#30343D] bg-[#F7F8FA] dark:bg-[#101216] p-4 space-y-4">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-[#171A22] dark:text-[#F8FAFC]">
                    Convert to Custom EMI
                  </p>
                  <p className="text-xs text-[#747B8A] dark:text-[#9CA3AF]">
                    Split this purchase into zero-interest monthly installments
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={enableCustomEmi}
                  onChange={(e) => setEnableCustomEmi(e.target.checked)}
                  className="h-5 w-5 rounded border-[#E7EAF0] text-[#1677FF] shrink-0"
                />
              </label>

              {enableCustomEmi && (
                <div className="space-y-3.5 pt-2 border-t border-[#E7EAF0] dark:border-[#30343D]">
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-[#747B8A] mb-1">
                      EMI Name *
                    </label>
                    <input
                      type="text"
                      value={emiName}
                      onChange={(e) => setEmiName(e.target.value)}
                      placeholder={description || 'e.g., Laptop 6-Month EMI'}
                      className={inputClass}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#747B8A]">
                      Calculation Method *
                    </label>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D]">
                      <button
                        type="button"
                        onClick={() => setCalculationMethod('fixed_count')}
                        className={`py-2 px-2 text-xs font-semibold rounded-lg transition ${
                          calculationMethod === 'fixed_count'
                            ? 'bg-[#1677FF]/10 text-[#1677FF]'
                            : 'text-[#747B8A]'
                        }`}
                      >
                        Fixed Installment Count
                      </button>
                      <button
                        type="button"
                        onClick={() => setCalculationMethod('fixed_monthly')}
                        className={`py-2 px-2 text-xs font-semibold rounded-lg transition ${
                          calculationMethod === 'fixed_monthly'
                            ? 'bg-[#1677FF]/10 text-[#1677FF]'
                            : 'text-[#747B8A]'
                        }`}
                      >
                        Fixed Monthly Amount
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {calculationMethod === 'fixed_count' ? (
                      <>
                        <div className="min-w-0">
                          <label className="block text-xs font-medium text-[#747B8A] mb-1">
                            Installment Count *
                          </label>
                          <input
                            type="number"
                            min="1"
                            max="240"
                            value={installmentCount}
                            onChange={(e) => setInstallmentCount(e.target.value)}
                            className={`${inputClass} tabular-nums`}
                          />
                        </div>
                        <div className="min-w-0 rounded-2xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] px-3.5 py-2 flex flex-col justify-center">
                          <span className="text-[11px] text-[#747B8A]">Monthly Installment</span>
                          <span className="text-sm font-semibold text-[#1677FF] tabular-nums">
                            {emiPreview
                              ? formatCurrency(emiPreview.planMeta.monthlyInstallmentAmount, currency, numFmt)
                              : '—'}
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <label className="block text-xs font-medium text-[#747B8A] mb-1">
                            Monthly Installment *
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={monthlyInstallmentAmount}
                            onChange={(e) => setMonthlyInstallmentAmount(e.target.value)}
                            placeholder="0.00"
                            className={`${inputClass} tabular-nums`}
                          />
                        </div>
                        <div className="min-w-0 rounded-2xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] px-3.5 py-2 flex flex-col justify-center">
                          <span className="text-[11px] text-[#747B8A]">Installment Count</span>
                          <span className="text-sm font-semibold text-[#1677FF] tabular-nums">
                            {emiPreview
                              ? `${emiPreview.planMeta.numberOfInstallments} months`
                              : '—'}
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label className="block text-xs font-medium text-[#747B8A] mb-1">
                        First Installment Date *
                      </label>
                      <input
                        type="date"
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
                        value={dueDay}
                        onChange={(e) => setDueDay(e.target.value)}
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                  </div>

                  {emiPreview && (
                    <div className="rounded-xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between font-semibold">
                        <span className="text-[#747B8A]">
                          Schedule ({emiPreview.installments.length} months · 0% interest)
                        </span>
                        {emiPreview.planMeta.hasUnevenFinal && (
                          <span className="text-[#F59E0B] tabular-nums">
                            Final: {formatCurrency(emiPreview.planMeta.finalInstallmentAmount, currency, numFmt)}
                          </span>
                        )}
                      </div>
                      <div className="max-h-28 overflow-y-auto divide-y divide-[#E7EAF0] dark:divide-[#30343D]">
                        {emiPreview.installments.map((item) => (
                          <div key={item.id} className="py-1 flex justify-between tabular-nums">
                            <span className="text-[#747B8A]">
                              #{item.installmentNumber} · {formatDateDisplay(item.dueDate, dataset.settings.dateFormat)}
                            </span>
                            <span className="font-medium">
                              {formatCurrency(item.scheduledAmount, currency, numFmt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowAdvanced((s) => !s)}
            className="text-xs font-semibold text-[#1677FF] hover:underline"
          >
            {showAdvanced ? 'Hide optional details' : '+ Category, payment method, reference & notes'}
          </button>

          {showAdvanced && (
            <div className="space-y-3 pt-1 min-w-0">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-[#747B8A] mb-1">Category</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
                    {dataset.lists.categories.map((c, idx) => (
                      <option key={`${c}-${idx}`} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-[#747B8A] mb-1">Payment Method</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputClass}>
                    <option value="">Unspecified</option>
                    {dataset.lists.paymentMethods.map((m, idx) => (
                      <option key={`${m}-${idx}`} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-[#747B8A] mb-1">Reference #</label>
                  <input
                    type="text"
                    value={referenceNumber}
                    onChange={(e) => setReferenceNumber(e.target.value)}
                    placeholder="UTR / Ref"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-medium text-[#747B8A] mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional memo or purchase notes..."
                  className="w-full min-w-0 max-w-full rounded-2xl border border-[#E7EAF0] dark:border-[#30343D] bg-[#F7F8FA] dark:bg-[#101216] px-3.5 py-2.5 text-base sm:text-sm text-[#171A22] dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#1677FF]/40"
                />
              </div>
            </div>
          )}

          <CustomFieldsRenderer
            entity="Transactions"
            definitions={dataset.customFields}
            values={customFields}
            onChange={setCustomFields}
          />
        </form>
      )}
    </BottomSheet>
  );
};
