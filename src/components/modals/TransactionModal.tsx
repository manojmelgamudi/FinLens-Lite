import React, { useEffect, useMemo, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import {
  PeopleEMIMethod,
  PeopleRepaymentType,
  Transaction,
  TransactionType,
} from '../../types/finance';
import { formatCurrency, getTodayISO, roundCurrency } from '../../utils/calculations';
import { addMonthsWithDueDay } from '../../utils/customEmi';
import { isLendingModulePerson } from '../../utils/lending';
import { calculateMonthlyInterest, calculatePeopleEMI } from '../../utils/peopleModel';
import { BottomSheet } from '../common/BottomSheet';
import { CustomFieldsRenderer } from '../common/CustomFieldsRenderer';
import { RepaymentTypeSection } from './RepaymentTypeSection';

interface TransactionModalProps {
  open: boolean;
  onClose: () => void;
  editingTransaction?: Transaction | null;
  defaultPersonId?: string;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  open,
  onClose,
  editingTransaction,
  defaultPersonId,
}) => {
  const { dataset, performSyncAction } = useFinance();
  const activePeople = useMemo(
    () => dataset.people.filter((p) => p.status !== 'Archived' && !isLendingModulePerson(p)),
    [dataset.people]
  );

  // Person
  const [personId, setPersonId] = useState('');
  const [creatingNewPerson, setCreatingNewPerson] = useState(false);
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonRelationship, setNewPersonRelationship] = useState(
    dataset.lists.relationshipTypes[0] || 'Friend'
  );
  const [newPersonPhone, setNewPersonPhone] = useState('');

  // Core fields
  const [transactionType, setTransactionType] = useState<TransactionType>('Lending');
  const [showAllTypes, setShowAllTypes] = useState(false);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(dataset.settings.defaultCurrency || 'INR');
  const [date, setDate] = useState(getTodayISO());
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(dataset.lists.paymentMethods[0] || 'UPI');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [reducesPrincipal, setReducesPrincipal] = useState(true);
  const [customFields, setCustomFields] = useState<Record<string, string | number | boolean>>({});

  // Repayment terms (used for new Lending / Borrowing entries)
  const [repaymentType, setRepaymentType] = useState<PeopleRepaymentType>('One-time');
  const [emiMethod, setEmiMethod] = useState<PeopleEMIMethod>('fixed_count');
  const [emiInstallmentCount, setEmiInstallmentCount] = useState('12');
  const [emiMonthlyAmount, setEmiMonthlyAmount] = useState('');
  const [monthlyInterestRate, setMonthlyInterestRate] = useState('2');
  const [firstPaymentDate, setFirstPaymentDate] = useState(addMonthsWithDueDay(getTodayISO(), 1));

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);
    const today = getTodayISO();
    if (editingTransaction) {
      setPersonId(editingTransaction.personId);
      setCreatingNewPerson(false);
      setNewPersonName('');
      setTransactionType(editingTransaction.transactionType);
      setShowAllTypes(true);
      setDate(editingTransaction.date || '');
      setDueDate('');
      setAmount(String(editingTransaction.amount));
      setCurrency(editingTransaction.currency || 'INR');
      setDescription(editingTransaction.description || '');
      setPaymentMethod(editingTransaction.paymentMethod || '');
      setReferenceNumber(editingTransaction.referenceNumber || '');
      setNotes(editingTransaction.notes || '');
      setReducesPrincipal(Boolean(editingTransaction.reducesPrincipal));
      setCustomFields(editingTransaction.customFields || {});
      setRepaymentType('One-time');
    } else {
      const pId = defaultPersonId || '';
      const p = activePeople.find((x) => x.id === pId);
      setPersonId(pId);
      setCreatingNewPerson(false);
      setNewPersonName('');
      setNewPersonRelationship(dataset.lists.relationshipTypes[0] || 'Friend');
      setNewPersonPhone('');
      setTransactionType('Lending');
      setShowAllTypes(false);
      setDate(today);
      setDueDate('');
      setAmount('');
      setCurrency(p?.defaultCurrency || dataset.settings.defaultCurrency || 'INR');
      setDescription('');
      setPaymentMethod(dataset.lists.paymentMethods[0] || 'UPI');
      setReferenceNumber('');
      setNotes('');
      setReducesPrincipal(true);
      setCustomFields({});
      setRepaymentType('One-time');
      setEmiMethod('fixed_count');
      setEmiInstallmentCount('12');
      setEmiMonthlyAmount('');
      setMonthlyInterestRate('2');
      setFirstPaymentDate(addMonthsWithDueDay(today, 1));
    }
  }, [open, editingTransaction, defaultPersonId]);

  const isNewPeopleAgreement =
    !editingTransaction && (transactionType === 'Lending' || transactionType === 'Borrowing');

  const numAmt = roundCurrency(Number(amount) || 0);

  const emiPreview = useMemo(() => {
    if (!isNewPeopleAgreement || repaymentType !== 'EMI' || numAmt <= 0) {
      return { calc: null, err: '' };
    }
    try {
      const calc = calculatePeopleEMI({
        principalAmount: numAmt,
        emiMethod,
        emiInstallmentCount: emiMethod === 'fixed_count' ? Number(emiInstallmentCount) : undefined,
        emiMonthlyAmount: emiMethod === 'fixed_monthly' ? Number(emiMonthlyAmount) : undefined,
      });
      return { calc, err: '' };
    } catch (e) {
      return { calc: null, err: e instanceof Error ? e.message : 'Invalid EMI configuration.' };
    }
  }, [isNewPeopleAgreement, repaymentType, numAmt, emiMethod, emiInstallmentCount, emiMonthlyAmount]);

  const interestPreview = useMemo(() => {
    if (!isNewPeopleAgreement || repaymentType !== 'Interest' || numAmt <= 0) return 0;
    return calculateMonthlyInterest(numAmt, Number(monthlyInterestRate) || 0);
  }, [isNewPeopleAgreement, repaymentType, numAmt, monthlyInterestRate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);

    if (!description.trim()) {
      return setError('Please enter a transaction name.');
    }
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      return setError('Amount must be greater than zero.');
    }

    // New Lending / Borrowing routes to unified People agreement model
    if (isNewPeopleAgreement) {
      let resolvedPersonId = personId;
      let inlineNewName = '';

      if (creatingNewPerson) {
        const cleanName = newPersonName.trim();
        if (!cleanName) {
          return setError('Please enter a person name.');
        }
        const existing = activePeople.find(
          (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
        );
        if (existing) {
          resolvedPersonId = existing.id;
        } else {
          inlineNewName = cleanName;
        }
      } else if (!resolvedPersonId) {
        return setError('Please select a person or add a new one.');
      }

      const effectiveFirstPaymentDate =
        firstPaymentDate || addMonthsWithDueDay(date || getTodayISO(), 1);

      if (repaymentType === 'EMI') {
        if (emiPreview.err || !emiPreview.calc) {
          return setError(emiPreview.err || 'Enter valid EMI terms.');
        }
        if (!effectiveFirstPaymentDate) {
          return setError('Select the first EMI payment date.');
        }
      }

      if (repaymentType === 'Interest') {
        const rate = Number(monthlyInterestRate);
        if (!Number.isFinite(rate) || rate <= 0) {
          return setError('Monthly interest percentage must be greater than zero.');
        }
        if (!effectiveFirstPaymentDate) {
          return setError('Select the first interest payment date.');
        }
      }

      const payload: Record<string, unknown> = {
        personId: resolvedPersonId || undefined,
        newPersonName: inlineNewName || undefined,
        newPersonRelationship: inlineNewName ? newPersonRelationship : undefined,
        newPersonPhone: inlineNewName ? newPersonPhone.trim() : undefined,
        direction: transactionType,
        title: description.trim(),
        principalAmount: numAmt,
        currency,
        transactionDate: date || getTodayISO(),
        dueDate: dueDate || undefined,
        notes: notes.trim(),
        repaymentType,
        customFields,
      };

      if (repaymentType === 'EMI' && emiPreview.calc) {
        payload.emiMethod = emiMethod;
        payload.emiInstallmentCount = emiPreview.calc.installmentCount;
        payload.emiMonthlyAmount = emiPreview.calc.monthlyInstallmentAmount;
        payload.firstPaymentDate = effectiveFirstPaymentDate;
      } else if (repaymentType === 'Interest') {
        payload.monthlyInterestRate = Number(monthlyInterestRate);
        payload.firstPaymentDate = effectiveFirstPaymentDate;
      }

      setSaving(true);
      const ok = await performSyncAction(
        'createPeopleAgreement',
        payload,
        `Created ${transactionType} transaction "${description.trim()}"`
      );
      setSaving(false);
      if (ok) onClose();
      return;
    }

    // Standard ledger create / edit (Expense, Repayment, Interest Adjustment, or editing existing tx)
    const isStandaloneLendingEdit = Boolean(
      editingTransaction?.customFields?.lendingModule && editingTransaction?.personName
    );
    if (transactionType !== 'Expense' && !personId && !isStandaloneLendingEdit) {
      return setError('Please select a person.');
    }

    const person = activePeople.find((p) => p.id === personId);
    const resolvedPersonName =
      person?.name ||
      editingTransaction?.personName ||
      (transactionType === 'Expense' ? 'Personal Expense' : '');

    setSaving(true);
    const ok = await performSyncAction(
      editingTransaction ? 'updateTransaction' : 'addTransaction',
      {
        id: editingTransaction?.id,
        personId,
        personName: resolvedPersonName,
        transactionType,
        transactionMode: editingTransaction?.transactionMode || 'One-time',
        date,
        amount: numAmt,
        currency,
        description: description.trim(),
        category: editingTransaction?.category || '',
        paymentMethod,
        referenceNumber: referenceNumber.trim(),
        notes: notes.trim(),
        reducesPrincipal: transactionType === 'Interest Adjustment' ? reducesPrincipal : false,
        customFields,
      },
      editingTransaction
        ? 'Updated transaction'
        : `Added ${transactionType} (${formatCurrency(numAmt, currency)})`
    );
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={editingTransaction ? 'Edit Transaction' : 'New Transaction'}
      subtitle={
        editingTransaction
          ? `Original currency ${editingTransaction.currency} is preserved`
          : 'Lending, borrowing, or expense entry'
      }
      maxWidthClass="sm:max-w-lg"
      footer={
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="apple-btn-secondary"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="tx-form"
            disabled={saving}
            className="apple-btn-primary"
          >
            {saving
              ? 'Saving...'
              : editingTransaction
              ? 'Save Changes'
              : 'Save Transaction'}
          </button>
        </div>
      }
    >
      <form id="tx-form" onSubmit={handleSubmit} className="space-y-4 min-w-0 max-w-full">
        {error && (
          <p className="text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/8 border border-[#FF3B30]/20 rounded-[12px] px-3.5 py-2.5">
            {error}
          </p>
        )}

        {/* 1. Person Name */}
        <div className="min-w-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="apple-label mb-0">
              {transactionType === 'Expense' ? 'Person (Optional)' : 'Person Name'}{' '}
              {transactionType !== 'Expense' && <span className="text-[#FF3B30]">*</span>}
            </label>
            {isNewPeopleAgreement && activePeople.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCreatingNewPerson((v) => !v);
                  setError(null);
                }}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 transition"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{creatingNewPerson ? 'Select existing' : 'New person'}</span>
              </button>
            )}
          </div>

          {isNewPeopleAgreement && (creatingNewPerson || activePeople.length === 0) ? (
            <div className="space-y-2.5">
              <input
                type="text"
                value={newPersonName}
                onChange={(e) => setNewPersonName(e.target.value)}
                placeholder="Enter full name"
                className="apple-input"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={newPersonRelationship}
                  onChange={(e) => setNewPersonRelationship(e.target.value)}
                  className="apple-input"
                  aria-label="Relationship"
                >
                  {dataset.lists.relationshipTypes.map((r, i) => (
                    <option key={`${r}-${i}`} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <input
                  type="tel"
                  value={newPersonPhone}
                  onChange={(e) => setNewPersonPhone(e.target.value)}
                  placeholder="Phone (optional)"
                  className="apple-input"
                  aria-label="Phone number"
                />
              </div>
            </div>
          ) : (
            <select
              value={personId}
              onChange={(e) => {
                setPersonId(e.target.value);
                const p = activePeople.find((x) => x.id === e.target.value);
                if (p?.defaultCurrency) setCurrency(p.defaultCurrency);
              }}
              className="apple-input"
            >
              {editingTransaction?.customFields?.lendingModule && !personId ? (
                <option value="">{editingTransaction.personName}</option>
              ) : transactionType === 'Expense' ? (
                <option value="">Personal Expense (Self)</option>
              ) : (
                <option value="">Select person</option>
              )}
              {editingTransaction && personId && !activePeople.some((p) => p.id === personId) && (
                <option value={personId}>{editingTransaction.personName}</option>
              )}
              {activePeople.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* 2. Transaction Type */}
        <div className="min-w-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="apple-label mb-0">
              Transaction Type <span className="text-[#FF3B30]">*</span>
            </label>
            {!editingTransaction && (
              <button
                type="button"
                onClick={() => setShowAllTypes((v) => !v)}
                className="text-[12px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 transition"
              >
                {showAllTypes ? 'Simple view' : 'Other types'}
              </button>
            )}
          </div>

          {!editingTransaction && !showAllTypes ? (
            <div className="grid grid-cols-3 gap-1 p-1 rounded-full lg-well border">
              {(['Lending', 'Borrowing', 'Expense'] as const).map((type) => {
                const active = transactionType === type;
                const activeColor =
                  type === 'Lending'
                    ? 'text-[#34C759] dark:text-[#30D158]'
                    : type === 'Borrowing'
                    ? 'text-[#FF3B30] dark:text-[#FF453A]'
                    : 'text-[#007AFF] dark:text-[#0A84FF]';
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      setTransactionType(type);
                      setError(null);
                    }}
                    className={`h-9 rounded-full text-[13px] font-semibold transition ${
                      active
                        ? `bg-white/95 dark:bg-white/[0.14] ${activeColor} shadow-[0_1px_3px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)]`
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                    }`}
                  >
                    {type}
                  </button>
                );
              })}
            </div>
          ) : (
            <select
              value={transactionType}
              onChange={(e) => {
                setTransactionType(e.target.value as TransactionType);
                setError(null);
              }}
              className="apple-input"
            >
              {dataset.lists.transactionTypes.map((t, idx) => (
                <option key={`${t}-${idx}`} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* 3. Transaction Name */}
        <div className="min-w-0">
          <label className="apple-label">
            Transaction Name <span className="text-[#FF3B30]">*</span>
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={
              transactionType === 'Expense'
                ? 'e.g., Groceries'
                : transactionType === 'Borrowing'
                ? 'e.g., Short-term borrow'
                : 'e.g., Personal loan'
            }
            className="apple-input"
          />
        </div>

        {/* 4. Amount & Currency */}
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2 min-w-0">
            <label className="apple-label">
              Amount <span className="text-[#FF3B30]">*</span>
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="apple-input font-semibold tabular-nums"
            />
          </div>

          <div className="col-span-1 min-w-0">
            <label className="apple-label">Currency</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="apple-input"
            >
              {dataset.lists.currencies.map((c, idx) => (
                <option key={`${c}-${idx}`} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 5. Transaction Date & Due Date (Optional) */}
        <div className={`grid gap-3 ${isNewPeopleAgreement ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <div className="min-w-0">
            <label className="apple-label">Transaction Date</label>
            <input
              type="date"
              max={getTodayISO()}
              value={date}
              onChange={(e) => {
                const next = e.target.value;
                const today = getTodayISO();
                setDate(next && next > today ? today : next);
              }}
              className="apple-input"
            />
          </div>
          {isNewPeopleAgreement && (
            <div className="min-w-0">
              <label className="apple-label">Due Date (Optional)</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="apple-input"
              />
            </div>
          )}
        </div>

        {transactionType === 'Interest Adjustment' && (
          <label className="flex items-center gap-2.5 text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer">
            <input
              type="checkbox"
              checked={reducesPrincipal}
              onChange={(e) => setReducesPrincipal(e.target.checked)}
              className="h-4 w-4 rounded accent-[#007AFF]"
            />
            <span>Treat as reduction in principal balance</span>
          </label>
        )}

        {/* 6. Notes */}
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

        {/* 8. Repayment Type (for new Lending / Borrowing entries) */}
        {isNewPeopleAgreement && (
          <RepaymentTypeSection
            repaymentType={repaymentType}
            onRepaymentTypeChange={(next) => {
              setRepaymentType(next);
              setError(null);
              if (next !== 'One-time' && !firstPaymentDate) {
                setFirstPaymentDate(addMonthsWithDueDay(date || getTodayISO(), 1));
              }
            }}
            currency={currency}
            numberFormat={dataset.settings.numberFormat}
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
        )}

        {/* Optional payment method / reference for ledger entries or editing */}
        {!isNewPeopleAgreement && (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="min-w-0">
              <label className="apple-label">Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="apple-input"
              >
                <option value="">Unspecified</option>
                {dataset.lists.paymentMethods.map((m, idx) => (
                  <option key={`${m}-${idx}`} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className="apple-label">Reference #</label>
              <input
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="Optional ref"
                className="apple-input"
              />
            </div>
          </div>
        )}

        <CustomFieldsRenderer
          entity={isNewPeopleAgreement ? 'People Agreements' : 'Transactions'}
          definitions={dataset.customFields}
          values={customFields}
          onChange={setCustomFields}
        />
      </form>
    </BottomSheet>
  );
};
