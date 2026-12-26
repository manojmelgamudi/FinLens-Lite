import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  ChevronLeft,
  Edit3,
  FileText,
  FastForward,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useFinance } from '../../context/FinanceContext';
import {
  CurrencyCode,
  PeopleDirection,
  PeopleEMIMethod,
  PeopleOccurrenceStatus,
  PeopleRepayment,
  PeopleRepaymentType,
} from '../../types/finance';
import {
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  roundCurrency,
} from '../../utils/calculations';
import { addMonthsWithDueDay } from '../../utils/customEmi';
import { isLendingModulePerson } from '../../utils/lending';
import {
  calculateMonthlyInterest,
  calculatePeopleEMI,
  computeAgreementState,
} from '../../utils/peopleModel';
import { RepaymentTypeSection } from './RepaymentTypeSection';

interface AgreementDetailModalProps {
  open: boolean;
  onClose: () => void;
  agreementId: string | null;
  focusOccurrenceId?: string | null;
}

function statusBadgeClass(status: PeopleOccurrenceStatus): string {
  switch (status) {
    case 'Paid':
      return 'bg-[#34C759]/14 text-[#34C759]';
    case 'Overdue':
      return 'bg-[#FF3B30]/12 text-[#FF3B30] dark:text-[#FF453A]';
    case 'Partial':
      return 'bg-[#FF9F0A]/14 text-[#FF9F0A]';
    case 'Pending':
      return 'bg-[#007AFF]/12 text-[#007AFF] dark:text-[#0A84FF]';
    case 'Skipped':
      return 'bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#86868B] dark:text-[#8E8E93]';
    default:
      return 'bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#6E6E73] dark:text-[#98989D]';
  }
}

