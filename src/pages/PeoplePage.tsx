import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  Plus,
  UserPlus,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { Person } from '../types/finance';
import { formatCurrency, formatDateDisplay, getTodayISO } from '../utils/calculations';
import { computePeopleDashboardMetrics } from '../utils/peopleModel';
import { buildPersonAvatarColorMap, getPersonAvatarColor } from '../utils/avatarColors';

interface PeoplePageProps {
  onSelectPerson: (personId: string) => void;
  onAddPerson: () => void;
  onAddAgreement: (personId?: string) => void;
  onEditPerson: (person: Person) => void;
}

type PeopleFilter =
  | 'all'
  | 'lending'
  | 'borrowing'
  | 'onetime'
  | 'emi'
  | 'interest'
  | 'active'
  | 'completed'
  | 'overdue'
  | 'upcoming'
  | 'pending'
  | 'partial'
  | 'skipped'
  | 'archived';

export const PeoplePage: React.FC<PeoplePageProps> = ({
  onSelectPerson,
  onAddAgreement,
}) => {
  const { dataset, displayCurrency } = useFinance();
  const [filter, setFilter] = useState<PeopleFilter>('all');
  const todayISO = getTodayISO();

  const metrics = useMemo(
    () => computePeopleDashboardMetrics(dataset, displayCurrency, todayISO),
    [dataset, displayCurrency, todayISO]
  );

  const avatarColorMap = useMemo(
    () => buildPersonAvatarColorMap(dataset.people),
    [dataset.people]
  );

  const filtered = useMemo(() => {
    return metrics.personSummaries
      .filter((s) => {
        const states = s.agreementStates;
        const hasOccurrenceStatus = (status: string) =>
          states.some(
            (st) =>
              st.installments.some((i) => i.status === status) ||
              st.interestOccurrences.some((o) => o.status === status) ||
              (status === 'Overdue' && st.isOneTimeOverdue)
          );

        switch (filter) {
          case 'lending':
            return s.person.status !== 'Archived' && states.some((st) => st.agreement.direction === 'Lending');
          case 'borrowing':
            return s.person.status !== 'Archived' && states.some((st) => st.agreement.direction === 'Borrowing');
          case 'onetime':
            return s.person.status !== 'Archived' && states.some((st) => st.agreement.repaymentType === 'One-time');
          case 'emi':
            return s.person.status !== 'Archived' && states.some((st) => st.agreement.repaymentType === 'EMI');
          case 'interest':
            return s.person.status !== 'Archived' && states.some((st) => st.agreement.repaymentType === 'Interest');
          case 'active':
            return s.person.status !== 'Archived' && s.activeAgreementsCount > 0;
          case 'completed':
            return s.person.status !== 'Archived' && s.completedAgreementsCount > 0 && s.activeAgreementsCount === 0;
          case 'overdue':
            return s.person.status !== 'Archived' && s.overdueCount > 0;
          case 'upcoming':
            return s.person.status !== 'Archived' && s.upcomingCount > 0;
          case 'pending':
            return s.person.status !== 'Archived' && hasOccurrenceStatus('Pending');
          case 'partial':
            return s.person.status !== 'Archived' && hasOccurrenceStatus('Partial');
          case 'skipped':
            return s.person.status !== 'Archived' && hasOccurrenceStatus('Skipped');
          case 'archived':
            return s.person.status === 'Archived' || s.archivedAgreementStates.length > 0;
          default:
            return s.person.status !== 'Archived';
        }
      })
      .sort((a, b) =>
        (a.person.name || '').localeCompare(b.person.name || '', undefined, {
          sensitivity: 'base',
        })
      );
  }, [metrics.personSummaries, filter]);

  const numFmt = dataset.settings.numberFormat;

  const filterButtons: { id: PeopleFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'lending', label: 'Lending' },
    { id: 'borrowing', label: 'Borrowing' },
    { id: 'onetime', label: 'One-time' },
    { id: 'emi', label: 'EMI' },
    { id: 'interest', label: 'Interest' },
    { id: 'active', label: 'Active' },
    { id: 'completed', label: 'Completed' },
    { id: 'overdue', label: 'Overdue' },
    { id: 'upcoming', label: 'Upcoming' },
    { id: 'pending', label: 'Pending' },
    { id: 'partial', label: 'Partial' },
    { id: 'skipped', label: 'Skipped' },
    { id: 'archived', label: 'Archived' },
  ];

  return (
    <div className="space-y-4">
      {/* Separate Receivables & Payables Cards */}
      <div className="grid grid-cols-2 gap-3">
        <div className="apple-card-sm p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D]">
              Receivables
            </span>
            <span className="h-7 w-7 rounded-full bg-[#34C759]/10 dark:bg-[#30D158]/15 flex items-center justify-center shrink-0">
              <ArrowUpRight className="w-3.5 h-3.5 text-[#34C759] dark:text-[#30D158]" />
            </span>
          </div>
          <p className="mt-2 text-[19px] sm:text-[22px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums truncate">
            {formatCurrency(metrics.totalReceivables, displayCurrency, numFmt)}
          </p>
        </div>

        <div className="apple-card-sm p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D]">
              Payables
            </span>
            <span className="h-7 w-7 rounded-full bg-[#FF3B30]/10 dark:bg-[#FF453A]/15 flex items-center justify-center shrink-0">
              <ArrowDownLeft className="w-3.5 h-3.5 text-[#FF3B30] dark:text-[#FF453A]" />
            </span>
          </div>
          <p className="mt-2 text-[19px] sm:text-[22px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums truncate">
            {formatCurrency(metrics.totalPayables, displayCurrency, numFmt)}
          </p>
        </div>
      </div>

      {/* Primary Action */}
      <button
        type="button"
        onClick={() => onAddAgreement()}
        className="apple-btn-primary w-full"
      >
        <Plus className="w-4 h-4 shrink-0" />
        <span>New Transaction</span>
      </button>

      {/* Pill Filter Bar */}
      <div className="rounded-full border lg-well p-1">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-full">
          {filterButtons.map((btn) => {
            const active = filter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilter(btn.id)}
                className={`h-8 px-3.5 rounded-full text-[13px] transition whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white font-medium'
                    : 'text-[#6E6E73] dark:text-[#98989D] font-normal hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* People Cards */}
      {filtered.length === 0 ? (
        <div className="apple-card p-10 text-center">
          <UserPlus className="w-8 h-8 text-[#86868B]/60 mx-auto mb-2.5" />
          <p className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
            No people match this filter
          </p>
          <p className="mt-1 text-[13px] text-[#86868B] dark:text-[#8E8E93]">
            Adjust your filter or add a new person or transaction.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((s, idx) => {
            const p = s.person;
            const nativeCur = p.defaultCurrency || 'INR';

            return (
              <button
                key={`${p.id || 'person'}-${idx}`}
                type="button"
                onClick={() => onSelectPerson(p.id)}
                className="text-left apple-card p-5 hover:border-[#007AFF]/45 dark:hover:border-[#0A84FF]/45 active:scale-[0.99] transition flex flex-col justify-between gap-3.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`h-11 w-11 rounded-full ${getPersonAvatarColor(
                        p.id || p.name,
                        avatarColorMap
                      )} text-white font-semibold text-[16px] flex items-center justify-center shrink-0`}
                    >
                      {p.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                          {p.name}
                        </p>
                        {s.overdueCount > 0 && (
                          <span className="apple-badge bg-[#FF3B30]/12 text-[#FF3B30] dark:text-[#FF453A] shrink-0">
                            {s.overdueCount} Overdue
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] truncate">
                        {p.relationship ? `${p.relationship} · ` : ''}
                        {s.activeAgreementsCount} active · {nativeCur}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#86868B] dark:text-[#8E8E93] shrink-0 mt-1" />
                </div>

                <div className="pt-3 border-t border-[#E5E5EA]/80 dark:border-[#38383A]/80 flex items-center justify-between gap-2 text-[12px]">
                  <div className="flex items-center gap-1.5 text-[#86868B] dark:text-[#8E8E93] min-w-0 truncate">
                    {s.hasNeedsReview ? (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5 text-[#FF9F0A] shrink-0" />
                        <span className="text-[#FF9F0A] font-medium truncate">Needs review</span>
                      </>
                    ) : s.nextPaymentDate && s.nextPaymentAmount !== null ? (
                      <>
                        <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate tabular-nums">
                          Next: {formatDateDisplay(s.nextPaymentDate, dataset.settings.dateFormat)} ·{' '}
                          {formatCurrency(
                            s.nextPaymentAmount,
                            s.nextPaymentCurrency || nativeCur,
                            numFmt
                          )}
                        </span>
                      </>
                    ) : (
                      <span>
                        {s.activeAgreementsCount === 0 && s.completedAgreementsCount > 0
                          ? 'All settled'
                          : 'No scheduled date'}
                      </span>
                    )}
                  </div>
                  <span className="font-medium text-[#007AFF] dark:text-[#0A84FF] shrink-0 tabular-nums">
                    {s.agreementStates.length} tx
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
