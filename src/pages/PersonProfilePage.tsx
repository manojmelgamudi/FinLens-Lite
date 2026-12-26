import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Phone,
  PhoneCall,
  Plus,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { CurrencyCode, Person } from '../types/finance';
import {
  formatCurrency,
  formatDateDisplay,
  getTodayISO,
} from '../utils/calculations';
import {
  AgreementState,
  computePeoplePersonSummary,
} from '../utils/peopleModel';
import { exportPersonStatementPDF } from '../utils/exportUtils';
import { BottomSheet } from '../components/common/BottomSheet';
import { buildPersonAvatarColorMap, getPersonAvatarColor } from '../utils/avatarColors';

interface PersonProfilePageProps {
  personId: string;
  onBack: () => void;
  onEditPerson: (person: Person) => void;
  onAddAgreement: (personId: string) => void;
  onOpenAgreement: (agreementId: string, occurrenceId?: string) => void;
}

type TxFilter =
  | 'all'
  | 'lending'
  | 'borrowing'
  | 'emi'
  | 'interest'
  | 'overdue'
  | 'settled'
  | 'archived';

export const PersonProfilePage: React.FC<PersonProfilePageProps> = ({
  personId,
  onBack,
  onEditPerson,
  onAddAgreement,
  onOpenAgreement,
}) => {
  const { dataset, displayCurrency, performSyncAction, pushToast } = useFinance();
  const person = dataset.people.find((p) => p.id === personId);
  const todayISO = getTodayISO();

  const avatarColorMap = useMemo(
    () => buildPersonAvatarColorMap(dataset.people),
    [dataset.people]
  );

  const [profileCurrency, setProfileCurrency] = useState<CurrencyCode>(
    person?.defaultCurrency || displayCurrency || 'INR'
  );
  const [filter, setFilter] = useState<TxFilter>('all');
  const [statementOpen, setStatementOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [connectMenuOpen, setConnectMenuOpen] = useState(false);

  const summary = useMemo(() => {
    if (!person) return null;
    return computePeoplePersonSummary(person, dataset, profileCurrency, todayISO);
  }, [person, dataset, profileCurrency, todayISO]);

  const personRepayments = useMemo(() => {
    if (!person) return [];
    const agById = new Map((dataset.peopleAgreements || []).map((a) => [a.id, a]));
    return (dataset.peopleRepayments || [])
      .filter((r) => r.personId === person.id)
      .map((r) => ({
        rep: r,
        agreement: agById.get(r.agreementId) || null,
      }))
      .sort((a, b) =>
        (b.rep.paymentDate || b.rep.createdAt).localeCompare(a.rep.paymentDate || a.rep.createdAt)
      );
  }, [person, dataset.peopleAgreements, dataset.peopleRepayments]);

  const filteredItems = useMemo<AgreementState[]>(() => {
    if (!summary) return [];
    const source =
      filter === 'archived'
        ? summary.archivedAgreementStates
        : summary.agreementStates;

    return source
      .filter((st) => {
        switch (filter) {
          case 'lending':
            return st.agreement.direction === 'Lending';
          case 'borrowing':
            return st.agreement.direction === 'Borrowing';
          case 'emi':
            return st.agreement.repaymentType === 'EMI';
          case 'interest':
            return st.agreement.repaymentType === 'Interest';
          case 'overdue':
            return st.overdueCount > 0;
          case 'settled':
            return st.effectiveStatus === 'Completed';
          case 'archived':
            return true;
          default:
            return true;
        }
      })
      .sort((a, b) =>
        (b.agreement.transactionDate || b.agreement.createdAt).localeCompare(
          a.agreement.transactionDate || a.agreement.createdAt
        )
      );
  }, [summary, filter]);

  const groupedItems = useMemo(() => {
    const groups: { key: string; label: string; items: AgreementState[] }[] = [];
    const byKey = new Map<string, AgreementState[]>();

    for (const st of filteredItems) {
      const d = (st.agreement.transactionDate || '').trim();
      let key = 'opening';
      let label = 'Opening Balance';
      if (/^\d{4}-\d{2}/.test(d)) {
        const [yr, mo] = d.split('-').map(Number);
        key = `${yr}-${String(mo).padStart(2, '0')}`;
        const dt = new Date(yr, (mo || 1) - 1, 1);
        label = Number.isNaN(dt.getTime())
          ? key
          : dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      }
      if (!byKey.has(key)) {
        const bucket: AgreementState[] = [];
        byKey.set(key, bucket);
        groups.push({ key, label, items: bucket });
      }
      byKey.get(key)!.push(st);
    }

    return groups;
  }, [filteredItems]);

  if (!person || !summary) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-[14px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to People
        </button>
        <p className="text-[14px] text-[#86868B] dark:text-[#8E8E93]">Person record not found.</p>
      </div>
    );
  }

  const numFmt = dataset.settings.numberFormat;

  const handleArchiveToggle = async () => {
    const action = person.status === 'Archived' ? 'restorePerson' : 'archivePerson';
    await performSyncAction(
      action,
      { id: person.id },
      person.status === 'Archived' ? `Restored ${person.name}` : `Archived ${person.name}`
    );
  };

  const subtitleText = person.relationship
    ? person.status !== 'Active'
      ? `${person.relationship} · ${person.status}`
      : person.relationship
    : person.status;

  const rawPhone = (person.phone || '').trim();
  const telHref = (() => {
    if (!rawPhone) return null;
    const cleaned = rawPhone.replace(/[^\d+]/g, '');
    return cleaned ? `tel:${cleaned}` : null;
  })();
  const whatsappHref = (() => {
    if (!rawPhone) return null;
    const digitsOnly = rawPhone.replace(/\D/g, '');
    if (!digitsOnly) return null;
    let waDigits = digitsOnly;
    if (rawPhone.startsWith('+')) {
      waDigits = digitsOnly.replace(/^0+/, '');
    } else if (waDigits.startsWith('00')) {
      waDigits = waDigits.slice(2);
    } else {
      const stripped = waDigits.replace(/^0+/, '');
      if (stripped.length === 10) {
        const cur = person.defaultCurrency || dataset.settings.defaultCurrency;
        waDigits = cur === 'USD' ? `1${stripped}` : `91${stripped}`;
      } else {
        waDigits = stripped;
      }
    }
    return waDigits ? `https://wa.me/${waDigits}` : null;
  })();
  const rawEmail = (person.email || '').trim();
  const mailtoHref = rawEmail ? `mailto:${rawEmail}` : null;

  const handleMissingPhone = () => {
    pushToast('info', `No phone number saved for ${person.name}. Add one via More → Edit.`);
  };

  const filterChips: { id: TxFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'lending', label: 'Lending' },
    { id: 'borrowing', label: 'Borrowing' },
    { id: 'emi', label: 'EMI' },
    { id: 'interest', label: 'Interest' },
    { id: 'overdue', label: 'Overdue' },
    { id: 'settled', label: 'Settled' },
    ...(summary.archivedAgreementStates.length > 0
      ? [{ id: 'archived' as TxFilter, label: 'Archived' }]
      : []),
  ];

  // Statement rows combining transactions and repayments chronologically
  const statementRows = [
    ...summary.agreementStates.map((st) => ({
      dateSort: st.agreement.transactionDate || st.agreement.createdAt,
      date: st.agreement.transactionDate
        ? formatDateDisplay(st.agreement.transactionDate, dataset.settings.dateFormat)
        : 'Opening',
      description: st.agreement.notes
        ? `${st.agreement.title} (${st.agreement.notes})`
        : st.agreement.title,
      type: `${st.agreement.direction} · ${st.agreement.repaymentType}`,
      mode: st.effectiveStatus,
      status: st.effectiveStatus,
      amount: formatCurrency(st.originalPrincipal, st.agreement.currency, numFmt),
    })),
    ...personRepayments.map(({ rep, agreement }) => ({
      dateSort: rep.paymentDate || rep.createdAt,
      date: rep.paymentDate
        ? formatDateDisplay(rep.paymentDate, dataset.settings.dateFormat)
        : 'Opening',
      description: `${agreement?.title || 'Transaction'} repayment${
        rep.interestComponent > 0
          ? ` (P: ${formatCurrency(rep.principalComponent, rep.currency, numFmt)}, I: ${formatCurrency(
              rep.interestComponent,
              rep.currency,
              numFmt
            )})`
          : ''
      }${rep.referenceNumber ? ` · Ref ${rep.referenceNumber}` : ''}`,
      type: 'Repayment',
      mode: rep.paymentMethod || 'Recorded',
      status: 'Paid',
      amount: formatCurrency(rep.totalAmount, rep.currency, numFmt),
    })),
  ].sort((a, b) => a.dateSort.localeCompare(b.dateSort));

  const hasInterestActivity =
    summary.interestReceivedDisplay > 0 || summary.interestPaidDisplay > 0;

  return (
    <>
      <div className="space-y-5 print:hidden">
        {/* Clean Profile Summary Card — Essential Info Only */}
        <div className="apple-card p-5 space-y-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="apple-btn-icon shrink-0"
              aria-label="Back to People"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div
              className={`h-11 w-11 rounded-full ${getPersonAvatarColor(
                person.id || person.name,
                avatarColorMap
              )} text-white font-semibold text-[17px] flex items-center justify-center shrink-0`}
            >
              {person.name.slice(0, 1).toUpperCase()}
            </div>

            <div className="min-w-0 flex-1">
              <h2 className="text-[20px] sm:text-[21px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                {person.name}
              </h2>
              <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93] truncate">
                {subtitleText}
              </p>
            </div>

            <div className="relative shrink-0 self-start">
              <button
                type="button"
                onClick={() => setConnectMenuOpen((open) => !open)}
                className="apple-btn-icon"
                aria-label={`Connect with ${person.name}`}
                aria-expanded={connectMenuOpen}
                title="Connect"
              >
                <PhoneCall className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />
              </button>

              {connectMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setConnectMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute right-0 top-full mt-2 w-44 max-w-[calc(100vw-2rem)] rounded-[16px] lg-floating border p-1.5 space-y-0.5 z-40">
                    {telHref ? (
                      <a
                        href={telHref}
                        onClick={() => setConnectMenuOpen(false)}
                        className="w-full px-3 py-2 rounded-[10px] flex items-center gap-2.5 text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] transition"
                      >
                        <Phone className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF] shrink-0" />
                        <span>Call</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setConnectMenuOpen(false);
                          handleMissingPhone();
                        }}
                        className="w-full px-3 py-2 rounded-[10px] flex items-center gap-2.5 text-left text-[13px] font-medium text-[#86868B] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] transition"
                      >
                        <Phone className="w-4 h-4 shrink-0" />
                        <span>Call</span>
                      </button>
                    )}

                    {whatsappHref ? (
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setConnectMenuOpen(false)}
                        className="w-full px-3 py-2 rounded-[10px] flex items-center gap-2.5 text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] transition"
                      >
                        <MessageCircle className="w-4 h-4 text-[#34C759] dark:text-[#30D158] shrink-0" />
                        <span>WhatsApp</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setConnectMenuOpen(false);
                          handleMissingPhone();
                        }}
                        className="w-full px-3 py-2 rounded-[10px] flex items-center gap-2.5 text-left text-[13px] font-medium text-[#86868B] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] transition"
                      >
                        <MessageCircle className="w-4 h-4 shrink-0" />
                        <span>WhatsApp</span>
                      </button>
                    )}

                    {mailtoHref && (
                      <a
                        href={mailtoHref}
                        onClick={() => setConnectMenuOpen(false)}
                        className="w-full px-3 py-2 rounded-[10px] flex items-center gap-2.5 text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] transition"
                      >
                        <Mail className="w-4 h-4 text-[#FF9F0A] shrink-0" />
                        <span>Email</span>
                      </a>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-4 border-t border-[#E5E5EA]/80 dark:border-[#38383A]/80">
            <div>
              <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93]">
                Receivable
              </p>
              <p className="mt-0.5 text-[22px] font-semibold tracking-tight text-[#34C759] dark:text-[#30D158] tabular-nums truncate">
                {formatCurrency(summary.receivableOutstandingDisplay, profileCurrency, numFmt)}
              </p>
            </div>
            <div>
              <p className="text-[12px] font-medium text-[#86868B] dark:text-[#8E8E93]">
                Payable
              </p>
              <p className="mt-0.5 text-[22px] font-semibold tracking-tight text-[#FF3B30] dark:text-[#FF453A] tabular-nums truncate">
                {formatCurrency(summary.payableOutstandingDisplay, profileCurrency, numFmt)}
              </p>
            </div>
          </div>

          {hasInterestActivity && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-3 border-t border-[#E5E5EA]/70 dark:border-[#38383A]/70 text-[12px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
              {summary.interestReceivedDisplay > 0 && (
                <span>
                  Interest received:{' '}
                  <strong className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {formatCurrency(summary.interestReceivedDisplay, profileCurrency, numFmt)}
                  </strong>
                </span>
              )}
              {summary.interestPaidDisplay > 0 && (
                <span>
                  Interest paid:{' '}
                  <strong className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {formatCurrency(summary.interestPaidDisplay, profileCurrency, numFmt)}
                  </strong>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Add Transaction + More Actions Menu */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onAddAgreement(person.id)}
            className="apple-btn-primary flex-1"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add Transaction</span>
          </button>

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((open) => !open)}
              className="apple-btn-secondary"
              aria-label="More profile options"
              aria-expanded={moreMenuOpen}
            >
              <MoreHorizontal className="w-4 h-4 shrink-0" />
              <span>More</span>
            </button>

            {moreMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setMoreMenuOpen(false)}
                  aria-hidden="true"
                />
                <div className="absolute right-0 top-full mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-[18px] lg-floating border p-2 space-y-0.5 z-40">
                  <div className="px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                      Currency
                    </span>
                    <div className="relative">
                      <select
                        aria-label="Profile currency"
                        value={profileCurrency}
                        onChange={(e) => {
                          setProfileCurrency(e.target.value);
                          setMoreMenuOpen(false);
                        }}
                        className="no-auto-chevron appearance-none rounded-[10px] lg-well border pl-2.5 pr-6 py-1 text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-[3px] focus:ring-[#007AFF]/20 cursor-pointer"
                      >
                        {dataset.lists.currencies.map((c, idx) => (
                          <option key={`${c}-${idx}`} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3 h-3 text-[#86868B] pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  <div className="my-1 border-t border-[#E5E5EA] dark:border-[#38383A]" />

                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onEditPerson(person);
                    }}
                    className="w-full px-3 py-2 rounded-[11px] flex items-center gap-2.5 text-left text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] transition"
                  >
                    <Edit3 className="w-4 h-4 text-[#6E6E73] dark:text-[#98989D]" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setStatementOpen(true);
                    }}
                    className="w-full px-3 py-2 rounded-[11px] flex items-center gap-2.5 text-left text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] transition"
                  >
                    <Printer className="w-4 h-4 text-[#6E6E73] dark:text-[#98989D]" />
                    <span>Print Statement</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      handleArchiveToggle();
                    }}
                    className="w-full px-3 py-2 rounded-[11px] flex items-center gap-2.5 text-left text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] transition"
                  >
                    {person.status === 'Archived' ? (
                      <>
                        <RotateCcw className="w-4 h-4" />
                        <span>Restore</span>
                      </>
                    ) : (
                      <>
                        <Archive className="w-4 h-4" />
                        <span>Archive</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Review Notice (compact, only when needed) */}
        {summary.hasNeedsReview && (
          <div className="rounded-[16px] border border-[#FF9F0A]/35 bg-[#FF9F0A]/8 px-4 py-3 flex items-center gap-2.5 text-[13px]">
            <AlertTriangle className="w-4 h-4 text-[#FF9F0A] shrink-0" />
            <p className="text-[#1D1D1F] dark:text-[#F5F5F7]">
              Some migrated transactions need review — tap a flagged row to verify.
            </p>
          </div>
        )}

        {/* Clean Month-Grouped Transaction Timeline */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[18px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
              Transactions
            </h3>
            <span className="text-[13px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
              {filteredItems.length}
            </span>
          </div>

          <div className="rounded-full border lg-well p-1">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-full">
              {filterChips.map((chip) => {
                const active = filter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setFilter(chip.id)}
                    className={`h-8 px-4 rounded-full text-[13px] transition whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white font-medium'
                        : 'text-[#6E6E73] dark:text-[#98989D] font-normal hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {groupedItems.length === 0 ? (
            <div className="apple-card px-5 py-10 text-center text-[13px] text-[#86868B] dark:text-[#8E8E93]">
              No transactions found.
            </div>
          ) : (
            <div className="apple-card overflow-hidden divide-y divide-[#E5E5EA] dark:divide-[#38383A]">
              {groupedItems.map((group) => (
                <div key={group.key}>
                  <div className="px-4 py-2 lg-well border-b">
                    <p className="text-[12px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                      {group.label}
                    </p>
                  </div>

                  <div className="divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
                    {group.items.map((st) => {
                      const ag = st.agreement;
                      const isLending = ag.direction === 'Lending';
                      const isSettled = st.effectiveStatus === 'Completed';
                      const isOverdue = st.overdueCount > 0;
                      const typeMeta =
                        ag.repaymentType === 'EMI'
                          ? `EMI · ${ag.emiInstallmentCount || 0} mo`
                          : ag.repaymentType === 'Interest'
                          ? `Interest · ${ag.monthlyInterestRate || 0}%/mo`
                          : 'One-time';
                      const dateMeta = ag.transactionDate
                        ? formatDateDisplay(ag.transactionDate, dataset.settings.dateFormat)
                        : 'Opening';
                      const displayAmount = isSettled
                        ? st.originalPrincipal
                        : st.outstandingPrincipal;

                      return (
                        <button
                          key={ag.id}
                          type="button"
                          onClick={() => onOpenAgreement(ag.id)}
                          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F5F7]/70 dark:hover:bg-[#2C2C2E]/60 transition"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div
                              className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 ${
                                isLending
                                  ? 'bg-[#FF3B30]/10 dark:bg-[#FF453A]/15'
                                  : 'bg-[#34C759]/10 dark:bg-[#30D158]/15'
                              }`}
                            >
                              {isLending ? (
                                <ArrowUpRight className="w-4 h-4 text-[#FF3B30] dark:text-[#FF453A]" />
                              ) : (
                                <ArrowDownLeft className="w-4 h-4 text-[#34C759] dark:text-[#30D158]" />
                              )}
                            </div>

                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2 min-w-0">
                                <p className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                                  {ag.title}
                                </p>
                                {isOverdue && (
                                  <span className="apple-badge bg-[#FF3B30]/12 text-[#FF3B30] dark:text-[#FF453A] shrink-0">
                                    Overdue
                                  </span>
                                )}
                                {!isOverdue && ag.needsReview && (
                                  <span className="apple-badge bg-[#FF9F0A]/14 text-[#FF9F0A] shrink-0">
                                    Review
                                  </span>
                                )}
                              </div>

                              <p className="text-[12px] truncate text-[#86868B] dark:text-[#8E8E93]">
                                {typeMeta} · {dateMeta}
                                {isSettled ? ' · Settled' : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`text-[14px] font-semibold tabular-nums ${
                                isSettled
                                  ? 'text-[#86868B] dark:text-[#8E8E93]'
                                  : isLending
                                  ? 'text-[#34C759] dark:text-[#30D158]'
                                  : 'text-[#FF3B30] dark:text-[#FF453A]'
                              }`}
                            >
                              {formatCurrency(displayAmount, ag.currency, numFmt)}
                            </span>
                            <ChevronRight className="w-4 h-4 text-[#86868B] dark:text-[#8E8E93]" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Minimal Printable Statement */}
      <div className="hidden print:block text-[#1D1D1F] bg-white">
        <div className="flex items-start justify-between gap-4 pb-4 mb-5 border-b border-[#E5E5EA]">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#007AFF]">
              FinLens · Account Statement
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1D1D1F]">
              {person.name}
            </h1>
            <p className="mt-0.5 text-xs text-[#6E6E73]">
              Status: {person.status} · Summary Currency: {profileCurrency}
            </p>
          </div>
          <div className="text-right text-xs text-[#6E6E73] tabular-nums">
            <p className="font-semibold text-[#1D1D1F]">
              Generated {formatDateDisplay(todayISO, dataset.settings.dateFormat)}
            </p>
            <p className="mt-0.5">{summary.agreementStates.length} transactions</p>
          </div>
        </div>

        <div className="grid grid-cols-4 border border-[#E5E5EA] rounded-xl divide-x divide-[#E5E5EA] mb-6 text-xs">
          <div className="p-3">
            <p className="text-[#6E6E73]">Receivable Outstanding</p>
            <p className="mt-1 text-sm font-semibold text-[#34C759] tabular-nums">
              {formatCurrency(summary.receivableOutstandingDisplay, profileCurrency, numFmt)}
            </p>
          </div>
          <div className="p-3">
            <p className="text-[#6E6E73]">Payable Outstanding</p>
            <p className="mt-1 text-sm font-semibold text-[#FF3B30] tabular-nums">
              {formatCurrency(summary.payableOutstandingDisplay, profileCurrency, numFmt)}
            </p>
          </div>
          <div className="p-3">
            <p className="text-[#6E6E73]">Interest Received</p>
            <p className="mt-1 text-sm font-semibold text-[#1D1D1F] tabular-nums">
              {formatCurrency(summary.interestReceivedDisplay, profileCurrency, numFmt)}
            </p>
          </div>
          <div className="p-3">
            <p className="text-[#6E6E73]">Interest Paid</p>
            <p className="mt-1 text-sm font-semibold text-[#1D1D1F] tabular-nums">
              {formatCurrency(summary.interestPaidDisplay, profileCurrency, numFmt)}
            </p>
          </div>
        </div>

        {statementRows.length === 0 ? (
          <p className="py-8 text-center text-xs text-[#6E6E73] border border-[#E5E5EA] rounded-xl">
            No transactions recorded for {person.name}.
          </p>
        ) : (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b-2 border-[#E5E5EA] text-[#6E6E73]">
                <th className="py-2 pr-3 text-left font-semibold whitespace-nowrap">Date</th>
                <th className="py-2 pr-3 text-left font-semibold">Description</th>
                <th className="py-2 pr-3 text-left font-semibold whitespace-nowrap">Type</th>
                <th className="py-2 pr-3 text-left font-semibold whitespace-nowrap">Status</th>
                <th className="py-2 text-right font-semibold whitespace-nowrap">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5EA]">
              {statementRows.map((row, idx) => (
                <tr key={`stmt-row-${idx}`}>
                  <td className="py-2.5 pr-3 text-[#6E6E73] whitespace-nowrap tabular-nums">
                    {row.date}
                  </td>
                  <td className="py-2.5 pr-3 font-medium text-[#1D1D1F]">{row.description}</td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">{row.type}</td>
                  <td className="py-2.5 pr-3 text-[#6E6E73] whitespace-nowrap">{row.status}</td>
                  <td className="py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                    {row.amount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* In-App Statement Preview & PDF Export Modal */}
      <BottomSheet
        open={statementOpen}
        onClose={() => setStatementOpen(false)}
        title={`Account Statement · ${person.name}`}
        subtitle={`${summary.agreementStates.length} transactions · ${personRepayments.length} repayments`}
        maxWidthClass="sm:max-w-3xl"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setStatementOpen(false)}
              className="apple-btn-secondary"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                setStatementOpen(false);
                window.setTimeout(() => window.print(), 120);
              }}
              className="apple-btn-secondary"
            >
              <Printer className="w-4 h-4" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={() =>
                exportPersonStatementPDF({
                  personName: person.name,
                  subtitle: `Status: ${person.status}`,
                  generatedDate: formatDateDisplay(todayISO, dataset.settings.dateFormat),
                  summaryCurrency: profileCurrency,
                  summaryCards: [
                    {
                      label: 'Receivable Outstanding',
                      value: formatCurrency(
                        summary.receivableOutstandingDisplay,
                        profileCurrency,
                        numFmt
                      ),
                    },
                    {
                      label: 'Payable Outstanding',
                      value: formatCurrency(
                        summary.payableOutstandingDisplay,
                        profileCurrency,
                        numFmt
                      ),
                    },
                    {
                      label: 'Interest Received',
                      value: formatCurrency(
                        summary.interestReceivedDisplay,
                        profileCurrency,
                        numFmt
                      ),
                    },
                    {
                      label: 'Interest Paid',
                      value: formatCurrency(summary.interestPaidDisplay, profileCurrency, numFmt),
                    },
                  ],
                  rows: statementRows.map((r) => ({
                    date: r.date,
                    description: r.description,
                    type: r.type,
                    mode: r.mode,
                    status: r.status,
                    amount: r.amount,
                  })),
                })
              }
              className="apple-btn-primary"
            >
              <Download className="w-4 h-4" />
              <span>Download PDF</span>
            </button>
          </div>
        }
      >
        <div className="rounded-[16px] bg-white text-[#1D1D1F] border border-[#E5E5EA] p-5 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#E5E5EA] rounded-[12px] divide-y sm:divide-y-0 sm:divide-x divide-[#E5E5EA] text-[12px]">
            <div className="p-3">
              <p className="text-[#6E6E73]">Receivable</p>
              <p className="mt-1 text-[14px] font-semibold text-[#34C759] tabular-nums">
                {formatCurrency(summary.receivableOutstandingDisplay, profileCurrency, numFmt)}
              </p>
            </div>
            <div className="p-3">
              <p className="text-[#6E6E73]">Payable</p>
              <p className="mt-1 text-[14px] font-semibold text-[#FF3B30] tabular-nums">
                {formatCurrency(summary.payableOutstandingDisplay, profileCurrency, numFmt)}
              </p>
            </div>
            <div className="p-3">
              <p className="text-[#6E6E73]">Interest Recv.</p>
              <p className="mt-1 text-[14px] font-semibold tabular-nums">
                {formatCurrency(summary.interestReceivedDisplay, profileCurrency, numFmt)}
              </p>
            </div>
            <div className="p-3">
              <p className="text-[#6E6E73]">Interest Paid</p>
              <p className="mt-1 text-[14px] font-semibold tabular-nums">
                {formatCurrency(summary.interestPaidDisplay, profileCurrency, numFmt)}
              </p>
            </div>
          </div>

          {statementRows.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-[#6E6E73]">
              No transactions recorded for {person.name}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-[#E5E5EA] text-[#6E6E73]">
                    <th className="py-2 pr-3 text-left font-medium whitespace-nowrap">Date</th>
                    <th className="py-2 pr-3 text-left font-medium">Description</th>
                    <th className="py-2 pr-3 text-left font-medium whitespace-nowrap">Type</th>
                    <th className="py-2 pr-3 text-left font-medium whitespace-nowrap">Status</th>
                    <th className="py-2 text-right font-medium whitespace-nowrap">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E5EA]/80">
                  {statementRows.map((row, idx) => (
                    <tr key={`modal-stmt-${idx}`}>
                      <td className="py-2.5 pr-3 text-[#6E6E73] whitespace-nowrap tabular-nums">
                        {row.date}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-[#1D1D1F] min-w-[140px]">
                        {row.description}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">{row.type}</td>
                      <td className="py-2.5 pr-3 text-[#6E6E73] whitespace-nowrap">{row.status}</td>
                      <td className="py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                        {row.amount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </BottomSheet>
    </>
  );
};