export const AgreementDetailModal: React.FC<AgreementDetailModalProps> = ({
  open,
  onClose,
  agreementId,
  focusOccurrenceId,
}) => {
  const { dataset, performSyncAction } = useFinance();
  const todayISO = getTodayISO();
  const numFmt = dataset.settings.numberFormat;

  const agreement = useMemo(
    () => (dataset.peopleAgreements || []).find((a) => a.id === agreementId) || null,
    [dataset.peopleAgreements, agreementId]
  );

  const state = useMemo(() => {
    if (!agreement) return null;
    return computeAgreementState(
      agreement,
      dataset.peopleInstallments || [],
      dataset.peopleInterestOccurrences || [],
      dataset.peopleRepayments || [],
      todayISO
    );
  }, [agreement, dataset.peopleInstallments, dataset.peopleInterestOccurrences, dataset.peopleRepayments, todayISO]);

  const [tab, setTab] = useState<'schedule' | 'history'>('schedule');
  const [payOpen, setPayOpen] = useState(false);
  const [targetInstallmentId, setTargetInstallmentId] = useState<string | undefined>(undefined);
  const [targetInterestOccId, setTargetInterestOccId] = useState<string | undefined>(undefined);
  const [interestPayMode, setInterestPayMode] = useState<'interest' | 'principal' | 'combined'>('interest');
  const payFormRef = useRef<HTMLFormElement | null>(null);

  const [principalInput, setPrincipalInput] = useState('');
  const [interestInput, setInterestInput] = useState('');
  const [payDate, setPayDate] = useState(todayISO);
  const [payMethod, setPayMethod] = useState(dataset.lists.paymentMethods[0] || 'UPI');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');

  // Editing an existing repayment (safe correction with revision history)
  const [editingRepayment, setEditingRepayment] = useState<PeopleRepayment | null>(null);
  const [confirmDeletePayId, setConfirmDeletePayId] = useState<string | null>(null);

  // Editing agreement (all fields)
  const [editAgreementOpen, setEditAgreementOpen] = useState(false);
  const [editPersonId, setEditPersonId] = useState('');
  const [editDirection, setEditDirection] = useState<PeopleDirection>('Lending');
  const [editTitle, setEditTitle] = useState('');
  const [editPrincipalAmount, setEditPrincipalAmount] = useState('');
  const [editCurrency, setEditCurrency] = useState<CurrencyCode>('INR');
  const [editTransactionDate, setEditTransactionDate] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editRepaymentType, setEditRepaymentType] = useState<PeopleRepaymentType>('One-time');
  const [editEmiMethod, setEditEmiMethod] = useState<PeopleEMIMethod>('fixed_count');
  const [editEmiInstallmentCount, setEditEmiInstallmentCount] = useState('12');
  const [editEmiMonthlyAmount, setEditEmiMonthlyAmount] = useState('');
  const [editMonthlyInterestRate, setEditMonthlyInterestRate] = useState('2');
  const [editFirstPaymentDate, setEditFirstPaymentDate] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const activePeople = useMemo(
    () =>
      dataset.people
        .filter((p) => p.status !== 'Archived' && !isLendingModulePerson(p))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [dataset.people]
  );

  const syncEditFieldsFromAgreement = (ag: NonNullable<typeof agreement>) => {
    setEditPersonId(ag.personId);
    setEditDirection(ag.direction);
    setEditTitle(ag.title);
    setEditPrincipalAmount(String(ag.principalAmount));
    setEditCurrency(ag.currency);
    setEditTransactionDate(ag.transactionDate || '');
    setEditDueDate(ag.dueDate || '');
    setEditRepaymentType(ag.repaymentType);
    setEditEmiMethod(ag.emiMethod || 'fixed_count');
    setEditEmiInstallmentCount(String(ag.emiInstallmentCount || 12));
    setEditEmiMonthlyAmount(ag.emiMonthlyAmount ? String(ag.emiMonthlyAmount) : '');
    setEditMonthlyInterestRate(ag.monthlyInterestRate ? String(ag.monthlyInterestRate) : '2');
    setEditFirstPaymentDate(
      ag.firstPaymentDate || addMonthsWithDueDay(ag.transactionDate || todayISO, 1)
    );
    setEditNotes(ag.notes || '');
    setEditError(null);
  };

  useEffect(() => {
    if (!open || !agreement) return;
    setTab(agreement.repaymentType === 'One-time' ? 'history' : 'schedule');
    setPayOpen(false);
    setEditingRepayment(null);
    setEditAgreementOpen(false);
    setConfirmDeletePayId(null);
    setFormError(null);
    syncEditFieldsFromAgreement(agreement);
  }, [open, agreement?.id]);

  const editNumericPrincipal = roundCurrency(Number(editPrincipalAmount) || 0);

  const editEmiPreview = useMemo(() => {
    if (!editAgreementOpen || editRepaymentType !== 'EMI' || editNumericPrincipal <= 0) {
      return { calc: null, err: '' };
    }
    try {
      const calc = calculatePeopleEMI({
        principalAmount: editNumericPrincipal,
        emiMethod: editEmiMethod,
        emiInstallmentCount:
          editEmiMethod === 'fixed_count' ? Number(editEmiInstallmentCount) : undefined,
        emiMonthlyAmount:
          editEmiMethod === 'fixed_monthly' ? Number(editEmiMonthlyAmount) : undefined,
      });
      return { calc, err: '' };
    } catch (e) {
      return { calc: null, err: e instanceof Error ? e.message : 'Invalid EMI configuration.' };
    }
  }, [
    editAgreementOpen,
    editRepaymentType,
    editNumericPrincipal,
    editEmiMethod,
    editEmiInstallmentCount,
    editEmiMonthlyAmount,
  ]);

  const editInterestPreview = useMemo(() => {
    if (!editAgreementOpen || editRepaymentType !== 'Interest' || editNumericPrincipal <= 0) {
      return 0;
    }
    return calculateMonthlyInterest(editNumericPrincipal, Number(editMonthlyInterestRate) || 0);
  }, [editAgreementOpen, editRepaymentType, editNumericPrincipal, editMonthlyInterestRate]);

  // Auto-open payment target if navigated from Upcoming/Notification
  useEffect(() => {
    if (!open || !focusOccurrenceId || !state) return;
    if (state.agreement.repaymentType === 'EMI') {
      const inst = state.installments.find((i) => i.id === focusOccurrenceId);
      if (inst && inst.status !== 'Paid' && inst.status !== 'Skipped') {
        setTab('schedule');
        openPayForm({ installmentId: inst.id, principal: inst.outstandingAmount });
      }
    } else if (state.agreement.repaymentType === 'Interest') {
      const occ = state.interestOccurrences.find((o) => o.id === focusOccurrenceId);
      if (occ && occ.status !== 'Paid' && occ.status !== 'Skipped') {
        setTab('schedule');
        openPayForm({
          interestOccurrenceId: occ.id,
          interest: occ.remainingAmount,
          mode: 'interest',
        });
      }
    }
  }, [open, focusOccurrenceId, state?.agreement.id]);

  // Smoothly scroll the active repayment form into view so users always see it immediately
  useEffect(() => {
    if (!payOpen) return;
    const timer = window.setTimeout(() => {
      payFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [payOpen, targetInstallmentId, targetInterestOccId, editingRepayment?.id, tab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const closePayForm = () => {
    setPayOpen(false);
    setEditingRepayment(null);
    setTargetInstallmentId(undefined);
    setTargetInterestOccId(undefined);
    setFormError(null);
  };

  const openPayForm = (opts?: {
    installmentId?: string;
    interestOccurrenceId?: string;
    principal?: number;
    interest?: number;
    mode?: 'interest' | 'principal' | 'combined';
  }) => {
    if (!state) return;
    setEditingRepayment(null);
    setFormError(null);
    setTargetInstallmentId(opts?.installmentId);
    setTargetInterestOccId(opts?.interestOccurrenceId);
    const mode = opts?.mode || (state.agreement.repaymentType === 'Interest' ? 'interest' : 'principal');
    setInterestPayMode(mode);
    setPrincipalInput(
      opts?.principal !== undefined
        ? String(opts.principal)
        : state.agreement.repaymentType === 'Interest' && mode === 'interest'
        ? ''
        : String(state.outstandingPrincipal)
    );
    setInterestInput(
      opts?.interest !== undefined
        ? String(opts.interest)
        : state.agreement.repaymentType === 'Interest'
        ? String(state.currentMonthlyInterest)
        : ''
    );
    setPayDate(getTodayISO());
    setPayMethod(dataset.lists.paymentMethods[0] || 'UPI');
    setPayRef('');
    setPayNote('');
    setPayOpen(true);
  };

  const openEditPayment = (rep: PeopleRepayment) => {
    setFormError(null);
    setEditingRepayment(rep);
    setTargetInstallmentId(rep.installmentId);
    setTargetInterestOccId(rep.interestOccurrenceId);
    setPrincipalInput(String(rep.principalComponent));
    setInterestInput(String(rep.interestComponent));
    setInterestPayMode(
      rep.principalComponent > 0 && rep.interestComponent > 0
        ? 'combined'
        : rep.interestComponent > 0
        ? 'interest'
        : 'principal'
    );
    setPayDate(rep.paymentDate || todayISO);
    setPayMethod(rep.paymentMethod || '');
    setPayRef(rep.referenceNumber || '');
    setPayNote(rep.notes || '');
    setPayOpen(true);
  };

  if (!agreement || !state) {
    return <AnimatePresence>{open && null}</AnimatePresence>;
  }

  const isLending = agreement.direction === 'Lending';
  const cur = agreement.currency;

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);

    let prin = roundCurrency(Math.max(0, Number(principalInput) || 0));
    let intAmt = roundCurrency(Math.max(0, Number(interestInput) || 0));

    if (agreement.repaymentType === 'Interest' && !editingRepayment) {
      if (interestPayMode === 'interest') prin = 0;
      else if (interestPayMode === 'principal') intAmt = 0;
    } else if (agreement.repaymentType !== 'Interest') {
      intAmt = 0;
    }

    if (prin + intAmt <= 0) {
      setFormError('Enter a payment amount greater than zero.');
      return;
    }

    setSaving(true);
    try {
      const ok = editingRepayment
        ? await performSyncAction(
            'updatePeopleRepayment',
            {
              id: editingRepayment.id,
              paymentDate: payDate,
              principalComponent: prin,
              interestComponent: intAmt,
              paymentMethod: payMethod,
              referenceNumber: payRef.trim(),
              notes: payNote.trim(),
              revisionNote: 'Edited from Transaction Details',
            },
            'Updated repayment record'
          )
        : await performSyncAction(
            'recordPeopleRepayment',
            {
              agreementId: agreement.id,
              paymentDate: payDate,
              principalComponent: prin,
              interestComponent: intAmt,
              installmentId: targetInstallmentId,
              interestOccurrenceId: targetInterestOccId,
              paymentMethod: payMethod,
              referenceNumber: payRef.trim(),
              notes: payNote.trim(),
            },
            `Recorded ${formatCurrency(prin + intAmt, cur, numFmt)} payment`
          );
      if (ok) {
        closePayForm();
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save payment.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAgreementEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setEditError(null);

    if (!editTitle.trim()) {
      setEditError('Transaction name is required.');
      return;
    }
    if (!Number.isFinite(editNumericPrincipal) || editNumericPrincipal <= 0) {
      setEditError('Amount must be greater than zero.');
      return;
    }
    if (editRepaymentType === 'EMI' && (editEmiPreview.err || !editEmiPreview.calc)) {
      setEditError(editEmiPreview.err || 'Enter valid EMI terms.');
      return;
    }
    if (editRepaymentType === 'Interest') {
      const rate = Number(editMonthlyInterestRate);
      if (!Number.isFinite(rate) || rate <= 0) {
        setEditError('Monthly interest percentage must be greater than zero.');
        return;
      }
    }

    const payload: Record<string, unknown> = {
      id: agreement.id,
      personId: editPersonId || agreement.personId,
      direction: editDirection,
      title: editTitle.trim(),
      principalAmount: editNumericPrincipal,
      currency: editCurrency,
      transactionDate: editTransactionDate || agreement.transactionDate,
      dueDate: editDueDate,
      repaymentType: editRepaymentType,
      notes: editNotes.trim(),
      needsReview: false,
    };

    if (editRepaymentType === 'EMI' && editEmiPreview.calc) {
      payload.emiMethod = editEmiMethod;
      payload.emiInstallmentCount = editEmiPreview.calc.installmentCount;
      payload.emiMonthlyAmount = editEmiPreview.calc.monthlyInstallmentAmount;
      payload.firstPaymentDate =
        editFirstPaymentDate || addMonthsWithDueDay(editTransactionDate || todayISO, 1);
    } else if (editRepaymentType === 'Interest') {
      payload.monthlyInterestRate = Number(editMonthlyInterestRate);
      payload.firstPaymentDate =
        editFirstPaymentDate || addMonthsWithDueDay(editTransactionDate || todayISO, 1);
    }

    setSaving(true);
    const ok = await performSyncAction(
      'updatePeopleAgreement',
      payload,
      `Updated transaction "${editTitle.trim()}"`
    );
    setSaving(false);
    if (ok) setEditAgreementOpen(false);
  };

  const handleArchiveToggle = async () => {
    if (saving) return;
    setSaving(true);
    const isArchived = agreement.status === 'Archived';
    await performSyncAction(
      isArchived ? 'restorePeopleAgreement' : 'archivePeopleAgreement',
      { id: agreement.id },
      isArchived ? `Restored "${agreement.title}"` : `Archived "${agreement.title}"`
    );
    setSaving(false);
  };

  const handleSkipOccurrence = async (
    kind: 'installment' | 'interest',
    occurrenceId: string,
    isCurrentlySkipped: boolean
  ) => {
    setSaving(true);
    await performSyncAction(
      isCurrentlySkipped ? 'unskipPeopleOccurrence' : 'skipPeopleOccurrence',
      { kind, occurrenceId, agreementId: agreement.id },
      isCurrentlySkipped ? 'Restored scheduled payment' : 'Skipped scheduled payment'
    );
    setSaving(false);
  };

  const handleDeleteRepayment = async (repId: string) => {
    setSaving(true);
    const ok = await performSyncAction('deletePeopleRepayment', { id: repId }, 'Removed repayment');
    setSaving(false);
    if (ok) setConfirmDeletePayId(null);
  };

  const inputClass = 'apple-input';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 lg-backdrop"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.985 }}
            transition={{ duration: 0.19, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full sm:max-w-xl max-h-[92vh] flex flex-col rounded-t-[28px] sm:rounded-[26px] lg-sheet border-t border-x-0 border-b-0 sm:border overflow-hidden"
          >
            {/* Drag Pill */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <div className="w-9 h-1 rounded-full bg-[#C7C7CC] dark:bg-[#48484A]" />
            </div>

            {/* Header */}
            <div className="px-4 sm:px-5 pt-2 sm:pt-4 pb-3.5 flex items-center justify-between gap-2 shrink-0 border-b border-[#E5E5EA]/80 dark:border-[#38383A]/80">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={onClose}
                  className="apple-btn-icon -ml-1.5 shrink-0"
                  aria-label="Back"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div
                  className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 ${
                    isLending
                      ? 'bg-[#34C759]/14 text-[#34C759]'
                      : 'bg-[#FF3B30]/12 text-[#FF3B30] dark:text-[#FF453A]'
                  }`}
                >
                  {isLending ? (
                    <ArrowUpRight className="w-4 h-4" />
                  ) : (
                    <ArrowDownLeft className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="text-[16px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                    {agreement.title}
                  </h2>
                  <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] truncate">
                    {agreement.personName} · {agreement.direction} · {agreement.repaymentType}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (!editAgreementOpen && agreement) {
                      syncEditFieldsFromAgreement(agreement);
                    }
                    setEditAgreementOpen((v) => !v);
                  }}
                  className="apple-btn-icon"
                  aria-label="Edit transaction"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleArchiveToggle}
                  className="apple-btn-icon hover:text-[#007AFF] dark:hover:text-[#0A84FF] hover:bg-[#007AFF]/10"
                  aria-label={agreement.status === 'Archived' ? 'Restore transaction' : 'Archive transaction'}
                  title={agreement.status === 'Archived' ? 'Restore transaction' : 'Archive transaction'}
                >
                  {agreement.status === 'Archived' ? (
                    <RotateCcw className="w-4 h-4" />
                  ) : (
                    <Archive className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
              {/* Migration / Review Banner */}
              {agreement.needsReview && (
                <div className="rounded-[16px] border border-[#FF9F0A]/35 bg-[#FF9F0A]/8 p-3.5 flex items-start gap-2.5 text-[12px]">
                  <AlertTriangle className="w-4 h-4 text-[#FF9F0A] shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      Review Recommended
                    </p>
                    <p className="text-[#6E6E73] dark:text-[#98989D] mt-0.5">{agreement.reviewNote}</p>
                  </div>
                </div>
              )}

              {/* Optional Edit All Transaction Fields Form */}
              {editAgreementOpen && (
                <form
                  onSubmit={handleSaveAgreementEdit}
                  className="rounded-[18px] lg-well border p-4 space-y-3"
                >
                  <p className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Edit Transaction
                  </p>

                  {editError && (
                    <p className="text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A]">
                      {editError}
                    </p>
                  )}

                  <div>
                    <label className="apple-label">Person</label>
                    <select
                      value={editPersonId}
                      onChange={(e) => setEditPersonId(e.target.value)}
                      className={inputClass}
                    >
                      {!activePeople.some((p) => p.id === editPersonId) && (
                        <option value={editPersonId}>{agreement.personName}</option>
                      )}
                      {activePeople.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-1 p-1 rounded-full lg-well border">
                    {(['Lending', 'Borrowing'] as const).map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        onClick={() => setEditDirection(dir)}
                        className={`h-8 rounded-full text-[12px] font-semibold transition ${
                          editDirection === dir
                            ? dir === 'Lending'
                              ? 'bg-white/95 dark:bg-white/[0.14] text-[#34C759] dark:text-[#30D158]'
                              : 'bg-white/95 dark:bg-white/[0.14] text-[#FF3B30] dark:text-[#FF453A]'
                            : 'text-[#6E6E73] dark:text-[#98989D]'
                        }`}
                      >
                        {dir}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="apple-label">Transaction Name</label>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Transaction name"
                      className={inputClass}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="col-span-2">
                      <label className="apple-label">Amount</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={editPrincipalAmount}
                        onChange={(e) => setEditPrincipalAmount(e.target.value)}
                        className={`${inputClass} font-semibold tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="apple-label">Currency</label>
                      <select
                        value={editCurrency}
                        onChange={(e) => setEditCurrency(e.target.value)}
                        className={inputClass}
                      >
                        {dataset.lists.currencies.map((c, i) => (
                          <option key={`${c}-${i}`} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="apple-label">Transaction Date</label>
                      <input
                        type="date"
                        max={todayISO}
                        value={editTransactionDate}
                        onChange={(e) => {
                          const next = e.target.value;
                          setEditTransactionDate(next && next > todayISO ? todayISO : next);
                        }}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="apple-label">Due Date</label>
                      <input
                        type="date"
                        value={editDueDate}
                        onChange={(e) => setEditDueDate(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <RepaymentTypeSection
                    repaymentType={editRepaymentType}
                    onRepaymentTypeChange={(next) => {
                      setEditRepaymentType(next);
                      setEditError(null);
                      if (next !== 'One-time' && !editFirstPaymentDate) {
                        setEditFirstPaymentDate(
                          addMonthsWithDueDay(editTransactionDate || todayISO, 1)
                        );
                      }
                    }}
                    currency={editCurrency}
                    numberFormat={numFmt}
                    emiMethod={editEmiMethod}
                    onEmiMethodChange={setEditEmiMethod}
                    emiInstallmentCount={editEmiInstallmentCount}
                    onEmiInstallmentCountChange={setEditEmiInstallmentCount}
                    emiMonthlyAmount={editEmiMonthlyAmount}
                    onEmiMonthlyAmountChange={setEditEmiMonthlyAmount}
                    monthlyInterestRate={editMonthlyInterestRate}
                    onMonthlyInterestRateChange={setEditMonthlyInterestRate}
                    firstPaymentDate={editFirstPaymentDate}
                    onFirstPaymentDateChange={setEditFirstPaymentDate}
                    emiPreview={editEmiPreview}
                    interestPreview={editInterestPreview}
                  />

                  <div>
                    <label className="apple-label">Notes</label>
                    <textarea
                      rows={2}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="Notes..."
                      className="apple-textarea"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditAgreementOpen(false)}
                      className="apple-btn-secondary-sm"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="apple-btn-primary-sm"
                    >
                      Save Changes
                    </button>
                  </div>
                </form>
              )}

              {/* Hero Balance */}
              <div className="text-center space-y-1.5 pt-1">
                <div className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium lg-well border text-[#6E6E73] dark:text-[#98989D]">
                  <span>{state.effectiveStatus}</span>
                </div>
                <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#86868B] dark:text-[#8E8E93] pt-1">
                  Outstanding Principal
                </p>
                <p className="text-[34px] sm:text-[36px] leading-tight font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                  {formatCurrency(state.outstandingPrincipal, cur, numFmt)}
                </p>
              </div>

              {/* Progress Bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#86868B] dark:text-[#8E8E93] tabular-nums uppercase tracking-wide">
                  <span>{Math.round(state.progressPct)}% Principal Repaid</span>
                  <span>{formatCurrency(state.originalPrincipal, cur, numFmt)} Total</span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#E5E5EA] dark:bg-[#2C2C2E] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      state.progressPct >= 100
                        ? 'bg-[#34C759]'
                        : 'bg-[#007AFF] dark:bg-[#0A84FF]'
                    }`}
                    style={{ width: `${state.progressPct}%` }}
                  />
                </div>
              </div>

              {/* Summary Grid */}
              <div
                className={`grid grid-cols-2 ${
                  agreement.repaymentType === 'One-time' ? 'sm:grid-cols-3' : 'sm:grid-cols-4'
                } gap-2.5 text-center`}
              >
                <div className="rounded-[14px] lg-well border p-3">
                  <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">Principal Repaid</p>
                  <p className="text-[13px] font-semibold tabular-nums mt-0.5 text-[#34C759]">
                    {formatCurrency(state.principalRepaid, cur, numFmt)}
                  </p>
                </div>
                <div className="rounded-[14px] lg-well border p-3">
                  <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                    {agreement.repaymentType === 'Interest'
                      ? isLending
                        ? 'Interest Received'
                        : 'Interest Paid'
                      : 'Start Date'}
                  </p>
                  <p className="text-[13px] font-semibold tabular-nums mt-0.5 text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {agreement.repaymentType === 'Interest'
                      ? formatCurrency(state.interestPaid, cur, numFmt)
                      : agreement.transactionDate
                      ? formatDateDisplay(agreement.transactionDate, dataset.settings.dateFormat)
                      : 'Opening'}
                  </p>
                </div>
                {agreement.repaymentType !== 'One-time' && (
                  <div className="rounded-[14px] lg-well border p-3">
                    <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                      {agreement.repaymentType === 'EMI'
                        ? 'Monthly EMI'
                        : `Interest (${agreement.monthlyInterestRate}%/mo)`}
                    </p>
                    <p className="text-[13px] font-semibold tabular-nums mt-0.5 truncate text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {agreement.repaymentType === 'EMI'
                        ? formatCurrency(agreement.emiMonthlyAmount || 0, cur, numFmt)
                        : formatCurrency(state.currentMonthlyInterest, cur, numFmt)}
                    </p>
                  </div>
                )}
                <div className="rounded-[14px] lg-well border p-3">
                  <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">Next Payment</p>
                  <p className="text-[13px] font-semibold tabular-nums mt-0.5 text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {state.nextPaymentDate
                      ? formatDateDisplay(state.nextPaymentDate, dataset.settings.dateFormat)
                      : '—'}
                  </p>
                </div>
              </div>

              {/* Standalone Repayment Form (One-time or general Record Repayment) */}
              {(() => {
                const isInlineEMI =
                  payOpen &&
                  !editingRepayment &&
                  tab === 'schedule' &&
                  agreement.repaymentType === 'EMI' &&
                  Boolean(targetInstallmentId) &&
                  state.installments.some((i) => i.id === targetInstallmentId);
                const isInlineInterest =
                  payOpen &&
                  !editingRepayment &&
                  tab === 'schedule' &&
                  agreement.repaymentType === 'Interest' &&
                  Boolean(targetInterestOccId) &&
                  state.interestOccurrences.some((o) => o.id === targetInterestOccId);
                const isInlineHistoryEdit =
                  payOpen &&
                  Boolean(editingRepayment) &&
                  tab === 'history' &&
                  state.repayments.some((r) => r.id === editingRepayment?.id);

                if (!payOpen || isInlineEMI || isInlineInterest || isInlineHistoryEdit) {
                  return null;
                }

                return (
                  <form
                    ref={payFormRef}
                    onSubmit={handleSavePayment}
                    className="rounded-[18px] lg-well border p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {editingRepayment ? 'Edit Repayment' : 'Record Repayment'}
                      </p>
                      <button
                        type="button"
                        onClick={closePayForm}
                        className="text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D]"
                      >
                        Cancel
                      </button>
                    </div>

                    {formError && (
                      <p className="text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A]">
                        {formError}
                      </p>
                    )}

                    {agreement.repaymentType === 'Interest' && !editingRepayment && (
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-full lg-well border">
                        {(
                          [
                            { id: 'interest', label: 'Interest' },
                            { id: 'principal', label: 'Principal' },
                            { id: 'combined', label: 'Combined' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setInterestPayMode(m.id)}
                            className={`py-1.5 rounded-full text-[12px] font-medium transition ${
                              interestPayMode === m.id
                                ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                                : 'text-[#6E6E73] dark:text-[#98989D]'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2.5">
                      {(agreement.repaymentType !== 'Interest' ||
                        editingRepayment ||
                        interestPayMode === 'principal' ||
                        interestPayMode === 'combined') && (
                        <div>
                          <label className="apple-label">Principal ({cur})</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={principalInput}
                            onChange={(e) => setPrincipalInput(e.target.value)}
                            placeholder="0.00"
                            className={`${inputClass} tabular-nums font-semibold`}
                          />
                        </div>
                      )}

                      {agreement.repaymentType === 'Interest' &&
                        (editingRepayment ||
                          interestPayMode === 'interest' ||
                          interestPayMode === 'combined') && (
                          <div>
                            <label className="apple-label">Interest ({cur})</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={interestInput}
                              onChange={(e) => setInterestInput(e.target.value)}
                              placeholder="0.00"
                              className={`${inputClass} tabular-nums font-semibold`}
                            />
                          </div>
                        )}

                      <div>
                        <label className="apple-label">Payment Date</label>
                        <input
                          type="date"
                          max={todayISO}
                          value={payDate}
                          onChange={(e) => {
                            const next = e.target.value;
                            setPayDate(next && next > todayISO ? todayISO : next);
                          }}
                          className={inputClass}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="apple-label">Method</label>
                        <select
                          value={payMethod}
                          onChange={(e) => setPayMethod(e.target.value)}
                          className={inputClass}
                        >
                          <option value="">Unspecified</option>
                          {dataset.lists.paymentMethods.map((m, i) => (
                            <option key={`${m}-${i}`} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="apple-label">Reference # (Optional)</label>
                        <input
                          type="text"
                          value={payRef}
                          onChange={(e) => setPayRef(e.target.value)}
                          placeholder="UTR / Ref"
                          className={inputClass}
                        />
                      </div>
                    </div>

                    <input
                      type="text"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder="Notes (optional)"
                      className={inputClass}
                    />

                    <button
                      type="submit"
                      disabled={saving}
                      className="w-full apple-btn-primary"
                    >
                      <Check className="w-4 h-4" />
                      <span>
                        {saving ? 'Saving...' : editingRepayment ? 'Update Payment' : 'Save Payment'}
                      </span>
                    </button>
                  </form>
                );
              })()}

              {/* Tabs: Schedule / History */}
              {agreement.repaymentType !== 'One-time' && (
                <div className="grid grid-cols-2 gap-1 p-1 rounded-full lg-well border">
                  <button
                    type="button"
                    onClick={() => setTab('schedule')}
                    className={`py-1.5 rounded-full text-[13px] font-medium transition ${
                      tab === 'schedule'
                        ? 'bg-white/95 dark:bg-white/[0.14] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-[0_1px_3px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)]'
                        : 'text-[#6E6E73] dark:text-[#98989D]'
                    }`}
                  >
                    Schedule (
                    {agreement.repaymentType === 'EMI'
                      ? state.installments.length
                      : state.interestOccurrences.length}
                    )
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('history')}
                    className={`py-1.5 rounded-full text-[13px] font-medium transition ${
                      tab === 'history'
                        ? 'bg-white/95 dark:bg-white/[0.14] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-[0_1px_3px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)]'
                        : 'text-[#6E6E73] dark:text-[#98989D]'
                    }`}
                  >
                    Payment History ({state.repayments.length})
                  </button>
                </div>
              )}

              {/* SCHEDULE TAB */}
              {tab === 'schedule' && agreement.repaymentType === 'EMI' && (
                <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
                  {state.installments.map((inst) => {
                    const isRowFormOpen =
                      payOpen && !editingRepayment && targetInstallmentId === inst.id;
                    return (
                      <div key={inst.id}>
                        <div className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2">
                              <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                                EMI #{inst.installmentNumber}
                              </p>
                              <span className={`apple-badge ${statusBadgeClass(inst.status)}`}>
                                {inst.status}
                              </span>
                            </div>
                            <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                              Due {formatDateDisplay(inst.dueDate, dataset.settings.dateFormat)} · Paid{' '}
                              {formatCurrency(inst.paidAmount, cur, numFmt)} /{' '}
                              {formatCurrency(inst.scheduledAmount, cur, numFmt)}
                            </p>
                          </div>

                          {agreement.status !== 'Archived' && inst.status !== 'Paid' && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              {inst.status !== 'Skipped' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isRowFormOpen) {
                                      closePayForm();
                                    } else {
                                      openPayForm({
                                        installmentId: inst.id,
                                        principal: inst.outstandingAmount,
                                      });
                                    }
                                  }}
                                  className="apple-btn-primary-sm h-8 px-3.5 text-[12px]"
                                >
                                  {isLending ? 'Received' : 'Paid'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                  handleSkipOccurrence('installment', inst.id, inst.status === 'Skipped')
                                }
                                className="apple-btn-icon h-8 w-8"
                                title={inst.status === 'Skipped' ? 'Restore installment' : 'Skip installment'}
                              >
                                <FastForward className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {isRowFormOpen && (
                          <form
                            ref={payFormRef}
                            onSubmit={handleSavePayment}
                            className="px-4 py-3.5 border-t border-[#E5E5EA]/70 dark:border-white/[0.08] bg-black/[0.025] dark:bg-white/[0.03] space-y-3"
                          >
                            <div className="flex items-center justify-between">
                              <p className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                                Record Repayment · EMI #{inst.installmentNumber}
                              </p>
                              <button
                                type="button"
                                onClick={closePayForm}
                                className="text-[12px] font-medium text-[#6E6E73] dark:text-[#98989D]"
                              >
                                Cancel
                              </button>
                            </div>

                            {formError && (
                              <p className="text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A]">
                                {formError}
                              </p>
                            )}

                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="apple-label">Amount ({cur})</label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={principalInput}
                                  onChange={(e) => setPrincipalInput(e.target.value)}
                                  placeholder="0.00"
                                  className={`${inputClass} tabular-nums font-semibold`}
                                />
                              </div>
                              <div>
                                <label className="apple-label">Payment Date</label>
                                <input
                                  type="date"
                                  max={todayISO}
                                  value={payDate}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    setPayDate(next && next > todayISO ? todayISO : next);
                                  }}
                                  className={inputClass}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="apple-label">Method</label>
                                <select
                                  value={payMethod}
                                  onChange={(e) => setPayMethod(e.target.value)}
                                  className={inputClass}
                                >
                                  <option value="">Unspecified</option>
                                  {dataset.lists.paymentMethods.map((m, i) => (
                                    <option key={`${m}-${i}`} value={m}>
                                      {m}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="apple-label">Reference # (Optional)</label>
                                <input
                                  type="text"
                                  value={payRef}
                                  onChange={(e) => setPayRef(e.target.value)}
                                  placeholder="UTR / Ref"
                                  className={inputClass}
                                />
                              </div>
                            </div>

                            <input
                              type="text"
                              value={payNote}
                              onChange={(e) => setPayNote(e.target.value)}
                              placeholder="Notes (optional)"
                              className={inputClass}
                            />

                            <button
                              type="submit"
                              disabled={saving}
                              className="w-full apple-btn-primary"
                            >
                              <Check className="w-4 h-4" />
                              <span>{saving ? 'Saving...' : 'Save Payment'}</span>
                            </button>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {tab === 'schedule' && agreement.repaymentType === 'Interest' && (
                <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
                  {state.interestOccurrences.map((occ) => {
                    const isRowFormOpen =
                      payOpen && !editingRepayment && targetInterestOccId === occ.id;
                    return (
                      <div key={occ.id}>
                        <div className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2">
                              <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                                Month {occ.periodNumber}
                              </p>
                              <span className={`apple-badge ${statusBadgeClass(occ.status)}`}>
                                {occ.status}
                              </span>
                            </div>
                            <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                              Due {formatDateDisplay(occ.dueDate, dataset.settings.dateFormat)} ·{' '}
                              {occ.interestRate}% of {formatCurrency(occ.principalBasis, cur, numFmt)}
                            </p>
                            <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                              Paid {formatCurrency(occ.paidAmount, cur, numFmt)} /{' '}
                              {formatCurrency(occ.expectedInterest, cur, numFmt)}
                            </p>
                          </div>

                          {agreement.status !== 'Archived' && occ.status !== 'Paid' && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              {occ.status !== 'Skipped' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isRowFormOpen) {
                                      closePayForm();
                                    } else {
                                      openPayForm({
                                        interestOccurrenceId: occ.id,
                                        interest: occ.remainingAmount,
                                        mode: 'interest',
                                      });
                                    }
                                  }}
                                  className="apple-btn-primary-sm h-8 px-3.5 text-[12px]"
                                >
                                  {isLending ? 'Received' : 'Paid'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                  handleSkipOccurrence('interest', occ.id, occ.status === 'Skipped')
                                }
                                className="apple-btn-icon h-8 w-8"
                                title={occ.status === 'Skipped' ? 'Restore period' : 'Skip period'}
                              >
                                <FastForward className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {isRowFormOpen && (
                          <form
                            ref={payFormRef}
                            onSubmit={handleSavePayment}
                            className="px-4 py-3.5 border-t border-[#E5E5EA]/70 dark:border-white/[0.08] bg-black/[0.025] dark:bg-white/[0.03] space-y-3"
                          >
                            <div className="flex items-center justify-between">
                              <p className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                                Record Repayment · Month {occ.periodNumber}
                              </p>
                              <button
                                type="button"
                                onClick={closePayForm}
                                className="text-[12px] font-medium text-[#6E6E73] dark:text-[#98989D]"
                              >
                                Cancel
                              </button>
                            </div>

                            {formError && (
                              <p className="text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A]">
                                {formError}
                              </p>
                            )}

                            <div className="grid grid-cols-3 gap-1 p-1 rounded-full lg-well border">
                              {(
                                [
                                  { id: 'interest', label: 'Interest' },
                                  { id: 'principal', label: 'Principal' },
                                  { id: 'combined', label: 'Combined' },
                                ] as const
                              ).map((m) => (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => setInterestPayMode(m.id)}
                                  className={`py-1.5 rounded-full text-[12px] font-medium transition ${
                                    interestPayMode === m.id
                                      ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                                      : 'text-[#6E6E73] dark:text-[#98989D]'
                                  }`}
                                >
                                  {m.label}
                                </button>
                              ))}
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                              {(interestPayMode === 'principal' || interestPayMode === 'combined') && (
                                <div>
                                  <label className="apple-label">Principal ({cur})</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={principalInput}
                                    onChange={(e) => setPrincipalInput(e.target.value)}
                                    placeholder="0.00"
                                    className={`${inputClass} tabular-nums font-semibold`}
                                  />
                                </div>
                              )}
                              {(interestPayMode === 'interest' || interestPayMode === 'combined') && (
                                <div>
                                  <label className="apple-label">Interest ({cur})</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={interestInput}
                                    onChange={(e) => setInterestInput(e.target.value)}
                                    placeholder="0.00"
                                    className={`${inputClass} tabular-nums font-semibold`}
                                  />
                                </div>
                              )}
                              <div>
                                <label className="apple-label">Payment Date</label>
                                <input
                                  type="date"
                                  max={todayISO}
                                  value={payDate}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    setPayDate(next && next > todayISO ? todayISO : next);
                                  }}
                                  className={inputClass}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="apple-label">Method</label>
                                <select
                                  value={payMethod}
                                  onChange={(e) => setPayMethod(e.target.value)}
                                  className={inputClass}
                                >
                                  <option value="">Unspecified</option>
                                  {dataset.lists.paymentMethods.map((m, i) => (
                                    <option key={`${m}-${i}`} value={m}>
                                      {m}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="apple-label">Reference # (Optional)</label>
                                <input
                                  type="text"
                                  value={payRef}
                                  onChange={(e) => setPayRef(e.target.value)}
                                  placeholder="UTR / Ref"
                                  className={inputClass}
                                />
                              </div>
                            </div>

                            <input
                              type="text"
                              value={payNote}
                              onChange={(e) => setPayNote(e.target.value)}
                              placeholder="Notes (optional)"
                              className={inputClass}
                            />

                            <button
                              type="submit"
                              disabled={saving}
                              className="w-full apple-btn-primary"
                            >
                              <Check className="w-4 h-4" />
                              <span>{saving ? 'Saving...' : 'Save Payment'}</span>
                            </button>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* PAYMENT HISTORY TAB */}
              {tab === 'history' && (
                <>
                  {state.repayments.length === 0 ? (
                    <div className="py-10 flex flex-col items-center justify-center text-center space-y-2.5">
                      <div className="h-12 w-12 rounded-full lg-well border flex items-center justify-center text-[#86868B] dark:text-[#8E8E93]">
                        <FileText className="w-5 h-5" />
                      </div>
                      <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                        No payments recorded yet
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
                      {state.repayments.map((rep) => {
                        const isEditingRow = payOpen && editingRepayment?.id === rep.id;
                        return (
                          <div key={rep.id}>
                            <div className="px-4 py-3.5 flex items-start justify-between gap-3">
                              <div className="min-w-0 space-y-0.5">
                                <p className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                                  {formatCurrency(rep.totalAmount, cur, numFmt)}
                                  {rep.revisionHistory && rep.revisionHistory.length > 0 && (
                                    <span className="ml-2 text-[11px] font-normal text-[#86868B]">
                                      (Edited)
                                    </span>
                                  )}
                                </p>
                                {rep.interestComponent > 0 && (
                                  <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                                    Interest: {formatCurrency(rep.interestComponent, cur, numFmt)}
                                  </p>
                                )}
                                <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93] truncate">
                                  {rep.paymentDate
                                    ? formatDateDisplay(rep.paymentDate, dataset.settings.dateFormat)
                                    : 'Opening'}
                                  {rep.paymentMethod ? ` · ${rep.paymentMethod}` : ''}
                                  {rep.referenceNumber ? ` · Ref: ${rep.referenceNumber}` : ''}
                                  {rep.notes ? ` · ${rep.notes}` : ''}
                                </p>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => (isEditingRow ? closePayForm() : openEditPayment(rep))}
                                  className="apple-btn-icon h-8 w-8 hover:text-[#007AFF] dark:hover:text-[#0A84FF]"
                                  aria-label="Edit payment"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                {confirmDeletePayId === rep.id ? (
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => handleDeleteRepayment(rep.id)}
                                    className="px-2.5 py-1 rounded-full bg-[#FF3B30] dark:bg-[#FF453A] text-white text-[11px] font-medium"
                                  >
                                    Remove
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeletePayId(rep.id)}
                                    className="apple-btn-icon h-8 w-8 hover:text-[#FF3B30] dark:hover:text-[#FF453A]"
                                    aria-label="Remove payment"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {isEditingRow && (
                              <form
                                ref={payFormRef}
                                onSubmit={handleSavePayment}
                                className="px-4 py-3.5 border-t border-[#E5E5EA]/70 dark:border-white/[0.08] bg-black/[0.025] dark:bg-white/[0.03] space-y-3"
                              >
                                <div className="flex items-center justify-between">
                                  <p className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                                    Edit Repayment
                                  </p>
                                  <button
                                    type="button"
                                    onClick={closePayForm}
                                    className="text-[12px] font-medium text-[#6E6E73] dark:text-[#98989D]"
                                  >
                                    Cancel
                                  </button>
                                </div>

                                {formError && (
                                  <p className="text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A]">
                                    {formError}
                                  </p>
                                )}

                                <div className="grid grid-cols-2 gap-2.5">
                                  <div>
                                    <label className="apple-label">
                                      {agreement.repaymentType === 'Interest' ? `Principal (${cur})` : `Amount (${cur})`}
                                    </label>
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      value={principalInput}
                                      onChange={(e) => setPrincipalInput(e.target.value)}
                                      placeholder="0.00"
                                      className={`${inputClass} tabular-nums font-semibold`}
                                    />
                                  </div>
                                  {agreement.repaymentType === 'Interest' && (
                                    <div>
                                      <label className="apple-label">Interest ({cur})</label>
                                      <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={interestInput}
                                        onChange={(e) => setInterestInput(e.target.value)}
                                        placeholder="0.00"
                                        className={`${inputClass} tabular-nums font-semibold`}
                                      />
                                    </div>
                                  )}
                                  <div>
                                    <label className="apple-label">Payment Date</label>
                                    <input
                                      type="date"
                                      max={todayISO}
                                      value={payDate}
                                      onChange={(e) => {
                                        const next = e.target.value;
                                        setPayDate(next && next > todayISO ? todayISO : next);
                                      }}
                                      className={inputClass}
                                    />
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2.5">
                                  <div>
                                    <label className="apple-label">Method</label>
                                    <select
                                      value={payMethod}
                                      onChange={(e) => setPayMethod(e.target.value)}
                                      className={inputClass}
                                    >
                                      <option value="">Unspecified</option>
                                      {dataset.lists.paymentMethods.map((m, i) => (
                                        <option key={`${m}-${i}`} value={m}>
                                          {m}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <div>
                                    <label className="apple-label">Reference # (Optional)</label>
                                    <input
                                      type="text"
                                      value={payRef}
                                      onChange={(e) => setPayRef(e.target.value)}
                                      placeholder="UTR / Ref"
                                      className={inputClass}
                                    />
                                  </div>
                                </div>

                                <input
                                  type="text"
                                  value={payNote}
                                  onChange={(e) => setPayNote(e.target.value)}
                                  placeholder="Notes (optional)"
                                  className={inputClass}
                                />

                                <button
                                  type="submit"
                                  disabled={saving}
                                  className="w-full apple-btn-primary"
                                >
                                  <Check className="w-4 h-4" />
                                  <span>{saving ? 'Saving...' : 'Update Payment'}</span>
                                </button>
                              </form>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {agreement.notes && (
                <div className="rounded-[14px] lg-well border px-4 py-3 text-[13px]">
                  <p className="font-medium text-[#6E6E73] dark:text-[#98989D] mb-0.5">Notes</p>
                  <p className="text-[#1D1D1F] dark:text-[#F5F5F7]">{agreement.notes}</p>
                </div>
              )}
            </div>

            {/* Bottom CTA */}
            {agreement.status !== 'Archived' &&
              state.outstandingPrincipal > 0.01 &&
              !payOpen && (
                <div className="px-5 py-4 border-t lg-well pb-safe shrink-0">
                  <button
                    type="button"
                    onClick={() => openPayForm()}
                    className="w-full h-12 rounded-full bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F] text-[15px] font-medium inline-flex items-center justify-center gap-2 hover:opacity-92 active:scale-[0.99] transition"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Record Repayment</span>
                  </button>
                </div>
              )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
