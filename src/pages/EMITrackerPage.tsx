import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Layers,
  List,
  Plus,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { EMIInstallment, EMIPlan } from '../types/finance';
import {
  computeEMIOverviewMetrics,
  computeInstallmentStatus,
  computeMonthlyEMISummary,
  convertCurrency,
  formatCurrency,
  formatDateDisplay,
  getEMIPlanDisplayName,
  getTodayISO,
  roundCurrency,
} from '../utils/calculations';
import { EMIDetailView } from '../components/emi/EMIDetailView';

interface EMITrackerPageProps {
  onCreatePlan: () => void;
  onPayInstallment: (inst: EMIInstallment) => void;
  selectedPlanId?: string | null;
  onSelectPlan?: (planId: string | null) => void;
}

type TrackerView = 'overview' | 'calendar' | 'list';
type ListFilter = 'all' | 'Upcoming' | 'Pending' | 'Partial' | 'Overdue' | 'Paid';

export const EMITrackerPage: React.FC<EMITrackerPageProps> = ({
  onCreatePlan,
  onPayInstallment,
  selectedPlanId: controlledPlanId,
  onSelectPlan,
}) => {
  const { dataset, displayCurrency } = useFinance();
  const todayISO = getTodayISO();

  const [internalPlanId, setInternalPlanId] = useState<string | null>(null);
  const activePlanId = controlledPlanId !== undefined ? controlledPlanId : internalPlanId;
  const setActivePlanId = (id: string | null) => {
    setInternalPlanId(id);
    onSelectPlan?.(id);
  };

  useEffect(() => {
    if (controlledPlanId !== undefined) {
      setInternalPlanId(controlledPlanId);
    }
  }, [controlledPlanId]);

  const [view, setView] = useState<TrackerView>('overview');
  const [monthCursor, setMonthCursor] = useState(() => todayISO.slice(0, 7)); // YYYY-MM
  const [selectedDate, setSelectedDate] = useState(todayISO);
  const [listFilter, setListFilter] = useState<ListFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const selectedPlan = useMemo(
    () => (activePlanId ? dataset.emiPlans.find((p) => p.id === activePlanId) || null : null),
    [dataset.emiPlans, activePlanId]
  );

  const allInstallments = useMemo(
    () =>
      dataset.emiSchedule
        .map((i) => ({ ...i, status: computeInstallmentStatus(i, todayISO) }))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [dataset.emiSchedule, todayISO]
  );

  const overviewMetrics = useMemo(
    () =>
      computeEMIOverviewMetrics(
        dataset.emiPlans,
        dataset.emiSchedule,
        displayCurrency,
        (amt, from, to) => convertCurrency(amt, from, to, dataset.settings.exchangeRatesToINR),
        todayISO
      ),
    [dataset.emiPlans, dataset.emiSchedule, displayCurrency, dataset.settings.exchangeRatesToINR, todayISO]
  );

  const monthSummary = useMemo(
    () =>
      computeMonthlyEMISummary(
        dataset.emiSchedule,
        monthCursor,
        displayCurrency,
        dataset.settings.exchangeRatesToINR,
        todayISO
      ),
    [dataset.emiSchedule, monthCursor, displayCurrency, dataset.settings.exchangeRatesToINR, todayISO]
  );

  const reminders = useMemo(() => {
    const overdue = allInstallments.filter((i) => i.status === 'Overdue');
    const dueToday = allInstallments.filter(
      (i) => i.dueDate === todayISO && i.remainingAmount > 0.01
    );
    const upcomingSoon = allInstallments.filter((i) => {
      if (i.remainingAmount <= 0.01 || i.dueDate <= todayISO) return false;
      const diff =
        (new Date(`${i.dueDate}T00:00:00`).getTime() -
          new Date(`${todayISO}T00:00:00`).getTime()) /
        (1000 * 3600 * 24);
      return diff <= 7;
    });
    return { overdue, dueToday, upcomingSoon };
  }, [allInstallments, todayISO]);

  // Calendar grid computation
  const [yearNum, monthNum] = monthCursor.split('-').map(Number);
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(yearNum, monthNum - 1, 1);
    const startWeekday = firstOfMonth.getDay();
    const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
    const cells: (string | null)[] = [];
    for (let i = 0; i < startWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push(`${monthCursor}-${String(d).padStart(2, '0')}`);
    }
    return cells;
  }, [yearNum, monthNum, monthCursor]);

  const byDateMap = useMemo(() => {
    const map = new Map<string, EMIInstallment[]>();
    for (const inst of allInstallments) {
      if (!inst.dueDate) continue;
      const list = map.get(inst.dueDate) || [];
      list.push(inst);
      map.set(inst.dueDate, list);
    }
    return map;
  }, [allInstallments]);

  const selectedDateInstallments = byDateMap.get(selectedDate) || [];

  const listFiltered = useMemo(() => {
    return allInstallments.filter((i) => {
      if (dateFrom && i.dueDate < dateFrom) return false;
      if (dateTo && i.dueDate > dateTo) return false;
      if (listFilter === 'all') return true;
      if (listFilter === 'Partial') {
        return i.status === 'Partial' || i.status === 'Partially Paid';
      }
      return i.status === listFilter;
    });
  }, [allInstallments, listFilter, dateFrom, dateTo]);

  const shiftMonth = (delta: number) => {
    const d = new Date(yearNum, monthNum - 1 + delta, 1);
    setMonthCursor(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const monthLabel = new Date(yearNum, monthNum - 1, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const numFmt = dataset.settings.numberFormat;
  const dateFmt = dataset.settings.dateFormat;

  const statusColorDot: Record<string, string> = {
    Paid: 'bg-[#16A34A]',
    Pending: 'bg-[#1677FF]',
    Upcoming: 'bg-[#747B8A]',
    Partial: 'bg-[#F59E0B]',
    'Partially Paid': 'bg-[#F59E0B]',
    Overdue: 'bg-[#DC2626]',
    Skipped: 'bg-[#747B8A]',
    Rescheduled: 'bg-[#747B8A]',
  };

  const statusTextColor: Record<string, string> = {
    Paid: 'text-[#16A34A]',
    Pending: 'text-[#1677FF]',
    Upcoming: 'text-[#747B8A]',
    Partial: 'text-[#F59E0B]',
    'Partially Paid': 'text-[#F59E0B]',
    Overdue: 'text-[#DC2626]',
    Skipped: 'text-[#747B8A]',
    Rescheduled: 'text-[#747B8A]',
  };

  if (selectedPlan) {
    return (
      <EMIDetailView
        plan={selectedPlan}
        onBack={() => setActivePlanId(null)}
        onPayInstallment={onPayInstallment}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold text-[#171A22] dark:text-[#F8FAFC]">
              Custom EMI
            </h2>
            <p className="text-xs text-[#747B8A] dark:text-[#9CA3AF]">
              Zero-interest custom monthly installments · {overviewMetrics.activeEmiCount} active plans
            </p>
          </div>

          <div className="inline-flex self-start sm:self-auto p-1 rounded-full bg-[#EEF1F6]/90 dark:bg-[#161920] border border-[#E7EAF0] dark:border-[#30343D]">
            {(
              [
                { id: 'overview', label: 'Overview', icon: <Layers className="w-3.5 h-3.5" /> },
                { id: 'calendar', label: 'Calendar', icon: <CalendarDays className="w-3.5 h-3.5" /> },
                { id: 'list', label: 'Schedule', icon: <List className="w-3.5 h-3.5" /> },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setView(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs transition ${
                  view === t.id
                    ? 'bg-white dark:bg-[#232732] text-[#171A22] dark:text-[#F8FAFC] font-semibold shadow-xs'
                    : 'text-[#747B8A] dark:text-[#9CA3AF] font-medium hover:text-[#171A22] dark:hover:text-[#F8FAFC]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onCreatePlan}
          className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-brand-gradient px-4 text-sm font-semibold text-white shadow-xs hover:opacity-95 active:scale-[0.99] transition"
        >
          <Plus className="w-4 h-4" />
          <span>New Custom EMI</span>
        </button>
      </div>

      {/* 6-Metric EMI Overview Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-2xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-4">
          <p className="text-[11px] text-[#747B8A]">Active EMI Count</p>
          <p className="mt-1 text-lg font-semibold text-[#171A22] dark:text-[#F8FAFC] tabular-nums">
            {overviewMetrics.activeEmiCount}
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-4">
          <p className="text-[11px] text-[#747B8A]">Monthly Commitments</p>
          <p className="mt-1 text-lg font-semibold text-[#1677FF] tabular-nums">
            {formatCurrency(overviewMetrics.totalMonthlyCommitments, displayCurrency, numFmt)}
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-4">
          <p className="text-[11px] text-[#747B8A]">Original Purchase</p>
          <p className="mt-1 text-lg font-semibold text-[#171A22] dark:text-[#F8FAFC] tabular-nums">
            {formatCurrency(overviewMetrics.originalPurchaseAmount, displayCurrency, numFmt)}
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-4">
          <p className="text-[11px] text-[#747B8A]">Total Paid</p>
          <p className="mt-1 text-lg font-semibold text-[#16A34A] tabular-nums">
            {formatCurrency(overviewMetrics.totalPaid, displayCurrency, numFmt)}
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-4">
          <p className="text-[11px] text-[#747B8A]">Remaining Balance</p>
          <p className="mt-1 text-lg font-semibold text-[#171A22] dark:text-[#F8FAFC] tabular-nums">
            {formatCurrency(overviewMetrics.remainingBalance, displayCurrency, numFmt)}
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-4">
          <p className="text-[11px] text-[#747B8A]">Next Due Date</p>
          <p className="mt-1 text-lg font-semibold text-[#171A22] dark:text-[#F8FAFC] tabular-nums">
            {overviewMetrics.nextDueDate
              ? formatDateDisplay(overviewMetrics.nextDueDate, dateFmt)
              : 'None'}
          </p>
        </div>
      </div>

      {/* Reminders Banner */}
      {(reminders.overdue.length > 0 || reminders.dueToday.length > 0 || reminders.upcomingSoon.length > 0) && (
        <div className="rounded-2xl bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 flex-wrap">
            <BellRing className="w-4 h-4 text-[#1677FF] shrink-0" />
            <span className="font-medium text-[#171A22] dark:text-[#F8FAFC]">
              Reminders:
            </span>
            {reminders.overdue.length > 0 && (
              <span className="font-semibold text-[#DC2626]">
                {reminders.overdue.length} overdue
              </span>
            )}
            {reminders.dueToday.length > 0 && (
              <span className="font-semibold text-[#F59E0B]">
                {reminders.dueToday.length} due today
              </span>
            )}
            {reminders.upcomingSoon.length > 0 && (
              <span className="font-semibold text-[#1677FF]">
                {reminders.upcomingSoon.length} due in next 7 days
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setView('list');
              setListFilter(reminders.overdue.length > 0 ? 'Overdue' : 'Pending');
            }}
            className="text-xs font-semibold text-[#1677FF] hover:underline"
          >
            Review due installments
          </button>
        </div>
      )}

      {/* Overview / Plans List View */}
      {view === 'overview' && (
        <div className="space-y-4">
          {/* Custom EMI Plans List */}
          <div className="rounded-[20px] bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-5 sm:p-6 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-[#171A22] dark:text-[#F8FAFC]">
                Custom EMI Plans
              </h3>
              <span className="text-xs text-[#747B8A]">
                Tap any plan to view schedule & payment history
              </span>
            </div>

            {dataset.emiPlans.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm font-medium text-[#171A22] dark:text-[#F8FAFC]">
                  No Custom EMI plans yet
                </p>
                <p className="text-xs text-[#747B8A]">
                  Create a Custom EMI plan or enable EMI while adding an Expense transaction.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#E7EAF0]/80 dark:divide-[#30343D]/80">
                {dataset.emiPlans.map((plan: EMIPlan, idx) => {
                  const insts = allInstallments.filter((i) => i.emiPlanId === plan.id);
                  const paidAmt = roundCurrency(insts.reduce((acc, i) => acc + i.paidAmount, 0));
                  const remAmt = roundCurrency(insts.reduce((acc, i) => acc + i.remainingAmount, 0));
                  const totalTarget = roundCurrency(
                    insts.reduce((acc, i) => acc + i.scheduledAmount, 0)
                  ) || plan.totalPrincipal;
                  const pct = totalTarget > 0 ? Math.min(100, Math.round((paidAmt / totalTarget) * 100)) : 0;
                  const paidCount = insts.filter((i) => i.status === 'Paid').length;
                  const overdueCount = insts.filter((i) => i.status === 'Overdue').length;
                  const nextInst = insts.find((i) => i.remainingAmount > 0.01 && i.status !== 'Skipped');
                  const planName = getEMIPlanDisplayName(plan, dataset.transactions, dataset.emiSchedule);

                  return (
                    <div
                      key={`${plan.id || 'plan'}-${idx}`}
                      className="py-4 first:pt-1 last:pb-1 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-4">
                        <button
                          type="button"
                          onClick={() => setActivePlanId(plan.id)}
                          className="flex items-center gap-3.5 min-w-0 flex-1 text-left"
                        >
                          <div
                            className={`h-10 w-10 rounded-2xl flex items-center justify-center shrink-0 ${
                              overdueCount > 0 ? 'bg-[#DC2626]/10' : 'bg-[#1677FF]/10'
                            }`}
                          >
                            <CalendarDays
                              className={`w-4 h-4 ${
                                overdueCount > 0 ? 'text-[#DC2626]' : 'text-[#1677FF]'
                              }`}
                            />
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-semibold text-[#171A22] dark:text-[#F8FAFC] truncate">
                              {planName}
                            </p>
                            <p className="text-xs text-[#747B8A] dark:text-[#9CA3AF] truncate">
                              {plan.personName || 'Personal Expense'} ·{' '}
                              {formatCurrency(plan.installmentAmount, plan.currency, numFmt)}/mo ·{' '}
                              {paidCount}/{insts.length} paid
                            </p>
                            <p
                              className={`text-[11px] font-medium ${
                                overdueCount > 0
                                  ? 'text-[#DC2626]'
                                  : plan.status === 'Completed'
                                  ? 'text-[#16A34A]'
                                  : 'text-[#747B8A]'
                              }`}
                            >
                              {nextInst
                                ? `Next due ${formatDateDisplay(nextInst.dueDate, dateFmt)}`
                                : plan.status}
                              {overdueCount > 0 ? ` · ${overdueCount} overdue` : ''}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="text-right">
                            <p className="text-sm font-semibold text-[#171A22] dark:text-[#F8FAFC] tabular-nums">
                              {formatCurrency(remAmt, plan.currency, numFmt)}
                            </p>
                            <p className="text-[11px] text-[#747B8A] tabular-nums">
                              of {formatCurrency(plan.totalPrincipal, plan.currency, numFmt)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActivePlanId(plan.id)}
                            className="px-3.5 py-1.5 rounded-xl bg-[#1677FF]/10 text-[#1677FF] text-xs font-semibold hover:bg-[#1677FF]/15 transition"
                          >
                            Details
                          </button>
                        </div>
                      </div>

                      <div className="h-1.5 w-full rounded-full bg-[#F7F8FA] dark:bg-[#101216] overflow-hidden">
                        <div
                          className="h-full bg-brand-gradient rounded-full transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Monthly Breakdown Card */}
          <div className="rounded-[20px] bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#171A22] dark:text-[#F8FAFC]">
                  Monthly Progress ({monthLabel})
                </h3>
                <p className="text-xs text-[#747B8A]">
                  Calculated in {displayCurrency}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="p-1.5 rounded-lg border border-[#E7EAF0] dark:border-[#30343D]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="p-1.5 rounded-lg border border-[#E7EAF0] dark:border-[#30343D]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="h-2.5 rounded-full bg-[#F7F8FA] dark:bg-[#101216] overflow-hidden">
              <div
                className="h-full bg-brand-gradient rounded-full transition-all"
                style={{ width: `${Math.min(100, monthSummary.collectionPercentage)}%` }}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div>
                <p className="text-[#747B8A]">Due This Month</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums">
                  {formatCurrency(monthSummary.expected, displayCurrency, numFmt)}
                </p>
              </div>
              <div>
                <p className="text-[#747B8A]">Paid</p>
                <p className="mt-0.5 text-sm font-semibold text-[#16A34A] tabular-nums">
                  {formatCurrency(monthSummary.collected, displayCurrency, numFmt)}
                </p>
              </div>
              <div>
                <p className="text-[#747B8A]">Partial</p>
                <p className="mt-0.5 text-sm font-semibold text-[#F59E0B] tabular-nums">
                  {formatCurrency(monthSummary.partiallyCollected, displayCurrency, numFmt)}
                </p>
              </div>
              <div>
                <p className="text-[#747B8A]">Pending / Upcoming</p>
                <p className="mt-0.5 text-sm font-semibold text-[#1677FF] tabular-nums">
                  {formatCurrency(monthSummary.pending, displayCurrency, numFmt)}
                </p>
              </div>
              <div>
                <p className="text-[#747B8A]">Overdue</p>
                <p className="mt-0.5 text-sm font-semibold text-[#DC2626] tabular-nums">
                  {formatCurrency(monthSummary.overdue, displayCurrency, numFmt)}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Calendar View */}
      {view === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-[20px] bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="p-2 rounded-xl border border-[#E7EAF0] dark:border-[#30343D] text-[#747B8A] hover:text-[#171A22] dark:hover:text-white"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <h3 className="text-base font-semibold text-[#171A22] dark:text-[#F8FAFC]">
                {monthLabel}
              </h3>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="p-2 rounded-xl border border-[#E7EAF0] dark:border-[#30343D] text-[#747B8A] hover:text-[#171A22] dark:hover:text-white"
                aria-label="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#747B8A]">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {calendarDays.map((iso, idx) => {
                if (!iso) return <div key={`empty-${idx}`} className="h-12" />;
                const dayNum = Number(iso.slice(8, 10));
                const dayInsts = byDateMap.get(iso) || [];
                const isSelected = iso === selectedDate;
                const isToday = iso === todayISO;

                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => setSelectedDate(iso)}
                    className={`h-12 rounded-xl border flex flex-col items-center justify-center gap-1 transition ${
                      isSelected
                        ? 'border-[#1677FF] bg-[#1677FF]/10 text-[#1677FF]'
                        : isToday
                        ? 'border-[#38BDF8] bg-[#F7F8FA] dark:bg-[#101216]'
                        : 'border-transparent hover:bg-[#F7F8FA] dark:hover:bg-[#101216]'
                    }`}
                  >
                    <span className="text-xs font-semibold tabular-nums">{dayNum}</span>
                    {dayInsts.length > 0 && (
                      <div className="flex items-center gap-0.5">
                        {dayInsts.slice(0, 4).map((inst, dotIdx) => (
                          <span
                            key={`${inst.id || 'inst'}-${dotIdx}`}
                            className={`h-1.5 w-1.5 rounded-full ${
                              statusColorDot[inst.status] || 'bg-[#1677FF]'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Legend */}
            <div className="pt-3 border-t border-[#E7EAF0] dark:border-[#30343D] flex flex-wrap items-center gap-4 text-[11px] text-[#747B8A]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#16A34A]" /> Paid
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#1677FF]" /> Pending
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#747B8A]" /> Upcoming
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#F59E0B]" /> Partial
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#DC2626]" /> Overdue
              </span>
            </div>
          </div>

          {/* Selected Date Details */}
          <div className="lg:col-span-5 rounded-[20px] bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-6 shadow-xs space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[#171A22] dark:text-[#F8FAFC]">
                Due on {formatDateDisplay(selectedDate, dateFmt)}
              </h3>
              <p className="text-xs text-[#747B8A]">
                {selectedDateInstallments.length} installment(s)
              </p>
            </div>

            {selectedDateInstallments.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#747B8A]">
                No EMI installments scheduled on this date.
              </div>
            ) : (
              <div className="divide-y divide-[#E7EAF0]/80 dark:divide-[#30343D]/80">
                {selectedDateInstallments.map((inst, idx) => {
                  const plan = dataset.emiPlans.find((p) => p.id === inst.emiPlanId);
                  return (
                    <div
                      key={`${inst.id || 'inst'}-${idx}`}
                      className="py-4 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                    >
                      <button
                        type="button"
                        onClick={() => plan && setActivePlanId(plan.id)}
                        className="flex items-center gap-3.5 min-w-0 text-left flex-1"
                      >
                        <div className="h-10 w-10 rounded-2xl bg-[#1677FF]/10 flex items-center justify-center shrink-0">
                          <CalendarDays className="w-4 h-4 text-[#1677FF]" />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-semibold text-[#171A22] dark:text-[#F8FAFC] truncate">
                            {getEMIPlanDisplayName(plan, dataset.transactions, dataset.emiSchedule)}
                          </p>
                          <p className="text-xs text-[#747B8A] dark:text-[#9CA3AF] truncate">
                            Installment #{inst.installmentNumber} · {inst.personName || 'Personal Expense'}
                          </p>
                          <p className={`text-[11px] font-medium ${statusTextColor[inst.status] || 'text-[#747B8A]'}`}>
                            {inst.status === 'Partially Paid' ? 'Partial' : inst.status}
                          </p>
                        </div>
                      </button>
                      <div className="flex items-center gap-3 shrink-0 pl-2">
                        <span className="text-sm font-semibold text-[#171A22] dark:text-[#F8FAFC] tabular-nums">
                          {formatCurrency(inst.remainingAmount || inst.scheduledAmount, inst.currency, numFmt)}
                        </span>
                        {inst.status !== 'Paid' && inst.status !== 'Skipped' && (
                          <button
                            type="button"
                            onClick={() => onPayInstallment(inst)}
                            className="inline-flex items-center gap-1 rounded-xl bg-brand-gradient px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            <CheckSquare className="w-3.5 h-3.5" />
                            Pay
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Schedule List View */}
      {view === 'list' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex max-w-full items-center gap-1 rounded-full bg-[#EEF1F6]/90 dark:bg-[#161920] p-1 border border-[#E7EAF0] dark:border-[#30343D] overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'Upcoming', label: 'Upcoming' },
                  { id: 'Pending', label: 'Pending' },
                  { id: 'Partial', label: 'Partial' },
                  { id: 'Overdue', label: 'Overdue' },
                  { id: 'Paid', label: 'Paid' },
                ] as { id: ListFilter; label: string }[]
              ).map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setListFilter(btn.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs transition whitespace-nowrap shrink-0 ${
                    listFilter === btn.id
                      ? 'bg-white dark:bg-[#232732] text-[#171A22] dark:text-[#F8FAFC] font-semibold shadow-xs'
                      : 'text-[#747B8A] dark:text-[#9CA3AF] font-medium hover:text-[#171A22] dark:hover:text-[#F8FAFC]'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:flex items-center gap-2 text-xs min-w-0">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="min-w-0 flex-1 rounded-full bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] px-3.5 py-2 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-[#1677FF]/30"
              />
              <span className="text-[#747B8A] text-center shrink-0">to</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="min-w-0 flex-1 rounded-full bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] px-3.5 py-2 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-[#1677FF]/30"
              />
            </div>
          </div>

          <div className="rounded-[20px] bg-white dark:bg-[#1A1D24] border border-[#E7EAF0] dark:border-[#30343D] p-6 shadow-xs">
            {listFiltered.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#747B8A]">
                No EMI installments match this filter.
              </p>
            ) : (
              <div className="divide-y divide-[#E7EAF0]/80 dark:divide-[#30343D]/80">
                {listFiltered.map((inst, idx) => {
                  const plan = dataset.emiPlans.find((p) => p.id === inst.emiPlanId);
                  const displayStatus =
                    inst.status === 'Partially Paid' ? 'Partial' : inst.status;
                  return (
                    <div
                      key={`${inst.id || 'inst'}-${idx}`}
                      className="py-4 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                    >
                      <button
                        type="button"
                        onClick={() => plan && setActivePlanId(plan.id)}
                        className="flex items-center gap-3.5 min-w-0 text-left flex-1"
                      >
                        <div
                          className={`h-10 w-10 rounded-2xl flex items-center justify-center shrink-0 ${
                            inst.status === 'Overdue'
                              ? 'bg-[#DC2626]/10'
                              : inst.status === 'Paid'
                              ? 'bg-[#16A34A]/10'
                              : displayStatus === 'Partial'
                              ? 'bg-[#F59E0B]/12'
                              : 'bg-[#1677FF]/10'
                          }`}
                        >
                          <CalendarDays
                            className={`w-4 h-4 ${statusTextColor[inst.status] || 'text-[#1677FF]'}`}
                          />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-semibold text-[#171A22] dark:text-[#F8FAFC] truncate">
                            {getEMIPlanDisplayName(plan, dataset.transactions, dataset.emiSchedule)} · #{inst.installmentNumber}
                          </p>
                          <p className="text-xs text-[#747B8A] dark:text-[#9CA3AF] truncate">
                            {inst.personName || 'Personal Expense'} · Due{' '}
                            {formatDateDisplay(inst.dueDate, dateFmt)}
                          </p>
                          <p className={`text-[11px] font-medium ${statusTextColor[inst.status] || 'text-[#747B8A]'}`}>
                            {displayStatus}
                            {inst.paidAmount > 0 && inst.remainingAmount > 0.01
                              ? ` · Paid ${formatCurrency(inst.paidAmount, inst.currency, numFmt)}`
                              : inst.paidDate
                              ? ` · Paid ${formatDateDisplay(inst.paidDate, dateFmt)}`
                              : ''}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-3 shrink-0 pl-2">
                        <span className="text-sm font-semibold text-[#171A22] dark:text-[#F8FAFC] tabular-nums">
                          {formatCurrency(
                            inst.remainingAmount > 0 ? inst.remainingAmount : inst.scheduledAmount,
                            inst.currency,
                            numFmt
                          )}
                        </span>
                        {inst.status !== 'Paid' && inst.status !== 'Skipped' && (
                          <button
                            type="button"
                            onClick={() => onPayInstallment(inst)}
                            className="px-3.5 py-1.5 rounded-xl bg-brand-gradient text-xs font-semibold text-white hover:opacity-95 transition"
                          >
                            Pay
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
