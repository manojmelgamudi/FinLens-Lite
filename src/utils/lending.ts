import { CurrencyCode, FinanceDataset, Person, Transaction } from '../types/finance';
import { addMonthsWithDueDay, getTodayISO, roundCurrency } from './customEmi';
import { convertCurrency } from './calculations';

export type LendingCycleStatus = 'Paid' | 'Partial' | 'Overdue' | 'Due' | 'Upcoming';

export interface LendingInterestCycle {
  month: string; // YYYY-MM
  dueDate: string; // YYYY-MM-DD
  expectedAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: LendingCycleStatus;
  lastPaidDate?: string;
  payments: Transaction[];
}

export interface LendingLoanRecord {
  transaction: Transaction;
  id: string;
  personName: string;
  title: string;
  date: string;
  mode: string;
  currency: CurrencyCode;
  principal: number;
  principalReturned: number;
  activePrincipal: number;
  isSettled: boolean;
  interestRatePct: number;
  monthlyInterest: number;
  totalInterestCollected: number;
  overdueInterestAmount: number;
  dueThisMonthRemaining: number;
  interestPayments: Transaction[];
  principalReturns: Transaction[];
  cycles: LendingInterestCycle[];
  nextDueCycle: LendingInterestCycle | null;
}

export interface LendingOverviewMetrics {
  activeCount: number;
  settledCount: number;
  activePrincipalTotal: number;
  monthlyExpectedInterest: number;
  totalInterestCollected: number;
  overdueOrDueInterest: number;
}

export interface LendingBorrowerGroup {
  key: string;
  personId: string;
  personName: string;
  currency: CurrencyCode;
  loans: LendingLoanRecord[];
  activeLoansCount: number;
  settledLoansCount: number;
  activePrincipal: number;
  monthlyInterest: number;
  totalInterestCollected: number;
  overdueInterestAmount: number;
  dueThisMonthRemaining: number;
  isSettled: boolean;
  latestDate: string;
  statusLabel: 'Settled' | 'Overdue' | 'Due' | 'On Track';
}

const LENDING_RATE_NOTE_REGEX = /\[Lending(?::\s*([\d.]+)%\/mo)?\]/i;
const LENDING_PARENT_NOTE_REGEX = /\[Loan:\s*([^|\]]+)(?:\|\s*Month:\s*(\d{4}-\d{2})|\|\s*Principal Return)?\]/i;

export function stripLendingMetadataTags(notes?: string): string {
  return String(notes || '')
    .replace(/\s*·?\s*\[Lending(?::[^\]]*)?\]/gi, '')
    .replace(/\s*·?\s*\[Loan:[^\]]*\]/gi, '')
    .trim();
}

export function appendLendingRateTag(userNotes: string, ratePct: number): string {
  const clean = stripLendingMetadataTags(userNotes);
  const tag = `[Lending: ${ratePct}%/mo]`;
  return clean ? `${clean} · ${tag}` : tag;
}

export function appendLendingPaymentTag(
  userNotes: string,
  parentId: string,
  kind: { month?: string; principalReturn?: boolean }
): string {
  const clean = stripLendingMetadataTags(userNotes);
  const tag = kind.principalReturn
    ? `[Loan: ${parentId} | Principal Return]`
    : `[Loan: ${parentId} | Month: ${kind.month || ''}]`;
  return clean ? `${clean} · ${tag}` : tag;
}

export function isLendingModulePerson(person: Person): boolean {
  const rel = String(person.relationship || '').trim().toLowerCase();
  const notes = String(person.notes || '').trim().toLowerCase();
  return (
    Boolean(person.customFields?.lendingModuleOnly) ||
    rel === 'private lending' ||
    notes === 'private lending' ||
    notes.includes('[lending')
  );
}

export function getLendingModulePersonIds(people: Person[] = []): Set<string> {
  const ids = new Set<string>();
  for (const p of people) {
    if (p.id && isLendingModulePerson(p)) {
      ids.add(p.id);
    }
  }
  return ids;
}

