import React, { useEffect, useMemo, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import {
  CurrencyCode,
  PeopleDirection,
  PeopleEMIMethod,
  PeopleRepaymentType,
} from '../../types/finance';
import { getTodayISO, roundCurrency } from '../../utils/calculations';
import { addMonthsWithDueDay } from '../../utils/customEmi';
import { isLendingModulePerson } from '../../utils/lending';
import {
  calculateMonthlyInterest,
  calculatePeopleEMI,
} from '../../utils/peopleModel';
import { BottomSheet } from '../common/BottomSheet';
import { CustomFieldsRenderer } from '../common/CustomFieldsRenderer';
import { RepaymentTypeSection } from './RepaymentTypeSection';

interface PeopleAgreementModalProps {
  open: boolean;
  onClose: () => void;
  defaultPersonId?: string;
  defaultDirection?: PeopleDirection;
}

export const PeopleAgreementModal: React.FC<PeopleAgreementModalProps> = ({
  open,
  onClose,
  defaultPersonId,
  defaultDirection = 'Lending',
}) => {
  const { dataset, performSyncAction } = useFinance();
  const activePeople = useMemo(
    () => dataset.people.filter((p) => p.status !== 'Archived' && !isLendingModulePerson(p)),
    [dataset.people]
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Person (existing or new inline)
  const [personId, setPersonId] = useState('');
  const [creatingNewPerson, setCreatingNewPerson] = useState(false);
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonRelationship, setNewPersonRelationship] = useState(
    dataset.lists.relationshipTypes[0] || 'Friend'
  );
  const [newPersonPhone, setNewPersonPhone] = useState('');

  // Core transaction fields
  const [direction, setDirection] = useState<PeopleDirection>('Lending');
  const [title, setTitle] = useState('');
  const [principalAmount, setPrincipalAmount] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(dataset.settings.defaultCurrency || 'INR');
  const [transactionDate, setTransactionDate] = useState(getTodayISO());
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [customFields, setCustomFields] = useState<Record<string, string | number | boolean>>({});

  // Repayment terms
  const [repaymentType, setRepaymentType] = useState<PeopleRepaymentType>('One-time');
  const [emiMethod, setEmiMethod] = useState<PeopleEMIMethod>('fixed_count');
  const [emiInstallmentCount, setEmiInstallmentCount] = useState('12');
  const [emiMonthlyAmount, setEmiMonthlyAmount] = useState('');
  const [monthlyInterestRate, setMonthlyInterestRate] = useState('2');
  const [firstPaymentDate, setFirstPaymentDate] = useState(addMonthsWithDueDay(getTodayISO(), 1));

  useEffect(() => {
    if (!open) return;
    const today = getTodayISO();
    const matched = defaultPersonId ? activePeople.find((p) => p.id === defaultPersonId) : undefined;
    setError(null);
    setSaving(false);
    setPersonId(matched?.id || '');
    setCreatingNewPerson(activePeople.length === 0);
    setNewPersonName('');
    setNewPersonRelationship(dataset.lists.relationshipTypes[0] || 'Friend');
    setNewPersonPhone('');
    setDirection(defaultDirection);
    setTitle('');
    setPrincipalAmount('');
    setCurrency(matched?.defaultCurrency || dataset.settings.defaultCurrency || 'INR');
    setTransactionDate(today);
    setDueDate('');
    setNotes('');
    setCustomFields({});
    setRepaymentType('One-time');
    setEmiMethod('fixed_count');
    setEmiInstallmentCount('12');
    setEmiMonthlyAmount('');
    setMonthlyInterestRate('2');
    setFirstPaymentDate(addMonthsWithDueDay(today, 1));
  }, [open, defaultPersonId, defaultDirection]);

  const numericPrincipal = roundCurrency(Number(principalAmount) || 0);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);

    let resolvedPersonId = personId;
    let inlineNewName = '';

    if (creatingNewPerson) {
      const cleanName = newPersonName.trim();
      if (!cleanName) {
        setError('Please enter a person name.');
        return;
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
      setError('Please select a person or add a new one.');
      return;
    }

    if (!title.trim()) {
      setError('Please enter a transaction name.');
      return;
    }

    if (!Number.isFinite(numericPrincipal) || numericPrincipal <= 0) {
      setError('Amount must be greater than zero.');
      return;
    }

    const effectiveFirstPaymentDate =
      firstPaymentDate || addMonthsWithDueDay(transactionDate || getTodayISO(), 1);

    if (repaymentType === 'EMI') {
      if (emiPreview.err || !emiPreview.calc) {
        setError(emiPreview.err || 'Enter valid EMI terms.');
        return;
      }
      if (!effectiveFirstPaymentDate) {
        setError('Select the first EMI payment date.');
        return;
      }
    }

    if (repaymentType === 'Interest') {
      const rate = Number(monthlyInterestRate);
      if (!Number.isFinite(rate) || rate <= 0) {
        setError('Monthly interest percentage must be greater than zero.');
        return;
      }
      if (!effectiveFirstPaymentDate) {
        setError('Select the first interest payment date.');
        return;
      }
    }

    setSaving(true);

    const payload: Record<string, unknown> = {
      personId: resolvedPersonId || undefined,
      newPersonName: inlineNewName || undefined,
      newPersonRelationship: inlineNewName ? newPersonRelationship : undefined,
      newPersonPhone: inlineNewName ? newPersonPhone.trim() : undefined,
      direction,
      title: title.trim(),
      principalAmount: numericPrincipal,
      currency,
      transactionDate: transactionDate || getTodayISO(),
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

    const ok = await performSyncAction(
      'createPeopleAgreement',
      payload,
      `Created ${direction} transaction "${title.trim()}"`
    );
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="New Transaction"
      subtitle="Lending or borrowing entry"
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
            form="people-transaction-form"
            disabled={saving}
            className="apple-btn-primary"
          >
            {saving ? 'Saving...' : 'Save Transaction'}
          </button>
        </div>
      }
    >
      <form id="people-transaction-form" onSubmit={handleSubmit} className="space-y-4 min-w-0 max-w-full">
        {error && (
          <p className="text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/8 border border-[#FF3B30]/20 rounded-[12px] px-3.5 py-2.5">
            {error}
          </p>
        )}

        {/* 1. Person Name */}
        <div className="min-w-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="apple-label mb-0">
              Person Name <span className="text-[#FF3B30]">*</span>
            </label>
            {activePeople.length > 0 && (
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

          {creatingNewPerson ? (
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
                const nextId = e.target.value;
                setPersonId(nextId);
                const p = activePeople.find((x) => x.id === nextId);
                if (p?.defaultCurrency) setCurrency(p.defaultCurrency);
              }}
              className="apple-input"
            >
              <option value="">Select person</option>
              {activePeople.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* 2. Transaction Type: Lending or Borrowing */}
        <div className="min-w-0">
          <label className="apple-label">
            Transaction Type <span className="text-[#FF3B30]">*</span>
          </label>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-full lg-well border">
            {(['Lending', 'Borrowing'] as const).map((type) => {
              const active = direction === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => setDirection(type)}
                  className={`h-9 rounded-full text-[13px] font-semibold transition ${
                    active
                      ? type === 'Lending'
                        ? 'bg-white/95 dark:bg-white/[0.14] text-[#34C759] dark:text-[#30D158] shadow-[0_1px_3px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)]'
                        : 'bg-white/95 dark:bg-white/[0.14] text-[#FF3B30] dark:text-[#FF453A] shadow-[0_1px_3px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)]'
                      : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                  }`}
                >
                  {type}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Transaction Name */}
        <div className="min-w-0">
          <label className="apple-label">
            Transaction Name <span className="text-[#FF3B30]">*</span>
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={direction === 'Lending' ? 'e.g., Personal loan' : 'e.g., Short-term borrow'}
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
              value={principalAmount}
              onChange={(e) => setPrincipalAmount(e.target.value)}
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
              {dataset.lists.currencies.map((c, i) => (
                <option key={`${c}-${i}`} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 5. Transaction Date & Due Date (Optional) */}
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className="apple-label">Transaction Date</label>
            <input
              type="date"
              max={getTodayISO()}
              value={transactionDate}
              onChange={(e) => {
                const next = e.target.value;
                const today = getTodayISO();
                setTransactionDate(next && next > today ? today : next);
              }}
              className="apple-input"
            />
          </div>
          <div className="min-w-0">
            <label className="apple-label">Due Date (Optional)</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="apple-input"
            />
          </div>
        </div>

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

        {/* 8. Repayment Type: One-time / EMI / Interest */}
        <RepaymentTypeSection
          repaymentType={repaymentType}
          onRepaymentTypeChange={(next) => {
            setRepaymentType(next);
            setError(null);
            if (next !== 'One-time' && !firstPaymentDate) {
              setFirstPaymentDate(addMonthsWithDueDay(transactionDate || getTodayISO(), 1));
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

        <CustomFieldsRenderer
          entity="People Agreements"
          definitions={dataset.customFields}
          values={customFields}
          onChange={setCustomFields}
        />
      </form>
    </BottomSheet>
  );
};
