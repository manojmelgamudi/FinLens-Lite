import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Edit3,
  HandCoins,
  Plus,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { Transaction } from '../types/finance';
import { formatCurrency, formatDateDisplay, getTodayISO, roundCurrency } from '../utils/calculations';
import {
  appendLendingPaymentTag,
  appendLendingRateTag,
  computeLendingDashboard,
  computeMonthlyInterestAmount,
  formatMonthLabel,
  LendingBorrowerGroup,
  LendingCycleStatus,
  LendingLoanRecord,
  stripLendingMetadataTags,
} from '../utils/lending';
import { BottomSheet } from '../components/common/BottomSheet';
import { buildPersonAvatarColorMap, getPersonAvatarColor } from '../utils/avatarColors';

type LendingFilter = 'active' | 'settled' | 'all';

const cycleStatusColor = (status: LendingCycleStatus): string => {
  switch (status) {
    case 'Paid':
      return 'text-[#34C759] dark:text-[#30D158]';
    case 'Partial':
      return 'text-[#FF9F0A]';
    case 'Overdue':
      return 'text-[#FF3B30] dark:text-[#FF453A]';
    case 'Due':
      return 'text-[#007AFF] dark:text-[#0A84FF]';
    default:
      return 'text-[#86868B] dark:text-[#8E8E93]';
  }
};

interface LendingPageProps {
  autoOpenAddKey?: number;
  onAutoOpenHandled?: () => void;
}