export function isStandaloneLendingTransaction(
  tx: Transaction,
  lendingPersonIds?: Set<string>
): boolean {
  if (tx.transactionType !== 'Lending') return false;
  return (
    Boolean(tx.customFields?.lendingModule) ||
    String(tx.category || '').trim().toLowerCase() === 'private lending' ||
    Boolean(tx.personId && lendingPersonIds?.has(tx.personId)) ||
    LENDING_RATE_NOTE_REGEX.test(tx.notes || '') ||
    (!tx.personId && tx.customFields?.interestRatePct !== undefined)
  );
}

export function isStandaloneLendingInterestTransaction(
  tx: Transaction,
  lendingPersonIds?: Set<string>
): boolean {
  if (tx.transactionType !== 'Interest Earned') return false;
  return (
    Boolean(tx.customFields?.lendingModule) ||
    Boolean(tx.customFields?.lendingParentId) ||
    String(tx.category || '').trim().toLowerCase() === 'lending interest' ||
    Boolean(tx.personId && lendingPersonIds?.has(tx.personId)) ||
    LENDING_PARENT_NOTE_REGEX.test(tx.notes || '')
  );
}

export function isStandaloneLendingPrincipalReturn(
  tx: Transaction,
  lendingPersonIds?: Set<string>
): boolean {
  if (tx.transactionType !== 'Repayment') return false;
  return (
    Boolean(tx.customFields?.lendingModule) ||
    Boolean(tx.customFields?.lendingParentId) ||
    String(tx.category || '').trim().toLowerCase() === 'lending principal return' ||
    Boolean(tx.personId && lendingPersonIds?.has(tx.personId)) ||
    LENDING_PARENT_NOTE_REGEX.test(tx.notes || '')
  );
}

export function isLendingModuleTransaction(
  tx: Transaction,
  lendingPersonIds?: Set<string>
): boolean {
  return (
    Boolean(tx.customFields?.lendingModule) ||
    Boolean(tx.personId && lendingPersonIds?.has(tx.personId)) ||
    isStandaloneLendingTransaction(tx, lendingPersonIds) ||
    isStandaloneLendingInterestTransaction(tx, lendingPersonIds) ||
    isStandaloneLendingPrincipalReturn(tx, lendingPersonIds)
  );
}

function resolveLoanInterestRate(loanTx: Transaction): number {
  const customRate = loanTx.customFields?.interestRatePct;
  if (customRate !== undefined && customRate !== null && Number.isFinite(Number(customRate))) {
    return Math.max(0, Number(customRate));
  }
  const noteMatch = String(loanTx.notes || '').match(LENDING_RATE_NOTE_REGEX);
  if (noteMatch && noteMatch[1]) {
    const parsed = Number(noteMatch[1]);
    if (Number.isFinite(parsed)) return Math.max(0, parsed);
  }
  return 0;
}

function resolveLinkedParentId(tx: Transaction): string {
  const fromCustom = String(tx.customFields?.lendingParentId || '').trim();
  if (fromCustom) return fromCustom;
  const noteMatch = String(tx.notes || '').match(LENDING_PARENT_NOTE_REGEX);
  if (noteMatch && noteMatch[1]) {
    return noteMatch[1].trim();
  }
  return '';
}

function resolveInterestMonth(payTx: Transaction, fallbackDate: string): string {
  const customMonth = String(payTx.customFields?.interestMonth || '').trim();
  if (/^\d{4}-\d{2}$/.test(customMonth)) return customMonth;
  const noteMatch = String(payTx.notes || '').match(LENDING_PARENT_NOTE_REGEX);
  if (noteMatch && noteMatch[2] && /^\d{4}-\d{2}$/.test(noteMatch[2])) {
    return noteMatch[2];
  }
  return (payTx.date || fallbackDate).slice(0, 7);
}

export function computeMonthlyInterestAmount(principal: number, interestRatePct: number): number {
  const safePrincipal = Math.max(0, Number(principal) || 0);
  const safeRate = Math.max(0, Number(interestRatePct) || 0);
  return roundCurrency((safePrincipal * safeRate) / 100);
}

