import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  Edit3,
  Pause,
  Play,
  Receipt,
  XCircle,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { EMIInstallment, EMIPlan, Transaction } from '../../types/finance';
import {
  computeInstallmentStatus,
  formatCurrency,
  formatDateDisplay,
  getEMIPlanDisplayName,
  getTodayISO,
  roundCurrency,
} from '../../utils/calculations';
import { BottomSheet } from '../common/BottomSheet';

interface EMIDetailViewProps {
  plan: EMIPlan;
  onBack: () => void;
  onPayInstallment: (inst: EMIInstallment) => void;
}

export const EMIDetailView: React.FC<EMIDetailViewProps> = ({
  plan,
  onBack,
  onPayInstallment,
}) => {
  const { dataset, performSyncAction } = useFinance();
  const todayISO = getTodayISO();
  const numFmt = dataset.settings.numberFormat;
  const dateFmt = dataset.settings.dateFormat;

  const [editingInstId, setEditingInstId] = useState<string | null>(null);
  const [editDueDate, setEditDueDate] = useState('');
  const [editScheduledAmt, setEditScheduledAmt] = useState('');

  const [editingPayment, setEditingPayment] = useState<{
    transactionId?: string;
    installmentId: string;
    installmentNumber: number;
    amount: number;
    currency: string;
  } | null>(null);
  const [payDate, setPayDate] = useState('');
  const [payMethod, setPayMethod] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const schedule = useMemo(
    () =>
      dataset.emiSchedule
        .filter((i) => i.emiPlanId === plan.id)
        .map((i) => ({ ...i, status: computeInstallmentStatus(i, todayISO) }))
        .sort((a, b) => a.installmentNumber - b.installmentNumber),
    [dataset.emiSchedule, plan.id, todayISO]
  );

  const paymentHistory = useMemo(
    () =>
      dataset.transactions
        .filter(
          (t) =>
            t.status === 'Active' &&
            t.emiPlanId === plan.id &&
            Boolean(t.emiInstallmentId)
        )
        .sort((a, b) => (b.date || b.createdAt || '').localeCompare(a.date || a.createdAt || '')),
    [dataset.transactions, plan.id]
  );

  const sourceTx: Transaction | undefined = useMemo(
    () =>
      dataset.transactions.find(
        (t) =>
          t.id === plan.sourceTransactionId ||
          (t.emiPlanId === plan.id && !t.emiInstallmentId && t.status !== 'Archived')
      ),
    [dataset.transactions, plan.id, plan.sourceTransactionId]
  );

  const stats = useMemo(() => {
    const totalPaid = roundCurrency(schedule.reduce((acc, i) => acc + i.paidAmount, 0));
    const remaining = roundCurrency(
      schedule.reduce((acc, i) => acc + Math.max(0, i.scheduledAmount - i.paidAmount), 0)
    );
    const totalScheduled = roundCurrency(
      schedule.reduce((acc, i) => acc + i.scheduledAmount, 0)
    ) || plan.totalPrincipal;
    const progressPct = totalScheduled > 0 ? Math.min(100, roundCurrency((totalPaid / totalScheduled) * 100)) : 0;
    const nextUnpaid = schedule.find((i) => i.remainingAmount > 0.01 && i.status !== 'Skipped');
    const paidCount = schedule.filter((i) => i.status === 'Paid').length;
    return { totalPaid, remaining, progressPct, nextUnpaid, paidCount };
  }, [schedule, plan.totalPrincipal]);

  const planTitle = getEMIPlanDisplayName(plan, dataset.transactions, dataset.emiSchedule);

  const handlePlanAction = async (action: 'pauseEMIPlan' | 'resumeEMIPlan' | 'cancelEMIPlan') => {
    setSaving(true);
    await performSyncAction(action, { id: plan.id }, `${action.replace('EMIPlan', '')} ${planTitle}`);
    setSaving(false);
  };

  const startEditSchedule = (inst: EMIInstallment) => {
    setEditingInstId(inst.id);
    setEditDueDate(inst.dueDate);
    setEditScheduledAmt(String(inst.scheduledAmount));
  };

  const saveEditSchedule = async (inst: EMIInstallment) => {
    setSaving(true);
    const ok = await performSyncAction(
      'updateInstallment',
      {
        id: inst.id,
        dueDate: editDueDate,
        scheduledAmount: Number(editScheduledAmt) || inst.scheduledAmount,
        paidAmount: inst.paidAmount,
        status: inst.status,
      },
      `Updated installment #${inst.installmentNumber}`
    );
    setSaving(false);
    if (ok) setEditingInstId(null);
  };

  const openEditPaymentModal = (
    inst: EMIInstallment | undefined,
    tx: Transaction | undefined
  ) => {
    if (!inst && !tx) return;
    setEditingPayment({
      transactionId: tx?.id,
      installmentId: inst?.id || tx?.emiInstallmentId || '',
      installmentNumber: inst?.installmentNumber || 1,
      amount: tx?.amount ?? inst?.paidAmount ?? 0,
      currency: tx?.currency || inst?.currency || plan.currency,
    });
    setPayDate((tx?.date || inst?.paidDate || todayISO).slice(0, 10));
    setPayMethod(tx?.paymentMethod || inst?.paymentMethod || dataset.lists.paymentMethods[0] || 'UPI');
    setPayRef(tx?.referenceNumber || inst?.referenceNumber || '');
    setPayNotes(tx?.notes || inst?.notes || '');
  };

  const savePaymentDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPayment || saving) return;
    setSaving(true);
    const ok = await performSyncAction(
      'updateEMIPaymentDetails',
      {
        transactionId: editingPayment.transactionId || '',
        installmentId: editingPayment.installmentId,
        paymentDate: payDate,
        paymentMethod: payMethod,
        referenceNumber: payRef.trim(),
        notes: payNotes.trim(),
      },
      `Updated payment details for installment #${editingPayment.installmentNumber}`
    );
    setSaving(false);
    if (ok) setEditingPayment(null);
  };

  const statusBadgeClass: Record<string, string> = {
    Paid: 'bg-[#16A34A]/10 text-[#16A34A]',
    Partial: 'bg-[#F59E0B]/12 text-[#F59E0B]',
    'Partially Paid': 'bg-[#F59E0B]/12 text-[#F59E0B]',
    Pending: 'bg-[#1677FF]/10 text-[#1677FF]',
    Upcoming: 'bg-[#747B8A]/10 text-[#747B8A] dark:text-[#9CA3AF]',
    Overdue: 'bg-[#DC2626]/10 text-[#DC2626]',
    Skipped: 'bg-[#747B8A]/10 text-[#747B8A]',
    Rescheduled: 'bg-[#747B8A]/10 text-[#747B8A]',
  };

  const inputClass =
    'w-full min-w-0 max-w-full rounded-full border border-[#E7EAF0] dark:border-[#30343D] bg-[#F7F8FA] dark:bg-[#101216] px-4 py-2 text-base sm:text-sm text-[#171A22] dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#1677FF]/40';

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] px-3.5 py-2 text-xs font-semibold text-[#171A22] dark:text-[#F8FAFC] hover:bg-[#F7F8FA] dark:hover:bg-[#232732] transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>All Custom EMIs</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {plan.status === 'Active' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => handlePlanAction('pauseEMIPlan')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] px-3 py-1.5 text-xs font-medium text-[#171A22] dark:text-[#F8FAFC]"
            >
              <Pause className="w-3.5 h-3.5 text-[#F59E0B]" />
              Pause
            </button>
          )}
          {plan.status === 'Paused' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => handlePlanAction('resumeEMIPlan')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] px-3 py-1.5 text-xs font-medium text-[#16A34A]"
            >
              <Play className="w-3.5 h-3.5" />
              Resume
            </button>
          )}
          {plan.status !== 'Cancelled' && plan.status !== 'Completed' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => handlePlanAction('cancelEMIPlan')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#1A1D24] border border-[#DC2626]/30 px-3 py-1.5 text-xs font-medium text-[#DC2626]"
            >
              <XCircle className="w-3.5 h-3.5" />
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* Plan Hero Card */}
      <div className="rounded-[20px] bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-semibold text-[#171A22] dark:text-[#F8FAFC] truncate">
                {planTitle}
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                  plan.status === 'Active'
                    ? 'bg-[#1677FF]/10 text-[#1677FF]'
                    : plan.status === 'Completed'
                    ? 'bg-[#16A34A]/10 text-[#16A34A]'
                    : 'bg-[#747B8A]/10 text-[#747B8A]'
                }`}
              >
                {plan.status}
              </span>
            </div>
            <p className="text-xs text-[#747B8A] dark:text-[#9CA3AF]">
              {plan.personName || 'Personal Expense'} ·{' '}
              {plan.calculationMethod === 'fixed_monthly'
                ? 'Fixed Monthly Amount'
                : 'Fixed Installment Count'}{' '}
              · Due Day {plan.dueDay} · 0% Interest
            </p>
            {plan.notes && (
              <p className="text-xs text-[#747B8A] dark:text-[#9CA3AF] pt-1">
                Notes: {plan.notes}
              </p>
            )}
          </div>

          {stats.nextUnpaid && plan.status === 'Active' && (
            <button
              type="button"
              onClick={() => onPayInstallment(stats.nextUnpaid!)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-gradient px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:opacity-95 shrink-0"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                Pay Next ({formatCurrency(stats.nextUnpaid.remainingAmount, plan.currency, numFmt)})
              </span>
            </button>
          )}
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#747B8A] font-medium">
              Progress ({stats.paidCount}/{schedule.length} installments paid)
            </span>
            <span className="font-semibold text-[#1677FF] tabular-nums">{stats.progressPct}%</span>
          </div>
          <div className="h-2.5 rounded-full bg-[#F7F8FA] dark:bg-[#101216] overflow-hidden">
            <div
              className="h-full rounded-full bg-brand-gradient transition-all duration-300"
              style={{ width: `${stats.progressPct}%` }}
            />
          </div>
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#E7EAF0] dark:border-[#30343D] text-xs">
          <div>
            <p className="text-[#747B8A]">Purchase Amount</p>
            <p className="mt-0.5 text-base font-semibold text-[#171A22] dark:text-[#F8FAFC] tabular-nums">
              {formatCurrency(plan.totalPrincipal, plan.currency, numFmt)}
            </p>
          </div>
          <div>
            <p className="text-[#747B8A]">Total Paid</p>
            <p className="mt-0.5 text-base font-semibold text-[#16A34A] tabular-nums">
              {formatCurrency(stats.totalPaid, plan.currency, numFmt)}
            </p>
          </div>
          <div>
            <p className="text-[#747B8A]">Remaining Balance</p>
            <p className="mt-0.5 text-base font-semibold text-[#1677FF] tabular-nums">
              {formatCurrency(stats.remaining, plan.currency, numFmt)}
            </p>
          </div>
          <div>
            <p className="text-[#747B8A]">Next Due Date</p>
            <p className="mt-0.5 text-base font-semibold text-[#171A22] dark:text-[#F8FAFC] tabular-nums">
              {stats.nextUnpaid
                ? formatDateDisplay(stats.nextUnpaid.dueDate, dateFmt)
                : 'Completed'}
            </p>
          </div>
        </div>

        {sourceTx && (
          <div className="rounded-xl bg-[#F7F8FA] dark:bg-[#101216] border border-[#E7EAF0] dark:border-[#30343D] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[#747B8A] dark:text-[#9CA3AF]">
              <Receipt className="w-4 h-4 text-[#1677FF] shrink-0" />
              <span>
                Linked Original Purchase: <strong className="text-[#171A22] dark:text-[#F8FAFC]">{sourceTx.id}</strong> ·{' '}
                {formatDateDisplay(sourceTx.date, dateFmt)} ·{' '}
                {formatCurrency(sourceTx.amount, sourceTx.currency, numFmt)}
              </span>
            </div>
            <span className="text-[11px] text-[#747B8A]">
              Counted via installments (no duplicate expense)
            </span>
          </div>
        )}
      </div>

      {/* Full Installment Schedule */}
      <div className="rounded-[20px] bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-5 sm:p-6 shadow-xs space-y-4">
        <div>
          <h3 className="text-base font-semibold text-[#171A22] dark:text-[#F8FAFC]">
            Installment Schedule
          </h3>
          <p className="text-xs text-[#747B8A]">
            {schedule.length} monthly installments · Statuses update automatically
          </p>
        </div>

        <div className="divide-y divide-[#E7EAF0]/80 dark:divide-[#30343D]/80">
          {schedule.map((inst) => {
            const isPaid = inst.status === 'Paid';
            const isEditing = editingInstId === inst.id;
            const linkedTxs = paymentHistory.filter((t) => t.emiInstallmentId === inst.id);
            const latestTx = linkedTxs[0];

            return (
              <div key={inst.id} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[#171A22] dark:text-[#F8FAFC]">
                        Installment #{inst.installmentNumber}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          statusBadgeClass[inst.status] || 'bg-[#747B8A]/10 text-[#747B8A]'
                        }`}
                      >
                        {inst.status === 'Partially Paid' ? 'Partial' : inst.status}
                      </span>
                    </div>
                    <p className="text-xs text-[#747B8A] dark:text-[#9CA3AF]">
                      Due {formatDateDisplay(inst.dueDate, dateFmt)}
                      {inst.paidDate
                        ? ` · Paid on ${formatDateDisplay(inst.paidDate, dateFmt)}`
                        : ''}
                    </p>
                    <p className="text-[11px] text-[#747B8A] tabular-nums">
                      Expected: {formatCurrency(inst.scheduledAmount, inst.currency, numFmt)} · Paid:{' '}
                      {formatCurrency(inst.paidAmount, inst.currency, numFmt)} · Remaining:{' '}
                      <span className="font-semibold text-[#171A22] dark:text-[#F8FAFC]">
                        {formatCurrency(inst.remainingAmount, inst.currency, numFmt)}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!isPaid && plan.status === 'Active' && (
                      <button
                        type="button"
                        onClick={() => onPayInstallment(inst)}
                        className="px-3.5 py-1.5 rounded-xl bg-brand-gradient text-xs font-semibold text-white hover:opacity-95"
                      >
                        Pay
                      </button>
                    )}
                    {inst.paidAmount > 0 && (
                      <button
                        type="button"
                        onClick={() => openEditPaymentModal(inst, latestTx)}
                        className="p-2 rounded-xl border border-[#E7EAF0] dark:border-[#30343D] text-[#747B8A] hover:text-[#171A22] dark:hover:text-white"
                        title="Update payment date, method, reference or notes"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {!isPaid && (
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingInstId(null) : startEditSchedule(inst))}
                        className="p-2 rounded-xl border border-[#E7EAF0] dark:border-[#30343D] text-[#747B8A] hover:text-[#171A22] dark:hover:text-white"
                        title="Edit installment due date or amount"
                      >
                        <CalendarClock className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <input
                      type="date"
                      value={editDueDate}
                      onChange={(e) => setEditDueDate(e.target.value)}
                      className={inputClass}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min={inst.paidAmount}
                      value={editScheduledAmt}
                      onChange={(e) => setEditScheduledAmt(e.target.value)}
                      className={`${inputClass} tabular-nums`}
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => saveEditSchedule(inst)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#1677FF] text-white text-xs font-semibold px-3 py-2"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Save Schedule
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Payment History */}
      <div className="rounded-[20px] bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-5 sm:p-6 shadow-xs space-y-4">
        <div>
          <h3 className="text-base font-semibold text-[#171A22] dark:text-[#F8FAFC]">
            Payment History
          </h3>
          <p className="text-xs text-[#747B8A]">
            {paymentHistory.length} recorded installment payment{paymentHistory.length === 1 ? '' : 's'}
          </p>
        </div>

        {paymentHistory.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#747B8A]">
            No payments recorded yet for this Custom EMI plan.
          </p>
        ) : (
          <div className="divide-y divide-[#E7EAF0]/80 dark:divide-[#30343D]/80">
            {paymentHistory.map((tx) => {
              const linkedInst = schedule.find((i) => i.id === tx.emiInstallmentId);
              return (
                <div
                  key={tx.id}
                  className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-[#171A22] dark:text-[#F8FAFC] truncate">
                      {tx.description}
                    </p>
                    <p className="text-xs text-[#747B8A] dark:text-[#9CA3AF]">
                      Paid {formatDateDisplay(tx.date, dateFmt)}
                      {tx.paymentMethod ? ` · ${tx.paymentMethod}` : ''}
                      {tx.referenceNumber ? ` · Ref: ${tx.referenceNumber}` : ''}
                    </p>
                    {tx.notes && (
                      <p className="text-[11px] text-[#747B8A] truncate">{tx.notes}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-sm font-semibold text-[#16A34A] tabular-nums">
                      {formatCurrency(tx.amount, tx.currency, numFmt)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditPaymentModal(linkedInst, tx)}
                      className="p-2 rounded-xl border border-[#E7EAF0] dark:border-[#30343D] text-[#747B8A] hover:text-[#171A22] dark:hover:text-white"
                      title="Edit payment details"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit Payment Details Modal */}
      <BottomSheet
        open={Boolean(editingPayment)}
        onClose={() => setEditingPayment(null)}
        title={`Edit Payment · Installment #${editingPayment?.installmentNumber || ''}`}
        subtitle="Update payment date, method, reference number, or notes"
        footer={
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setEditingPayment(null)}
              className="px-4 py-2.5 rounded-xl border border-[#E7EAF0] dark:border-[#30343D] text-sm font-medium text-[#747B8A]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-emi-payment-form"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-brand-gradient text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        }
      >
        <form id="edit-emi-payment-form" onSubmit={savePaymentDetails} className="space-y-4 min-w-0">
          <div className="min-w-0">
            <label className="block text-xs font-medium text-[#747B8A] mb-1">Payment Date *</label>
            <input
              type="date"
              required
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="min-w-0">
            <label className="block text-xs font-medium text-[#747B8A] mb-1">Payment Method</label>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              className={inputClass}
            >
              <option value="">Unspecified</option>
              {dataset.lists.paymentMethods.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0">
            <label className="block text-xs font-medium text-[#747B8A] mb-1">Reference Number</label>
            <input
              type="text"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder="UTR / Receipt / Ref #"
              className={inputClass}
            />
          </div>
          <div className="min-w-0">
            <label className="block text-xs font-medium text-[#747B8A] mb-1">Notes</label>
            <input
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder="Optional payment note"
              className={inputClass}
            />
          </div>
        </form>
      </BottomSheet>
    </div>
  );
};
