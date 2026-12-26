import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  Edit3,
  FileText,
  Plus,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useFinance } from '../../context/FinanceContext';
import { CurrencyCode, Transaction } from '../../types/finance';
import {
  convertCurrency,
  DEFAULT_EXCHANGE_RATES_TO_INR,
  formatCurrency,
  getTodayISO,
  getTransactionDisplayTitle,
  roundCurrency,
} from '../../utils/calculations';

interface TransactionDetailsModalProps {
  open: boolean;
  onClose: () => void;
  transaction: Transaction | null;
  onEditTransaction: (tx: Transaction) => void;
}

interface PaymentEntry {
  id: string;
  txId: string;
  date: string;
  amount: number;
  currency: CurrencyCode;
  isLumpSum: boolean;
  label: string;
  paymentMethod?: string;
  note?: string;
}

function formatCompactDate(isoDate?: string): string {
  if (!isoDate) return 'Opening Balance';
  const clean = isoDate.slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  const [y, m, d] = parts;
  const dt = new Date(y, (m || 1) - 1, d || 1);
  if (Number.isNaN(dt.getTime())) return isoDate;
  const mon = dt.toLocaleDateString('en-US', { month: 'short' });
  const yy = String(y).slice(-2);
  return `${mon} ${d}, ${yy}`;
}

function formatTwoDecimals(
  amount: number,
  currency: CurrencyCode,
  numberFormat: 'en-IN' | 'en-US' = 'en-IN'
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const locale = currency === 'INR' && numberFormat === 'en-IN' ? 'en-IN' : 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency || 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return formatCurrency(safe, currency, numberFormat, 2);
  }
}