export function formatMonthLabel(monthYYYYMM: string): string {
  const [yStr, mStr] = monthYYYYMM.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return monthYYYYMM;
  const date = new Date(y, m - 1, 1);
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function buildInterestCycles(
  loanTx: Transaction,
  monthlyInterest: number,
  interestPayments: Transaction[],
  isSettled: boolean,
  todayISO: string
): LendingInterestCycle[] {
  if (monthlyInterest <= 0 && interestPayments.length === 0) {
    return [];
  }

  const startDate = (loanTx.date || todayISO).slice(0, 10);
  const dueDay = Math.max(1, Math.min(31, Number(startDate.slice(8, 10)) || 1));
  const currentMonth = todayISO.slice(0, 7);
  const nextMonthDate = addMonthsWithDueDay(`${currentMonth}-01`, 1, 1);
  const endMonthLimit = nextMonthDate.slice(0, 7);

  const cycleMap = new Map<string, { dueDate: string; payments: Transaction[] }>();

  if (!isSettled && monthlyInterest > 0) {
    // Monthly interest cycle starts 1 month after the lending date
    let idx = 1;
    while (idx <= 120) {
      const dueDate = addMonthsWithDueDay(startDate, idx, dueDay);
      const monthKey = dueDate.slice(0, 7);
      if (monthKey > endMonthLimit && idx > 1) break;
      cycleMap.set(monthKey, { dueDate, payments: [] });
      if (monthKey >= endMonthLimit) break;
      idx++;
    }
  }

  for (const payTx of interestPayments) {
    const monthKey = resolveInterestMonth(payTx, todayISO);
    const existing = cycleMap.get(monthKey);
    if (existing) {
      existing.payments.push(payTx);
    } else {
      const [y, m] = monthKey.split('-').map(Number);
      const maxDay = y && m ? new Date(y, m, 0).getDate() : dueDay;
      const clampedDay = String(Math.min(dueDay, maxDay)).padStart(2, '0');
      cycleMap.set(monthKey, {
        dueDate: `${monthKey}-${clampedDay}`,
        payments: [payTx],
      });
    }
  }

  const cycles: LendingInterestCycle[] = [];
  for (const [month, entry] of Array.from(cycleMap.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    const paidAmount = roundCurrency(entry.payments.reduce((acc, t) => acc + (t.amount || 0), 0));
    const expectedAmount = monthlyInterest;
    const remainingAmount = Math.max(0, roundCurrency(expectedAmount - paidAmount));

    let status: LendingCycleStatus;
    if (expectedAmount > 0 && paidAmount >= expectedAmount - 0.01) {
      status = 'Paid';
    } else if (paidAmount > 0) {
      status = 'Partial';
    } else if (entry.dueDate < todayISO) {
      status = 'Overdue';
    } else if (month <= currentMonth) {
      status = 'Due';
    } else {
      status = 'Upcoming';
    }

    const sortedPayments = [...entry.payments].sort((a, b) =>
      (b.date || b.createdAt || '').localeCompare(a.date || a.createdAt || '')
    );

    cycles.push({
      month,
      dueDate: entry.dueDate,
      expectedAmount,
      paidAmount,
      remainingAmount,
      status,
      lastPaidDate: sortedPayments[0]?.date || undefined,
      payments: sortedPayments,
    });
  }

  return cycles;
}

export function computeLendingRecords(
  transactions: Transaction[],
  todayISO: string = getTodayISO(),
  people: Person[] = []
): LendingLoanRecord[] {
  const lendingPersonIds = getLendingModulePersonIds(people);
  const activeTx = transactions.filter((t) => t.status === 'Active');
  const lendingRoots = activeTx.filter((t) =>
    isStandaloneLendingTransaction(t, lendingPersonIds)
  );
  const allInterestTx = activeTx.filter((t) =>
    isStandaloneLendingInterestTransaction(t, lendingPersonIds)
  );
  const allReturnTx = activeTx.filter((t) =>
    isStandaloneLendingPrincipalReturn(t, lendingPersonIds)
  );

  const rootCountByPersonId = new Map<string, number>();
  for (const r of lendingRoots) {
    if (r.personId) {
      rootCountByPersonId.set(r.personId, (rootCountByPersonId.get(r.personId) || 0) + 1);
    }
  }

  const records: LendingLoanRecord[] = lendingRoots.map((loanTx) => {
    const isSingleLoanForPerson = Boolean(
      loanTx.personId && rootCountByPersonId.get(loanTx.personId) === 1
    );

    const matchesLoan = (t: Transaction) => {
      const parentId = resolveLinkedParentId(t);
      if (parentId) return parentId === loanTx.id;
      return isSingleLoanForPerson && t.personId === loanTx.personId;
    };

    const interestPayments = allInterestTx
      .filter(matchesLoan)
      .sort((a, b) => (b.date || b.createdAt || '').localeCompare(a.date || a.createdAt || ''));

    const principalReturns = allReturnTx
      .filter(matchesLoan)
      .sort((a, b) => (b.date || b.createdAt || '').localeCompare(a.date || a.createdAt || ''));

    const principal = roundCurrency(loanTx.amount);
    const principalReturned = roundCurrency(
      principalReturns.reduce((acc, t) => acc + (t.amount || 0), 0)
    );
    // Interest payments do NOT reduce principal; only explicit principal returns do.
    const activePrincipal = Math.max(0, roundCurrency(principal - principalReturned));
    const isSettled = activePrincipal <= 0.01;

    const interestRatePct = resolveLoanInterestRate(loanTx);
    // Interest stays calculated on the principal (for active loans, principal stays constant until returned)
    const interestBasePrincipal = isSettled ? 0 : activePrincipal;
    const monthlyInterest = computeMonthlyInterestAmount(interestBasePrincipal, interestRatePct);
    const totalInterestCollected = roundCurrency(
      interestPayments.reduce((acc, t) => acc + (t.amount || 0), 0)
    );

    const cycles = buildInterestCycles(loanTx, monthlyInterest, interestPayments, isSettled, todayISO);

    const overdueInterestAmount = roundCurrency(
      cycles
        .filter((c) => c.status === 'Overdue' || (c.status === 'Partial' && c.dueDate < todayISO))
        .reduce((acc, c) => acc + c.remainingAmount, 0)
    );

    const dueThisMonthRemaining = roundCurrency(
      cycles
        .filter((c) => c.status === 'Due' || c.status === 'Overdue' || c.status === 'Partial')
        .reduce((acc, c) => acc + c.remainingAmount, 0)
    );

    const nextDueCycle =
      cycles.find((c) => c.status !== 'Paid' && c.remainingAmount > 0.01) || null;

    return {
      transaction: loanTx,
      id: loanTx.id,
      personName: loanTx.personName || 'Borrower',
      title: loanTx.description || 'Private Lending',
      date: loanTx.date || todayISO,
      mode: loanTx.paymentMethod || loanTx.transactionMode || 'One-time',
      currency: loanTx.currency || 'INR',
      principal,
      principalReturned,
      activePrincipal,
      isSettled,
      interestRatePct,
      monthlyInterest,
      totalInterestCollected,
      overdueInterestAmount,
      dueThisMonthRemaining,
      interestPayments,
      principalReturns,
      cycles,
      nextDueCycle,
    };
  });

  return records.sort((a, b) => {
    if (a.isSettled !== b.isSettled) return a.isSettled ? 1 : -1;
    return (b.date || '').localeCompare(a.date || '');
  });
}

export function groupLendingRecordsByBorrower(
  records: LendingLoanRecord[],
  displayCurrency: CurrencyCode,
  exchangeRatesToINR: Record<string, number> = {}
): LendingBorrowerGroup[] {
  const groupMap = new Map<string, LendingLoanRecord[]>();

  for (const r of records) {
    const normalizedName = r.personName.trim().toLowerCase();
    const key = normalizedName || r.transaction.personId || r.id;
    const list = groupMap.get(key);
    if (list) {
      list.push(r);
    } else {
      groupMap.set(key, [r]);
    }
  }

  const groups: LendingBorrowerGroup[] = [];

  for (const [key, groupLoans] of groupMap.entries()) {
    const sortedLoans = [...groupLoans].sort((a, b) => {
      if (a.isSettled !== b.isSettled) return a.isSettled ? 1 : -1;
      return (b.date || '').localeCompare(a.date || '');
    });

    const uniqueCurrencies = new Set(sortedLoans.map((l) => l.currency || 'INR'));
    const targetCurrency: CurrencyCode =
      uniqueCurrencies.size === 1 ? (sortedLoans[0].currency || 'INR') : displayCurrency;

    let activeLoansCount = 0;
    let settledLoansCount = 0;
    let activePrincipal = 0;
    let monthlyInterest = 0;
    let totalInterestCollected = 0;
    let overdueInterestAmount = 0;
    let dueThisMonthRemaining = 0;
    let latestDate = '';
    let personId = '';
    let personName = 'Borrower';

    for (const loan of sortedLoans) {
      if (!personId && loan.transaction.personId) {
        personId = loan.transaction.personId;
      }
      if (loan.personName && personName === 'Borrower') {
        personName = loan.personName;
      }
      if (loan.date && loan.date > latestDate) {
        latestDate = loan.date;
      }

      const conv = (amt: number) =>
        loan.currency === targetCurrency
          ? amt
          : convertCurrency(amt, loan.currency, targetCurrency, exchangeRatesToINR);

      totalInterestCollected += conv(loan.totalInterestCollected);
      if (loan.isSettled) {
        settledLoansCount++;
      } else {
        activeLoansCount++;
        activePrincipal += conv(loan.activePrincipal);
        monthlyInterest += conv(loan.monthlyInterest);
        overdueInterestAmount += conv(loan.overdueInterestAmount);
        dueThisMonthRemaining += conv(loan.dueThisMonthRemaining);
      }
    }

    const isSettled = activeLoansCount === 0 && activePrincipal <= 0.01;
    const statusLabel: LendingBorrowerGroup['statusLabel'] = isSettled
      ? 'Settled'
      : overdueInterestAmount > 0.01
      ? 'Overdue'
      : dueThisMonthRemaining > 0.01
      ? 'Due'
      : 'On Track';

    groups.push({
      key,
      personId,
      personName,
      currency: targetCurrency,
      loans: sortedLoans,
      activeLoansCount,
      settledLoansCount,
      activePrincipal: roundCurrency(activePrincipal),
      monthlyInterest: roundCurrency(monthlyInterest),
      totalInterestCollected: roundCurrency(totalInterestCollected),
      overdueInterestAmount: roundCurrency(overdueInterestAmount),
      dueThisMonthRemaining: roundCurrency(dueThisMonthRemaining),
      isSettled,
      latestDate,
      statusLabel,
    });
  }

  return groups.sort((a, b) => {
    if (a.isSettled !== b.isSettled) return a.isSettled ? 1 : -1;
    return (b.latestDate || '').localeCompare(a.latestDate || '');
  });
}

export function computeLendingDashboard(
  dataset: FinanceDataset,
  displayCurrency: CurrencyCode,
  todayISO: string = getTodayISO()
): {
  records: LendingLoanRecord[];
  borrowers: LendingBorrowerGroup[];
  metrics: LendingOverviewMetrics;
  knownBorrowers: string[];
} {
  const rates = dataset.settings.exchangeRatesToINR || {};
  const records = computeLendingRecords(dataset.transactions, todayISO, dataset.people);
  const borrowers = groupLendingRecordsByBorrower(records, displayCurrency, rates);

  let activeCount = 0;
  let settledCount = 0;
  let activePrincipalTotal = 0;
  let monthlyExpectedInterest = 0;
  let totalInterestCollected = 0;
  let overdueOrDueInterest = 0;
  const borrowerSet = new Set<string>();

  for (const r of records) {
    if (r.personName) borrowerSet.add(r.personName);
    totalInterestCollected += convertCurrency(r.totalInterestCollected, r.currency, displayCurrency, rates);
    if (r.isSettled) {
      settledCount++;
    } else {
      activeCount++;
      activePrincipalTotal += convertCurrency(r.activePrincipal, r.currency, displayCurrency, rates);
      monthlyExpectedInterest += convertCurrency(r.monthlyInterest, r.currency, displayCurrency, rates);
      overdueOrDueInterest += convertCurrency(r.dueThisMonthRemaining, r.currency, displayCurrency, rates);
    }
  }

  return {
    records,
    borrowers,
    metrics: {
      activeCount,
      settledCount,
      activePrincipalTotal: roundCurrency(activePrincipalTotal),
      monthlyExpectedInterest: roundCurrency(monthlyExpectedInterest),
      totalInterestCollected: roundCurrency(totalInterestCollected),
      overdueOrDueInterest: roundCurrency(overdueOrDueInterest),
    },
    knownBorrowers: Array.from(borrowerSet).sort((a, b) => a.localeCompare(b)),
  };
}