export const LendingPage: React.FC<LendingPageProps> = ({
  autoOpenAddKey = 0,
  onAutoOpenHandled,
}) => {
  const { dataset, displayCurrency, performSyncAction, ensurePersonForLending } = useFinance();
  const todayISO = getTodayISO();
  const numFmt = dataset.settings.numberFormat;

  const { borrowers, metrics, knownBorrowers } = useMemo(
    () => computeLendingDashboard(dataset, displayCurrency, todayISO),
    [dataset, displayCurrency, todayISO]
  );

  const [selectedBorrowerKey, setSelectedBorrowerKey] = useState<string | null>(null);
  const [selectedLoanId, setSelectedLoanId] = useState<string | null>(null);
  const [filter, setFilter] = useState<LendingFilter>('active');

  // Add / Edit Lending Modal State
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [editingLoan, setEditingLoan] = useState<LendingLoanRecord | null>(null);
  const [personName, setPersonName] = useState('');
  const [loanDate, setLoanDate] = useState(todayISO);
  const [modeOfTransaction, setModeOfTransaction] = useState(
    dataset.lists.paymentMethods[0] || 'UPI'
  );
  const [txName, setTxName] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(dataset.settings.defaultCurrency || 'INR');
  const [interestPct, setInterestPct] = useState('3');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [loanFormError, setLoanFormError] = useState<string | null>(null);
  const [savingLoan, setSavingLoan] = useState(false);

  // Collect Interest Modal State
  const [interestModalLoan, setInterestModalLoan] = useState<LendingLoanRecord | null>(null);
  const [interestMonth, setInterestMonth] = useState(todayISO.slice(0, 7));
  const [interestAmount, setInterestAmount] = useState('');
  const [interestPayDate, setInterestPayDate] = useState(todayISO);
  const [interestPayMode, setInterestPayMode] = useState(
    dataset.lists.paymentMethods[0] || 'UPI'
  );
  const [interestRef, setInterestRef] = useState('');
  const [interestNotes, setInterestNotes] = useState('');
  const [interestError, setInterestError] = useState<string | null>(null);
  const [savingInterest, setSavingInterest] = useState(false);

  // Principal Return Modal State
  const [returnModalLoan, setReturnModalLoan] = useState<LendingLoanRecord | null>(null);
  const [returnAmount, setReturnAmount] = useState('');
  const [returnDate, setReturnDate] = useState(todayISO);
  const [returnMode, setReturnMode] = useState(dataset.lists.paymentMethods[0] || 'UPI');
  const [returnRef, setReturnRef] = useState('');
  const [returnNotes, setReturnNotes] = useState('');
  const [returnError, setReturnError] = useState<string | null>(null);
  const [savingReturn, setSavingReturn] = useState(false);

  // Reverse Confirmation State
  const [reverseTx, setReverseTx] = useState<Transaction | null>(null);
  const [reversing, setReversing] = useState(false);

  const selectedBorrower: LendingBorrowerGroup | null = useMemo(
    () => (selectedBorrowerKey ? borrowers.find((b) => b.key === selectedBorrowerKey) || null : null),
    [borrowers, selectedBorrowerKey]
  );

  const activeLoan: LendingLoanRecord | null = useMemo(() => {
    if (!selectedBorrower) return null;
    if (selectedLoanId) {
      const match = selectedBorrower.loans.find((l) => l.id === selectedLoanId);
      if (match) return match;
    }
    return selectedBorrower.loans[0] || null;
  }, [selectedBorrower, selectedLoanId]);

  const filteredBorrowers = useMemo(() => {
    return borrowers.filter((b) => {
      if (filter === 'active' && b.isSettled) return false;
      if (filter === 'settled' && !b.isSettled) return false;
      return true;
    });
  }, [borrowers, filter]);

  const avatarColorMap = useMemo(
    () =>
      buildPersonAvatarColorMap(
        dataset.people,
        borrowers.map((b) => b.personId || b.personName)
      ),
    [dataset.people, borrowers]
  );

  const paymentMethods = useMemo(() => {
    const base = dataset.lists.paymentMethods.length
      ? dataset.lists.paymentMethods
      : ['UPI', 'Bank Transfer', 'Cash', 'Cheque', 'Other'];
    return Array.from(new Set(base));
  }, [dataset.lists.paymentMethods]);

  const openAddLoan = (prefillName = '') => {
    setEditingLoan(null);
    setPersonName(prefillName);
    setLoanDate(todayISO);
    setModeOfTransaction(paymentMethods[0] || 'UPI');
    setTxName('');
    setAmount('');
    setCurrency(dataset.settings.defaultCurrency || 'INR');
    setInterestPct('3');
    setReferenceNumber('');
    setNotes('');
    setLoanFormError(null);
    setLoanModalOpen(true);
  };

  useEffect(() => {
    if (autoOpenAddKey > 0) {
      openAddLoan();
      onAutoOpenHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenAddKey]);

  const openEditLoan = (loan: LendingLoanRecord) => {
    setEditingLoan(loan);
    setPersonName(loan.personName);
    setLoanDate(loan.date || todayISO);
    setModeOfTransaction(loan.mode || paymentMethods[0] || 'UPI');
    setTxName(loan.title);
    setAmount(String(loan.principal));
    setCurrency(loan.currency || 'INR');
    setInterestPct(String(loan.interestRatePct));
    setReferenceNumber(loan.transaction.referenceNumber || '');
    setNotes(stripLendingMetadataTags(loan.transaction.notes));
    setLoanFormError(null);
    setLoanModalOpen(true);
  };

  const openCollectInterest = (
    loan: LendingLoanRecord,
    monthOverride?: string,
    suggestedAmount?: number
  ) => {
    const targetMonth =
      monthOverride || loan.nextDueCycle?.month || todayISO.slice(0, 7);
    const defaultAmt =
      suggestedAmount !== undefined
        ? suggestedAmount
        : loan.nextDueCycle && loan.nextDueCycle.month === targetMonth
        ? loan.nextDueCycle.remainingAmount
        : loan.monthlyInterest;

    setInterestModalLoan(loan);
    setInterestMonth(targetMonth);
    setInterestAmount(defaultAmt > 0 ? String(defaultAmt) : '');
    setInterestPayDate(todayISO);
    setInterestPayMode(loan.mode || paymentMethods[0] || 'UPI');
    setInterestRef('');
    setInterestNotes('');
    setInterestError(null);
  };

  const openPrincipalReturn = (loan: LendingLoanRecord) => {
    setReturnModalLoan(loan);
    setReturnAmount(String(loan.activePrincipal));
    setReturnDate(todayISO);
    setReturnMode(loan.mode || paymentMethods[0] || 'UPI');
    setReturnRef('');
    setReturnNotes('');
    setReturnError(null);
  };

  const previewPrincipal = Number(amount) || 0;
  const previewRate = Math.max(0, Number(interestPct) || 0);
  const previewMonthlyInterest = computeMonthlyInterestAmount(previewPrincipal, previewRate);

  const handleSaveLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingLoan) return;

    const cleanPerson = personName.trim();
    const cleanTitle = txName.trim();
    const cleanPrincipal = roundCurrency(Number(amount));
    const cleanRate = roundCurrency(Number(interestPct || 0));

    if (!cleanPerson) return setLoanFormError('Person name is required.');
    if (!loanDate) return setLoanFormError('Date of transaction is required.');
    if (!cleanTitle) return setLoanFormError('Transaction name is required.');
    if (!Number.isFinite(cleanPrincipal) || cleanPrincipal <= 0) {
      return setLoanFormError('Amount must be greater than zero.');
    }
    if (!Number.isFinite(cleanRate) || cleanRate < 0) {
      return setLoanFormError('Interest percentage cannot be negative.');
    }

    const monthlyInterestAmount = computeMonthlyInterestAmount(cleanPrincipal, cleanRate);
    setSavingLoan(true);
    setLoanFormError(null);

    let resolvedPersonId = editingLoan?.transaction.personId || '';
    if (!resolvedPersonId || editingLoan?.personName.trim().toLowerCase() !== cleanPerson.toLowerCase()) {
      const resolved = await ensurePersonForLending(cleanPerson, currency);
      if (!resolved.ok || !resolved.personId) {
        setSavingLoan(false);
        return setLoanFormError('Could not create or find a Person ID for this name.');
      }
      resolvedPersonId = resolved.personId;
    }

    const payload = {
      id: editingLoan?.id,
      personId: resolvedPersonId,
      personName: cleanPerson,
      transactionType: 'Lending' as const,
      transactionMode: 'One-time' as const,
      date: loanDate,
      amount: cleanPrincipal,
      currency,
      description: cleanTitle,
      category: 'Private Lending',
      paymentMethod: modeOfTransaction,
      referenceNumber: referenceNumber.trim(),
      notes: appendLendingRateTag(notes, cleanRate),
      reducesPrincipal: false,
      customFields: {
        ...(editingLoan?.transaction.customFields || {}),
        lendingModule: true,
        interestRatePct: cleanRate,
        monthlyInterestAmount,
      },
    };

    const ok = await performSyncAction(
      editingLoan ? 'updateTransaction' : 'addTransaction',
      payload,
      editingLoan
        ? `Updated lending "${cleanTitle}" (${cleanPerson})`
        : `Added lending to ${cleanPerson} (${formatCurrency(cleanPrincipal, currency, numFmt)})`
    );

    setSavingLoan(false);
    if (ok) {
      setLoanModalOpen(false);
      setEditingLoan(null);
    }
  };

  const handleSaveInterestPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!interestModalLoan || savingInterest) return;

    const amt = roundCurrency(Number(interestAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      return setInterestError('Interest amount must be greater than zero.');
    }
    if (!interestPayDate) {
      return setInterestError('Payment date is required.');
    }
    const cleanMonth = interestMonth.trim() || interestPayDate.slice(0, 7);

    setSavingInterest(true);
    setInterestError(null);

    let resolvedPersonId = interestModalLoan.transaction.personId || '';
    if (!resolvedPersonId) {
      const resolved = await ensurePersonForLending(
        interestModalLoan.personName,
        interestModalLoan.currency
      );
      if (!resolved.ok || !resolved.personId) {
        setSavingInterest(false);
        return setInterestError('Could not resolve Person ID for this lending record.');
      }
      resolvedPersonId = resolved.personId;
    }

    const ok = await performSyncAction(
      'addTransaction',
      {
        personId: resolvedPersonId,
        personName: interestModalLoan.personName,
        transactionType: 'Interest Earned',
        transactionMode: 'One-time',
        date: interestPayDate,
        amount: amt,
        currency: interestModalLoan.currency,
        description: `${interestModalLoan.title} · Interest (${formatMonthLabel(cleanMonth)})`,
        category: 'Lending Interest',
        paymentMethod: interestPayMode,
        referenceNumber: interestRef.trim(),
        notes: appendLendingPaymentTag(interestNotes, interestModalLoan.id, { month: cleanMonth }),
        reducesPrincipal: false,
        customFields: {
          lendingModule: true,
          lendingParentId: interestModalLoan.id,
          interestMonth: cleanMonth,
          interestRatePct: interestModalLoan.interestRatePct,
        },
      },
      `Collected ${formatCurrency(amt, interestModalLoan.currency, numFmt)} interest from ${interestModalLoan.personName}`
    );

    setSavingInterest(false);
    if (ok) {
      setInterestModalLoan(null);
    }
  };

  const handleSavePrincipalReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnModalLoan || savingReturn) return;

    const amt = roundCurrency(Number(returnAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      return setReturnError('Principal return amount must be greater than zero.');
    }
    if (amt > returnModalLoan.activePrincipal + 0.01) {
      return setReturnError(
        `Amount cannot exceed active principal (${formatCurrency(returnModalLoan.activePrincipal, returnModalLoan.currency, numFmt)}).`
      );
    }
    if (!returnDate) {
      return setReturnError('Return date is required.');
    }

    setSavingReturn(true);
    setReturnError(null);

    let resolvedPersonId = returnModalLoan.transaction.personId || '';
    if (!resolvedPersonId) {
      const resolved = await ensurePersonForLending(
        returnModalLoan.personName,
        returnModalLoan.currency
      );
      if (!resolved.ok || !resolved.personId) {
        setSavingReturn(false);
        return setReturnError('Could not resolve Person ID for this lending record.');
      }
      resolvedPersonId = resolved.personId;
    }

    const ok = await performSyncAction(
      'addTransaction',
      {
        personId: resolvedPersonId,
        personName: returnModalLoan.personName,
        transactionType: 'Repayment',
        transactionMode: 'One-time',
        date: returnDate,
        amount: amt,
        currency: returnModalLoan.currency,
        description: `${returnModalLoan.title} · Principal Return`,
        category: 'Lending Principal Return',
        paymentMethod: returnMode,
        referenceNumber: returnRef.trim(),
        notes: appendLendingPaymentTag(returnNotes, returnModalLoan.id, { principalReturn: true }),
        reducesPrincipal: true,
        customFields: {
          lendingModule: true,
          lendingParentId: returnModalLoan.id,
          isPrincipalReturn: true,
        },
      },
      `Recorded principal return of ${formatCurrency(amt, returnModalLoan.currency, numFmt)} from ${returnModalLoan.personName}`
    );

    setSavingReturn(false);
    if (ok) {
      setReturnModalLoan(null);
    }
  };

  const handleConfirmReverse = async () => {
    if (!reverseTx || reversing) return;
    setReversing(true);
    const ok = await performSyncAction(
      'reverseTransaction',
      { id: reverseTx.id },
      'Reversed lending entry'
    );
    setReversing(false);
    if (ok) {
      if (selectedLoanId === reverseTx.id) {
        setSelectedLoanId(null);
      }
      setReverseTx(null);
    }
  };

  const inputClass = 'apple-input';

  const modals = (
    <>
      {/* Add / Edit Lending Modal */}
      <BottomSheet
        open={loanModalOpen}
        onClose={() => {
          setLoanModalOpen(false);
          setEditingLoan(null);
        }}
        title={editingLoan ? `Edit Lending · ${editingLoan.personName}` : 'Add Lending'}
        subtitle="Saved in the regular Transactions ledger · Principal stays fixed as interest is collected"
        footer={
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => {
                setLoanModalOpen(false);
                setEditingLoan(null);
              }}
              className="apple-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="lending-loan-form"
              disabled={savingLoan}
              className="apple-btn-primary"
            >
              {savingLoan ? 'Saving...' : editingLoan ? 'Update Lending' : 'Save Lending'}
            </button>
          </div>
        }
      >
        <form id="lending-loan-form" onSubmit={handleSaveLoan} className="space-y-4 min-w-0 max-w-full">
          {loanFormError && (
            <p className="text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/8 rounded-[12px] px-3.5 py-2.5">
              {loanFormError}
            </p>
          )}

          <div className="min-w-0">
            <label className="apple-label">Name of the Person *</label>
            <input
              type="text"
              required
              list="lending-borrower-suggestions"
              value={personName}
              onChange={(e) => setPersonName(e.target.value)}
              placeholder="e.g., Rahul Sharma"
              className={inputClass}
            />
            <datalist id="lending-borrower-suggestions">
              {knownBorrowers.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            {knownBorrowers.length > 0 && !editingLoan && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {knownBorrowers.slice(0, 6).map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setPersonName(name)}
                    className={`h-7 px-3 rounded-full text-[12px] font-medium border transition ${
                      personName.trim().toLowerCase() === name.toLowerCase()
                        ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF]/10 dark:bg-[#0A84FF]/15 text-[#007AFF] dark:text-[#0A84FF]'
                        : 'border-[#E5E5EA] dark:border-[#38383A] text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                    }`}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="min-w-0">
            <label className="apple-label">Transaction Name *</label>
            <input
              type="text"
              required
              value={txName}
              onChange={(e) => setTxName(e.target.value)}
              placeholder="e.g., Business Advance / Friend Loan"
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <div className="min-w-0">
              <label className="apple-label">Date of Transaction *</label>
              <input
                type="date"
                required
                max={todayISO}
                value={loanDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setLoanDate(next && next > todayISO ? todayISO : next);
                }}
                className={inputClass}
              />
            </div>

            <div className="min-w-0">
              <label className="apple-label">Mode of Transaction *</label>
              <select
                value={modeOfTransaction}
                onChange={(e) => setModeOfTransaction(e.target.value)}
                className={inputClass}
              >
                {paymentMethods.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 min-w-0">
            <div className="min-w-0">
              <label className="apple-label">Amount (Principal) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="10000"
                className={`${inputClass} font-semibold tabular-nums`}
              />
            </div>

            <div className="min-w-0">
              <label className="apple-label">Monthly Interest (%)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={interestPct}
                onChange={(e) => setInterestPct(e.target.value)}
                placeholder="3"
                className={`${inputClass} font-semibold tabular-nums`}
              />
            </div>

            <div className="col-span-2 sm:col-span-1 min-w-0">
              <label className="apple-label">Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className={inputClass}
              >
                {dataset.lists.currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {previewPrincipal > 0 && (
            <div className="apple-subsurface border border-[#E5E5EA]/70 dark:border-[#38383A]/70 p-3.5 text-[12px] space-y-1">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#6E6E73] dark:text-[#98989D]">
                  Monthly Interest ({previewRate}% on principal)
                </span>
                <span className="font-semibold text-[#007AFF] dark:text-[#0A84FF] tabular-nums">
                  {formatCurrency(previewMonthlyInterest, currency, numFmt)} / month
                </span>
              </div>
              <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                {previewRate > 0
                  ? `Collect ${formatCurrency(previewMonthlyInterest, currency, numFmt)} every month. Principal remains ${formatCurrency(previewPrincipal, currency, numFmt)} and does not reduce.`
                  : `0% interest. Principal stays ${formatCurrency(previewPrincipal, currency, numFmt)} until returned.`}
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <div className="min-w-0">
              <label className="apple-label">Reference Number (Optional)</label>
              <input
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="UTR / Cheque no."
                className={inputClass}
              />
            </div>
            <div className="min-w-0">
              <label className="apple-label">Notes (Optional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Terms or reminder note"
                className={inputClass}
              />
            </div>
          </div>
        </form>
      </BottomSheet>

      {/* Collect Monthly Interest Modal */}
      <BottomSheet
        open={Boolean(interestModalLoan)}
        onClose={() => setInterestModalLoan(null)}
        title={
          interestModalLoan
            ? `Collect Interest · ${interestModalLoan.personName}`
            : 'Collect Interest'
        }
        subtitle={
          interestModalLoan
            ? `${interestModalLoan.title} · Principal stays ${formatCurrency(interestModalLoan.activePrincipal, interestModalLoan.currency, numFmt)}`
            : undefined
        }
        footer={
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setInterestModalLoan(null)}
              className="apple-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="lending-interest-form"
              disabled={savingInterest}
              className="apple-btn-primary"
            >
              {savingInterest ? 'Recording...' : 'Record Interest Payment'}
            </button>
          </div>
        }
      >
        {interestModalLoan && (
          <form
            id="lending-interest-form"
            onSubmit={handleSaveInterestPayment}
            className="space-y-4 min-w-0 max-w-full"
          >
            {interestError && (
              <p className="text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/8 rounded-[12px] px-3.5 py-2.5">
                {interestError}
              </p>
            )}

            <div className="apple-subsurface border border-[#E5E5EA]/70 dark:border-[#38383A]/70 p-3.5 text-[12px] flex items-center justify-between gap-3">
              <div>
                <p className="text-[#86868B] dark:text-[#8E8E93]">
                  Expected Monthly ({interestModalLoan.interestRatePct}%)
                </p>
                <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mt-0.5 text-[14px]">
                  {formatCurrency(
                    interestModalLoan.monthlyInterest,
                    interestModalLoan.currency,
                    numFmt
                  )}{' '}
                  / month
                </p>
              </div>
              <div className="text-right">
                <p className="text-[#86868B] dark:text-[#8E8E93]">Principal (Unchanged)</p>
                <p className="font-semibold text-[#007AFF] dark:text-[#0A84FF] tabular-nums mt-0.5 text-[14px]">
                  {formatCurrency(
                    interestModalLoan.activePrincipal,
                    interestModalLoan.currency,
                    numFmt
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
              <div className="min-w-0">
                <label className="apple-label">Interest Month *</label>
                <input
                  type="month"
                  required
                  value={interestMonth}
                  onChange={(e) => setInterestMonth(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div className="min-w-0">
                <label className="apple-label">Payment Date *</label>
                <input
                  type="date"
                  required
                  max={todayISO}
                  value={interestPayDate}
                  onChange={(e) => {
                    const next = e.target.value;
                    setInterestPayDate(next && next > todayISO ? todayISO : next);
                  }}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
              <div className="min-w-0">
                <label className="apple-label">
                  Amount Collected ({interestModalLoan.currency}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={interestAmount}
                  onChange={(e) => setInterestAmount(e.target.value)}
                  placeholder={String(interestModalLoan.monthlyInterest)}
                  className={`${inputClass} font-semibold tabular-nums`}
                />
              </div>

              <div className="min-w-0">
                <label className="apple-label">Mode of Transaction</label>
                <select
                  value={interestPayMode}
                  onChange={(e) => setInterestPayMode(e.target.value)}
                  className={inputClass}
                >
                  {paymentMethods.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
              <div className="min-w-0">
                <label className="apple-label">Reference Number (Optional)</label>
                <input
                  type="text"
                  value={interestRef}
                  onChange={(e) => setInterestRef(e.target.value)}
                  placeholder="UTR / Receipt ID"
                  className={inputClass}
                />
              </div>
              <div className="min-w-0">
                <label className="apple-label">Notes (Optional)</label>
                <input
                  type="text"
                  value={interestNotes}
                  onChange={(e) => setInterestNotes(e.target.value)}
                  placeholder="Month interest received"
                  className={inputClass}
                />
              </div>
            </div>
          </form>
        )}
      </BottomSheet>

      {/* Principal Return Modal */}
      <BottomSheet
        open={Boolean(returnModalLoan)}
        onClose={() => setReturnModalLoan(null)}
        title={
          returnModalLoan
            ? `Record Principal Return · ${returnModalLoan.personName}`
            : 'Record Principal Return'
        }
        subtitle="Only use this when the borrower returns the original principal amount."
        footer={
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setReturnModalLoan(null)}
              className="apple-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="lending-return-form"
              disabled={savingReturn}
              className="apple-btn-primary"
            >
              {savingReturn ? 'Saving...' : 'Save Principal Return'}
            </button>
          </div>
        }
      >
        {returnModalLoan && (
          <form
            id="lending-return-form"
            onSubmit={handleSavePrincipalReturn}
            className="space-y-4 min-w-0 max-w-full"
          >
            {returnError && (
              <p className="text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] bg-[#FF3B30]/8 rounded-[12px] px-3.5 py-2.5">
                {returnError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
              <div className="min-w-0">
                <label className="apple-label">
                  Principal Returned ({returnModalLoan.currency}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={returnModalLoan.activePrincipal}
                  required
                  value={returnAmount}
                  onChange={(e) => setReturnAmount(e.target.value)}
                  className={`${inputClass} font-semibold tabular-nums`}
                />
              </div>

              <div className="min-w-0">
                <label className="apple-label">Return Date *</label>
                <input
                  type="date"
                  required
                  max={todayISO}
                  value={returnDate}
                  onChange={(e) => {
                    const next = e.target.value;
                    setReturnDate(next && next > todayISO ? todayISO : next);
                  }}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
              <div className="min-w-0">
                <label className="apple-label">Mode of Transaction</label>
                <select
                  value={returnMode}
                  onChange={(e) => setReturnMode(e.target.value)}
                  className={inputClass}
                >
                  {paymentMethods.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="apple-label">Reference Number (Optional)</label>
                <input
                  type="text"
                  value={returnRef}
                  onChange={(e) => setReturnRef(e.target.value)}
                  placeholder="UTR / Reference"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="min-w-0">
              <label className="apple-label">Notes (Optional)</label>
              <input
                type="text"
                value={returnNotes}
                onChange={(e) => setReturnNotes(e.target.value)}
                placeholder="Principal settlement notes"
                className={inputClass}
              />
            </div>
          </form>
        )}
      </BottomSheet>

      {/* Reverse Transaction Confirmation */}
      <BottomSheet
        open={Boolean(reverseTx)}
        onClose={() => setReverseTx(null)}
        title="Reverse Entry?"
        subtitle="Marks this record as Reversed in your local transactions."
        footer={
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setReverseTx(null)}
              className="apple-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={reversing}
              onClick={handleConfirmReverse}
              className="apple-btn-danger"
            >
              {reversing ? 'Reversing...' : 'Reverse'}
            </button>
          </div>
        }
      >
        {reverseTx && (
          <p className="text-[14px] leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7]">
            Reverse <strong>{reverseTx.description || reverseTx.transactionType}</strong> (
            {formatCurrency(reverseTx.amount, reverseTx.currency, numFmt)}) for{' '}
            <strong>{reverseTx.personName}</strong>?
          </p>
        )}
      </BottomSheet>
    </>
  );

  // Person Profile View
  if (selectedBorrower && activeLoan) {
    const borrowerPayments = selectedBorrower.loans
      .flatMap((loan) => [...loan.interestPayments, ...loan.principalReturns])
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    return (
      <div className="space-y-5">
        {/* Person Profile Header */}
        <div className="space-y-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`h-12 w-12 rounded-full ${getPersonAvatarColor(
                selectedBorrower.personId || selectedBorrower.personName,
                avatarColorMap
              )} text-white font-semibold text-[18px] flex items-center justify-center shrink-0`}
            >
              {selectedBorrower.personName.slice(0, 1).toUpperCase()}
            </div>

            <div className="min-w-0">
              <h2 className="text-[22px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                {selectedBorrower.personName}
              </h2>
              <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93] truncate">
                {selectedBorrower.loans.length === 1
                  ? '1 transaction'
                  : `${selectedBorrower.loans.length} transactions`}{' '}
                · {selectedBorrower.statusLabel}
              </p>
            </div>
          </div>

          <div
            className={`grid gap-2 ${
              !activeLoan.isSettled
                ? 'grid-cols-[minmax(0,0.85fr)_minmax(0,0.85fr)_minmax(0,1.4fr)] sm:grid-cols-3'
                : 'grid-cols-2'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setSelectedBorrowerKey(null);
                setSelectedLoanId(null);
              }}
              className="apple-btn-secondary px-3 h-10 text-[13px]"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Back</span>
            </button>

            <button
              type="button"
              onClick={() => openEditLoan(activeLoan)}
              className="apple-btn-secondary px-3 h-10 text-[13px]"
            >
              <Edit3 className="w-3.5 h-3.5 shrink-0" />
              <span>Edit</span>
            </button>

            {!activeLoan.isSettled && (
              <button
                type="button"
                onClick={() => openPrincipalReturn(activeLoan)}
                className="apple-btn-secondary px-2.5 sm:px-3 h-10 text-[13px] text-[#34C759] dark:text-[#30D158]"
              >
                <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Collect Principal</span>
              </button>
            )}
          </div>

          {activeLoan.interestRatePct > 0 && !activeLoan.isSettled && (
            <button
              type="button"
              onClick={() => openCollectInterest(activeLoan)}
              className="apple-btn-primary w-full"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Collect Interest</span>
            </button>
          )}
        </div>

        {/* Person Summary Totals */}
        <div className="apple-card p-5 sm:p-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">Active Principal</p>
              <p className="mt-1 text-[18px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                {formatCurrency(selectedBorrower.activePrincipal, selectedBorrower.currency, numFmt)}
              </p>
            </div>
            <div>
              <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">Monthly Interest</p>
              <p className="mt-1 text-[18px] font-semibold tracking-tight text-[#007AFF] dark:text-[#0A84FF] tabular-nums">
                {formatCurrency(selectedBorrower.monthlyInterest, selectedBorrower.currency, numFmt)}
              </p>
            </div>
            <div>
              <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">Interest Collected</p>
              <p className="mt-1 text-[18px] font-semibold tracking-tight text-[#34C759] dark:text-[#30D158] tabular-nums">
                {formatCurrency(
                  selectedBorrower.totalInterestCollected,
                  selectedBorrower.currency,
                  numFmt
                )}
              </p>
            </div>
            <div>
              <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">Pending / Due</p>
              <p
                className={`mt-1 text-[18px] font-semibold tracking-tight tabular-nums ${
                  selectedBorrower.dueThisMonthRemaining > 0
                    ? 'text-[#FF3B30] dark:text-[#FF453A]'
                    : 'text-[#34C759] dark:text-[#30D158]'
                }`}
              >
                {formatCurrency(
                  selectedBorrower.dueThisMonthRemaining,
                  selectedBorrower.currency,
                  numFmt
                )}
              </p>
            </div>
          </div>
        </div>

        {/* All Lending Transactions for this Person */}
        <div className="apple-card p-5 sm:p-6 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Lending Transactions
            </h3>
            <button
              type="button"
              onClick={() => openAddLoan(selectedBorrower.personName)}
              className="text-[13px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 whitespace-nowrap"
            >
              + Add Lending
            </button>
          </div>

          <div className="space-y-2">
            {selectedBorrower.loans.map((loan) => {
              const isSelected = loan.id === activeLoan.id;
              return (
                <button
                  key={loan.id}
                  type="button"
                  onClick={() => setSelectedLoanId(loan.id)}
                  className={`w-full text-left px-4 py-3 flex items-center justify-between gap-4 rounded-[14px] border transition ${
                    isSelected
                      ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF]/[0.05] dark:bg-[#0A84FF]/[0.1]'
                      : 'border-[#E5E5EA] dark:border-[#38383A] hover:border-[#007AFF]/45'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {loan.title}
                    </p>
                    <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] truncate">
                      {formatDateDisplay(loan.date, dataset.settings.dateFormat)} · {loan.mode} ·{' '}
                      {loan.interestRatePct > 0 ? `${loan.interestRatePct}% / mo` : '0%'}
                    </p>
                  </div>

                  <div className="text-right shrink-0 space-y-0.5">
                    <p className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                      {formatCurrency(loan.activePrincipal, loan.currency, numFmt)}
                    </p>
                    <p
                      className={`text-[12px] font-medium ${
                        loan.isSettled
                          ? 'text-[#34C759] dark:text-[#30D158]'
                          : loan.overdueInterestAmount > 0.01
                          ? 'text-[#FF3B30] dark:text-[#FF453A]'
                          : loan.dueThisMonthRemaining > 0.01
                          ? 'text-[#007AFF] dark:text-[#0A84FF]'
                          : 'text-[#86868B] dark:text-[#8E8E93]'
                      }`}
                    >
                      {loan.isSettled
                        ? 'Settled'
                        : loan.monthlyInterest > 0
                        ? `${formatCurrency(loan.monthlyInterest, loan.currency, numFmt)} / mo`
                        : 'Active'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Monthly Interest Payment Tracker */}
        <div className="apple-card p-5 sm:p-6 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
              Interest Tracker
              {selectedBorrower.loans.length > 1 ? ` · ${activeLoan.title}` : ''}
            </h3>

            {activeLoan.interestRatePct > 0 && !activeLoan.isSettled && (
              <button
                type="button"
                onClick={() =>
                  openCollectInterest(
                    activeLoan,
                    todayISO.slice(0, 7),
                    activeLoan.monthlyInterest
                  )
                }
                className="text-[13px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 whitespace-nowrap"
              >
                + Log Month
              </button>
            )}
          </div>

          {activeLoan.cycles.length === 0 ? (
            <p className="py-5 text-center text-[13px] text-[#86868B] dark:text-[#8E8E93]">
              {activeLoan.interestRatePct <= 0
                ? '0% interest configured.'
                : 'No interest cycles yet.'}
            </p>
          ) : (
            <div className="divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
              {activeLoan.cycles.map((cycle) => (
                <div
                  key={cycle.month}
                  className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      <span>{formatMonthLabel(cycle.month)}</span>
                      <span aria-hidden="true" className="text-[#86868B] font-normal">
                        ·
                      </span>
                      <span className={`text-[12px] font-medium ${cycleStatusColor(cycle.status)}`}>
                        {cycle.status}
                      </span>
                    </div>
                    <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] tabular-nums truncate">
                      Due {formatDateDisplay(cycle.dueDate, dataset.settings.dateFormat)}
                      {cycle.paidAmount > 0 &&
                        ` · Paid ${formatCurrency(cycle.paidAmount, activeLoan.currency, numFmt)}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <p className="text-[14px] font-semibold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {cycle.status === 'Paid'
                        ? formatCurrency(cycle.paidAmount, activeLoan.currency, numFmt)
                        : formatCurrency(cycle.remainingAmount, activeLoan.currency, numFmt)}
                    </p>

                    {cycle.status !== 'Paid' && !activeLoan.isSettled ? (
                      <button
                        type="button"
                        onClick={() =>
                          openCollectInterest(activeLoan, cycle.month, cycle.remainingAmount)
                        }
                        className="apple-btn-primary-sm"
                      >
                        Collect
                      </button>
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-[#34C759] dark:text-[#30D158]" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recorded Payments History */}
        <div className="apple-card p-5 sm:p-6 space-y-3.5">
          <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
            Payment History
          </h3>

          {borrowerPayments.length === 0 ? (
            <p className="py-5 text-center text-[13px] text-[#86868B] dark:text-[#8E8E93]">
              No payments recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
              {borrowerPayments.map((tx) => {
                const isReturn = tx.transactionType === 'Repayment';
                return (
                  <div
                    key={tx.id}
                    className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 ${
                          isReturn
                            ? 'bg-[#34C759]/10 dark:bg-[#30D158]/15 text-[#34C759] dark:text-[#30D158]'
                            : 'bg-[#007AFF]/10 dark:bg-[#0A84FF]/15 text-[#007AFF] dark:text-[#0A84FF]'
                        }`}
                      >
                        {isReturn ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : (
                          <TrendingUp className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                          {tx.description || tx.transactionType}
                        </p>
                        <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] truncate">
                          {formatDateDisplay(tx.date, dataset.settings.dateFormat)}
                          {tx.paymentMethod ? ` · ${tx.paymentMethod}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-[14px] font-semibold tabular-nums ${
                          isReturn
                            ? 'text-[#34C759] dark:text-[#30D158]'
                            : 'text-[#007AFF] dark:text-[#0A84FF]'
                        }`}
                      >
                        +{formatCurrency(tx.amount, tx.currency, numFmt)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setReverseTx(tx)}
                        title="Reverse transaction"
                        className="apple-btn-icon h-8 w-8 hover:text-[#FF3B30] dark:hover:text-[#FF453A]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {modals}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
          {borrowers.length} {borrowers.length === 1 ? 'person' : 'people'}
        </p>

        <button
          type="button"
          onClick={() => openAddLoan()}
          className="apple-btn-primary"
        >
          <Plus className="w-4 h-4" />
          <span>Add Lending</span>
        </button>
      </div>

      {/* Unified Overview KPI Card */}
      <div className="apple-card overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4">
          <div className="p-4 sm:p-5 border-b border-r lg:border-b-0 border-[#E5E5EA]/80 dark:border-[#38383A]/80">
            <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93]">
              Active Principal
            </p>
            <p className="mt-1.5 text-[20px] sm:text-[22px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums truncate">
              {formatCurrency(metrics.activePrincipalTotal, displayCurrency, numFmt)}
            </p>
          </div>

          <div className="p-4 sm:p-5 border-b lg:border-b-0 lg:border-r border-[#E5E5EA]/80 dark:border-[#38383A]/80">
            <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93]">
              Monthly Interest
            </p>
            <p className="mt-1.5 text-[20px] sm:text-[22px] font-semibold tracking-tight text-[#007AFF] dark:text-[#0A84FF] tabular-nums truncate">
              {formatCurrency(metrics.monthlyExpectedInterest, displayCurrency, numFmt)}
            </p>
          </div>

          <div className="p-4 sm:p-5 border-r border-[#E5E5EA]/80 dark:border-[#38383A]/80">
            <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93]">
              Interest Collected
            </p>
            <p className="mt-1.5 text-[20px] sm:text-[22px] font-semibold tracking-tight text-[#34C759] dark:text-[#30D158] tabular-nums truncate">
              {formatCurrency(metrics.totalInterestCollected, displayCurrency, numFmt)}
            </p>
          </div>

          <div className="p-4 sm:p-5">
            <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93]">
              Due Interest
            </p>
            <p
              className={`mt-1.5 text-[20px] sm:text-[22px] font-semibold tracking-tight tabular-nums truncate ${
                metrics.overdueOrDueInterest > 0
                  ? 'text-[#FF3B30] dark:text-[#FF453A]'
                  : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
              }`}
            >
              {formatCurrency(metrics.overdueOrDueInterest, displayCurrency, numFmt)}
            </p>
          </div>
        </div>
      </div>

      {/* Apple Segmented Control */}
      <div>
        <div className="w-full grid grid-cols-3 gap-1 p-1 rounded-full lg-well border">
          {(
            [
              { id: 'active', label: 'Active' },
              { id: 'settled', label: 'Settled' },
              { id: 'all', label: 'All' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`w-full h-9 rounded-full text-[13px] transition whitespace-nowrap text-center ${
                filter === tab.id
                  ? 'bg-white/95 dark:bg-white/[0.14] text-[#1D1D1F] dark:text-[#F5F5F7] font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)]'
                  : 'text-[#6E6E73] dark:text-[#98989D] font-medium hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Grouped Borrower Cards */}
      {filteredBorrowers.length === 0 ? (
        <div className="apple-card p-10 text-center space-y-3">
          <HandCoins className="w-9 h-9 text-[#007AFF]/70 dark:text-[#0A84FF]/70 mx-auto" />
          <p className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
            {borrowers.length === 0 ? 'No lending records yet' : 'No matching people'}
          </p>
          {borrowers.length === 0 && (
            <button
              type="button"
              onClick={() => openAddLoan()}
              className="apple-btn-primary"
            >
              <Plus className="w-4 h-4" />
              <span>Add Lending</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredBorrowers.map((borrower) => (
            <button
              key={borrower.key}
              type="button"
              onClick={() => {
                setSelectedBorrowerKey(borrower.key);
                setSelectedLoanId(borrower.loans[0]?.id || null);
              }}
              className="text-left apple-card p-5 hover:border-[#007AFF]/45 dark:hover:border-[#0A84FF]/45 active:scale-[0.99] transition flex flex-col justify-between gap-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`h-11 w-11 rounded-full ${getPersonAvatarColor(
                      borrower.personId || borrower.personName,
                      avatarColorMap
                    )} text-white font-semibold text-[16px] flex items-center justify-center shrink-0`}
                  >
                    {borrower.personName.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {borrower.personName}
                    </p>
                    <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">
                      {borrower.loans.length}{' '}
                      {borrower.loans.length === 1 ? 'transaction' : 'transactions'} ·{' '}
                      <span
                        className={
                          borrower.statusLabel === 'Overdue'
                            ? 'text-[#FF3B30] dark:text-[#FF453A] font-medium'
                            : borrower.statusLabel === 'Due'
                            ? 'text-[#007AFF] dark:text-[#0A84FF] font-medium'
                            : borrower.statusLabel === 'Settled'
                            ? 'text-[#34C759] dark:text-[#30D158] font-medium'
                            : ''
                        }
                      >
                        {borrower.statusLabel}
                      </span>
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#86868B] dark:text-[#8E8E93] shrink-0 mt-1" />
              </div>

              <div className="pt-3.5 border-t border-[#E5E5EA]/80 dark:border-[#38383A]/80 grid grid-cols-3 gap-2 text-[12px]">
                <div>
                  <p className="text-[#86868B] dark:text-[#8E8E93]">Principal</p>
                  <p className="mt-0.5 font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                    {formatCurrency(borrower.activePrincipal, borrower.currency, numFmt)}
                  </p>
                </div>
                <div>
                  <p className="text-[#86868B] dark:text-[#8E8E93]">Monthly</p>
                  <p className="mt-0.5 font-semibold text-[#007AFF] dark:text-[#0A84FF] tabular-nums">
                    {borrower.monthlyInterest > 0
                      ? formatCurrency(borrower.monthlyInterest, borrower.currency, numFmt)
                      : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[#86868B] dark:text-[#8E8E93]">Collected</p>
                  <p className="mt-0.5 font-semibold text-[#34C759] dark:text-[#30D158] tabular-nums">
                    {formatCurrency(borrower.totalInterestCollected, borrower.currency, numFmt)}
                  </p>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {modals}
    </div>
  );
};
