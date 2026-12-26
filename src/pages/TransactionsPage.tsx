import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  ChartNoAxesCombined,
  Edit3,
  Landmark,
  MoreVertical,
  Plus,
  Repeat,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { Transaction } from '../types/finance';
import {
  convertCurrency,
  formatCurrency,
  formatDateDisplay,
  getTransactionDisplayTitle,
  roundCurrency,
} from '../utils/calculations';
import { isLendingModulePerson } from '../utils/lending';
import { EXPENSES_UPDATED_EVENT } from '../utils/expenseTracker';
import {
  buildUnifiedTransactions,
  UnifiedRowVisualKind,
  UnifiedTransactionRow,
} from '../utils/unifiedTransactions';
import { BottomSheet } from '../components/common/BottomSheet';

interface TransactionsPageProps {
  onAddTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onSelectPerson: (personId: string) => void;
  onPreviewTransaction: (row: UnifiedTransactionRow) => void;
}

export const TransactionsPage: React.FC<TransactionsPageProps> = ({
  onAddTransaction,
  onEditTransaction,
  onPreviewTransaction,
}) => {
  const { dataset, displayCurrency, performSyncAction } = useFinance();
  const [typeFilter, setTypeFilter] = useState('all');
  const [personFilter, setPersonFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('Active');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [confirmTx, setConfirmTx] = useState<{
    tx: Transaction;
    action: 'reverseTransaction' | 'archiveTransaction';
  } | null>(null);
  const [openMenuTxId, setOpenMenuTxId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const activeFilterCount =
    (personFilter !== 'all' ? 1 : 0) +
    (typeFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'Active' ? 1 : 0);

  const resetFilters = () => {
    setPersonFilter('all');
    setTypeFilter('all');
    setStatusFilter('Active');
  };

  const totalExpensesPaid = useMemo(() => {
    const rates = dataset.settings.exchangeRatesToINR;
    let total = 0;
    for (const t of dataset.transactions) {
      if (t.status !== 'Active' || t.transactionType !== 'Expense') continue;
      total += convertCurrency(t.amount, t.currency, displayCurrency, rates);
    }
    return roundCurrency(total);
  }, [dataset.transactions, displayCurrency, dataset.settings.exchangeRatesToINR]);

  const hasAnyExpenses = useMemo(
    () => dataset.transactions.some((t) => t.status === 'Active' && t.transactionType === 'Expense'),
    [dataset.transactions]
  );

  const numFmt = dataset.settings.numberFormat;
  const dateFmt = dataset.settings.dateFormat;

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

  const [expenseTick, setExpenseTick] = useState(0);
  useEffect(() => {
    const sync = () => setExpenseTick((t) => t + 1);
    window.addEventListener(EXPENSES_UPDATED_EVENT, sync);
    return () => window.removeEventListener(EXPENSES_UPDATED_EVENT, sync);
  }, []);

  const allEntries = useMemo(
    () => buildUnifiedTransactions(dataset, dateFmt),
    [dataset, dateFmt, expenseTick]
  );

  const filtered = useMemo(() => {
    return allEntries.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (typeFilter !== 'all' && row.filterType !== typeFilter) return false;
      if (personFilter === '__personal__' && row.personId) return false;
      if (personFilter !== 'all' && personFilter !== '__personal__' && row.personId !== personFilter) {
        return false;
      }
      return true;
    });
  }, [allEntries, statusFilter, typeFilter, personFilter]);

  const groupedByDate = useMemo(() => {
    const map = new Map<string, { dateKey: string; label: string; rows: typeof filtered }>();
    for (const row of filtered) {
      const existing = map.get(row.dateGroupKey);
      if (existing) {
        existing.rows.push(row);
      } else {
        map.set(row.dateGroupKey, {
          dateKey: row.dateGroupKey,
          label: row.displayDate,
          rows: [row],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.dateKey === 'undated' && b.dateKey !== 'undated') return 1;
      if (b.dateKey === 'undated' && a.dateKey !== 'undated') return -1;
      return b.dateKey.localeCompare(a.dateKey);
    });
  }, [filtered]);

  const handleConfirmRemoval = async () => {
    if (!confirmTx) return;
    setBusy(true);
    const ok = await performSyncAction(
      confirmTx.action,
      { id: confirmTx.tx.id },
      `${confirmTx.action === 'reverseTransaction' ? 'Reversed' : 'Archived'} transaction`
    );
    setBusy(false);
    if (ok) setConfirmTx(null);
  };

  const filterTypeOptions = useMemo(() => {
    const set = new Set<string>([
      'Lending',
      'Borrowing',
      'Repayment',
      'Expense',
      'Recurring',
      'Income',
      'Interest Earned',
      'Interest Adjustment',
      'Investment',
      'Debt',
      ...dataset.lists.transactionTypes,
    ]);
    return Array.from(set);
  }, [dataset.lists.transactionTypes]);

  return (
    <div className="space-y-4">
      {/* Records count + Filter + Add Transaction on the same line */}
      <div className="flex items-center justify-between gap-2.5">
        <p className="text-[13px] font-medium text-[#86868B] dark:text-[#8E8E93] tabular-nums shrink-0">
          {filtered.length} records
        </p>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setFilterMenuOpen(true)}
            aria-label="Open filters"
            aria-expanded={filterMenuOpen}
            className={`h-9 inline-flex items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition whitespace-nowrap active:scale-[0.98] ${
              filterMenuOpen || activeFilterCount > 0
                ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/18 border-[#007AFF]/35 dark:border-[#0A84FF]/40 text-[#007AFF] dark:text-[#0A84FF]'
                : 'apple-btn-secondary-sm'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className="h-4 min-w-[16px] px-1 rounded-full bg-[#007AFF] dark:bg-[#0A84FF] text-white text-[10px] font-semibold inline-flex items-center justify-center tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onAddTransaction}
            className="apple-btn-primary-sm"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Add Transaction</span>
          </button>
        </div>
      </div>

      {/* Expense Summary */}
      {hasAnyExpenses && (
        <div className="apple-card-sm p-4 sm:p-5">
          <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93]">
            Total Expenses
          </p>
          <p className="mt-1 text-[22px] font-semibold tracking-tight text-[#FF3B30] dark:text-[#FF453A] tabular-nums">
            {formatCurrency(totalExpensesPaid, displayCurrency, numFmt)}
          </p>
        </div>
      )}

      {/* Date-grouped Transaction List */}
      {groupedByDate.length === 0 ? (
        <div className="apple-card px-4 sm:px-5 py-10 text-center text-[14px] text-[#86868B] dark:text-[#8E8E93]">
          No transactions found.
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByDate.map((group) => (
            <section key={group.dateKey} className="space-y-2">
              <h3 className="px-1 text-[13px] font-semibold text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                {group.label}
              </h3>

              <div className="apple-card px-4 sm:px-5 py-1 divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
                {group.rows.map((row) => {
                  const vis = rowVisual(row.visualKind);
                  const menuOpen = openMenuTxId === row.rowKey;

                  return (
                    <div
                      key={row.rowKey}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => onPreviewTransaction(row)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer hover:opacity-85 transition"
                      >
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
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[14px] font-semibold tabular-nums ${
                            row.status !== 'Active'
                              ? 'line-through text-[#86868B] dark:text-[#8E8E93]'
                              : vis.color
                          }`}
                        >
                          {row.sign}
                          {formatCurrency(row.amount, row.currency, numFmt)}
                        </span>

                        {row.rawTx && row.status === 'Active' && (
                          <div className="relative">
                            <button
                              type="button"
                              onClick={() => setOpenMenuTxId(menuOpen ? null : row.rowKey)}
                              className="apple-btn-icon h-8 w-8"
                              aria-label="Transaction actions"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>

                            {menuOpen && (
                              <>
                                <div
                                  className="fixed inset-0 z-20"
                                  onClick={() => setOpenMenuTxId(null)}
                                  aria-hidden="true"
                                />
                                <div className="absolute right-0 top-full mt-1.5 w-40 max-w-[calc(100vw-2rem)] rounded-[16px] lg-floating border p-1.5 z-30 space-y-0.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuTxId(null);
                                      onEditTransaction(row.rawTx!);
                                    }}
                                    className="w-full px-3 py-2 rounded-[10px] text-left text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] flex items-center gap-2.5 transition"
                                  >
                                    <Edit3 className="w-3.5 h-3.5 text-[#6E6E73] dark:text-[#98989D]" />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuTxId(null);
                                      setConfirmTx({ tx: row.rawTx!, action: 'reverseTransaction' });
                                    }}
                                    className="w-full px-3 py-2 rounded-[10px] text-left text-[13px] font-medium text-[#FF9F0A] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] flex items-center gap-2.5 transition"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Reverse</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuTxId(null);
                                      setConfirmTx({ tx: row.rawTx!, action: 'archiveTransaction' });
                                    }}
                                    className="w-full px-3 py-2 rounded-[10px] text-left text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] flex items-center gap-2.5 transition"
                                  >
                                    <Archive className="w-3.5 h-3.5" />
                                    <span>Archive</span>
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Confirmation Dialog for Reversal / Archival */}
      <BottomSheet
        open={Boolean(confirmTx)}
        onClose={() => setConfirmTx(null)}
        title={
          confirmTx?.action === 'reverseTransaction'
            ? 'Reverse Transaction?'
            : 'Archive Transaction?'
        }
        subtitle="Audit history is preserved in your local Activity Log."
        footer={
          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmTx(null)}
              className="apple-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmRemoval}
              className="apple-btn-danger"
            >
              {busy ? 'Updating...' : 'Confirm'}
            </button>
          </div>
        }
      >
        {confirmTx && (
          <p className="text-[14px] leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7]">
            This will mark{' '}
            <strong>
              {getTransactionDisplayTitle(
                confirmTx.tx,
                dataset.emiPlans,
                dataset.emiSchedule,
                dataset.transactions
              )}
            </strong>{' '}
            ({formatCurrency(confirmTx.tx.amount, confirmTx.tx.currency, numFmt)}) for{' '}
            <strong>{confirmTx.tx.personName}</strong> as{' '}
            <strong>
              {confirmTx.action === 'reverseTransaction' ? 'Reversed' : 'Archived'}
            </strong>{' '}
            and recalculate outstanding balances.
          </p>
        )}
      </BottomSheet>
      {/* Filters Bottom Sheet */}
      <BottomSheet
        open={filterMenuOpen}
        onClose={() => setFilterMenuOpen(false)}
        title="Filters"
        footer={
          <div className="flex items-center gap-2.5">
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="apple-btn-secondary flex-1"
              >
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={() => setFilterMenuOpen(false)}
              className="apple-btn-primary flex-1"
            >
              Done
            </button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="apple-label">Person / Account</label>
            <select
              aria-label="Filter by person"
              value={personFilter}
              onChange={(e) => setPersonFilter(e.target.value)}
              className="apple-input cursor-pointer"
            >
              <option value="all">All People &amp; Accounts</option>
              <option value="__personal__">Personal / Other</option>
              {dataset.people
                .filter((p) => !isLendingModulePerson(p))
                .map((p, idx) => (
                  <option key={`${p.id || 'p'}-${idx}`} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="apple-label">Type</label>
            <select
              aria-label="Filter by transaction type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="apple-input cursor-pointer"
            >
              <option value="all">All Types</option>
              {filterTypeOptions.map((t, idx) => (
                <option key={`${t}-${idx}`} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="apple-label">Status</label>
            <select
              aria-label="Filter by transaction status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="apple-input cursor-pointer"
            >
              <option value="Active">Active</option>
              <option value="Reversed">Reversed</option>
              <option value="Archived">Archived</option>
              <option value="all">All Status</option>
            </select>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