export const TransactionDetailsModal: React.FC<TransactionDetailsModalProps> = ({
  open,
  onClose,
  transaction,
  onEditTransaction,
}) => {
  const { dataset, performSyncAction } = useFinance();

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmDeletePaymentId, setConfirmDeletePaymentId] = useState<string | null>(null);
  const [logRepaymentOpen, setLogRepaymentOpen] = useState(false);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);

  const [repayAmount, setRepayAmount] = useState('');
  const [repayDate, setRepayDate] = useState(getTodayISO());
  const [repayIsLumpSum, setRepayIsLumpSum] = useState(false);
  const [repayMethod, setRepayMethod] = useState(dataset.lists.paymentMethods[0] || 'UPI');
  const [repayNote, setRepayNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setConfirmDeleteOpen(false);
    setConfirmDeletePaymentId(null);
    setLogRepaymentOpen(false);
    setEditingPaymentId(null);
    setFormError(null);
  }, [open, transaction?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const todayISO = getTodayISO();
  const numFmt = dataset.settings.numberFormat;
  const rates = dataset.settings.exchangeRatesToINR || DEFAULT_EXCHANGE_RATES_TO_INR;

  const detailsModel = useMemo(() => {
    if (!transaction) return null;

    const isLoanPrincipal =
      transaction.transactionType === 'Lending' || transaction.transactionType === 'Borrowing';
    const isBorrowing = transaction.transactionType === 'Borrowing';
    const txCurrency = transaction.currency || 'INR';

    if (isLoanPrincipal) {
      const totalAmount = roundCurrency(Number(transaction.amount) || 0);
      const childRepayments = dataset.transactions
        .filter(
          (t) =>
            t.status === 'Active' &&
            t.id !== transaction.id &&
            t.customFields?.parentTransactionId === transaction.id
        )
        .sort((a, b) => (b.date || b.createdAt || '').localeCompare(a.date || a.createdAt || ''));

      let regularPaid = 0;
      let lumpSumPaid = 0;

      const payments: PaymentEntry[] = childRepayments.map((t) => {
        const amtInParentCurrency = roundCurrency(
          convertCurrency(Number(t.amount) || 0, t.currency || txCurrency, txCurrency, rates)
        );
        const isLump = Boolean(t.customFields?.isLumpSum);
        if (isLump) {
          lumpSumPaid = roundCurrency(lumpSumPaid + amtInParentCurrency);
        } else {
          regularPaid = roundCurrency(regularPaid + amtInParentCurrency);
        }

        return {
          id: t.id,
          txId: t.id,
          date: t.date,
          amount: Number(t.amount) || 0,
          currency: t.currency || txCurrency,
          isLumpSum: isLump,
          label: isLump ? 'Lump Sum' : isBorrowing ? 'Payment' : 'Repayment',
          paymentMethod: t.paymentMethod,
          note: t.notes || t.description,
        };
      });

      const totalSettled = roundCurrency(regularPaid + lumpSumPaid);
      const outstandingBalance =
        transaction.status === 'Reversed'
          ? 0
          : Math.max(0, roundCurrency(totalAmount - totalSettled));
      const settledPct =
        totalAmount > 0
          ? Math.min(100, Math.max(0, Math.round((totalSettled / totalAmount) * 100)))
          : 0;

      return {
        isLoanPrincipal: true,
        isBorrowing,
        totalAmount,
        outstandingBalance,
        regularPaid,
        lumpSumPaid,
        settledPct,
        currency: txCurrency,
        payments,
      };
    }

    return {
      isLoanPrincipal: false,
      isBorrowing: false,
      totalAmount: roundCurrency(Number(transaction.amount) || 0),
      outstandingBalance: 0,
      regularPaid: 0,
      lumpSumPaid: 0,
      settledPct: 100,
      currency: txCurrency,
      payments: [] as PaymentEntry[],
    };
  }, [transaction, dataset.transactions, rates]);

  if (!transaction || !detailsModel) {
    return (
      <AnimatePresence>
        {open && null}
      </AnimatePresence>
    );
  }

  const title = getTransactionDisplayTitle(
    transaction,
    dataset.emiPlans,
    dataset.emiSchedule,
    dataset.transactions
  );
  const dateLabel = formatCompactDate(transaction.date);

  const isOutgoing =
    transaction.transactionType === 'Lending' || transaction.transactionType === 'Expense';
  const isIncomingPositive =
    transaction.transactionType === 'Repayment' ||
    transaction.transactionType === 'Income' ||
    transaction.transactionType === 'Interest Earned';

  const parentLinkedTx =
    typeof transaction.customFields?.parentTransactionId === 'string' &&
    transaction.customFields.parentTransactionId
      ? dataset.transactions.find((t) => t.id === transaction.customFields.parentTransactionId)
      : undefined;

  const openLogRepayment = () => {
    setFormError(null);
    setEditingPaymentId(null);
    setRepayAmount(detailsModel.outstandingBalance > 0 ? String(detailsModel.outstandingBalance) : '');
    setRepayDate(getTodayISO());
    setRepayIsLumpSum(false);
    setRepayMethod(dataset.lists.paymentMethods[0] || 'UPI');
    setRepayNote('');
    setLogRepaymentOpen(true);
  };

  const openEditChildPayment = (pay: PaymentEntry) => {
    const raw = dataset.transactions.find((t) => t.id === pay.txId);
    setFormError(null);
    setEditingPaymentId(pay.txId);
    setRepayAmount(String(pay.amount));
    setRepayDate(pay.date || getTodayISO());
    setRepayIsLumpSum(pay.isLumpSum);
    setRepayMethod(pay.paymentMethod || dataset.lists.paymentMethods[0] || 'UPI');
    setRepayNote(raw?.notes || '');
    setLogRepaymentOpen(true);
  };

  const handleDeleteTransaction = async () => {
    if (saving) return;
    setSaving(true);
    const ok = await performSyncAction(
      'archiveTransaction',
      { id: transaction.id },
      `Deleted transaction "${title}"`
    );
    setSaving(false);
    if (ok) {
      setConfirmDeleteOpen(false);
      onClose();
    }
  };

  const handleDeleteChildPayment = async (txId: string) => {
    if (saving) return;
    setSaving(true);
    const ok = await performSyncAction(
      'archiveTransaction',
      { id: txId },
      'Removed logged repayment'
    );
    setSaving(false);
    if (ok) {
      setConfirmDeletePaymentId(null);
    }
  };

  const handleSubmitRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const amt = roundCurrency(Number(repayAmount) || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFormError('Enter a valid amount greater than zero.');
      return;
    }

    setSaving(true);
    setFormError(null);

    const isBorrowing = transaction.transactionType === 'Borrowing';
    const childType = isBorrowing ? 'Expense' : 'Repayment';
    const customFields: Record<string, string | number | boolean> = {
      parentTransactionId: transaction.id,
      isLumpSum: repayIsLumpSum,
    };
    if (isBorrowing) {
      customFields.emiLoanRole = 'Borrowing';
      customFields.isBorrowingRepayment = true;
    }

    const ok = editingPaymentId
      ? await performSyncAction(
          'updateTransaction',
          {
            id: editingPaymentId,
            date: repayDate || todayISO,
            amount: amt,
            currency: transaction.currency || 'INR',
            description: repayIsLumpSum
              ? `${title} · Lump Sum`
              : `${title} · ${isBorrowing ? 'Payment' : 'Repayment'}`,
            paymentMethod: repayMethod,
            notes: repayNote.trim(),
            customFields,
          },
          `Updated repayment (${formatTwoDecimals(amt, detailsModel.currency, numFmt)})`
        )
      : await performSyncAction(
          'addTransaction',
          {
            personId: transaction.personId,
            personName: transaction.personName,
            transactionType: childType,
            transactionMode: 'One-time',
            date: repayDate || todayISO,
            amount: amt,
            currency: transaction.currency || 'INR',
            description: repayIsLumpSum
              ? `${title} · Lump Sum`
              : `${title} · ${isBorrowing ? 'Payment' : 'Repayment'}`,
            category: transaction.category || '',
            paymentMethod: repayMethod,
            notes: repayNote.trim(),
            customFields,
          },
          `Logged ${repayIsLumpSum ? 'lump-sum ' : ''}repayment (${formatTwoDecimals(
            amt,
            detailsModel.currency,
            numFmt
          )})`
        );

    setSaving(false);
    if (ok) {
      setLogRepaymentOpen(false);
      setEditingPaymentId(null);
    }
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
            className="relative z-10 w-full sm:max-w-lg max-h-[92vh] flex flex-col rounded-t-[28px] sm:rounded-[26px] lg-sheet border-t border-x-0 border-b-0 sm:border overflow-hidden"
          >
            {/* Drag Handle Pill */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <div className="w-9 h-1 rounded-full bg-[#C7C7CC] dark:bg-[#48484A]" />
            </div>

            {/* Top Navigation & Actions Row */}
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

                <div className="h-9 w-9 rounded-full lg-well border flex items-center justify-center shrink-0">
                  {isOutgoing ? (
                    <ArrowUpRight className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" />
                  ) : isIncomingPositive ? (
                    <ArrowDownLeft className="w-4 h-4 text-[#34C759]" />
                  ) : transaction.transactionType === 'Interest Earned' ? (
                    <TrendingUp className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />
                  ) : transaction.transactionType === 'Borrowing' ? (
                    <ArrowDownLeft className="w-4 h-4 text-[#FF9F0A]" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-[#FF9F0A]" />
                  )}
                </div>

                <div className="min-w-0">
                  <h2 className="text-[16px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                    {title}
                  </h2>
                  <p className="text-[11px] font-medium tracking-wide text-[#86868B] dark:text-[#8E8E93] truncate">
                    <span className="uppercase">{transaction.transactionType}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>{dateLabel}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditTransaction(transaction);
                  }}
                  className="apple-btn-icon"
                  aria-label="Edit transaction"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen((v) => !v)}
                  className="apple-btn-icon hover:text-[#FF3B30] dark:hover:text-[#FF453A] hover:bg-[#FF3B30]/10"
                  aria-label="Delete transaction"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Inline Delete Confirmation */}
            {confirmDeleteOpen && (
              <div className="mx-5 mt-3 rounded-[16px] border border-[#FF3B30]/30 bg-[#FF3B30]/8 px-4 py-3 flex items-center justify-between gap-3 shrink-0">
                <p className="text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Delete this transaction?
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setConfirmDeleteOpen(false)}
                    className="apple-btn-secondary-sm h-8 px-3 text-[12px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleDeleteTransaction}
                    className="inline-flex items-center justify-center h-8 px-3.5 rounded-full bg-[#FF3B30] dark:bg-[#FF453A] text-white text-[12px] font-medium hover:opacity-90 disabled:opacity-50"
                  >
                    {saving ? 'Deleting...' : 'Delete'}
                  </button>
                </div>
              </div>
            )}

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6">
              {detailsModel.isLoanPrincipal ? (
                <>
                  {/* Centered Outstanding Balance Hero */}
                  <div className="pt-1 text-center space-y-1.5">
                    <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#86868B] dark:text-[#8E8E93]">
                      Outstanding Balance
                    </p>
                    <p className="text-[36px] leading-tight font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                      {formatTwoDecimals(
                        detailsModel.outstandingBalance,
                        detailsModel.currency,
                        numFmt
                      )}
                    </p>
                  </div>

                  {/* Settlement Progress + Received / Lump Sum Breakdown */}
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-wider text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                        <span>{detailsModel.settledPct}% Settled</span>
                        <span>
                          {formatTwoDecimals(
                            detailsModel.totalAmount,
                            detailsModel.currency,
                            numFmt
                          )}{' '}
                          Total
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#E5E5EA] dark:bg-[#2C2C2E] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            detailsModel.settledPct >= 100
                              ? 'bg-[#34C759]'
                              : 'bg-[#007AFF] dark:bg-[#0A84FF]'
                          }`}
                          style={{ width: `${detailsModel.settledPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4 pt-1 text-center">
                      <div>
                        <p className="text-[17px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                          {formatTwoDecimals(
                            detailsModel.regularPaid,
                            detailsModel.currency,
                            numFmt
                          )}
                        </p>
                        <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-[#86868B] dark:text-[#8E8E93]">
                          {detailsModel.isBorrowing ? 'Paid' : 'Received'}
                        </p>
                      </div>

                      <div>
                        <p className="text-[17px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                          {formatTwoDecimals(
                            detailsModel.lumpSumPaid,
                            detailsModel.currency,
                            numFmt
                          )}
                        </p>
                        <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-[#86868B] dark:text-[#8E8E93]">
                          Lump Sum
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-[#E5E5EA] dark:border-[#38383A]" />

                  {/* Optional Inline Log Repayment Form */}
                  {logRepaymentOpen && (
                    <form
                      onSubmit={handleSubmitRepayment}
                      className="rounded-[18px] lg-well border p-4 space-y-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {editingPaymentId ? 'Edit Repayment' : 'Log Repayment'}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setLogRepaymentOpen(false);
                            setEditingPaymentId(null);
                          }}
                          className="text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]"
                        >
                          Cancel
                        </button>
                      </div>

                      {formError && (
                        <p className="text-[12px] font-medium text-[#FF3B30] dark:text-[#FF453A]">
                          {formError}
                        </p>
                      )}

                      <div className="grid grid-cols-2 gap-1 p-1 rounded-full lg-well border">
                        <button
                          type="button"
                          onClick={() => setRepayIsLumpSum(false)}
                          className={`py-1.5 px-2 rounded-full text-[12px] font-medium transition ${
                            !repayIsLumpSum
                              ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                              : 'text-[#6E6E73] dark:text-[#98989D]'
                          }`}
                        >
                          Repayment
                        </button>
                        <button
                          type="button"
                          onClick={() => setRepayIsLumpSum(true)}
                          className={`py-1.5 px-2 rounded-full text-[12px] font-medium transition ${
                            repayIsLumpSum
                              ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                              : 'text-[#6E6E73] dark:text-[#98989D]'
                          }`}
                        >
                          Lump Sum
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="apple-label">Amount ({detailsModel.currency})</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            value={repayAmount}
                            onChange={(e) => setRepayAmount(e.target.value)}
                            placeholder="0.00"
                            className={`${inputClass} font-semibold tabular-nums`}
                          />
                        </div>
                        <div>
                          <label className="apple-label">Date</label>
                          <input
                            type="date"
                            max={todayISO}
                            value={repayDate}
                            onChange={(e) => {
                              const next = e.target.value;
                              setRepayDate(next && next > todayISO ? todayISO : next);
                            }}
                            className={inputClass}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="apple-label">Method</label>
                          <select
                            value={repayMethod}
                            onChange={(e) => setRepayMethod(e.target.value)}
                            className={inputClass}
                          >
                            {dataset.lists.paymentMethods.map((m, i) => (
                              <option key={`${m}-${i}`} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="apple-label">Note (Optional)</label>
                          <input
                            type="text"
                            value={repayNote}
                            onChange={(e) => setRepayNote(e.target.value)}
                            placeholder="e.g., UPI transfer"
                            className={inputClass}
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={saving}
                        className="w-full apple-btn-primary"
                      >
                        {saving ? 'Saving...' : editingPaymentId ? 'Update Repayment' : 'Save Repayment'}
                      </button>
                    </form>
                  )}

                  {/* Payments History Section */}
                  {detailsModel.payments.length === 0 ? (
                    <div className="py-10 flex flex-col items-center justify-center text-center space-y-3">
                      <div className="h-12 w-12 rounded-full lg-well border flex items-center justify-center text-[#86868B] dark:text-[#8E8E93]">
                        <FileText className="w-5 h-5" />
                      </div>
                      <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                        No payments found
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#86868B] dark:text-[#8E8E93]">
                        Payments ({detailsModel.payments.length})
                      </p>
                      <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
                        {detailsModel.payments.map((pay) => (
                          <div
                            key={pay.id}
                            className="px-4 py-3 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                                {pay.label}
                              </p>
                              <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] truncate">
                                {formatCompactDate(pay.date)}
                                {pay.paymentMethod ? ` · ${pay.paymentMethod}` : ''}
                                {pay.note && pay.note !== pay.label ? ` · ${pay.note}` : ''}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[14px] font-semibold text-[#34C759] tabular-nums">
                                +{formatTwoDecimals(pay.amount, pay.currency, numFmt)}
                              </span>
                              <button
                                type="button"
                                onClick={() => openEditChildPayment(pay)}
                                className="apple-btn-icon h-8 w-8 hover:text-[#007AFF] dark:hover:text-[#0A84FF]"
                                aria-label="Edit payment"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              {confirmDeletePaymentId === pay.txId ? (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => handleDeleteChildPayment(pay.txId)}
                                  className="px-2.5 py-1 rounded-full bg-[#FF3B30] dark:bg-[#FF453A] text-white text-[11px] font-medium"
                                >
                                  Remove
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePaymentId(pay.txId)}
                                  className="apple-btn-icon h-8 w-8 hover:text-[#FF3B30] dark:hover:text-[#FF453A]"
                                  aria-label="Remove payment"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                /* Non-loan transactions (Repayment, Income, Expense, Interest, Adjustment) */
                <div className="space-y-6">
                  <div className="pt-2 text-center space-y-1.5">
                    <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#86868B] dark:text-[#8E8E93]">
                      {transaction.transactionType} Amount
                    </p>
                    <p
                      className={`text-[36px] leading-tight font-semibold tracking-tight tabular-nums ${
                        isOutgoing
                          ? 'text-[#FF3B30] dark:text-[#FF453A]'
                          : isIncomingPositive
                          ? 'text-[#34C759]'
                          : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                      }`}
                    >
                      {formatTwoDecimals(detailsModel.totalAmount, detailsModel.currency, numFmt)}
                    </p>
                  </div>

                  <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden text-[13px]">
                    <div className="px-4 py-3 flex items-center justify-between gap-4">
                      <span className="text-[#6E6E73] dark:text-[#98989D]">Type</span>
                      <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {transaction.transactionType}
                      </span>
                    </div>
                    {transaction.paymentMethod && (
                      <div className="px-4 py-3 flex items-center justify-between gap-4">
                        <span className="text-[#6E6E73] dark:text-[#98989D]">Payment Method</span>
                        <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {transaction.paymentMethod}
                        </span>
                      </div>
                    )}
                    {transaction.referenceNumber && (
                      <div className="px-4 py-3 flex items-center justify-between gap-4">
                        <span className="text-[#6E6E73] dark:text-[#98989D]">Reference #</span>
                        <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {transaction.referenceNumber}
                        </span>
                      </div>
                    )}
                    {parentLinkedTx && (
                      <div className="px-4 py-3 flex items-center justify-between gap-4">
                        <span className="text-[#6E6E73] dark:text-[#98989D]">Linked Loan</span>
                        <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {getTransactionDisplayTitle(
                            parentLinkedTx,
                            dataset.emiPlans,
                            dataset.emiSchedule,
                            dataset.transactions
                          )}
                        </span>
                      </div>
                    )}
                    {transaction.notes && (
                      <div className="px-4 py-3 space-y-1">
                        <span className="block text-[#6E6E73] dark:text-[#98989D]">Notes</span>
                        <span className="block font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {transaction.notes}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Pinned Bottom CTA */}
            {detailsModel.isLoanPrincipal &&
              transaction.status === 'Active' &&
              detailsModel.outstandingBalance > 0.01 &&
              !logRepaymentOpen && (
                <div className="px-5 py-4 border-t lg-well pb-safe shrink-0">
                  <button
                    type="button"
                    onClick={openLogRepayment}
                    className="w-full h-12 rounded-full bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F] text-[15px] font-medium inline-flex items-center justify-center gap-2 hover:opacity-92 active:scale-[0.99] transition"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Log repayment</span>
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
