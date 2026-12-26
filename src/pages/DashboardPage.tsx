import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  Landmark,
  Plus,
  Repeat,
  Sparkles,
  TrendingUp,
  Wallet,
  WalletCards,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  computeDashboardSummary,
  convertCurrency,
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
  roundCurrency,
} from '../utils/calculations';
import { computeLendingDashboard } from '../utils/lending';
import { computePeopleDashboardMetrics } from '../utils/peopleModel';
import { EXPENSES_UPDATED_EVENT, loadExpenseEntries } from '../utils/expenseTracker';
import {
  buildUnifiedTransactions,
  UnifiedRowVisualKind,
  UnifiedTransactionRow,
} from '../utils/unifiedTransactions';
import { BottomSheet } from '../components/common/BottomSheet';

interface DashboardPageProps {
  onOpenAddTransaction: () => void;
  onOpenPerson: (personId: string) => void;
  onOpenAgreement: (agreementId: string, occurrenceId?: string) => void;
  onPreviewTransaction: (row: UnifiedTransactionRow) => void;
  onNavigateTab: (tab: 'people' | 'transactions' | 'expenses' | 'lending' | 'investments' | 'debts') => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onOpenAddTransaction,
  onOpenPerson,
  onOpenAgreement,
  onPreviewTransaction,
  onNavigateTab,
}) => {
  const {
    dataset,
    displayCurrency,
    dateFilter,
  } = useFinance();

  const todayISO = getTodayISO();

  const summary = useMemo(
    () => computeDashboardSummary(dataset, displayCurrency, dateFilter),
    [dataset, displayCurrency, dateFilter]
  );

  const peopleMetrics = useMemo(
    () => computePeopleDashboardMetrics(dataset, displayCurrency, todayISO),
    [dataset, displayCurrency, todayISO]
  );

  const lendingMetrics = useMemo(
    () => computeLendingDashboard(dataset, displayCurrency, todayISO).metrics,
    [dataset, displayCurrency, todayISO]
  );

  const netWorth = useMemo(() => {
    const receivables = peopleMetrics.totalReceivables;
    const lending = lendingMetrics.activePrincipalTotal;
    const investments = summary.investmentMetrics.totalCurrentValue;
    const payables = peopleMetrics.totalPayables;
    const debts = summary.debtMetrics.remainingLiabilities;
    const totalAssets = roundCurrency(receivables + lending + investments);
    const totalLiabilities = roundCurrency(payables + debts);
    return {
      receivables,
      lending,
      investments,
      payables,
      debts,
      totalAssets,
      totalLiabilities,
      total: roundCurrency(totalAssets - totalLiabilities),
    };
  }, [
    peopleMetrics.totalReceivables,
    peopleMetrics.totalPayables,
    lendingMetrics.activePrincipalTotal,
    summary.investmentMetrics.totalCurrentValue,
    summary.debtMetrics.remainingLiabilities,
  ]);

  const upcomingNext7Days = useMemo(() => {
    const [y, m, d] = todayISO.split('-').map(Number);
    const endDate = new Date(y, m - 1, d + 7);
    const next7DaysISO = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}`;
    return peopleMetrics.upcomingFeed.filter((item) => {
      if (item.status === 'Paid' || item.status === 'Skipped') return false;
      if (item.remainingAmount <= 0.01) return false;
      const due = (item.dueDate || '').slice(0, 10);
      return Boolean(due) && due >= todayISO && due <= next7DaysISO;
    });
  }, [peopleMetrics.upcomingFeed, todayISO]);

  const [expenseTick, setExpenseTick] = useState(0);
  useEffect(() => {
    const sync = () => setExpenseTick((t) => t + 1);
    window.addEventListener(EXPENSES_UPDATED_EVENT, sync);
    return () => window.removeEventListener(EXPENSES_UPDATED_EVENT, sync);
  }, []);

  const recentUnified7 = useMemo(
    () =>
      buildUnifiedTransactions(dataset, dataset.settings.dateFormat)
        .filter((row) => row.status === 'Active')
        .slice(0, 7),
    [dataset, dataset.settings.dateFormat, expenseTick]
  );

  const expenseBreakdown = useMemo(() => {
    const monthPrefix = todayISO.slice(0, 7);
    const rates = dataset.settings.exchangeRatesToINR;
    const items = loadExpenseEntries();
    let daily = 0;
    let recurring = 0;
    let income = 0;
    for (const item of items) {
      if (!item.date || item.date.slice(0, 7) !== monthPrefix) continue;
      const amt = convertCurrency(item.amount, item.currency, displayCurrency, rates);
      if (item.type === 'income') income += amt;
      else if (item.type === 'recurring') recurring += amt;
      else daily += amt;
    }
    return {
      daily: roundCurrency(daily),
      recurring: roundCurrency(recurring),
      income: roundCurrency(income),
      totalSpent: roundCurrency(daily + recurring),
    };
  }, [todayISO, displayCurrency, dataset.settings.exchangeRatesToINR, expenseTick]);

  // Subtle count-up animation for main financial figure
  const [animatedTotal, setAnimatedTotal] = useState(peopleMetrics.totalReceivables);
  useEffect(() => {
    const target = peopleMetrics.totalReceivables;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setAnimatedTotal(target);
      return;
    }
    const startVal = 0;
    const duration = 380;
    const startTime = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setAnimatedTotal(startVal + (target - startVal) * eased);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [peopleMetrics.totalReceivables]);

  const [hoveredSliceKey, setHoveredSliceKey] = useState<string | null>(null);
  const [netWorthOpen, setNetWorthOpen] = useState(false);

  const chartData = useMemo(() => {
    const sorted = peopleMetrics.activeSummaries
      .filter((p) => p.receivableOutstandingDisplay > 0)
      .sort((a, b) => b.receivableOutstandingDisplay - a.receivableOutstandingDisplay);

    if (sorted.length <= 6) {
      return sorted.map((p, idx) => ({
        keyId: `${p.person.id || 'person'}-${idx}`,
        name: p.person.name || 'Unnamed',
        outstanding: p.receivableOutstandingDisplay,
        personId: p.person.id,
      }));
    }

    const topFive = sorted.slice(0, 5).map((p, idx) => ({
      keyId: `${p.person.id || 'person'}-${idx}`,
      name: p.person.name || 'Unnamed',
      outstanding: p.receivableOutstandingDisplay,
      personId: p.person.id,
    }));
    const restSum = sorted.slice(5).reduce((acc, p) => acc + p.receivableOutstandingDisplay, 0);
    return [
      ...topFive,
      {
        keyId: 'others',
        name: 'Others',
        outstanding: restSum,
        personId: '',
      },
    ];
  }, [peopleMetrics.activeSummaries]);

  const PIE_PALETTE = [
    { start: '#007AFF', end: '#007AFF', dot: '#007AFF' },
    { start: '#30B0C7', end: '#30B0C7', dot: '#30B0C7' },
    { start: '#5856D6', end: '#5856D6', dot: '#5856D6' },
    { start: '#34C759', end: '#34C759', dot: '#34C759' },
    { start: '#FF9F0A', end: '#FF9F0A', dot: '#FF9F0A' },
    { start: '#8E8E93', end: '#8E8E93', dot: '#8E8E93' },
  ];

  const pieSlices = useMemo(() => {
    const total = chartData.reduce((acc, item) => acc + item.outstanding, 0);
    if (total <= 0) return [];

    const cx = 100;
    const cy = 100;
    const r = 68;
    const strokeW = 20;
    const capHalfDeg = ((strokeW / 2) / r) * (180 / Math.PI); // ~8.43 deg per rounded end
    const visualGapDeg = 5.5; // crisp visible separation between rounded ends
    const minSlotDeg = 2 * capHalfDeg + visualGapDeg + 3; // guarantees >= 3 deg arc even for tiny slices

    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const polar = (deg: number) => ({
      x: cx + r * Math.cos(toRad(deg)),
      y: cy + r * Math.sin(toRad(deg)),
    });

    const n = chartData.length;
    const reservedTotal = n > 1 ? n * minSlotDeg : 360;
    const remainingDeg = Math.max(0, 360 - reservedTotal);

    let currentAngle = -90;
    return chartData.map((item, idx) => {
      const share = item.outstanding / total;
      const pct = share * 100;
      const slotSweep = n === 1 ? 360 : minSlotDeg + share * remainingDeg;
      const inset = capHalfDeg + visualGapDeg / 2;
      const drawStart = currentAngle + inset;
      const drawEnd = currentAngle + slotSweep - inset;
      const drawSweep = Math.max(1, drawEnd - drawStart);
      currentAngle += slotSweep;

      const startPt = polar(drawStart);
      const endPt = polar(drawEnd);
      const largeArc = drawSweep > 180 ? 1 : 0;
      const d = `M ${startPt.x.toFixed(2)} ${startPt.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${endPt.x.toFixed(2)} ${endPt.y.toFixed(2)}`;
      const palette = PIE_PALETTE[idx % PIE_PALETTE.length];

      return {
        ...item,
        pct,
        d,
        startPt,
        endPt,
        palette,
        gradId: `recv-grad-${idx}`,
      };
    });
  }, [chartData]);

  const activeSlice = useMemo(
    () => pieSlices.find((s) => s.keyId === hoveredSliceKey) || null,
    [pieSlices, hoveredSliceKey]
  );

  const rowVisual = (kind: UnifiedRowVisualKind) => {
    switch (kind) {
      case 'Expense':
      case 'AgreementBorrowing':
      case 'Debt':
        return {
          icon:
            kind === 'Debt' ? (
              <Landmark className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" />
            ) : kind === 'AgreementBorrowing' ? (
              <ArrowDownLeft className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" />
            ) : (
              <ArrowUpRight className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" />
            ),
          bg: 'bg-[#FF3B30]/10 dark:bg-[#FF453A]/15',
          color: 'text-[#FF3B30] dark:text-[#FF453A]',
        };
      case 'Recurring':
        return {
          icon: <Repeat className="w-4 h-4 text-[#AF52DE] dark:text-[#BF5AF2]" />,
          bg: 'bg-[#AF52DE]/10 dark:bg-[#BF5AF2]/15',
          color: 'text-[#FF3B30] dark:text-[#FF453A]',
        };
      case 'Lending':
        return {
          icon: <ArrowUpRight className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />,
          bg: 'bg-[#007AFF]/10 dark:bg-[#0A84FF]/15',
          color: 'text-[#1D1D1F] dark:text-[#F5F5F7]',
        };
      case 'Borrowing':
        return {
          icon: <ArrowDownLeft className="w-4 h-4 text-[#FF9F0A]" />,
          bg: 'bg-[#FF9F0A]/12 dark:bg-[#FF9F0A]/15',
          color: 'text-[#FF9F0A]',
        };
      case 'AgreementLending':
        return {
          icon: <ArrowUpRight className="w-4 h-4 text-[#34C759] dark:text-[#30D158]" />,
          bg: 'bg-[#34C759]/10 dark:bg-[#30D158]/15',
          color: 'text-[#34C759] dark:text-[#30D158]',
        };
      case 'Repayment':
      case 'Income':
        return {
          icon: <ArrowDownLeft className="w-4 h-4 text-[#34C759] dark:text-[#30D158]" />,
          bg: 'bg-[#34C759]/10 dark:bg-[#30D158]/15',
          color: 'text-[#34C759] dark:text-[#30D158]',
        };
      case 'Interest Earned':
        return {
          icon: <TrendingUp className="w-4 h-4 text-[#30B0C7] dark:text-[#64D2FF]" />,
          bg: 'bg-[#30B0C7]/12 dark:bg-[#64D2FF]/15',
          color: 'text-[#007AFF] dark:text-[#0A84FF]',
        };
      case 'Investment':
        return {
          icon: <ChartNoAxesCombined className="w-4 h-4 text-[#5856D6] dark:text-[#5E5CE6]" />,
          bg: 'bg-[#5856D6]/10 dark:bg-[#5E5CE6]/15',
          color: 'text-[#5856D6] dark:text-[#5E5CE6]',
        };
      default:
        return {
          icon: <Sparkles className="w-4 h-4 text-[#FF9F0A]" />,
          bg: 'bg-[#FF9F0A]/12 dark:bg-[#FF9F0A]/15',
          color: 'text-[#FF9F0A]',
        };
    }
  };

  const numFmt = dataset.settings.numberFormat;

  const greetingText = useMemo(() => {
    const hour = new Date().getHours();
    const salutation =
      hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';
    const userName = dataset.settings.userName?.trim();
    return userName ? `${salutation}, ${userName} 👋` : `${salutation} 👋`;
  }, [dataset.settings.userName]);

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Greeting + Hero Card: Total Receivables */}
      <div className="space-y-3">
        <p className="text-[20px] sm:text-[22px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
          {greetingText}
        </p>

        <div className="apple-card p-6 sm:p-7 flex flex-col justify-between">
          <div>
            <p className="text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D]">
              Total Receivables
            </p>

            <p className="mt-2 text-[34px] sm:text-[42px] font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums leading-tight">
              {formatCurrency(animatedTotal, displayCurrency, numFmt)}
            </p>

            <div className="mt-2.5 flex flex-wrap items-center gap-2.5 text-[12px] text-[#86868B] dark:text-[#8E8E93]">
              <span className="tabular-nums">{peopleMetrics.activeSummaries.length} people</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#34C759] dark:text-[#30D158] font-medium inline-flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" />
                Consolidated at live rate
              </span>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-[#E5E5EA] dark:border-[#38383A] grid grid-cols-2 sm:grid-cols-3 gap-4 items-center">
            <div>
              <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">INR Receivables</p>
              <p className="mt-0.5 text-[16px] sm:text-[17px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                {formatCurrency(peopleMetrics.inrReceivablesNative, 'INR', numFmt)}
              </p>
            </div>
            <div>
              <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">USD Receivables</p>
              <p className="mt-0.5 text-[16px] sm:text-[17px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                {formatCurrency(peopleMetrics.usdReceivablesNative, 'USD', 'en-US')}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1 sm:flex sm:justify-end">
              <button
                type="button"
                onClick={onOpenAddTransaction}
                className="apple-btn-primary w-full sm:w-auto"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Add New Entry</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Financial Summary Cards + Receivables by Person */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-stretch">
        <button
          type="button"
          onClick={() => onNavigateTab('debts')}
          className="lg:col-span-3 text-left apple-card p-5 hover:border-[#007AFF]/45 dark:hover:border-[#0A84FF]/45 transition flex flex-col justify-between active:scale-[0.99]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D]">
              Outstanding Debts
            </span>
            <span className="h-8 w-8 rounded-full bg-[#FF3B30]/10 dark:bg-[#FF453A]/15 flex items-center justify-center shrink-0">
              <Landmark className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" />
            </span>
          </div>
          <div className="mt-4">
            <p className="text-[20px] xl:text-[22px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
              {formatCurrency(summary.debtMetrics.remainingLiabilities, displayCurrency, numFmt)}
            </p>
            <p className="mt-1 text-[12px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
              {summary.debtMetrics.count} active liabilities
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('investments')}
          className="lg:col-span-3 text-left apple-card p-5 hover:border-[#007AFF]/45 dark:hover:border-[#0A84FF]/45 transition flex flex-col justify-between active:scale-[0.99]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D]">
              Investments
            </span>
            <span className="h-8 w-8 rounded-full bg-[#34C759]/10 dark:bg-[#30D158]/15 flex items-center justify-center shrink-0">
              <ChartNoAxesCombined className="w-4 h-4 text-[#34C759] dark:text-[#30D158]" />
            </span>
          </div>
          <div className="mt-4">
            <p className="text-[20px] xl:text-[22px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
              {formatCurrency(summary.investmentMetrics.totalCurrentValue, displayCurrency, numFmt)}
            </p>
            <p className="mt-1 text-[12px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
              {summary.investmentMetrics.count} holdings · P/L{' '}
              <span
                className={
                  summary.investmentMetrics.profitLoss >= 0
                    ? 'text-[#34C759] dark:text-[#30D158] font-medium'
                    : 'text-[#FF3B30] dark:text-[#FF453A] font-medium'
                }
              >
                {formatCurrency(summary.investmentMetrics.profitLoss, displayCurrency, numFmt)}
              </span>
            </p>
          </div>
        </button>

        {/* Person Receivables Distribution Chart */}
        <div className="sm:col-span-2 lg:col-span-6 apple-card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Receivables by Person
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('people')}
              className="text-[13px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 transition"
            >
              View all
            </button>
          </div>

          {pieSlices.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-8 text-[13px] text-[#86868B] dark:text-[#8E8E93]">
              No outstanding balances yet.
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-4 pt-2 pb-1">
              <div className="relative w-44 h-44 flex items-center justify-center">
                <svg
                  viewBox="0 0 200 200"
                  className="w-full h-full"
                  role="img"
                  aria-label="Receivables by Person pie chart"
                >
                  <defs>
                    {pieSlices.map((slice) => (
                      <linearGradient
                        key={slice.gradId}
                        id={slice.gradId}
                        gradientUnits="userSpaceOnUse"
                        x1={slice.startPt.x}
                        y1={slice.startPt.y}
                        x2={slice.endPt.x}
                        y2={slice.endPt.y}
                      >
                        <stop offset="0%" stopColor={slice.palette.start} />
                        <stop offset="100%" stopColor={slice.palette.end} />
                      </linearGradient>
                    ))}
                  </defs>

                  <circle
                    cx="100"
                    cy="100"
                    r="68"
                    fill="none"
                    className="stroke-[#EFEFF4] dark:stroke-[#2C2C2E]"
                    strokeWidth="20"
                  />

                  {pieSlices.length === 1 ? (
                    <circle
                      cx="100"
                      cy="100"
                      r="68"
                      fill="none"
                      stroke={`url(#${pieSlices[0].gradId})`}
                      strokeWidth={hoveredSliceKey === pieSlices[0].keyId ? 22 : 20}
                      className="transition-all duration-200 cursor-pointer"
                      onMouseEnter={() => setHoveredSliceKey(pieSlices[0].keyId)}
                      onMouseLeave={() => setHoveredSliceKey(null)}
                      onClick={() => {
                        if (pieSlices[0].personId) {
                          onOpenPerson(pieSlices[0].personId);
                        } else {
                          onNavigateTab('people');
                        }
                      }}
                    />
                  ) : (
                    pieSlices.map((slice) => {
                      const isDimmed = Boolean(hoveredSliceKey && hoveredSliceKey !== slice.keyId);
                      return (
                        <path
                          key={slice.keyId}
                          d={slice.d}
                          fill="none"
                          stroke={`url(#${slice.gradId})`}
                          strokeWidth={hoveredSliceKey === slice.keyId ? 22 : 20}
                          strokeLinecap="round"
                          opacity={isDimmed ? 0.28 : 1}
                          className="transition-all duration-200 cursor-pointer"
                          onMouseEnter={() => setHoveredSliceKey(slice.keyId)}
                          onMouseLeave={() => setHoveredSliceKey(null)}
                          onClick={() => {
                            if (slice.personId) {
                              onOpenPerson(slice.personId);
                            } else {
                              onNavigateTab('people');
                            }
                          }}
                        />
                      );
                    })
                  )}
                </svg>

                {activeSlice && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                    <span className="text-[11px] font-medium text-[#86868B] dark:text-[#8E8E93] truncate max-w-[96px]">
                      {activeSlice.name}
                    </span>
                    <span className="text-[12px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mt-0.5">
                      {formatCurrency(activeSlice.outstanding, displayCurrency, numFmt)}
                    </span>
                    <span className="text-[11px] font-medium text-[#007AFF] dark:text-[#0A84FF] tabular-nums">
                      {Math.round(activeSlice.pct)}%
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 max-w-xs px-2">
                {pieSlices.map((slice) => {
                  const firstWord = slice.name.split(/\s+/)[0] || slice.name;
                  const shortLabel =
                    slice.name.length <= 12
                      ? slice.name
                      : firstWord.length <= 12
                      ? firstWord
                      : `${firstWord.slice(0, 11)}…`;
                  const isActive = hoveredSliceKey === slice.keyId;
                  return (
                    <button
                      key={slice.keyId}
                      type="button"
                      onMouseEnter={() => setHoveredSliceKey(slice.keyId)}
                      onMouseLeave={() => setHoveredSliceKey(null)}
                      onClick={() => {
                        if (slice.personId) {
                          onOpenPerson(slice.personId);
                        } else {
                          onNavigateTab('people');
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 text-[12px] transition ${
                        isActive
                          ? 'text-[#1D1D1F] dark:text-[#F5F5F7] font-semibold'
                          : 'text-[#6E6E73] dark:text-[#98989D] font-normal hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: slice.palette.dot }}
                      />
                      <span>{shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Net Worth */}
      <button
        type="button"
        onClick={() => setNetWorthOpen(true)}
        className="w-full text-left apple-card p-5 sm:p-6 hover:border-[#007AFF]/45 dark:hover:border-[#0A84FF]/45 transition active:scale-[0.99]"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D]">
              Net Worth
            </p>
            <p
              className={`mt-1.5 text-[28px] sm:text-[32px] font-semibold tracking-[-0.02em] tabular-nums leading-tight ${
                netWorth.total < 0
                  ? 'text-[#FF3B30] dark:text-[#FF453A]'
                  : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
              }`}
            >
              {formatCurrency(netWorth.total, displayCurrency, numFmt)}
            </p>
          </div>

          <span className="h-9 w-9 rounded-full bg-[#007AFF]/10 dark:bg-[#0A84FF]/15 flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />
          </span>
        </div>
      </button>

      {/* Net Worth Breakdown Modal */}
      <BottomSheet
        open={netWorthOpen}
        onClose={() => setNetWorthOpen(false)}
        title="Net Worth"
      >
        <div className="space-y-4">
          <div className="apple-card-sm p-4 text-center">
            <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93]">
              Total Net Worth
            </p>
            <p
              className={`mt-1 text-[28px] font-semibold tracking-[-0.02em] tabular-nums ${
                netWorth.total < 0
                  ? 'text-[#FF3B30] dark:text-[#FF453A]'
                  : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
              }`}
            >
              {formatCurrency(netWorth.total, displayCurrency, numFmt)}
            </p>
          </div>

          <div className="apple-card-sm px-4 divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Receivables
              </span>
              <span className="text-[14px] font-semibold text-[#34C759] dark:text-[#30D158] tabular-nums">
                {formatCurrency(netWorth.receivables, displayCurrency, numFmt)}
              </span>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Lending
              </span>
              <span className="text-[14px] font-semibold text-[#34C759] dark:text-[#30D158] tabular-nums">
                {formatCurrency(netWorth.lending, displayCurrency, numFmt)}
              </span>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Investments
              </span>
              <span className="text-[14px] font-semibold text-[#34C759] dark:text-[#30D158] tabular-nums">
                {formatCurrency(netWorth.investments, displayCurrency, numFmt)}
              </span>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Payables
              </span>
              <span className="text-[14px] font-semibold text-[#FF3B30] dark:text-[#FF453A] tabular-nums">
                {formatCurrency(netWorth.payables, displayCurrency, numFmt)}
              </span>
            </div>
            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                Debts
              </span>
              <span className="text-[14px] font-semibold text-[#FF3B30] dark:text-[#FF453A] tabular-nums">
                {formatCurrency(netWorth.debts, displayCurrency, numFmt)}
              </span>
            </div>
          </div>
        </div>
      </BottomSheet>

      {/* Expenses Summary Card */}
      <button
        type="button"
        onClick={() => onNavigateTab('expenses')}
        className="w-full text-left apple-card p-5 sm:p-6 hover:border-[#FF9500]/45 dark:hover:border-[#FF9F0A]/45 transition active:scale-[0.99]"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D]">
              Expenses · {new Date().toLocaleDateString([], { month: 'short' })}
            </p>
            <p className="mt-1 text-[24px] sm:text-[26px] font-semibold tracking-[-0.02em] tabular-nums leading-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
              {formatCurrency(expenseBreakdown.totalSpent, displayCurrency, numFmt)}
            </p>
          </div>
          <span className="h-9 w-9 rounded-full bg-[#FF9500]/12 dark:bg-[#FF9F0A]/18 flex items-center justify-center shrink-0">
            <WalletCards className="w-4 h-4 text-[#FF9500] dark:text-[#FF9F0A]" />
          </span>
        </div>

        <div className="mt-4 pt-3.5 border-t border-[#E5E5EA]/80 dark:border-[#38383A]/80 grid grid-cols-3 gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">Daily</p>
            <p className="mt-0.5 text-[13px] sm:text-[14px] font-semibold text-[#FF3B30] dark:text-[#FF453A] tabular-nums truncate">
              {formatCurrency(expenseBreakdown.daily, displayCurrency, numFmt)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">Recurring</p>
            <p className="mt-0.5 text-[13px] sm:text-[14px] font-semibold text-[#AF52DE] dark:text-[#BF5AF2] tabular-nums truncate">
              {formatCurrency(expenseBreakdown.recurring, displayCurrency, numFmt)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">Income</p>
            <p className="mt-0.5 text-[13px] sm:text-[14px] font-semibold text-[#34C759] dark:text-[#30D158] tabular-nums truncate">
              {formatCurrency(expenseBreakdown.income, displayCurrency, numFmt)}
            </p>
          </div>
        </div>
      </button>

      {/* Upcoming Payments (next 7 days only) */}
      {upcomingNext7Days.length > 0 && (
        <div className="apple-card p-5 sm:p-6 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />
              <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                Upcoming Payments
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('people')}
              className="text-[13px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 transition"
            >
              People
            </button>
          </div>

          <div className="divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
            {upcomingNext7Days.map((item) => {
              const isLend = item.direction === 'Lending';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenAgreement(item.agreementId, item.id)}
                  className="w-full py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3 text-left hover:bg-[#F5F5F7]/70 dark:hover:bg-[#2C2C2E]/60 px-2.5 -mx-2.5 rounded-[12px] transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 ${
                        isLend
                          ? 'bg-[#34C759]/10 dark:bg-[#30D158]/15'
                          : 'bg-[#FF3B30]/10 dark:bg-[#FF453A]/15'
                      }`}
                    >
                      {isLend ? (
                        <ArrowUpRight className="w-4 h-4 text-[#34C759] dark:text-[#30D158]" />
                      ) : (
                        <ArrowDownLeft className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {item.agreementTitle}
                      </p>
                      <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] truncate">
                        {item.personName} · {item.direction}
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p
                      className={`text-[14px] font-semibold tabular-nums ${
                        isLend
                          ? 'text-[#34C759] dark:text-[#30D158]'
                          : 'text-[#FF3B30] dark:text-[#FF453A]'
                      }`}
                    >
                      {formatCurrency(item.remainingAmount, item.currency, numFmt)}
                    </p>
                    <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                      Due {formatDateDisplay(item.dueDate, dataset.settings.dateFormat)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Recent Activity (last 7 transactions from Transactions page) */}
      <div className="apple-card p-5 sm:p-6">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
            Recent Activity
          </h3>
          <button
            type="button"
            onClick={() => onNavigateTab('transactions')}
            className="text-[13px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 transition"
          >
            All transactions
          </button>
        </div>

        {recentUnified7.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-[#86868B] dark:text-[#8E8E93]">
            No transactions yet.
          </p>
        ) : (
          <div className="divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
            {recentUnified7.map((row) => {
              const vis = rowVisual(row.visualKind);
              return (
                <button
                  key={row.rowKey}
                  type="button"
                  onClick={() => onPreviewTransaction(row)}
                  className="w-full py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3 text-left hover:bg-[#F5F5F7]/70 dark:hover:bg-[#2C2C2E]/60 px-2.5 -mx-2.5 rounded-[12px] transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`h-9 w-9 rounded-full ${vis.bg} flex items-center justify-center shrink-0`}
                    >
                      {vis.icon}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {row.title}
                      </p>
                      {row.subtitle && (
                        <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] truncate">
                          {row.subtitle}
                        </p>
                      )}
                    </div>
                  </div>

                  <span className={`text-[14px] font-semibold tabular-nums shrink-0 ${vis.color}`}>
                    {row.sign}
                    {formatCurrency(row.amount, row.currency, numFmt)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
