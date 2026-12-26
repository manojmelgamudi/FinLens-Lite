import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChartNoAxesCombined,
  HandCoins,
  Landmark,
  Search,
  Users,
  X,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import {
  formatCurrency,
  getTransactionDisplayTitle,
} from '../../utils/calculations';
import {
  getLendingModulePersonIds,
  isLendingModulePerson,
  isLendingModuleTransaction,
} from '../../utils/lending';

export type SearchNavTarget =
  | { page: 'person'; personId: string }
  | { page: 'agreement'; agreementId: string; personId: string }
  | { page: 'transactions'; highlightId?: string }
  | { page: 'lending' }
  | { page: 'investments' }
  | { page: 'debts' };

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (target: SearchNavTarget) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  onClose,
  onNavigate,
}) => {
  const { dataset } = useFinance();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    if (!open) {
      setQuery('');
      setDebounced('');
      return;
    }
    const id = window.setTimeout(() => setDebounced(query.trim().toLowerCase()), 160);
    return () => window.clearTimeout(id);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const results = useMemo(() => {
    if (!debounced) return [];
    const hits: {
      id: string;
      kind: string;
      title: string;
      subtitle: string;
      meta?: string;
      amountLabel?: string;
      target: SearchNavTarget;
    }[] = [];

    const lendingPersonIds = getLendingModulePersonIds(dataset.people);

    for (const p of dataset.people) {
      if (isLendingModulePerson(p)) continue;
      if (`${p.id} ${p.name} ${p.relationship} ${p.notes}`.toLowerCase().includes(debounced)) {
        hits.push({
          id: `p-${p.id}`,
          kind: 'Person',
          title: p.name,
          subtitle: p.relationship ? `${p.relationship} · ${p.defaultCurrency}` : p.defaultCurrency,
          target: { page: 'person', personId: p.id },
        });
      }
    }

    for (const ag of dataset.peopleAgreements || []) {
      if (
        `${ag.id} ${ag.title} ${ag.personName} ${ag.direction} ${ag.repaymentType} ${ag.principalAmount} ${ag.notes}`
          .toLowerCase()
          .includes(debounced)
      ) {
        hits.push({
          id: `ag-${ag.id}`,
          kind: ag.direction === 'Borrowing' ? 'Borrowing' : 'Lending',
          title: ag.title,
          subtitle: `${ag.personName} · ${ag.repaymentType}${ag.status === 'Archived' ? ' · Archived' : ''}`,
          meta: ag.transactionDate || undefined,
          amountLabel: formatCurrency(ag.principalAmount, ag.currency),
          target: { page: 'agreement', agreementId: ag.id, personId: ag.personId },
        });
      }
    }

    for (const rep of dataset.peopleRepayments || []) {
      if (
        `${rep.id} ${rep.personName} ${rep.referenceNumber} ${rep.paymentMethod} ${rep.totalAmount} ${rep.notes}`
          .toLowerCase()
          .includes(debounced)
      ) {
        const parent = (dataset.peopleAgreements || []).find((a) => a.id === rep.agreementId);
        hits.push({
          id: `rep-${rep.id}`,
          kind: 'Repayment',
          title: `${rep.personName}${parent ? ` · ${parent.title}` : ''}`,
          subtitle: `${rep.paymentMethod || 'Payment'}${rep.referenceNumber ? ` · Ref ${rep.referenceNumber}` : ''}`,
          meta: rep.paymentDate || undefined,
          amountLabel: formatCurrency(rep.totalAmount, rep.currency),
          target: {
            page: 'agreement',
            agreementId: rep.agreementId,
            personId: rep.personId,
          },
        });
      }
    }

    for (const t of dataset.transactions) {
      const txTitle = getTransactionDisplayTitle(
        t,
        dataset.emiPlans,
        dataset.emiSchedule,
        dataset.transactions
      );
      if (
        `${t.id} ${t.personName} ${t.description} ${txTitle} ${t.amount} ${t.date} ${t.paymentMethod} ${t.referenceNumber} ${t.notes}`
          .toLowerCase()
          .includes(debounced)
      ) {
        const isLendingModule = isLendingModuleTransaction(t, lendingPersonIds);
        hits.push({
          id: `t-${t.id}`,
          kind: isLendingModule
            ? t.transactionType === 'Interest Earned'
              ? 'Lending Interest'
              : 'Lending'
            : t.transactionType === 'Expense'
            ? 'Expense'
            : 'Transaction',
          title: t.personName || txTitle,
          subtitle: txTitle,
          meta: t.date || 'Opening Balance',
          amountLabel: formatCurrency(t.amount, t.currency),
          target: isLendingModule ? { page: 'lending' } : { page: 'transactions', highlightId: t.id },
        });
      }
    }

    for (const inv of dataset.investments) {
      if (`${inv.id} ${inv.name} ${inv.amountInvested}`.toLowerCase().includes(debounced)) {
        hits.push({
          id: `inv-${inv.id}`,
          kind: 'Investment',
          title: inv.name,
          subtitle: inv.investmentDate || inv.status,
          amountLabel: formatCurrency(inv.amountInvested, inv.currency),
          target: { page: 'investments' },
        });
      }
    }

    for (const d of dataset.debts) {
      if (`${d.id} ${d.creditor} ${d.description} ${d.amount}`.toLowerCase().includes(debounced)) {
        hits.push({
          id: `d-${d.id}`,
          kind: 'Debt',
          title: d.creditor,
          subtitle: d.description || 'Liability',
          amountLabel: formatCurrency(d.outstandingAmount, d.currency),
          target: { page: 'debts' },
        });
      }
    }

    return hits.slice(0, 25);
  }, [debounced, dataset]);

  if (!open) return null;

  const iconForKind = (kind: string) => {
    switch (kind) {
      case 'Person':
        return <Users className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />;
      case 'Lending':
        return <ArrowUpRight className="w-4 h-4 text-[#34C759]" />;
      case 'Borrowing':
        return <ArrowDownLeft className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" />;
      case 'Repayment':
        return <ArrowDownLeft className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />;
      case 'Transaction':
        return <ArrowLeftRight className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />;
      case 'Investment':
        return <ChartNoAxesCombined className="w-4 h-4 text-[#34C759]" />;
      case 'Debt':
        return <Landmark className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" />;
      case 'Lending Interest':
        return <HandCoins className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />;
      default:
        return <ArrowLeftRight className="w-4 h-4 text-[#30B0C7]" />;
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center lg-backdrop pt-14 sm:pt-24 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-[24px] lg-floating border overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#E5E5EA]/80 dark:border-[#38383A]/80">
          <Search className="w-[18px] h-[18px] text-[#86868B] dark:text-[#8E8E93] shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people, amount, transactions"
            className="w-full bg-transparent text-base sm:text-[15px] text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#8E8E93] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="h-7 w-7 rounded-full lg-well border flex items-center justify-center text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.1] transition shrink-0"
            aria-label="Close search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
          {!debounced && (
            <p className="px-4 py-10 text-center text-[13px] text-[#86868B] dark:text-[#8E8E93]">
              Search people, amount, or transactions.
            </p>
          )}
          {debounced && results.length === 0 && (
            <p className="px-4 py-10 text-center text-[13px] text-[#86868B] dark:text-[#8E8E93]">
              No matching records found for “{debounced}”.
            </p>
          )}
          {results.map((item, idx) => (
            <button
              key={`${item.id}-${idx}`}
              type="button"
              onClick={() => {
                onNavigate(item.target);
                onClose();
              }}
              className="w-full flex items-center justify-between gap-4 px-4 py-3.5 text-left hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E]/70 transition"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="h-9 w-9 rounded-full lg-well border flex items-center justify-center shrink-0">
                  {iconForKind(item.kind)}
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                    {item.title}
                  </p>
                  <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] truncate">
                    {item.subtitle}
                  </p>
                  <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                    {item.meta ? `${item.kind} · ${item.meta}` : item.kind}
                  </p>
                </div>
              </div>
              {item.amountLabel && (
                <span className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums shrink-0 pl-2">
                  {item.amountLabel}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
};
