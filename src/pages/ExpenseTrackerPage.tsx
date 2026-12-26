import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  Check,
  Download,
  Edit3,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Printer,
  Repeat,
  Trash2,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  convertCurrency,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  roundCurrency,
} from '../utils/calculations';
import { exportExpenseStatementPDF } from '../utils/exportUtils';
import {
  deleteExpenseEntry,
  deleteRecurringPlan,
  ExpenseEntry,
  ExpenseEntryType,
  EXPENSES_UPDATED_EVENT,
  getExpenseTrackerSummary,
  getUpcomingRecurringDueItems,
  loadExpenseEntries,
  loadRecurringPlans,
  logRecurringPayment,
  RECURRING_FREQUENCY_LABEL,
  RecurringPlan,
  updateRecurringPlan,
} from '../utils/expenseTracker';
import { BottomSheet } from '../components/common/BottomSheet';
import { ExpenseEntryModal } from '../components/modals/ExpenseEntryModal';

type TrackerTab = 'all' | 'expense' | 'income' | 'recurring';

interface ExpenseTrackerPageProps {
  initialTab?: TrackerTab;
  autoOpenAddKey?: number;
  onAutoOpenHandled?: () => void;
  focusEntryId?: string | null;
  onFocusHandled?: () => void;
}

export const ExpenseTrackerPage: React.FC<ExpenseTrackerPageProps> = ({
  initialTab,
  autoOpenAddKey = 0,
  onAutoOpenHandled,
  focusEntryId = null,
  onFocusHandled,
}) => {
  const { dataset, displayCurrency, pushToast } = useFinance();
  const numFmt = dataset.settings.numberFormat;
  const dateFmt = dataset.settings.dateFormat;
  const todayISO = getTodayISO();

  const [tab, setTab] = useState<TrackerTab>(initialTab || 'all');
  const [entries, setEntries] = useState<ExpenseEntry[]>(() => loadExpenseEntries());
  const [plans, setPlans] = useState<RecurringPlan[]>(() => loadRecurringPlans());

  const [modalOpen, setModalOpen] = useState(false);
  const [modalDefaultType, setModalDefaultType] = useState<ExpenseEntryType>('expense');
  const [editingEntry, setEditingEntry] = useState<ExpenseEntry | null>(null);
  const [editingPlan, setEditingPlan] = useState<RecurringPlan | null>(null);
  const [previewEntry, setPreviewEntry] = useState<ExpenseEntry | null>(null);
  const [previewPlan, setPreviewPlan] = useState<RecurringPlan | null>(null);
  const [openPlanMenuId, setOpenPlanMenuId] = useState<string | null>(null);
  const [statementOpen, setStatementOpen] = useState(false);

  useEffect(() => {
    const sync = () => {
      setEntries(loadExpenseEntries());
      setPlans(loadRecurringPlans());
    };
    window.addEventListener(EXPENSES_UPDATED_EVENT, sync);
    return () => window.removeEventListener(EXPENSES_UPDATED_EVENT, sync);
  }, []);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (autoOpenAddKey > 0) {
      setEditingEntry(null);
      setEditingPlan(null);
      setModalDefaultType(tab === 'income' || tab === 'recurring' ? tab : 'expense');
      setModalOpen(true);
      onAutoOpenHandled?.();
    }
  }, [autoOpenAddKey, onAutoOpenHandled, tab]);

  useEffect(() => {
    if (!focusEntryId) return;
    const match = entries.find((e) => e.id === focusEntryId);
    if (match) {
      setPreviewPlan(null);
      setPreviewEntry(match);
    }
    onFocusHandled?.();
  }, [focusEntryId, entries, onFocusHandled]);

  const summary = useMemo(
    () =>
      getExpenseTrackerSummary(
        entries,
        plans,
        displayCurrency,
        dataset.settings.exchangeRatesToINR,
        todayISO.slice(0, 7)
      ),
    [entries, plans, displayCurrency, dataset.settings.exchangeRatesToINR, todayISO]
  );

  const dueSoonPlans = useMemo(
    () => getUpcomingRecurringDueItems(7, todayISO),
    [plans, todayISO]
  );

  const sortedPlans = useMemo(
    () =>
      [...plans].sort((a, b) => {
        if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
        return (a.nextDueDate || '').localeCompare(b.nextDueDate || '');
      }),
    [plans]
  );

  const filteredEntries = useMemo(() => {
    const list =
      tab === 'all' ? entries : entries.filter((e) => e.type === tab);
    return [...list].sort((a, b) => {
      const d = (b.date || '').localeCompare(a.date || '');
      return d !== 0 ? d : (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [entries, tab]);

  const groupedEntries = useMemo(() => {
    const map = new Map<string, { dateKey: string; label: string; rows: ExpenseEntry[] }>();
    for (const row of filteredEntries) {
      const key = (row.date || '').slice(0, 10) || 'undated';
      const existing = map.get(key);
      if (existing) existing.rows.push(row);
      else {
        map.set(key, {
          dateKey: key,
          label: key === 'undated' ? 'Undated' : formatDateDisplay(key, dateFmt),
          rows: [row],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [filteredEntries, dateFmt]);

  const formatMonthDay = (isoDate: string): string => {
    const [y, m, d] = (isoDate || '').slice(0, 10).split('-').map(Number);
    const [ty] = todayISO.split('-').map(Number);
    if (!y || !m || !d) return formatDateDisplay(isoDate, dateFmt);
    return new Date(y, m - 1, d).toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      ...(y !== ty ? { year: 'numeric' } : {}),
    });
  };

  const formatDueLabel = (dueDate: string): { monthDay: string; status: string; urgent: boolean } => {
    const [y, m, d] = dueDate.slice(0, 10).split('-').map(Number);
    const [ty, tm, td] = todayISO.split('-').map(Number);
    const diff = Math.round(
      (new Date(y, m - 1, d).getTime() - new Date(ty, tm - 1, td).getTime()) / 86400000
    );
    const monthDay = formatMonthDay(dueDate);
    if (diff < 0) return { monthDay, status: 'Overdue', urgent: true };
    if (diff === 0) return { monthDay, status: 'Due today', urgent: true };
    if (diff === 1) return { monthDay, status: 'Tomorrow', urgent: true };
    if (diff <= 7) return { monthDay, status: `In ${diff} days`, urgent: true };
    return { monthDay, status: 'Upcoming', urgent: false };
  };

  const openNewModal = (type: ExpenseEntryType) => {
    setEditingEntry(null);
    setEditingPlan(null);
    setModalDefaultType(type);
    setModalOpen(true);
  };

  const handleMarkPaid = (plan: RecurringPlan) => {
    const res = logRecurringPayment(plan.id, todayISO);
    if (res) {
      pushToast(
        'success',
        `Paid ${plan.title} · Next due ${formatDateDisplay(res.plan.nextDueDate, dateFmt)}`
      );
    }
  };

  const entryVisual = (type: ExpenseEntryType) => {
    if (type === 'income') {
      return {
        icon: <ArrowDownLeft className="w-4 h-4 text-[#34C759] dark:text-[#30D158]" />,
        bg: 'bg-[#34C759]/10 dark:bg-[#30D158]/15',
        color: 'text-[#34C759] dark:text-[#30D158]',
        sign: '+',
        label: 'Income',
      };
    }
    if (type === 'recurring') {
      return {
        icon: <Repeat className="w-4 h-4 text-[#AF52DE] dark:text-[#BF5AF2]" />,
        bg: 'bg-[#AF52DE]/10 dark:bg-[#BF5AF2]/15',
        color: 'text-[#FF3B30] dark:text-[#FF453A]',
        sign: '−',
        label: 'Recurring',
      };
    }
    return {
      icon: <ArrowUpRight className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" />,
      bg: 'bg-[#FF3B30]/10 dark:bg-[#FF453A]/15',
      color: 'text-[#FF3B30] dark:text-[#FF453A]',
      sign: '−',
      label: 'Expense',
    };
  };

  const monthName = new Date().toLocaleDateString([], { month: 'long' });
  const monthLabel = new Date().toLocaleDateString([], { month: 'long', year: 'numeric' });
  const currentMonthPrefix = todayISO.slice(0, 7);

  const statementData = useMemo(() => {
    const rates = dataset.settings.exchangeRatesToINR;
    const monthEntries = entries
      .filter((e) => (e.date || '').slice(0, 7) === currentMonthPrefix)
      .sort((a, b) => {
        const d = (a.date || '').localeCompare(b.date || '');
        return d !== 0 ? d : (a.createdAt || '').localeCompare(b.createdAt || '');
      });

    let expenseTotal = 0;
    let expenseCount = 0;
    let recurringTotal = 0;
    let recurringCount = 0;
    let incomeTotal = 0;
    let incomeCount = 0;

    for (const e of monthEntries) {
      const converted = convertCurrency(e.amount, e.currency, displayCurrency, rates);
      if (e.type === 'income') {
        incomeTotal += converted;
        incomeCount += 1;
      } else if (e.type === 'recurring') {
        recurringTotal += converted;
        recurringCount += 1;
      } else {
        expenseTotal += converted;
        expenseCount += 1;
      }
    }

    const totalSpent = roundCurrency(expenseTotal + recurringTotal);
    return {
      entries: monthEntries,
      expenseTotal: roundCurrency(expenseTotal),
      expenseCount,
      recurringTotal: roundCurrency(recurringTotal),
      recurringCount,
      incomeTotal: roundCurrency(incomeTotal),
      incomeCount,
      totalSpent,
      net: roundCurrency(incomeTotal - totalSpent),
    };
  }, [entries, currentMonthPrefix, displayCurrency, dataset.settings.exchangeRatesToINR]);

  const statementRows = useMemo(
    () =>
      statementData.entries.map((e) => ({
        date: formatDateDisplay(e.date, dateFmt),
        description: e.notes ? `${e.title} (${e.notes})` : e.title,
        type:
          e.type === 'income'
            ? 'Income'
            : e.type === 'recurring'
            ? 'Recurring'
            : 'Expense',
        mode: e.paymentMethod || '—',
        amount: `${e.type === 'income' ? '+' : '−'}${formatCurrency(e.amount, e.currency, numFmt)}`,
        isIncome: e.type === 'income',
      })),
    [statementData.entries, dateFmt, numFmt]
  );

  return (
    <div className="space-y-5">
      {/* Top Toolbar: Segmented Filter */}
      <div className="space-y-3 no-print">
        <div className="grid grid-cols-4 p-1 rounded-[14px] bg-black/[0.05] dark:bg-white/[0.08] w-full">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'expense', label: 'Expenses' },
              { id: 'income', label: 'Income' },
              { id: 'recurring', label: 'Recurring' },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`h-8 px-1.5 sm:px-2.5 rounded-[10px] text-[12px] sm:text-[13px] font-medium transition whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#2C2C2E] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-sm'
                    : 'text-[#6E6E73] dark:text-[#98989D]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Full-width Add Entry + Print Statement button */}
        <div className="flex items-center gap-2.5 w-full">
          <button
            type="button"
            onClick={() =>
              openNewModal(tab === 'income' || tab === 'recurring' ? tab : 'expense')
            }
            className="apple-btn-primary h-10 flex-1 text-[14px]"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add Entry</span>
          </button>

          <button
            type="button"
            onClick={() => setStatementOpen(true)}
            className="apple-btn-secondary h-10 px-4 text-[14px] shrink-0"
            aria-label="Print monthly statement"
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Minimal Monthly Summary (responsive font sizing so full values & labels remain visible) */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3.5 no-print">
        <div className="apple-card-sm p-3 sm:p-4 min-w-0 flex flex-col justify-between">
          <p className="text-[11px] sm:text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93] leading-snug">
            <span className="hidden sm:inline">{monthName} </span>Spent
          </p>
          <p className="mt-1 text-[clamp(12px,3.6vw,21px)] font-semibold tracking-tight text-[#FF3B30] dark:text-[#FF453A] tabular-nums leading-tight break-words">
            {formatCurrency(summary.monthlySpent, displayCurrency, numFmt)}
          </p>
        </div>

        <div className="apple-card-sm p-3 sm:p-4 min-w-0 flex flex-col justify-between">
          <p className="text-[11px] sm:text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93] leading-snug">
            <span className="hidden sm:inline">{monthName} </span>Income
          </p>
          <p className="mt-1 text-[clamp(12px,3.6vw,21px)] font-semibold tracking-tight text-[#34C759] dark:text-[#30D158] tabular-nums leading-tight break-words">
            {formatCurrency(summary.monthlyIncome, displayCurrency, numFmt)}
          </p>
        </div>

        <div className="apple-card-sm p-3 sm:p-4 min-w-0 flex flex-col justify-between">
          <p className="text-[11px] sm:text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93] leading-snug">
            Monthly Bills
          </p>
          <p className="mt-1 text-[clamp(12px,3.6vw,21px)] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums leading-tight break-words">
            {formatCurrency(summary.monthlyRecurringCommitment, displayCurrency, numFmt)}
          </p>
        </div>
      </div>

      {/* Due in Next 7 Days banner on All tab */}
      {tab === 'all' && dueSoonPlans.length > 0 && (
        <section className="space-y-2 no-print">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[13px] font-semibold text-[#6E6E73] dark:text-[#98989D] flex items-center gap-1.5">
              <CalendarClock className="w-3.5 h-3.5 text-[#AF52DE] dark:text-[#BF5AF2]" />
              <span>Recurring Due Soon</span>
            </h3>
            <button
              type="button"
              onClick={() => setTab('recurring')}
              className="text-[12px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 transition"
            >
              Manage
            </button>
          </div>

          <div className="apple-card px-4 sm:px-5 py-1 divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
            {dueSoonPlans.map(({ plan }) => {
              const dueInfo = formatDueLabel(plan.nextDueDate);
              return (
                <div
                  key={plan.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewPlan(plan)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <div className="h-9 w-9 rounded-full bg-[#AF52DE]/10 dark:bg-[#BF5AF2]/15 flex items-center justify-center shrink-0">
                      <Repeat className="w-4 h-4 text-[#AF52DE] dark:text-[#BF5AF2]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {plan.title}
                      </p>
                      <p
                        className={`text-[12px] tabular-nums truncate ${
                          dueInfo.urgent
                            ? 'text-[#FF9500] dark:text-[#FF9F0A] font-medium'
                            : 'text-[#86868B] dark:text-[#8E8E93]'
                        }`}
                      >
                        {dueInfo.monthDay} · {dueInfo.status} · {formatCurrency(plan.amount, plan.currency, numFmt)}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMarkPaid(plan)}
                    className="apple-btn-primary-sm h-8 px-3 text-[12px] shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Paid</span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Active & Paused Recurring Subscriptions on Recurring Tab */}
      {tab === 'recurring' && (
        <section className="space-y-2 no-print">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[13px] font-semibold text-[#6E6E73] dark:text-[#98989D]">
              Subscriptions &amp; Bills ({sortedPlans.length})
            </h3>
          </div>

          {sortedPlans.length === 0 ? (
            <div className="apple-card px-5 py-10 text-center space-y-2">
              <Repeat className="w-7 h-7 text-[#86868B]/70 mx-auto" />
              <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                No recurring payments yet
              </p>
              <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93]">
                Add a subscription like YouTube to log today’s payment and track next month’s due date automatically.
              </p>
            </div>
          ) : (
            <div className="apple-card px-4 sm:px-5 py-1 divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
              {sortedPlans.map((plan) => {
                const dueInfo = formatDueLabel(plan.nextDueDate);
                const menuOpen = openPlanMenuId === plan.id;
                return (
                  <div
                    key={plan.id}
                    className={`py-3 flex items-center justify-between gap-3 ${
                      plan.status === 'paused' ? 'opacity-60' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewPlan(plan)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <div className="h-9 w-9 rounded-full bg-[#AF52DE]/10 dark:bg-[#BF5AF2]/15 flex items-center justify-center shrink-0">
                        <Repeat className="w-4 h-4 text-[#AF52DE] dark:text-[#BF5AF2]" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                          {plan.title}
                        </p>
                        <p
                          className={`text-[12px] tabular-nums truncate ${
                            plan.status === 'active' && dueInfo.urgent
                              ? 'text-[#FF9500] dark:text-[#FF9F0A] font-medium'
                              : 'text-[#86868B] dark:text-[#8E8E93]'
                          }`}
                        >
                          {plan.status === 'paused'
                            ? `Paused · ${RECURRING_FREQUENCY_LABEL[plan.frequency]}`
                            : `${dueInfo.monthDay} · ${RECURRING_FREQUENCY_LABEL[plan.frequency]}`}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mr-1">
                        {formatCurrency(plan.amount, plan.currency, numFmt)}
                      </span>

                      {plan.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => handleMarkPaid(plan)}
                          className="apple-btn-primary-sm h-8 px-2.5 text-[12px]"
                          title="Log payment & move to next cycle"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Paid</span>
                        </button>
                      )}

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenPlanMenuId(menuOpen ? null : plan.id)}
                          className="apple-btn-icon h-8 w-8"
                          aria-label="Subscription options"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {menuOpen && (
                          <>
                            <div
                              className="fixed inset-0 z-20"
                              onClick={() => setOpenPlanMenuId(null)}
                              aria-hidden="true"
                            />
                            <div className="absolute right-0 top-full mt-1.5 w-40 rounded-[16px] lg-floating border p-1.5 z-30 space-y-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenPlanMenuId(null);
                                  setEditingEntry(null);
                                  setEditingPlan(plan);
                                  setModalDefaultType('recurring');
                                  setModalOpen(true);
                                }}
                                className="w-full px-3 py-2 rounded-[10px] text-left text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] flex items-center gap-2.5 transition"
                              >
                                <Edit3 className="w-3.5 h-3.5 text-[#6E6E73] dark:text-[#98989D]" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenPlanMenuId(null);
                                  const nextStatus = plan.status === 'active' ? 'paused' : 'active';
                                  updateRecurringPlan(plan.id, { status: nextStatus });
                                  pushToast(
                                    'success',
                                    nextStatus === 'paused'
                                      ? `Paused ${plan.title}`
                                      : `Resumed ${plan.title}`
                                  );
                                }}
                                className="w-full px-3 py-2 rounded-[10px] text-left text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] flex items-center gap-2.5 transition"
                              >
                                {plan.status === 'active' ? (
                                  <>
                                    <Pause className="w-3.5 h-3.5 text-[#FF9F0A]" />
                                    <span>Pause</span>
                                  </>
                                ) : (
                                  <>
                                    <Play className="w-3.5 h-3.5 text-[#34C759]" />
                                    <span>Resume</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenPlanMenuId(null);
                                  deleteRecurringPlan(plan.id);
                                  pushToast('success', `Deleted ${plan.title}`);
                                }}
                                className="w-full px-3 py-2 rounded-[10px] text-left text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] flex items-center gap-2.5 transition"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Date-grouped Transaction History */}
      <section className="space-y-3 no-print">
        {tab === 'recurring' && groupedEntries.length > 0 && (
          <h3 className="px-1 text-[13px] font-semibold text-[#6E6E73] dark:text-[#98989D]">
            Logged Payments
          </h3>
        )}

        {groupedEntries.length === 0 ? (
          tab !== 'recurring' && (
            <div className="apple-card px-5 py-10 text-center space-y-2">
              <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                No entries yet
              </p>
              <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93]">
                Tap <strong>Add Entry</strong> to log daily expenses, income, or recurring subscriptions.
              </p>
            </div>
          )
        ) : (
          <div className="space-y-4">
            {groupedEntries.map((group) => (
              <div key={group.dateKey} className="space-y-2">
                <h4 className="px-1 text-[12px] font-semibold text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                  {group.label}
                </h4>

                <div className="apple-card px-4 sm:px-5 py-1 divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
                  {group.rows.map((entry) => {
                    const vis = entryVisual(entry.type);
                    const sub = [vis.label, entry.paymentMethod].filter(Boolean).join(' · ');
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => setPreviewEntry(entry)}
                        className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F5F5F7]/70 dark:hover:bg-[#2C2C2E]/60 px-2.5 -mx-2.5 rounded-[12px] transition"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`h-9 w-9 rounded-full ${vis.bg} flex items-center justify-center shrink-0`}
                          >
                            {vis.icon}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                              {entry.title}
                            </p>
                            <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] truncate">
                              {sub}
                            </p>
                          </div>
                        </div>

                        <span className={`text-[14px] font-semibold tabular-nums shrink-0 ${vis.color}`}>
                          {vis.sign}
                          {formatCurrency(entry.amount, entry.currency, numFmt)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Entry Preview Sheet */}
      <BottomSheet
        open={Boolean(previewEntry)}
        onClose={() => setPreviewEntry(null)}
        title={previewEntry?.title || 'Transaction'}
        subtitle={
          previewEntry
            ? previewEntry.type === 'income'
              ? 'Personal Income'
              : previewEntry.type === 'recurring'
              ? 'Recurring'
              : 'Daily Expense'
            : undefined
        }
        footer={
          previewEntry ? (
            <div className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const target = previewEntry;
                  setPreviewEntry(null);
                  deleteExpenseEntry(target.id);
                  pushToast('success', `Deleted ${target.title}`);
                }}
                className="apple-btn-danger-outline h-10 px-4 text-[13px]"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = previewEntry;
                  setPreviewEntry(null);
                  setEditingPlan(null);
                  setEditingEntry(target);
                  setModalDefaultType(target.type);
                  setModalOpen(true);
                }}
                className="apple-btn-primary h-10 px-5 text-[14px]"
              >
                <Edit3 className="w-4 h-4" />
                <span>Edit</span>
              </button>
            </div>
          ) : undefined
        }
      >
        {previewEntry && (() => {
          const vis = entryVisual(previewEntry.type);
          const linkedPlan = previewEntry.recurringPlanId
            ? plans.find((p) => p.id === previewEntry.recurringPlanId)
            : undefined;
          const details: Array<{ label: string; value: string }> = [
            { label: 'Date', value: formatDateDisplay(previewEntry.date, dateFmt) },
            ...(linkedPlan
              ? [{ label: 'Next Due', value: formatMonthDay(linkedPlan.nextDueDate) }]
              : []),
            ...(previewEntry.paymentMethod
              ? [{ label: 'Method', value: previewEntry.paymentMethod }]
              : []),
            ...(previewEntry.notes ? [{ label: 'Notes', value: previewEntry.notes }] : []),
          ];
          return (
            <div className="space-y-4">
              <div className="rounded-[18px] lg-well border px-4 py-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-[#86868B] dark:text-[#8E8E93]">
                    Amount
                  </p>
                  <p className={`text-[24px] font-semibold tracking-tight tabular-nums mt-0.5 ${vis.color}`}>
                    {vis.sign}
                    {formatCurrency(previewEntry.amount, previewEntry.currency, numFmt)}
                  </p>
                </div>
                <span className="apple-badge bg-black/[0.06] dark:bg-white/[0.1] text-[#1D1D1F] dark:text-[#F5F5F7] shrink-0">
                  {vis.label}
                </span>
              </div>

              <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
                {details.map((item) => (
                  <div
                    key={item.label}
                    className="px-4 py-3 flex items-start justify-between gap-4 text-[13px]"
                  >
                    <span className="text-[#6E6E73] dark:text-[#98989D] shrink-0">
                      {item.label}
                    </span>
                    <span className="text-right font-medium text-[#1D1D1F] dark:text-[#F5F5F7] break-words min-w-0">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </BottomSheet>

      {/* Recurring Plan Preview Sheet */}
      <BottomSheet
        open={Boolean(previewPlan)}
        onClose={() => setPreviewPlan(null)}
        title={previewPlan?.title || 'Recurring Payment'}
        subtitle={
          previewPlan
            ? `${RECURRING_FREQUENCY_LABEL[previewPlan.frequency]}${
                previewPlan.status === 'paused' ? ' · Paused' : ''
              }`
            : undefined
        }
        footer={
          previewPlan ? (
            <div className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const target = previewPlan;
                  setPreviewPlan(null);
                  deleteRecurringPlan(target.id);
                  pushToast('success', `Deleted ${target.title}`);
                }}
                className="apple-btn-danger-outline h-10 px-4 text-[13px]"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = previewPlan;
                    setPreviewPlan(null);
                    setEditingEntry(null);
                    setEditingPlan(target);
                    setModalDefaultType('recurring');
                    setModalOpen(true);
                  }}
                  className="apple-btn-secondary h-10 px-4 text-[14px]"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>Edit</span>
                </button>
                {previewPlan.status === 'active' && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = previewPlan;
                      setPreviewPlan(null);
                      handleMarkPaid(target);
                    }}
                    className="apple-btn-primary h-10 px-4 text-[14px]"
                  >
                    <Check className="w-4 h-4" />
                    <span>Paid</span>
                  </button>
                )}
              </div>
            </div>
          ) : undefined
        }
      >
        {previewPlan && (() => {
          const dueInfo = formatDueLabel(previewPlan.nextDueDate);
          const details: Array<{ label: string; value: string }> = [
            { label: 'Next Due', value: dueInfo.monthDay },
            { label: 'Repeats', value: RECURRING_FREQUENCY_LABEL[previewPlan.frequency] },
            { label: 'Started', value: formatDateDisplay(previewPlan.startDate, dateFmt) },
            ...(previewPlan.paymentMethod
              ? [{ label: 'Method', value: previewPlan.paymentMethod }]
              : []),
            { label: 'Status', value: previewPlan.status === 'paused' ? 'Paused' : dueInfo.status },
            ...(previewPlan.notes ? [{ label: 'Notes', value: previewPlan.notes }] : []),
          ];
          return (
            <div className="space-y-4">
              <div className="rounded-[18px] lg-well border px-4 py-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-[#86868B] dark:text-[#8E8E93]">
                    Amount
                  </p>
                  <p className="text-[24px] font-semibold tracking-tight tabular-nums mt-0.5 text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {formatCurrency(previewPlan.amount, previewPlan.currency, numFmt)}
                  </p>
                </div>
                <span className="apple-badge bg-[#AF52DE]/12 text-[#AF52DE] dark:text-[#BF5AF2] shrink-0">
                  {dueInfo.monthDay}
                </span>
              </div>

              <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
                {details.map((item) => (
                  <div
                    key={item.label}
                    className="px-4 py-3 flex items-start justify-between gap-4 text-[13px]"
                  >
                    <span className="text-[#6E6E73] dark:text-[#98989D] shrink-0">
                      {item.label}
                    </span>
                    <span className="text-right font-medium text-[#1D1D1F] dark:text-[#F5F5F7] break-words min-w-0">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </BottomSheet>

      {/* Minimal Printable Monthly Statement */}
      <div className="hidden print:block bg-white text-[#1D1D1F] p-8 space-y-6">
        <div className="flex items-start justify-between border-b border-[#E5E5EA] pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#007AFF]">
              FinLens · Expense Statement
            </p>
            <h1 className="text-[22px] font-semibold tracking-tight mt-0.5">{monthLabel}</h1>
            <p className="text-[12px] text-[#6E6E73] mt-0.5">
              Daily Expenses, Income &amp; Recurring · Currency: {displayCurrency}
            </p>
          </div>
          <div className="text-right text-[12px] text-[#6E6E73]">
            <p className="font-semibold text-[#1D1D1F]">
              Generated {formatDateDisplay(todayISO, dateFmt)}
            </p>
            <p>{statementRows.length} transactions</p>
          </div>
        </div>

        <div className="grid grid-cols-4 border border-[#E5E5EA] rounded-[10px] divide-x divide-[#E5E5EA] text-[12px]">
          <div className="p-3">
            <p className="text-[#6E6E73]">Daily Expenses</p>
            <p className="mt-1 text-[14px] font-semibold text-[#FF3B30] tabular-nums">
              {formatCurrency(statementData.expenseTotal, displayCurrency, numFmt)}
            </p>
          </div>
          <div className="p-3">
            <p className="text-[#6E6E73]">Recurring Paid</p>
            <p className="mt-1 text-[14px] font-semibold text-[#AF52DE] tabular-nums">
              {formatCurrency(statementData.recurringTotal, displayCurrency, numFmt)}
            </p>
          </div>
          <div className="p-3">
            <p className="text-[#6E6E73]">Total Spent</p>
            <p className="mt-1 text-[14px] font-semibold tabular-nums">
              {formatCurrency(statementData.totalSpent, displayCurrency, numFmt)}
            </p>
          </div>
          <div className="p-3">
            <p className="text-[#6E6E73]">Personal Income</p>
            <p className="mt-1 text-[14px] font-semibold text-[#34C759] tabular-nums">
              {formatCurrency(statementData.incomeTotal, displayCurrency, numFmt)}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73]">
            Breakdown
          </h2>
          <table className="w-full text-[12px] border-collapse">
            <thead>
              <tr className="border-b border-[#C7C7CC] text-left text-[#6E6E73]">
                <th className="py-2 pr-3 font-semibold">Type</th>
                <th className="py-2 pr-3 text-right font-semibold">Entries</th>
                <th className="py-2 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5EA]">
              <tr>
                <td className="py-2 pr-3">Expenses</td>
                <td className="py-2 pr-3 text-right tabular-nums">{statementData.expenseCount}</td>
                <td className="py-2 text-right font-semibold tabular-nums">
                  {formatCurrency(statementData.expenseTotal, displayCurrency, numFmt)}
                </td>
              </tr>
              <tr>
                <td className="py-2 pr-3">Recurring</td>
                <td className="py-2 pr-3 text-right tabular-nums">{statementData.recurringCount}</td>
                <td className="py-2 text-right font-semibold tabular-nums">
                  {formatCurrency(statementData.recurringTotal, displayCurrency, numFmt)}
                </td>
              </tr>
              <tr>
                <td className="py-2 pr-3">Income</td>
                <td className="py-2 pr-3 text-right tabular-nums">{statementData.incomeCount}</td>
                <td className="py-2 text-right font-semibold text-[#34C759] tabular-nums">
                  {formatCurrency(statementData.incomeTotal, displayCurrency, numFmt)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="space-y-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73]">
            Transactions
          </h2>
          {statementRows.length === 0 ? (
            <p className="text-[12px] text-[#6E6E73]">No entries logged in {monthLabel}.</p>
          ) : (
            <table className="w-full text-[12px] border-collapse">
              <thead>
                <tr className="border-b border-[#C7C7CC] text-left text-[#6E6E73]">
                  <th className="py-2 pr-3 font-semibold">Date</th>
                  <th className="py-2 pr-3 font-semibold">Description</th>
                  <th className="py-2 pr-3 font-semibold">Type</th>
                  <th className="py-2 pr-3 font-semibold">Mode</th>
                  <th className="py-2 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5EA]">
                {statementRows.map((row, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-3 tabular-nums whitespace-nowrap">{row.date}</td>
                    <td className="py-2 pr-3">{row.description}</td>
                    <td className="py-2 pr-3">{row.type}</td>
                    <td className="py-2 pr-3">{row.mode}</td>
                    <td className="py-2 text-right font-semibold tabular-nums whitespace-nowrap">
                      {row.amount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* In-App Statement Preview & PDF Export Modal */}
      <BottomSheet
        open={statementOpen}
        onClose={() => setStatementOpen(false)}
        title={`Expense Statement · ${monthLabel}`}
        subtitle={`${statementRows.length} transactions this month`}
        maxWidthClass="sm:max-w-3xl"
        footer={
          <div className="grid grid-cols-3 gap-2 w-full">
            <button
              type="button"
              onClick={() => setStatementOpen(false)}
              className="apple-btn-secondary h-10 px-2 sm:px-4 text-[13px] sm:text-[14px] w-full whitespace-nowrap"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                setStatementOpen(false);
                window.setTimeout(() => window.print(), 120);
              }}
              className="apple-btn-secondary h-10 px-2 sm:px-4 text-[13px] sm:text-[14px] w-full whitespace-nowrap"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={() =>
                exportExpenseStatementPDF({
                  monthLabel,
                  generatedDate: formatDateDisplay(todayISO, dateFmt),
                  summaryCurrency: displayCurrency,
                  summaryCards: [
                    {
                      label: 'Daily Expenses',
                      value: formatCurrency(statementData.expenseTotal, displayCurrency, numFmt),
                    },
                    {
                      label: 'Recurring Paid',
                      value: formatCurrency(statementData.recurringTotal, displayCurrency, numFmt),
                    },
                    {
                      label: 'Total Spent',
                      value: formatCurrency(statementData.totalSpent, displayCurrency, numFmt),
                    },
                    {
                      label: 'Personal Income',
                      value: formatCurrency(statementData.incomeTotal, displayCurrency, numFmt),
                    },
                  ],
                  breakdownRows: [
                    {
                      label: 'Expenses',
                      count: String(statementData.expenseCount),
                      amount: formatCurrency(statementData.expenseTotal, displayCurrency, numFmt),
                    },
                    {
                      label: 'Recurring',
                      count: String(statementData.recurringCount),
                      amount: formatCurrency(statementData.recurringTotal, displayCurrency, numFmt),
                    },
                    {
                      label: 'Income',
                      count: String(statementData.incomeCount),
                      amount: formatCurrency(statementData.incomeTotal, displayCurrency, numFmt),
                    },
                  ],
                  rows: statementRows.map((r) => ({
                    date: r.date,
                    description: r.description,
                    type: r.type,
                    mode: r.mode,
                    amount: r.amount,
                  })),
                })
              }
              className="apple-btn-primary h-10 px-2 sm:px-4 text-[13px] sm:text-[14px] w-full whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span className="sm:hidden">Download</span>
              <span className="hidden sm:inline">Download PDF</span>
            </button>
          </div>
        }
      >
        <div className="rounded-[16px] bg-white text-[#1D1D1F] border border-[#E5E5EA] p-4 sm:p-5 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#E5E5EA] rounded-[12px] divide-y sm:divide-y-0 sm:divide-x divide-[#E5E5EA] text-[12px]">
            <div className="p-3">
              <p className="text-[#6E6E73]">Daily Expenses</p>
              <p className="mt-1 text-[13px] sm:text-[14px] font-semibold text-[#FF3B30] tabular-nums">
                {formatCurrency(statementData.expenseTotal, displayCurrency, numFmt)}
              </p>
            </div>
            <div className="p-3">
              <p className="text-[#6E6E73]">Recurring Paid</p>
              <p className="mt-1 text-[13px] sm:text-[14px] font-semibold text-[#AF52DE] tabular-nums">
                {formatCurrency(statementData.recurringTotal, displayCurrency, numFmt)}
              </p>
            </div>
            <div className="p-3">
              <p className="text-[#6E6E73]">Total Spent</p>
              <p className="mt-1 text-[13px] sm:text-[14px] font-semibold tabular-nums">
                {formatCurrency(statementData.totalSpent, displayCurrency, numFmt)}
              </p>
            </div>
            <div className="p-3">
              <p className="text-[#6E6E73]">Personal Income</p>
              <p className="mt-1 text-[13px] sm:text-[14px] font-semibold text-[#34C759] tabular-nums">
                {formatCurrency(statementData.incomeTotal, displayCurrency, numFmt)}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73]">
              Breakdown
            </h4>
            <div className="border border-[#E5E5EA] rounded-[10px] divide-y divide-[#E5E5EA] text-[12px]">
              {[
                {
                  label: 'Expenses',
                  count: statementData.expenseCount,
                  amount: formatCurrency(statementData.expenseTotal, displayCurrency, numFmt),
                  color: 'text-[#FF3B30]',
                },
                {
                  label: 'Recurring',
                  count: statementData.recurringCount,
                  amount: formatCurrency(statementData.recurringTotal, displayCurrency, numFmt),
                  color: 'text-[#AF52DE]',
                },
                {
                  label: 'Income',
                  count: statementData.incomeCount,
                  amount: formatCurrency(statementData.incomeTotal, displayCurrency, numFmt),
                  color: 'text-[#34C759]',
                },
              ].map((b) => (
                <div key={b.label} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <span className="font-medium text-[#1D1D1F]">{b.label}</span>
                    <span className="ml-2 text-[#6E6E73] tabular-nums">
                      ({b.count} {b.count === 1 ? 'entry' : 'entries'})
                    </span>
                  </div>
                  <span className={`font-semibold tabular-nums ${b.color}`}>{b.amount}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73]">
              Transactions
            </h4>
            {statementRows.length === 0 ? (
              <p className="py-4 text-center text-[13px] text-[#6E6E73]">
                No entries logged in {monthLabel}.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[12px] border-collapse">
                  <thead>
                    <tr className="border-b border-[#C7C7CC] text-left text-[#6E6E73]">
                      <th className="py-2 pr-3 font-semibold">Date</th>
                      <th className="py-2 pr-3 font-semibold">Description</th>
                      <th className="py-2 pr-3 font-semibold">Type</th>
                      <th className="py-2 pr-3 font-semibold">Mode</th>
                      <th className="py-2 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E5EA]">
                    {statementRows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-2 pr-3 tabular-nums whitespace-nowrap">{row.date}</td>
                        <td className="py-2 pr-3">{row.description}</td>
                        <td className="py-2 pr-3">{row.type}</td>
                        <td className="py-2 pr-3">{row.mode}</td>
                        <td
                          className={`py-2 text-right font-semibold tabular-nums whitespace-nowrap ${
                            row.isIncome ? 'text-[#34C759]' : 'text-[#1D1D1F]'
                          }`}
                        >
                          {row.amount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </BottomSheet>

      <ExpenseEntryModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingEntry(null);
          setEditingPlan(null);
        }}
        defaultType={modalDefaultType}
        editingEntry={editingEntry}
        editingPlan={editingPlan}
      />
    </div>
  );
};
