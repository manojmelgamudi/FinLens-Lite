import {
  CurrencyCode,
  FinanceDataset,
  PeopleAgreement,
  PeopleAgreementStatus,
  PeopleDirection,
  PeopleEMIMethod,
  PeopleInstallment,
  PeopleInterestOccurrence,
  PeopleOccurrenceStatus,
  PeopleRepayment,
  PeopleRepaymentType,
  Person,
} from '../types/finance';
import { addMonthsWithDueDay, generateLocalId, generateLocalPersonId, getTodayISO, roundCurrency } from './customEmi';
import { getLendingModulePersonIds, isLendingModulePerson, isLendingModuleTransaction } from './lending';

export const PRE_PEOPLE_MIGRATION_BACKUP_KEY = 'finlens_pre_people_migration_backup_v1';
export const CURRENT_PEOPLE_MODEL_VERSION = 1;

const FALLBACK_RATES_TO_INR: Record<string, number> = {
  INR: 1,
  USD: 84.5,
  EUR: 91.2,
  GBP: 107.4,
  AED: 23.0,
};

function convertAmount(
  amount: number,
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
  rates: Record<string, number> = FALLBACK_RATES_TO_INR
): number {
  if (!Number.isFinite(amount)) return 0;
  if (fromCurrency === toCurrency) return amount;
  const fromRate = rates[fromCurrency] ?? (fromCurrency === 'INR' ? 1 : 84.5);
  const toRate = rates[toCurrency] ?? (toCurrency === 'INR' ? 1 : 84.5);
  if (toRate <= 0) return amount;
  return (amount * fromRate) / toRate;
}


export function normalizeLocalISODate(raw?: string | null): string {
  const s = String(raw || '').trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return '';
}

export function deriveDueDay(isoDate: string): number {
  const clean = normalizeLocalISODate(isoDate);
  if (!clean) return 1;
  const day = Number(clean.slice(8, 10));
  return Number.isFinite(day) && day >= 1 && day <= 31 ? day : 1;
}

// ---------------------------------------------------------------------------
// 1. Occurrence Status Resolver (Single Authoritative Rule)
// ---------------------------------------------------------------------------

export function computePeopleOccurrenceStatus(
  params: {
    scheduledAmount: number;
    paidAmount: number;
    dueDate: string;
    skipped?: boolean;
  },
  todayISO: string = getTodayISO()
): PeopleOccurrenceStatus {
  if (params.skipped) return 'Skipped';
  const scheduled = roundCurrency(Math.max(0, Number(params.scheduledAmount) || 0));
  const paid = roundCurrency(Math.max(0, Number(params.paidAmount) || 0));
  const remaining = Math.max(0, roundCurrency(scheduled - paid));

  if (scheduled > 0 && remaining <= 0.01) return 'Paid';
  const due = normalizeLocalISODate(params.dueDate);
  if (due && due < todayISO) return 'Overdue';
  if (paid > 0.005 && remaining > 0.01) return 'Partial';
  if (due && due.slice(0, 7) <= todayISO.slice(0, 7)) return 'Pending';
  return 'Upcoming';
}

// ---------------------------------------------------------------------------
// 2. EMI Calculation Engine (Principal-Only Zero-Interest Structured Schedules)
// ---------------------------------------------------------------------------

export interface PeopleEMICalculationInput {
  principalAmount: number;
  emiMethod: PeopleEMIMethod;
  emiInstallmentCount?: number;
  emiMonthlyAmount?: number;
}

export interface PeopleEMICalculationResult {
  principalAmount: number;
  emiMethod: PeopleEMIMethod;
  installmentCount: number;
  monthlyInstallmentAmount: number;
  finalInstallmentAmount: number;
  installmentAmounts: number[];
  hasUnevenFinal: boolean;
}

export function calculatePeopleEMI(input: PeopleEMICalculationInput): PeopleEMICalculationResult {
  const principal = roundCurrency(Number(input.principalAmount) || 0);
  if (!Number.isFinite(principal) || principal <= 0) {
    throw new Error('Principal amount must be greater than zero.');
  }

  if (input.emiMethod === 'fixed_monthly') {
    const monthly = roundCurrency(Number(input.emiMonthlyAmount) || 0);
    if (!Number.isFinite(monthly) || monthly <= 0) {
      throw new Error('Monthly EMI amount must be greater than zero.');
    }
    if (monthly > principal + 0.001) {
      throw new Error('Monthly EMI amount cannot exceed the principal amount.');
    }

    const count = Math.ceil((principal - 1e-6) / monthly);
    if (!Number.isFinite(count) || count < 1 || count > 240) {
      throw new Error('Installment schedule must be between 1 and 240 months.');
    }

    const installmentAmounts: number[] = [];
    let running = 0;
    for (let i = 0; i < count; i++) {
      if (i === count - 1) {
        const finalAmt = roundCurrency(principal - running);
        if (finalAmt > 0) installmentAmounts.push(finalAmt);
      } else {
        installmentAmounts.push(monthly);
        running = roundCurrency(running + monthly);
      }
    }

    const finalInstallmentAmount = installmentAmounts[installmentAmounts.length - 1] || monthly;
    return {
      principalAmount: principal,
      emiMethod: 'fixed_monthly',
      installmentCount: installmentAmounts.length,
      monthlyInstallmentAmount: monthly,
      finalInstallmentAmount,
      installmentAmounts,
      hasUnevenFinal: Math.abs(finalInstallmentAmount - monthly) > 0.01,
    };
  }

  // fixed_count
  const rawCount = Number(input.emiInstallmentCount);
  if (!Number.isInteger(rawCount) || rawCount < 1 || rawCount > 240) {
    throw new Error('Number of installments must be a whole number between 1 and 240.');
  }
  const count = rawCount;
  let baseMonthly = roundCurrency(principal / count);
  if (count > 1 && roundCurrency(baseMonthly * (count - 1)) >= principal) {
    baseMonthly = Math.floor((principal / count) * 100) / 100;
  }
  if (baseMonthly <= 0) {
    throw new Error('Principal is too small for the selected number of installments.');
  }

  const installmentAmounts: number[] = [];
  let running = 0;
  for (let i = 0; i < count; i++) {
    if (i === count - 1) {
      const finalAmt = roundCurrency(principal - running);
      if (finalAmt > 0) installmentAmounts.push(finalAmt);
    } else {
      installmentAmounts.push(baseMonthly);
      running = roundCurrency(running + baseMonthly);
    }
  }

  const finalInstallmentAmount = installmentAmounts[installmentAmounts.length - 1] || baseMonthly;
  return {
    principalAmount: principal,
    emiMethod: 'fixed_count',
    installmentCount: installmentAmounts.length,
    monthlyInstallmentAmount: baseMonthly,
    finalInstallmentAmount,
    installmentAmounts,
    hasUnevenFinal: Math.abs(finalInstallmentAmount - baseMonthly) > 0.01,
  };
}

export function generatePeopleInstallments(
  agreement: PeopleAgreement,
  todayISO: string = getTodayISO()
): PeopleInstallment[] {
  if (agreement.repaymentType !== 'EMI') return [];
  const calc = calculatePeopleEMI({
    principalAmount: agreement.principalAmount,
    emiMethod: agreement.emiMethod || 'fixed_count',
    emiInstallmentCount: agreement.emiInstallmentCount,
    emiMonthlyAmount: agreement.emiMonthlyAmount,
  });

  const firstDue =
    normalizeLocalISODate(agreement.firstPaymentDate) ||
    addMonthsWithDueDay(agreement.transactionDate || todayISO, 1);
  const dueDay =
    agreement.dueDay && agreement.dueDay >= 1 && agreement.dueDay <= 31
      ? Math.floor(agreement.dueDay)
      : deriveDueDay(firstDue);

  const now = new Date().toISOString();
  return calc.installmentAmounts.map((amt, idx) => {
    const dueDate = addMonthsWithDueDay(firstDue, idx, dueDay);
    const status = computePeopleOccurrenceStatus(
      { scheduledAmount: amt, paidAmount: 0, dueDate, skipped: false },
      todayISO
    );
    return {
      id: `${agreement.id}-I${String(idx + 1).padStart(2, '0')}`,
      agreementId: agreement.id,
      personId: agreement.personId,
      personName: agreement.personName,
      installmentNumber: idx + 1,
      dueDate,
      scheduledAmount: amt,
      paidAmount: 0,
      outstandingAmount: amt,
      status,
      paidDate: '',
      skipped: false,
      notes: '',
      createdAt: now,
      updatedAt: now,
    };
  });
}

// ---------------------------------------------------------------------------
// 3. Monthly Interest Calculation & Schedule Engine
// ---------------------------------------------------------------------------

export function calculateMonthlyInterest(
  outstandingPrincipal: number,
  monthlyInterestRatePct: number
): number {
  const prin = Math.max(0, Number(outstandingPrincipal) || 0);
  const rate = Math.max(0, Number(monthlyInterestRatePct) || 0);
  return roundCurrency((prin * rate) / 100);
}

/**
 * Generates/refreshes monthly interest occurrences for an Interest agreement.
 * - Preserves historical principalBasis & expectedInterest for paid/partially-paid/skipped periods.
 * - Recalculates future unpaid occurrences strictly using the current outstanding principal.
 * - Never capitalizes unpaid interest into principal.
 */
export function buildInterestOccurrences(
  agreement: PeopleAgreement,
  storedOccurrences: PeopleInterestOccurrence[],
  repayments: PeopleRepayment[],
  todayISO: string = getTodayISO(),
  horizonMonthsAhead = 6
): PeopleInterestOccurrence[] {
  if (agreement.repaymentType !== 'Interest') return [];

  const rate = Math.max(0, Number(agreement.monthlyInterestRate) || 0);
  const firstDue =
    normalizeLocalISODate(agreement.firstPaymentDate) ||
    addMonthsWithDueDay(agreement.transactionDate || todayISO, 1);
  const dueDay =
    agreement.dueDay && agreement.dueDay >= 1 && agreement.dueDay <= 31
      ? Math.floor(agreement.dueDay)
      : deriveDueDay(firstDue);

  const deadline = normalizeLocalISODate(agreement.dueDate);
  const agreementRepayments = repayments
    .filter((r) => r.agreementId === agreement.id)
    .sort((a, b) => (a.paymentDate || a.createdAt).localeCompare(b.paymentDate || b.createdAt));

  // Total principal repaid to compute current outstanding principal
  const totalPrincipalRepaid = roundCurrency(
    agreementRepayments.reduce((acc, r) => acc + (Number(r.principalComponent) || 0), 0)
  );
  const currentOutstandingPrincipal = Math.max(
    0,
    roundCurrency(agreement.principalAmount - totalPrincipalRepaid)
  );

  // Determine how many periods to materialize:
  // cover existing stored occurrences + all months from firstDue up to today + horizonMonthsAhead (capped by deadline if given)
  const storedByPeriod = new Map<number, PeopleInterestOccurrence>();
  let maxStoredPeriod = 0;
  for (const occ of storedOccurrences) {
    if (occ.agreementId === agreement.id) {
      storedByPeriod.set(occ.periodNumber, occ);
      if (occ.periodNumber > maxStoredPeriod) maxStoredPeriod = occ.periodNumber;
    }
  }

  const startYear = Number(firstDue.slice(0, 4));
  const startMonth = Number(firstDue.slice(5, 7));
  const todayYear = Number(todayISO.slice(0, 4));
  const todayMonth = Number(todayISO.slice(5, 7));
  const monthsSinceStart = (todayYear - startYear) * 12 + (todayMonth - startMonth);

  let targetPeriods = Math.max(
    1,
    maxStoredPeriod,
    Math.min(120, Math.max(0, monthsSinceStart) + horizonMonthsAhead)
  );

  if (deadline && deadline >= firstDue) {
    const endYear = Number(deadline.slice(0, 4));
    const endMonth = Number(deadline.slice(5, 7));
    const monthsToDeadline = (endYear - startYear) * 12 + (endMonth - startMonth) + 1;
    targetPeriods = Math.max(maxStoredPeriod, Math.min(targetPeriods, Math.max(1, monthsToDeadline)));
  }

  // If agreement is fully settled or archived, don't keep projecting extra empty future periods
  if (currentOutstandingPrincipal <= 0.01 || agreement.status === 'Archived') {
    targetPeriods = Math.max(maxStoredPeriod, 1);
  }

  const now = new Date().toISOString();
  const result: PeopleInterestOccurrence[] = [];

  for (let p = 1; p <= targetPeriods; p++) {
    const existing = storedByPeriod.get(p);
    const id = existing?.id || `${agreement.id}-INT${String(p).padStart(2, '0')}`;
    const dueDate = existing?.dueDate || addMonthsWithDueDay(firstDue, p - 1, dueDay);

    const linkedPayments = agreementRepayments.filter((r) => r.interestOccurrenceId === id);
    const paidAmount = roundCurrency(
      linkedPayments.reduce((acc, r) => acc + (Number(r.interestComponent) || 0), 0)
    );
    const latestPaidDate =
      linkedPayments
        .map((r) => r.paymentDate)
        .filter(Boolean)
        .sort()
        .slice(-1)[0] || '';

    const isHistorical = paidAmount > 0.005 || Boolean(existing?.skipped);

    let principalBasis: number;
    let expectedInterest: number;

    if (isHistorical && existing) {
      // STRICT RULE: preserve historical interest amounts when principal later changes!
      principalBasis = roundCurrency(existing.principalBasis);
      expectedInterest = roundCurrency(existing.expectedInterest);
    } else if (existing && dueDate < todayISO && currentOutstandingPrincipal <= 0.01) {
      principalBasis = roundCurrency(existing.principalBasis);
      expectedInterest = roundCurrency(existing.expectedInterest);
    } else if (existing && dueDate < todayISO && paidAmount === 0) {
      // For unpaid past due dates, compute basis from principal as of that dueDate
      const repaidBeforeDue = roundCurrency(
        agreementRepayments
          .filter((r) => r.paymentDate && r.paymentDate <= dueDate)
          .reduce((acc, r) => acc + (Number(r.principalComponent) || 0), 0)
      );
      principalBasis = Math.max(0, roundCurrency(agreement.principalAmount - repaidBeforeDue));
      expectedInterest = calculateMonthlyInterest(principalBasis, rate);
    } else {
      // Future / current unpaid period uses current outstanding principal
      principalBasis = currentOutstandingPrincipal;
      expectedInterest = calculateMonthlyInterest(principalBasis, rate);
    }

    // Don't project brand-new zero-interest future occurrences once principal is 0
    if (!existing && p > Math.max(1, monthsSinceStart + 1) && currentOutstandingPrincipal <= 0.01) {
      continue;
    }

    const remainingAmount = Math.max(0, roundCurrency(expectedInterest - paidAmount));
    const status = computePeopleOccurrenceStatus(
      {
        scheduledAmount: expectedInterest,
        paidAmount,
        dueDate,
        skipped: existing?.skipped,
      },
      todayISO
    );

    result.push({
      id,
      agreementId: agreement.id,
      personId: agreement.personId,
      personName: agreement.personName,
      periodNumber: p,
      dueDate,
      principalBasis,
      interestRate: rate,
      expectedInterest,
      paidAmount,
      remainingAmount,
      status: expectedInterest <= 0.01 && !existing?.skipped && !isHistorical ? 'Paid' : status,
      paidDate: latestPaidDate || existing?.paidDate || '',
      skipped: Boolean(existing?.skipped),
      skippedAt: existing?.skippedAt,
      notes: existing?.notes || '',
      createdAt: existing?.createdAt || now,
      updatedAt: existing?.updatedAt || now,
    });
  }

  return result;
}

// ---------------------------------------------------------------------------
// 4. Authoritative Agreement State Computation
// ---------------------------------------------------------------------------

export interface AgreementState {
  agreement: PeopleAgreement;
  effectiveStatus: PeopleAgreementStatus;
  originalPrincipal: number;
  principalRepaid: number;
  interestPaid: number;
  totalPaid: number;
  outstandingPrincipal: number;
  currentMonthlyInterest: number;
  unpaidInterestTotal: number;
  installments: PeopleInstallment[];
  interestOccurrences: PeopleInterestOccurrence[];
  repayments: PeopleRepayment[];
  progressPct: number;
  nextPaymentDate: string | null;
  nextPaymentAmount: number | null;
  nextOccurrenceKind: 'installment' | 'interest' | 'onetime' | null;
  nextOccurrenceId: string | null;
  overdueCount: number;
  pendingCount: number;
  upcomingCount: number;
  paidCount: number;
  skippedCount: number;
  isOneTimeOverdue: boolean;
}

export function computeAgreementState(
  agreement: PeopleAgreement,
  allInstallments: PeopleInstallment[] = [],
  allInterestOccurrences: PeopleInterestOccurrence[] = [],
  allRepayments: PeopleRepayment[] = [],
  todayISO: string = getTodayISO()
): AgreementState {
  const repayments = allRepayments
    .filter((r) => r.agreementId === agreement.id)
    .sort((a, b) => (b.paymentDate || b.createdAt).localeCompare(a.paymentDate || a.createdAt));

  const principalRepaid = roundCurrency(
    repayments.reduce((acc, r) => acc + Math.max(0, Number(r.principalComponent) || 0), 0)
  );
  const interestPaid = roundCurrency(
    repayments.reduce((acc, r) => acc + Math.max(0, Number(r.interestComponent) || 0), 0)
  );
  const totalPaid = roundCurrency(principalRepaid + interestPaid);
  const originalPrincipal = roundCurrency(Math.max(0, Number(agreement.principalAmount) || 0));
  const outstandingPrincipal = Math.max(0, roundCurrency(originalPrincipal - principalRepaid));
  const progressPct =
    originalPrincipal > 0
      ? Math.min(100, Math.max(0, roundCurrency((principalRepaid / originalPrincipal) * 100)))
      : 0;

  let installments: PeopleInstallment[] = [];
  let interestOccurrences: PeopleInterestOccurrence[] = [];
  let currentMonthlyInterest = 0;
  let unpaidInterestTotal = 0;

  let overdueCount = 0;
  let pendingCount = 0;
  let upcomingCount = 0;
  let paidCount = 0;
  let skippedCount = 0;
  let isOneTimeOverdue = false;

  let nextPaymentDate: string | null = null;
  let nextPaymentAmount: number | null = null;
  let nextOccurrenceKind: AgreementState['nextOccurrenceKind'] = null;
  let nextOccurrenceId: string | null = null;

  if (agreement.repaymentType === 'EMI') {
    const stored = allInstallments
      .filter((i) => i.agreementId === agreement.id)
      .sort((a, b) => a.installmentNumber - b.installmentNumber);

    installments = stored.map((inst) => {
      const linked = repayments.filter((r) => r.installmentId === inst.id);
      const paidAmt = roundCurrency(
        linked.reduce((acc, r) => acc + (Number(r.principalComponent) || Number(r.totalAmount) || 0), 0)
      );
      const outstanding = Math.max(0, roundCurrency(inst.scheduledAmount - paidAmt));
      const latestDate =
        linked
          .map((r) => r.paymentDate)
          .filter(Boolean)
          .sort()
          .slice(-1)[0] || '';
      const status = computePeopleOccurrenceStatus(
        {
          scheduledAmount: inst.scheduledAmount,
          paidAmount: paidAmt,
          dueDate: inst.dueDate,
          skipped: inst.skipped,
        },
        todayISO
      );

      if (status === 'Overdue') overdueCount++;
      else if (status === 'Pending' || status === 'Partial') pendingCount++;
      else if (status === 'Upcoming') upcomingCount++;
      else if (status === 'Paid') paidCount++;
      else if (status === 'Skipped') skippedCount++;

      return {
        ...inst,
        paidAmount: paidAmt,
        outstandingAmount: outstanding,
        paidDate: latestDate || inst.paidDate || '',
        status,
      };
    });

    const nextInst = installments.find(
      (i) => i.status !== 'Paid' && i.status !== 'Skipped' && i.outstandingAmount > 0.01
    );
    if (nextInst) {
      nextPaymentDate = nextInst.dueDate;
      nextPaymentAmount = nextInst.outstandingAmount;
      nextOccurrenceKind = 'installment';
      nextOccurrenceId = nextInst.id;
    }
  } else if (agreement.repaymentType === 'Interest') {
    currentMonthlyInterest = calculateMonthlyInterest(
      outstandingPrincipal,
      agreement.monthlyInterestRate || 0
    );
    interestOccurrences = buildInterestOccurrences(
      agreement,
      allInterestOccurrences,
      allRepayments,
      todayISO
    );
    for (const occ of interestOccurrences) {
      if (occ.status === 'Overdue') {
        overdueCount++;
        unpaidInterestTotal = roundCurrency(unpaidInterestTotal + occ.remainingAmount);
      } else if (occ.status === 'Pending' || occ.status === 'Partial') {
        pendingCount++;
        unpaidInterestTotal = roundCurrency(unpaidInterestTotal + occ.remainingAmount);
      } else if (occ.status === 'Upcoming') {
        upcomingCount++;
      } else if (occ.status === 'Paid') {
        paidCount++;
      } else if (occ.status === 'Skipped') {
        skippedCount++;
      }
    }

    const nextOcc = interestOccurrences.find(
      (o) => o.status !== 'Paid' && o.status !== 'Skipped' && o.remainingAmount > 0.01
    );
    if (nextOcc) {
      nextPaymentDate = nextOcc.dueDate;
      nextPaymentAmount = nextOcc.remainingAmount;
      nextOccurrenceKind = 'interest';
      nextOccurrenceId = nextOcc.id;
    }
  } else {
    // One-time
    const cleanDue = normalizeLocalISODate(agreement.dueDate);
    if (outstandingPrincipal > 0.01 && cleanDue) {
      if (cleanDue < todayISO) {
        isOneTimeOverdue = true;
        overdueCount = 1;
      } else if (cleanDue.slice(0, 7) <= todayISO.slice(0, 7)) {
        pendingCount = 1;
      } else {
        upcomingCount = 1;
      }
      nextPaymentDate = cleanDue;
      nextPaymentAmount = outstandingPrincipal;
      nextOccurrenceKind = 'onetime';
      nextOccurrenceId = agreement.id;
    } else if (outstandingPrincipal <= 0.01) {
      paidCount = 1;
    }
  }

  let effectiveStatus: PeopleAgreementStatus = agreement.status;
  if (agreement.status !== 'Archived') {
    effectiveStatus =
      originalPrincipal > 0 && outstandingPrincipal <= 0.01 ? 'Completed' : 'Active';
  }

  return {
    agreement: {
      ...agreement,
      status: effectiveStatus,
    },
    effectiveStatus,
    originalPrincipal,
    principalRepaid,
    interestPaid,
    totalPaid,
    outstandingPrincipal,
    currentMonthlyInterest,
    unpaidInterestTotal,
    installments,
    interestOccurrences,
    repayments,
    progressPct,
    nextPaymentDate,
    nextPaymentAmount,
    nextOccurrenceKind,
    nextOccurrenceId,
    overdueCount,
    pendingCount,
    upcomingCount,
    paidCount,
    skippedCount,
    isOneTimeOverdue,
  };
}

// ---------------------------------------------------------------------------
// 5. Centralized Upcoming & Notification Feed (Single Source of Truth)
// ---------------------------------------------------------------------------

export interface PeopleUpcomingItem {
  id: string; // authoritative occurrence ID (installment.id, interestOccurrence.id, or agreement.id)
  kind: 'installment' | 'interest' | 'onetime';
  agreementId: string;
  agreementTitle: string;
  personId: string;
  personName: string;
  direction: PeopleDirection;
  repaymentType: PeopleRepaymentType;
  dueDate: string;
  scheduledAmount: number;
  paidAmount: number;
  remainingAmount: number;
  currency: CurrencyCode;
  status: PeopleOccurrenceStatus;
  label: string;
  canSkip: boolean;
  paidDate?: string;
}

export function computePeopleUpcomingFeed(
  dataset: FinanceDataset,
  todayISO: string = getTodayISO()
): { activeItems: PeopleUpcomingItem[]; completedItems: PeopleUpcomingItem[] } {
  const agreements = (dataset.peopleAgreements || []).filter((a) => a.status !== 'Archived');
  const archivedPeopleIds = new Set(
    dataset.people.filter((p) => p.status === 'Archived').map((p) => p.id)
  );

  const activeItems: PeopleUpcomingItem[] = [];
  const completedItems: PeopleUpcomingItem[] = [];

  for (const ag of agreements) {
    if (archivedPeopleIds.has(ag.personId)) continue;
    const state = computeAgreementState(
      ag,
      dataset.peopleInstallments || [],
      dataset.peopleInterestOccurrences || [],
      dataset.peopleRepayments || [],
      todayISO
    );

    if (ag.repaymentType === 'EMI') {
      for (const inst of state.installments) {
        const item: PeopleUpcomingItem = {
          id: inst.id,
          kind: 'installment',
          agreementId: ag.id,
          agreementTitle: ag.title,
          personId: ag.personId,
          personName: ag.personName,
          direction: ag.direction,
          repaymentType: 'EMI',
          dueDate: inst.dueDate,
          scheduledAmount: inst.scheduledAmount,
          paidAmount: inst.paidAmount,
          remainingAmount: inst.outstandingAmount,
          currency: ag.currency,
          status: inst.status,
          label: `EMI #${inst.installmentNumber}`,
          canSkip: inst.status !== 'Paid' && inst.status !== 'Skipped',
          paidDate: inst.paidDate,
        };
        if (inst.status === 'Paid' || inst.status === 'Skipped') {
          completedItems.push(item);
        } else {
          activeItems.push(item);
        }
      }
    } else if (ag.repaymentType === 'Interest') {
      for (const occ of state.interestOccurrences) {
        const item: PeopleUpcomingItem = {
          id: occ.id,
          kind: 'interest',
          agreementId: ag.id,
          agreementTitle: ag.title,
          personId: ag.personId,
          personName: ag.personName,
          direction: ag.direction,
          repaymentType: 'Interest',
          dueDate: occ.dueDate,
          scheduledAmount: occ.expectedInterest,
          paidAmount: occ.paidAmount,
          remainingAmount: occ.remainingAmount,
          currency: ag.currency,
          status: occ.status,
          label: `Interest · Month ${occ.periodNumber}`,
          canSkip: occ.status !== 'Paid' && occ.status !== 'Skipped',
          paidDate: occ.paidDate,
        };
        if (occ.status === 'Paid' || occ.status === 'Skipped') {
          if (occ.paidAmount > 0 || occ.skipped) completedItems.push(item);
        } else if (occ.remainingAmount > 0.01) {
          activeItems.push(item);
        }
      }
    } else {
      const cleanDue = normalizeLocalISODate(ag.dueDate);
      if (state.effectiveStatus === 'Completed') {
        completedItems.push({
          id: ag.id,
          kind: 'onetime',
          agreementId: ag.id,
          agreementTitle: ag.title,
          personId: ag.personId,
          personName: ag.personName,
          direction: ag.direction,
          repaymentType: 'One-time',
          dueDate: cleanDue || ag.transactionDate || todayISO,
          scheduledAmount: state.originalPrincipal,
          paidAmount: state.principalRepaid,
          remainingAmount: 0,
          currency: ag.currency,
          status: 'Paid',
          label: 'One-time settled',
          canSkip: false,
          paidDate: state.repayments[0]?.paymentDate,
        });
      } else if (cleanDue && state.outstandingPrincipal > 0.01) {
        const status = computePeopleOccurrenceStatus(
          {
            scheduledAmount: state.originalPrincipal,
            paidAmount: state.principalRepaid,
            dueDate: cleanDue,
          },
          todayISO
        );
        activeItems.push({
          id: ag.id,
          kind: 'onetime',
          agreementId: ag.id,
          agreementTitle: ag.title,
          personId: ag.personId,
          personName: ag.personName,
          direction: ag.direction,
          repaymentType: 'One-time',
          dueDate: cleanDue,
          scheduledAmount: state.originalPrincipal,
          paidAmount: state.principalRepaid,
          remainingAmount: state.outstandingPrincipal,
          currency: ag.currency,
          status,
          label: 'Due date',
          canSkip: false,
        });
      }
    }
  }

  const statusOrder: Record<PeopleOccurrenceStatus, number> = {
    Overdue: 0,
    Partial: 1,
    Pending: 2,
    Upcoming: 3,
    Skipped: 4,
    Paid: 5,
  };

  activeItems.sort((a, b) => {
    const d = a.dueDate.localeCompare(b.dueDate);
    if (d !== 0) return d;
    return statusOrder[a.status] - statusOrder[b.status];
  });

  completedItems.sort((a, b) =>
    (b.paidDate || b.dueDate || '').localeCompare(a.paidDate || a.dueDate || '')
  );

  return { activeItems, completedItems };
}

// ---------------------------------------------------------------------------
// 6. Person & Dashboard Financial Summaries (Strict Lending vs Borrowing Separation)
// ---------------------------------------------------------------------------

export interface PeoplePersonSummary {
  person: Person;
  agreementStates: AgreementState[];
  archivedAgreementStates: AgreementState[];
  totalLentDisplay: number;
  totalBorrowedDisplay: number;
  receivableOutstandingDisplay: number;
  payableOutstandingDisplay: number;
  principalRepaidReceivedDisplay: number;
  principalRepaidPaidDisplay: number;
  interestReceivedDisplay: number;
  interestPaidDisplay: number;
  interestOutstandingReceivableDisplay: number;
  interestOutstandingPayableDisplay: number;
  receivableByCurrency: Record<string, number>;
  payableByCurrency: Record<string, number>;
  activeAgreementsCount: number;
  completedAgreementsCount: number;
  overdueCount: number;
  pendingCount: number;
  upcomingCount: number;
  nextPaymentDate: string | null;
  nextPaymentAmount: number | null;
  nextPaymentCurrency: CurrencyCode | null;
  nextPaymentDirection: PeopleDirection | null;
  hasNeedsReview: boolean;
}

export function computePeoplePersonSummary(
  person: Person,
  dataset: FinanceDataset,
  displayCurrency: CurrencyCode,
  todayISO: string = getTodayISO()
): PeoplePersonSummary {
  const rates = dataset.settings?.exchangeRatesToINR || FALLBACK_RATES_TO_INR;
  const allForPerson = (dataset.peopleAgreements || []).filter((a) => a.personId === person.id);
  const nonArchived = allForPerson.filter((a) => a.status !== 'Archived');
  const archived = allForPerson.filter((a) => a.status === 'Archived');

  const states = nonArchived.map((ag) =>
    computeAgreementState(
      ag,
      dataset.peopleInstallments || [],
      dataset.peopleInterestOccurrences || [],
      dataset.peopleRepayments || [],
      todayISO
    )
  );
  const archivedStates = archived.map((ag) =>
    computeAgreementState(
      ag,
      dataset.peopleInstallments || [],
      dataset.peopleInterestOccurrences || [],
      dataset.peopleRepayments || [],
      todayISO
    )
  );

  let totalLentDisplay = 0;
  let totalBorrowedDisplay = 0;
  let receivableOutstandingDisplay = 0;
  let payableOutstandingDisplay = 0;
  let principalRepaidReceivedDisplay = 0;
  let principalRepaidPaidDisplay = 0;
  let interestReceivedDisplay = 0;
  let interestPaidDisplay = 0;
  let interestOutstandingReceivableDisplay = 0;
  let interestOutstandingPayableDisplay = 0;

  const receivableByCurrency: Record<string, number> = {};
  const payableByCurrency: Record<string, number> = {};

  let activeAgreementsCount = 0;
  let completedAgreementsCount = 0;
  let overdueCount = 0;
  let pendingCount = 0;
  let upcomingCount = 0;
  let hasNeedsReview = false;

  const nextCandidates: { date: string; amount: number; cur: CurrencyCode; dir: PeopleDirection }[] = [];

  for (const st of states) {
    const cur = st.agreement.currency || person.defaultCurrency || 'INR';
    const orig = convertAmount(st.originalPrincipal, cur, displayCurrency, rates);
    const out = convertAmount(st.outstandingPrincipal, cur, displayCurrency, rates);
    const prinPaid = convertAmount(st.principalRepaid, cur, displayCurrency, rates);
    const intPaid = convertAmount(st.interestPaid, cur, displayCurrency, rates);
    const intOut = convertAmount(st.unpaidInterestTotal, cur, displayCurrency, rates);

    if (st.agreement.needsReview) hasNeedsReview = true;

    if (st.agreement.direction === 'Lending') {
      totalLentDisplay += orig;
      receivableOutstandingDisplay += out;
      principalRepaidReceivedDisplay += prinPaid;
      interestReceivedDisplay += intPaid;
      interestOutstandingReceivableDisplay += intOut;
      if (st.outstandingPrincipal > 0.01) {
        receivableByCurrency[cur] = roundCurrency(
          (receivableByCurrency[cur] || 0) + st.outstandingPrincipal
        );
      }
    } else {
      totalBorrowedDisplay += orig;
      payableOutstandingDisplay += out;
      principalRepaidPaidDisplay += prinPaid;
      interestPaidDisplay += intPaid;
      interestOutstandingPayableDisplay += intOut;
      if (st.outstandingPrincipal > 0.01) {
        payableByCurrency[cur] = roundCurrency(
          (payableByCurrency[cur] || 0) + st.outstandingPrincipal
        );
      }
    }

    if (st.effectiveStatus === 'Completed') completedAgreementsCount++;
    else activeAgreementsCount++;

    overdueCount += st.overdueCount;
    pendingCount += st.pendingCount;
    upcomingCount += st.upcomingCount;

    if (st.nextPaymentDate && st.nextPaymentAmount !== null) {
      nextCandidates.push({
        date: st.nextPaymentDate,
        amount: st.nextPaymentAmount,
        cur,
        dir: st.agreement.direction,
      });
    }
  }

  nextCandidates.sort((a, b) => a.date.localeCompare(b.date));
  const next = nextCandidates[0] || null;

  return {
    person,
    agreementStates: states,
    archivedAgreementStates: archivedStates,
    totalLentDisplay: roundCurrency(totalLentDisplay),
    totalBorrowedDisplay: roundCurrency(totalBorrowedDisplay),
    receivableOutstandingDisplay: roundCurrency(receivableOutstandingDisplay),
    payableOutstandingDisplay: roundCurrency(payableOutstandingDisplay),
    principalRepaidReceivedDisplay: roundCurrency(principalRepaidReceivedDisplay),
    principalRepaidPaidDisplay: roundCurrency(principalRepaidPaidDisplay),
    interestReceivedDisplay: roundCurrency(interestReceivedDisplay),
    interestPaidDisplay: roundCurrency(interestPaidDisplay),
    interestOutstandingReceivableDisplay: roundCurrency(interestOutstandingReceivableDisplay),
    interestOutstandingPayableDisplay: roundCurrency(interestOutstandingPayableDisplay),
    receivableByCurrency,
    payableByCurrency,
    activeAgreementsCount,
    completedAgreementsCount,
    overdueCount,
    pendingCount,
    upcomingCount,
    nextPaymentDate: next?.date || null,
    nextPaymentAmount: next?.amount ?? null,
    nextPaymentCurrency: next?.cur || null,
    nextPaymentDirection: next?.dir || null,
    hasNeedsReview,
  };
}

export function computePeopleDashboardMetrics(
  dataset: FinanceDataset,
  displayCurrency: CurrencyCode,
  todayISO: string = getTodayISO()
) {
  const people = dataset.people.filter((p) => !isLendingModulePerson(p));
  const personSummaries = people.map((p) =>
    computePeoplePersonSummary(p, dataset, displayCurrency, todayISO)
  );
  const activeSummaries = personSummaries.filter((s) => s.person.status !== 'Archived');

  const totalLent = roundCurrency(activeSummaries.reduce((acc, s) => acc + s.totalLentDisplay, 0));
  const totalBorrowed = roundCurrency(activeSummaries.reduce((acc, s) => acc + s.totalBorrowedDisplay, 0));
  const totalReceivables = roundCurrency(
    activeSummaries.reduce((acc, s) => acc + s.receivableOutstandingDisplay, 0)
  );
  const totalPayables = roundCurrency(
    activeSummaries.reduce((acc, s) => acc + s.payableOutstandingDisplay, 0)
  );
  const totalInterestReceived = roundCurrency(
    activeSummaries.reduce((acc, s) => acc + s.interestReceivedDisplay, 0)
  );
  const totalInterestPaid = roundCurrency(
    activeSummaries.reduce((acc, s) => acc + s.interestPaidDisplay, 0)
  );

  const inrReceivablesNative = roundCurrency(
    activeSummaries.reduce((acc, s) => acc + (s.receivableByCurrency['INR'] || 0), 0)
  );
  const usdReceivablesNative = roundCurrency(
    activeSummaries.reduce((acc, s) => acc + (s.receivableByCurrency['USD'] || 0), 0)
  );

  const { activeItems, completedItems } = computePeopleUpcomingFeed(dataset, todayISO);
  const overdueCount = activeItems.filter((i) => i.status === 'Overdue').length;
  const pendingCount = activeItems.filter(
    (i) => i.status === 'Pending' || i.status === 'Partial'
  ).length;
  const upcomingCount = activeItems.filter((i) => i.status === 'Upcoming').length;

  return {
    personSummaries,
    activeSummaries,
    totalLent,
    totalBorrowed,
    totalReceivables,
    totalPayables,
    totalOutstandingPrincipal: roundCurrency(totalReceivables + totalPayables),
    totalInterestReceived,
    totalInterestPaid,
    inrReceivablesNative,
    usdReceivablesNative,
    overdueCount,
    pendingCount,
    upcomingCount,
    upcomingFeed: activeItems,
    completedFeed: completedItems,
  };
}

// ---------------------------------------------------------------------------
// 7. Safe Non-Destructive Migration from Legacy People Transactions
// ---------------------------------------------------------------------------

export function migrateLegacyPeopleTransactions(
  dataset: FinanceDataset,
  options: { saveBackup?: (key: string, json: string) => void } = {}
): FinanceDataset {
  const alreadyMigrated = (dataset.peopleMigrationMeta?.version || 0) >= CURRENT_PEOPLE_MODEL_VERSION;
  const hasNewArrays =
    Array.isArray(dataset.peopleAgreements) &&
    Array.isArray(dataset.peopleInstallments) &&
    Array.isArray(dataset.peopleInterestOccurrences) &&
    Array.isArray(dataset.peopleRepayments);

  if (alreadyMigrated && hasNewArrays) {
    return dataset;
  }

  // Backup pre-migration snapshot safely without deleting original transactions
  if (options.saveBackup) {
    try {
      options.saveBackup(PRE_PEOPLE_MIGRATION_BACKUP_KEY, JSON.stringify(dataset));
    } catch {
      // ignore storage quota errors during backup attempt; original transactions stay untouched
    }
  } else {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PRE_PEOPLE_MIGRATION_BACKUP_KEY, JSON.stringify(dataset));
      }
    } catch {
      // ignore
    }
  }

  const lendingPersonIds = getLendingModulePersonIds(dataset.people);
  const now = new Date().toISOString();

  const agreements: PeopleAgreement[] = [...(dataset.peopleAgreements || [])];
  const installments: PeopleInstallment[] = [...(dataset.peopleInstallments || [])];
  const interestOccurrences: PeopleInterestOccurrence[] = [...(dataset.peopleInterestOccurrences || [])];
  const repayments: PeopleRepayment[] = [...(dataset.peopleRepayments || [])];

  const existingLegacyAgIds = new Set(
    agreements.map((a) => a.legacyTransactionId).filter(Boolean) as string[]
  );
  const existingLegacyPayIds = new Set(
    repayments.map((r) => r.legacyTransactionId).filter(Boolean) as string[]
  );
  const migratedTxIds: string[] = [];
  const needsReviewIds: string[] = [];

  const peopleById = new Map(dataset.people.map((p) => [p.id, p]));
  const rates = dataset.settings?.exchangeRatesToINR || FALLBACK_RATES_TO_INR;

  // Step A: Migrate Lending & Borrowing principal transactions -> One-time Agreements
  const sortedTxs = [...dataset.transactions].sort((a, b) =>
    (a.date || a.createdAt || '').localeCompare(b.date || b.createdAt || '') || a.id.localeCompare(b.id)
  );

  for (const tx of sortedTxs) {
    if (tx.status !== 'Active') continue;
    if (isLendingModuleTransaction(tx, lendingPersonIds)) continue;
    if (!tx.personId || !peopleById.has(tx.personId)) continue;
    if (tx.transactionType !== 'Lending' && tx.transactionType !== 'Borrowing') continue;
    if (existingLegacyAgIds.has(tx.id)) continue;

    const person = peopleById.get(tx.personId)!;
    const agId = generateLocalId('agreement', agreements);
    const notesLower = (tx.notes || '').toLowerCase();
    const isLegacyEmiWithoutPlan = tx.transactionMode === 'EMI';
    const hasReconcileNote =
      notesLower.includes('reconcile') || notesLower.includes('double-counting');
    const needsReview = isLegacyEmiWithoutPlan || hasReconcileNote;

    const agreement: PeopleAgreement = {
      id: agId,
      personId: person.id,
      personName: person.name,
      direction: tx.transactionType === 'Borrowing' ? 'Borrowing' : 'Lending',
      title: (tx.description || '').trim() || `${tx.transactionType} (${tx.id})`,
      repaymentType: 'One-time', // Never invent missing EMI schedules or interest rates
      principalAmount: roundCurrency(Number(tx.amount) || 0),
      currency: tx.currency || person.defaultCurrency || 'INR',
      transactionDate: normalizeLocalISODate(tx.date),
      category: tx.category || 'Personal Loan',
      notes: tx.notes || '',
      status: 'Active',
      legacyTransactionId: tx.id,
      needsReview,
      reviewNote: isLegacyEmiWithoutPlan
        ? 'Migrated from legacy EMI transaction without inventing schedule terms. Review or recreate if an active schedule is needed.'
        : hasReconcileNote
        ? 'Migrated record carries a reconciliation note from original history. Please verify balances.'
        : undefined,
      customFields: { ...(tx.customFields || {}) },
      createdAt: tx.createdAt || now,
      updatedAt: tx.updatedAt || now,
    };

    agreements.push(agreement);
    existingLegacyAgIds.add(tx.id);
    migratedTxIds.push(tx.id);
    if (needsReview) needsReviewIds.push(agId);
  }

  // Track remaining principal per agreement for deterministic allocation of unlinked legacy repayments
  const remainingByAgreementId = new Map<string, number>();
  for (const ag of agreements) {
    remainingByAgreementId.set(ag.id, roundCurrency(ag.principalAmount));
  }
  for (const rep of repayments) {
    const prev = remainingByAgreementId.get(rep.agreementId) || 0;
    remainingByAgreementId.set(rep.agreementId, Math.max(0, roundCurrency(prev - rep.principalComponent)));
  }

  // Map legacy transaction ID -> new agreement ID
  const agByLegacyTxId = new Map<string, PeopleAgreement>();
  for (const ag of agreements) {
    if (ag.legacyTransactionId) agByLegacyTxId.set(ag.legacyTransactionId, ag);
  }

  const isPrincipalReductionAdj = (tx: FinanceDataset['transactions'][number]) => {
    if (tx.transactionType !== 'Interest Adjustment') return false;
    if (typeof tx.reducesPrincipal === 'boolean') return tx.reducesPrincipal;
    const text = `${tx.description} ${tx.notes}`.toLowerCase();
    return text.includes('reduction in balance') || text.includes('deduction from balance');
  };

  // Step B: Migrate Repayments, Principal Reduction Adjustments (e.g. T005), Borrowing Repayments & Interest
  for (const tx of sortedTxs) {
    if (tx.status !== 'Active') continue;
    if (isLendingModuleTransaction(tx, lendingPersonIds)) continue;
    if (!tx.personId || !peopleById.has(tx.personId)) continue;
    if (existingLegacyPayIds.has(tx.id)) continue;

    const isBorrowingRepayment =
      tx.transactionType === 'Expense' &&
      (Boolean(tx.customFields?.isBorrowingRepayment) || tx.customFields?.emiLoanRole === 'Borrowing');
    const isRepayment = tx.transactionType === 'Repayment' || tx.transactionType === 'Income';
    const isPrinAdj = isPrincipalReductionAdj(tx) || tx.transactionType === 'Other Adjustment';
    const isInterestOnly =
      tx.transactionType === 'Interest Earned' ||
      (tx.transactionType === 'Interest Adjustment' && !isPrincipalReductionAdj(tx));

    if (!isBorrowingRepayment && !isRepayment && !isPrinAdj && !isInterestOnly) continue;

    const targetDirection: PeopleDirection = isBorrowingRepayment ? 'Borrowing' : 'Lending';
    const parentTxId =
      typeof tx.customFields?.parentTransactionId === 'string'
        ? tx.customFields.parentTransactionId
        : '';

    const rawAmt = roundCurrency(Number(tx.amount) || 0);
    if (rawAmt <= 0) continue;

    const hasReconcileNote =
      (tx.notes || '').toLowerCase().includes('reconcile') ||
      (tx.notes || '').toLowerCase().includes('double-counting');

    // Explicit parent link takes priority
    if (parentTxId && agByLegacyTxId.has(parentTxId)) {
      const targetAg = agByLegacyTxId.get(parentTxId)!;
      const amtInAgCur = roundCurrency(
        convertAmount(rawAmt, tx.currency || targetAg.currency, targetAg.currency, rates)
      );
      const repId = generateLocalId('repayment', repayments);
      const interestComp = isInterestOnly ? amtInAgCur : 0;
      const prinComp = isInterestOnly ? 0 : amtInAgCur;
      repayments.push({
        id: repId,
        agreementId: targetAg.id,
        personId: targetAg.personId,
        personName: targetAg.personName,
        paymentDate: normalizeLocalISODate(tx.date),
        totalAmount: amtInAgCur,
        principalComponent: prinComp,
        interestComponent: interestComp,
        paymentMethod: tx.paymentMethod || '',
        referenceNumber: tx.referenceNumber || '',
        notes: tx.notes || tx.description || '',
        currency: targetAg.currency,
        legacyTransactionId: tx.id,
        createdAt: tx.createdAt || now,
        updatedAt: tx.updatedAt || now,
      });
      remainingByAgreementId.set(
        targetAg.id,
        Math.max(0, roundCurrency((remainingByAgreementId.get(targetAg.id) || 0) - prinComp))
      );
      existingLegacyPayIds.add(tx.id);
      migratedTxIds.push(tx.id);
      if (hasReconcileNote) {
        targetAg.needsReview = true;
        targetAg.reviewNote = tx.notes;
        if (!needsReviewIds.includes(targetAg.id)) needsReviewIds.push(targetAg.id);
      }
      continue;
    }

    // Match person + direction + currency agreements with remaining balance
    const candidates = agreements.filter(
      (a) =>
        a.personId === tx.personId &&
        a.direction === targetDirection &&
        a.currency === (tx.currency || a.currency)
    );
    if (candidates.length === 0) continue;

    if (isInterestOnly) {
      const targetAg = candidates[0];
      repayments.push({
        id: generateLocalId('repayment', repayments),
        agreementId: targetAg.id,
        personId: targetAg.personId,
        personName: targetAg.personName,
        paymentDate: normalizeLocalISODate(tx.date),
        totalAmount: rawAmt,
        principalComponent: 0,
        interestComponent: rawAmt,
        paymentMethod: tx.paymentMethod || '',
        referenceNumber: tx.referenceNumber || '',
        notes: tx.notes || tx.description || '',
        currency: targetAg.currency,
        legacyTransactionId: tx.id,
        createdAt: tx.createdAt || now,
        updatedAt: tx.updatedAt || now,
      });
      existingLegacyPayIds.add(tx.id);
      migratedTxIds.push(tx.id);
      continue;
    }

    // Distribute unlinked legacy principal repayment sequentially across remaining principal (matches workbook totals exactly!)
    let left = rawAmt;
    let partIdx = 0;
    for (const ag of candidates) {
      if (left <= 0.005) break;
      const avail = remainingByAgreementId.get(ag.id) || 0;
      if (avail <= 0.005) continue;
      const apply = roundCurrency(Math.min(left, avail));
      const suffix = partIdx === 0 ? tx.id : `${tx.id}-P${partIdx + 1}`;
      repayments.push({
        id: generateLocalId('repayment', repayments),
        agreementId: ag.id,
        personId: ag.personId,
        personName: ag.personName,
        paymentDate: normalizeLocalISODate(tx.date),
        totalAmount: apply,
        principalComponent: apply,
        interestComponent: 0,
        paymentMethod: tx.paymentMethod || '',
        referenceNumber: tx.referenceNumber || '',
        notes: tx.notes || tx.description || '',
        currency: ag.currency,
        legacyTransactionId: suffix,
        createdAt: tx.createdAt || now,
        updatedAt: tx.updatedAt || now,
      });
      remainingByAgreementId.set(ag.id, Math.max(0, roundCurrency(avail - apply)));
      left = roundCurrency(left - apply);
      partIdx++;
      if (hasReconcileNote) {
        ag.needsReview = true;
        ag.reviewNote = tx.notes;
        if (!needsReviewIds.includes(ag.id)) needsReviewIds.push(ag.id);
      }
    }
    existingLegacyPayIds.add(tx.id);
    migratedTxIds.push(tx.id);
  }

  // Finalize agreement Completed statuses where migrated repayments fully settled principal
  const finalAgreements = agreements.map((ag) => {
    const rem = remainingByAgreementId.get(ag.id) ?? ag.principalAmount;
    return {
      ...ag,
      status: (ag.principalAmount > 0 && rem <= 0.01 ? 'Completed' : 'Active') as PeopleAgreementStatus,
    };
  });

  return {
    ...dataset,
    peopleAgreements: finalAgreements,
    peopleInstallments: installments,
    peopleInterestOccurrences: interestOccurrences,
    peopleRepayments: repayments,
    peopleMigrationMeta: {
      version: CURRENT_PEOPLE_MODEL_VERSION,
      migratedAt: now,
      backupKey: PRE_PEOPLE_MIGRATION_BACKUP_KEY,
      migratedTxIds,
      needsReviewIds,
    },
  };
}

// ---------------------------------------------------------------------------
// 8. Pure Action Handlers (Strictly Independent of Expenses/Income/Debts/Investments)
// ---------------------------------------------------------------------------

export function isPeopleModuleAction(action: string): boolean {
  return [
    'createPeopleAgreement',
    'updatePeopleAgreement',
    'archivePeopleAgreement',
    'restorePeopleAgreement',
    'recordPeopleRepayment',
    'updatePeopleRepayment',
    'deletePeopleRepayment',
    'skipPeopleOccurrence',
    'unskipPeopleOccurrence',
    'rollbackPeopleMigration',
  ].includes(action);
}

export function applyPeopleModuleAction(
  dataset: FinanceDataset,
  action: string,
  payload: Record<string, unknown>,
  operationId: string,
  todayISO: string = getTodayISO()
): FinanceDataset {
  if (operationId && dataset.activityLog.some((l) => l.operationId === operationId)) {
    return dataset;
  }

  if (action === 'rollbackPeopleMigration') {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(PRE_PEOPLE_MIGRATION_BACKUP_KEY);
        if (raw) {
          return JSON.parse(raw) as FinanceDataset;
        }
      }
    } catch {
      // fall through
    }
    throw new Error('No pre-migration backup snapshot was found on this device.');
  }

  const now = new Date().toISOString();
  const next: FinanceDataset = {
    ...dataset,
    people: [...dataset.people],
    peopleAgreements: [...(dataset.peopleAgreements || [])],
    peopleInstallments: [...(dataset.peopleInstallments || [])],
    peopleInterestOccurrences: [...(dataset.peopleInterestOccurrences || [])],
    peopleRepayments: [...(dataset.peopleRepayments || [])],
    activityLog: [...dataset.activityLog],
    settings: {
      ...dataset.settings,
      lastSyncedAt: now,
    },
  };

  const log = (entityType: string, entityId: string, act: string, summary: string) => {
    next.activityLog.unshift({
      id: generateLocalId('log', next.activityLog),
      operationId,
      timestamp: now,
      actor: 'Local Device',
      entityType,
      entityId,
      action: act,
      summary,
    });
  };

  const syncAgreementStatusAndSchedules = (agreementId: string) => {
    const agIdx = next.peopleAgreements!.findIndex((a) => a.id === agreementId);
    if (agIdx === -1) return;
    const ag = next.peopleAgreements![agIdx];

    if (ag.repaymentType === 'EMI') {
      const updatedInsts = next.peopleInstallments!.map((inst) => {
        if (inst.agreementId !== agreementId) return inst;
        const linked = next.peopleRepayments!.filter((r) => r.installmentId === inst.id);
        const paidAmt = roundCurrency(
          linked.reduce((acc, r) => acc + (Number(r.principalComponent) || Number(r.totalAmount) || 0), 0)
        );
        const latestDate =
          linked
            .map((r) => r.paymentDate)
            .filter(Boolean)
            .sort()
            .slice(-1)[0] || '';
        const status = computePeopleOccurrenceStatus(
          {
            scheduledAmount: inst.scheduledAmount,
            paidAmount: paidAmt,
            dueDate: inst.dueDate,
            skipped: inst.skipped,
          },
          todayISO
        );
        return {
          ...inst,
          paidAmount: paidAmt,
          outstandingAmount: Math.max(0, roundCurrency(inst.scheduledAmount - paidAmt)),
          paidDate: latestDate || inst.paidDate || '',
          status,
          updatedAt: now,
        };
      });
      next.peopleInstallments = updatedInsts;
    } else if (ag.repaymentType === 'Interest') {
      const otherOccs = next.peopleInterestOccurrences!.filter((o) => o.agreementId !== agreementId);
      const rebuilt = buildInterestOccurrences(
        ag,
        next.peopleInterestOccurrences!,
        next.peopleRepayments!,
        todayISO
      );
      next.peopleInterestOccurrences = [...otherOccs, ...rebuilt];
    }

    const totalPrinPaid = roundCurrency(
      next.peopleRepayments!
        .filter((r) => r.agreementId === agreementId)
        .reduce((acc, r) => acc + (Number(r.principalComponent) || 0), 0)
    );
    const outstanding = Math.max(0, roundCurrency(ag.principalAmount - totalPrinPaid));

    if (ag.status !== 'Archived') {
      next.peopleAgreements![agIdx] = {
        ...ag,
        status: ag.principalAmount > 0 && outstanding <= 0.01 ? 'Completed' : 'Active',
        updatedAt: now,
      };
    }
  };

  if (action === 'createPeopleAgreement') {
    const personId = String(payload.personId || '').trim();
    const newPersonName = String(payload.newPersonName || '').trim();
    let person = personId ? next.people.find((p) => p.id === personId) : undefined;

    if (!person && newPersonName) {
      const normalizedNew = newPersonName.toLowerCase();
      person = next.people.find(
        (p) => !isLendingModulePerson(p) && p.name.trim().toLowerCase() === normalizedNew
      );
      if (!person) {
        const newId = generateLocalPersonId(next.people);
        const createdPerson: Person = {
          id: newId,
          name: newPersonName,
          relationship: String(payload.newPersonRelationship || 'Friend').trim() || 'Friend',
          defaultCurrency: String(payload.currency || dataset.settings.defaultCurrency || 'INR'),
          phone: String(payload.newPersonPhone || '').trim(),
          email: '',
          notes: '',
          status: 'Active',
          customFields: {},
          createdAt: now,
          updatedAt: now,
        };
        next.people.push(createdPerson);
        person = createdPerson;
        log('Person', newId, 'CREATE', `Added person ${newPersonName}`);
      }
    }

    if (!person) throw new Error('Please select or enter a person name.');

    const direction: PeopleDirection =
      payload.direction === 'Borrowing' ? 'Borrowing' : 'Lending';
    const repaymentType: PeopleRepaymentType =
      payload.repaymentType === 'EMI' || payload.repaymentType === 'Interest'
        ? payload.repaymentType
        : 'One-time';
    const title = String(payload.title || '').trim();
    if (!title) throw new Error('Transaction name is required.');

    const principalAmount = roundCurrency(Number(payload.principalAmount) || 0);
    if (!Number.isFinite(principalAmount) || principalAmount <= 0) {
      throw new Error('Principal amount must be greater than zero.');
    }

    const currency = String(payload.currency || person.defaultCurrency || 'INR');
    const transactionDate = normalizeLocalISODate(String(payload.transactionDate || todayISO)) || todayISO;
    const dueDate = normalizeLocalISODate(String(payload.dueDate || '')) || undefined;
    const firstPaymentDate =
      repaymentType === 'One-time'
        ? undefined
        : normalizeLocalISODate(String(payload.firstPaymentDate || '')) ||
          addMonthsWithDueDay(transactionDate, 1);
    const dueDay = firstPaymentDate ? deriveDueDay(firstPaymentDate) : undefined;

    const agId = generateLocalId('agreement', next.peopleAgreements!);

    const agreement: PeopleAgreement = {
      id: agId,
      personId: person.id,
      personName: person.name,
      direction,
      title,
      repaymentType,
      principalAmount,
      currency,
      transactionDate,
      dueDate,
      firstPaymentDate,
      dueDay,
      category: String(payload.category || 'Personal Loan').trim() || 'Personal Loan',
      notes: String(payload.notes || '').trim(),
      status: 'Active',
      customFields: (payload.customFields as Record<string, string | number | boolean>) || {},
      createdAt: now,
      updatedAt: now,
    };

    if (repaymentType === 'EMI') {
      const emiMethod: PeopleEMIMethod =
        payload.emiMethod === 'fixed_monthly' ? 'fixed_monthly' : 'fixed_count';
      const calc = calculatePeopleEMI({
        principalAmount,
        emiMethod,
        emiInstallmentCount:
          payload.emiInstallmentCount !== undefined ? Number(payload.emiInstallmentCount) : undefined,
        emiMonthlyAmount:
          payload.emiMonthlyAmount !== undefined ? Number(payload.emiMonthlyAmount) : undefined,
      });
      agreement.emiMethod = emiMethod;
      agreement.emiInstallmentCount = calc.installmentCount;
      agreement.emiMonthlyAmount = calc.monthlyInstallmentAmount;
    }

    if (repaymentType === 'Interest') {
      const rate = Number(payload.monthlyInterestRate);
      if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error('Monthly interest rate must be greater than zero.');
      }
      agreement.monthlyInterestRate = roundCurrency(rate);
    }

    next.peopleAgreements!.push(agreement);

    if (repaymentType === 'EMI') {
      const generated = generatePeopleInstallments(agreement, todayISO);
      next.peopleInstallments!.push(...generated);
    } else if (repaymentType === 'Interest') {
      const generated = buildInterestOccurrences(agreement, [], [], todayISO);
      next.peopleInterestOccurrences!.push(...generated);
    }

    log(
      'PeopleAgreement',
      agId,
      'CREATE',
      `${direction} (${repaymentType}) "${title}" ${principalAmount} ${currency} with ${person.name}`
    );
    return next;
  }

  if (action === 'updatePeopleAgreement') {
    const id = String(payload.id || '').trim();
    const agIdx = next.peopleAgreements!.findIndex((a) => a.id === id);
    if (agIdx === -1) throw new Error('Agreement not found.');
    const existing = next.peopleAgreements![agIdx];

    const nextPersonId =
      payload.personId !== undefined ? String(payload.personId).trim() || existing.personId : existing.personId;
    const matchedPerson = next.people.find((p) => p.id === nextPersonId);
    const nextPersonName = matchedPerson?.name || existing.personName;

    const nextDirection: PeopleDirection =
      payload.direction === 'Borrowing'
        ? 'Borrowing'
        : payload.direction === 'Lending'
        ? 'Lending'
        : existing.direction;

    const nextPrincipal =
      payload.principalAmount !== undefined
        ? roundCurrency(Number(payload.principalAmount) || 0)
        : existing.principalAmount;
    if (!Number.isFinite(nextPrincipal) || nextPrincipal <= 0) {
      throw new Error('Amount must be greater than zero.');
    }

    const totalPrinPaid = roundCurrency(
      next.peopleRepayments!
        .filter((r) => r.agreementId === id)
        .reduce((acc, r) => acc + (Number(r.principalComponent) || 0), 0)
    );
    if (nextPrincipal < totalPrinPaid - 0.01) {
      throw new Error(
        `Amount (${nextPrincipal}) cannot be less than already repaid principal (${totalPrinPaid}). Edit or remove repayments first.`
      );
    }

    const nextCurrency: CurrencyCode =
      payload.currency !== undefined
        ? String(payload.currency).trim() || existing.currency
        : existing.currency;

    const nextTransactionDate =
      payload.transactionDate !== undefined
        ? normalizeLocalISODate(String(payload.transactionDate)) || existing.transactionDate
        : existing.transactionDate;

    const nextDueDate =
      payload.dueDate !== undefined
        ? normalizeLocalISODate(String(payload.dueDate)) || undefined
        : existing.dueDate;

    const nextRepaymentType: PeopleRepaymentType =
      payload.repaymentType === 'EMI' ||
      payload.repaymentType === 'Interest' ||
      payload.repaymentType === 'One-time'
        ? payload.repaymentType
        : existing.repaymentType;

    const nextFirstPaymentDate =
      nextRepaymentType === 'One-time'
        ? undefined
        : payload.firstPaymentDate !== undefined
        ? normalizeLocalISODate(String(payload.firstPaymentDate)) ||
          existing.firstPaymentDate ||
          addMonthsWithDueDay(nextTransactionDate || todayISO, 1)
        : existing.firstPaymentDate || addMonthsWithDueDay(nextTransactionDate || todayISO, 1);

    const nextDueDay = nextFirstPaymentDate ? deriveDueDay(nextFirstPaymentDate) : undefined;

    const updatedAg: PeopleAgreement = {
      ...existing,
      personId: nextPersonId,
      personName: nextPersonName,
      direction: nextDirection,
      title:
        payload.title !== undefined
          ? String(payload.title).trim() || existing.title
          : existing.title,
      repaymentType: nextRepaymentType,
      principalAmount: nextPrincipal,
      currency: nextCurrency,
      transactionDate: nextTransactionDate,
      dueDate: nextDueDate,
      firstPaymentDate: nextFirstPaymentDate,
      dueDay: nextDueDay,
      category:
        payload.category !== undefined ? String(payload.category).trim() : existing.category,
      notes: payload.notes !== undefined ? String(payload.notes).trim() : existing.notes,
      needsReview: payload.needsReview !== undefined ? Boolean(payload.needsReview) : existing.needsReview,
      reviewNote: payload.needsReview === false ? undefined : existing.reviewNote,
      customFields:
        payload.customFields !== undefined
          ? (payload.customFields as Record<string, string | number | boolean>)
          : existing.customFields,
      updatedAt: now,
    };

    if (nextRepaymentType === 'EMI') {
      const emiMethod: PeopleEMIMethod =
        payload.emiMethod === 'fixed_monthly'
          ? 'fixed_monthly'
          : payload.emiMethod === 'fixed_count'
          ? 'fixed_count'
          : existing.emiMethod || 'fixed_count';
      const calc = calculatePeopleEMI({
        principalAmount: nextPrincipal,
        emiMethod,
        emiInstallmentCount:
          payload.emiInstallmentCount !== undefined
            ? Number(payload.emiInstallmentCount)
            : existing.emiInstallmentCount,
        emiMonthlyAmount:
          payload.emiMonthlyAmount !== undefined
            ? Number(payload.emiMonthlyAmount)
            : existing.emiMonthlyAmount,
      });
      updatedAg.emiMethod = emiMethod;
      updatedAg.emiInstallmentCount = calc.installmentCount;
      updatedAg.emiMonthlyAmount = calc.monthlyInstallmentAmount;
      updatedAg.monthlyInterestRate = undefined;
    } else if (nextRepaymentType === 'Interest') {
      const rate =
        payload.monthlyInterestRate !== undefined
          ? Number(payload.monthlyInterestRate)
          : existing.monthlyInterestRate || 0;
      if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error('Monthly interest rate must be greater than zero.');
      }
      updatedAg.monthlyInterestRate = roundCurrency(rate);
      updatedAg.emiMethod = undefined;
      updatedAg.emiInstallmentCount = undefined;
      updatedAg.emiMonthlyAmount = undefined;
    } else {
      updatedAg.emiMethod = undefined;
      updatedAg.emiInstallmentCount = undefined;
      updatedAg.emiMonthlyAmount = undefined;
      updatedAg.monthlyInterestRate = undefined;
    }

    next.peopleAgreements![agIdx] = updatedAg;

    // Keep personName and currency synchronized on linked repayments
    if (nextPersonId !== existing.personId || nextCurrency !== existing.currency) {
      next.peopleRepayments = next.peopleRepayments!.map((r) =>
        r.agreementId === id
          ? {
              ...r,
              personId: nextPersonId,
              personName: nextPersonName,
              currency: nextCurrency,
              updatedAt: now,
            }
          : r
      );
    }

    const scheduleTermsChanged =
      nextRepaymentType !== existing.repaymentType ||
      nextPrincipal !== existing.principalAmount ||
      nextCurrency !== existing.currency ||
      nextFirstPaymentDate !== existing.firstPaymentDate ||
      updatedAg.emiMethod !== existing.emiMethod ||
      updatedAg.emiInstallmentCount !== existing.emiInstallmentCount ||
      updatedAg.emiMonthlyAmount !== existing.emiMonthlyAmount ||
      updatedAg.monthlyInterestRate !== existing.monthlyInterestRate;

    if (scheduleTermsChanged) {
      if (nextRepaymentType === 'EMI') {
        const otherInsts = next.peopleInstallments!.filter((i) => i.agreementId !== id);
        const generated = generatePeopleInstallments(updatedAg, todayISO);
        next.peopleInstallments = [...otherInsts, ...generated];
        // Clear stale interest occurrences if switched from Interest
        next.peopleInterestOccurrences = next.peopleInterestOccurrences!.filter(
          (o) => o.agreementId !== id
        );
        // Re-link existing repayments sequentially to matching installment numbers if old links no longer exist
        const newInstIds = new Set(generated.map((g) => g.id));
        const agReps = next.peopleRepayments!.filter((r) => r.agreementId === id);
        if (agReps.some((r) => r.installmentId && !newInstIds.has(r.installmentId))) {
          let seq = 0;
          const orderedIds = generated.map((g) => g.id);
          next.peopleRepayments = next.peopleRepayments!.map((r) => {
            if (r.agreementId !== id) return r;
            if (!r.installmentId || newInstIds.has(r.installmentId)) return r;
            const mapped = orderedIds[Math.min(seq, orderedIds.length - 1)];
            seq += 1;
            return { ...r, installmentId: mapped, updatedAt: now };
          });
        }
      } else if (nextRepaymentType === 'Interest') {
        next.peopleInstallments = next.peopleInstallments!.filter((i) => i.agreementId !== id);
        const otherOccs = next.peopleInterestOccurrences!.filter((o) => o.agreementId !== id);
        const rebuilt = buildInterestOccurrences(updatedAg, [], next.peopleRepayments!, todayISO);
        next.peopleInterestOccurrences = [...otherOccs, ...rebuilt];
      } else {
        next.peopleInstallments = next.peopleInstallments!.filter((i) => i.agreementId !== id);
        next.peopleInterestOccurrences = next.peopleInterestOccurrences!.filter(
          (o) => o.agreementId !== id
        );
      }
    } else if (nextPersonId !== existing.personId || nextCurrency !== existing.currency) {
      next.peopleInstallments = next.peopleInstallments!.map((i) =>
        i.agreementId === id
          ? {
              ...i,
              personId: nextPersonId,
              personName: nextPersonName,
              currency: nextCurrency,
              updatedAt: now,
            }
          : i
      );
      next.peopleInterestOccurrences = next.peopleInterestOccurrences!.map((o) =>
        o.agreementId === id
          ? {
              ...o,
              personId: nextPersonId,
              personName: nextPersonName,
              currency: nextCurrency,
              updatedAt: now,
            }
          : o
      );
    }

    syncAgreementStatusAndSchedules(id);
    log('PeopleAgreement', id, 'UPDATE', `Updated agreement ${updatedAg.title}`);
    return next;
  }

  if (action === 'archivePeopleAgreement' || action === 'restorePeopleAgreement') {
    const id = String(payload.id || '').trim();
    const agIdx = next.peopleAgreements!.findIndex((a) => a.id === id);
    if (agIdx === -1) throw new Error('Agreement not found.');
    const existing = next.peopleAgreements![agIdx];

    if (action === 'archivePeopleAgreement') {
      next.peopleAgreements![agIdx] = {
        ...existing,
        archivedFromStatus: existing.status === 'Completed' ? 'Completed' : 'Active',
        status: 'Archived',
        updatedAt: now,
      };
      log('PeopleAgreement', id, 'ARCHIVE', `Archived agreement "${existing.title}"`);
    } else {
      next.peopleAgreements![agIdx] = {
        ...existing,
        status: existing.archivedFromStatus || 'Active',
        archivedFromStatus: undefined,
        updatedAt: now,
      };
      syncAgreementStatusAndSchedules(id);
      log('PeopleAgreement', id, 'RESTORE', `Restored agreement "${existing.title}"`);
    }
    return next;
  }

  if (action === 'recordPeopleRepayment') {
    const agreementId = String(payload.agreementId || '').trim();
    const ag = next.peopleAgreements!.find((a) => a.id === agreementId);
    if (!ag) throw new Error('Agreement not found.');
    if (ag.status === 'Archived') {
      throw new Error('Restore this archived agreement before recording repayments.');
    }

    const paymentDate = normalizeLocalISODate(String(payload.paymentDate || todayISO)) || todayISO;
    const installmentId = payload.installmentId ? String(payload.installmentId).trim() : undefined;
    const interestOccurrenceId = payload.interestOccurrenceId
      ? String(payload.interestOccurrenceId).trim()
      : undefined;

    let principalComponent = roundCurrency(Math.max(0, Number(payload.principalComponent ?? 0)));
    let interestComponent = roundCurrency(Math.max(0, Number(payload.interestComponent ?? 0)));

    // If caller supplied only totalAmount (e.g. One-time or EMI), default appropriately
    if (payload.principalComponent === undefined && payload.interestComponent === undefined) {
      const total = roundCurrency(Math.max(0, Number(payload.totalAmount) || 0));
      principalComponent = total;
      interestComponent = 0;
    }

    const totalAmount = roundCurrency(principalComponent + interestComponent);
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      throw new Error('Payment amount must be greater than zero.');
    }

    // Duplicate payment guard
    if (operationId && next.peopleRepayments!.some((r) => r.operationId === operationId)) {
      return dataset;
    }

    const stateBefore = computeAgreementState(
      ag,
      next.peopleInstallments!,
      next.peopleInterestOccurrences!,
      next.peopleRepayments!,
      todayISO
    );

    if (principalComponent > stateBefore.outstandingPrincipal + 0.01) {
      throw new Error(
        `Principal repayment (${principalComponent}) cannot exceed outstanding principal (${stateBefore.outstandingPrincipal}).`
      );
    }

    if (ag.repaymentType === 'EMI' && installmentId) {
      const inst = stateBefore.installments.find((i) => i.id === installmentId);
      if (!inst) throw new Error('Selected EMI installment not found.');
      if (inst.skipped) throw new Error('Cannot record payment for a skipped installment.');
      if (principalComponent > inst.outstandingAmount + 0.01) {
        throw new Error(
          `Payment (${principalComponent}) exceeds remaining amount (${inst.outstandingAmount}) for installment #${inst.installmentNumber}.`
        );
      }
    }

    if (ag.repaymentType === 'Interest' && interestOccurrenceId) {
      const occ = stateBefore.interestOccurrences.find((o) => o.id === interestOccurrenceId);
      if (occ) {
        // Persist the snapshot of historical principalBasis/expectedInterest before mutating
        const existingStoredIdx = next.peopleInterestOccurrences!.findIndex((o) => o.id === occ.id);
        if (existingStoredIdx === -1) {
          next.peopleInterestOccurrences!.push({ ...occ });
        } else {
          next.peopleInterestOccurrences![existingStoredIdx] = {
            ...next.peopleInterestOccurrences![existingStoredIdx],
            principalBasis: occ.principalBasis,
            expectedInterest: occ.expectedInterest,
          };
        }
      }
    }

    const payId = generateLocalId('repayment', next.peopleRepayments!);
    const payment: PeopleRepayment = {
      id: payId,
      agreementId: ag.id,
      personId: ag.personId,
      personName: ag.personName,
      paymentDate,
      totalAmount,
      principalComponent,
      interestComponent,
      installmentId,
      interestOccurrenceId,
      paymentMethod: String(payload.paymentMethod || '').trim(),
      referenceNumber: String(payload.referenceNumber || '').trim(),
      notes: String(payload.notes || '').trim(),
      currency: ag.currency,
      operationId,
      createdAt: now,
      updatedAt: now,
    };

    next.peopleRepayments!.push(payment);
    syncAgreementStatusAndSchedules(ag.id);

    log(
      'PeopleRepayment',
      payId,
      'CREATE',
      `Recorded ${totalAmount} ${ag.currency} (Principal: ${principalComponent}, Interest: ${interestComponent}) for "${ag.title}"`
    );
    return next;
  }

  if (action === 'updatePeopleRepayment') {
    const id = String(payload.id || '').trim();
    const repIdx = next.peopleRepayments!.findIndex((r) => r.id === id);
    if (repIdx === -1) throw new Error('Repayment record not found.');
    const existing = next.peopleRepayments![repIdx];
    const ag = next.peopleAgreements!.find((a) => a.id === existing.agreementId);
    if (!ag) throw new Error('Parent agreement not found.');

    const nextPrin =
      payload.principalComponent !== undefined
        ? roundCurrency(Math.max(0, Number(payload.principalComponent) || 0))
        : existing.principalComponent;
    const nextInt =
      payload.interestComponent !== undefined
        ? roundCurrency(Math.max(0, Number(payload.interestComponent) || 0))
        : existing.interestComponent;
    const nextTotal = roundCurrency(nextPrin + nextInt);
    if (nextTotal <= 0) throw new Error('Updated payment total must be greater than zero.');

    const otherPrinPaid = roundCurrency(
      next.peopleRepayments!
        .filter((r) => r.agreementId === ag.id && r.id !== id)
        .reduce((acc, r) => acc + (Number(r.principalComponent) || 0), 0)
    );
    const maxAllowedPrin = Math.max(0, roundCurrency(ag.principalAmount - otherPrinPaid));
    if (nextPrin > maxAllowedPrin + 0.01) {
      throw new Error(
        `Principal component (${nextPrin}) exceeds remaining principal balance (${maxAllowedPrin}).`
      );
    }

    const revisionHistory = [
      ...(existing.revisionHistory || []),
      {
        updatedAt: now,
        previousTotal: existing.totalAmount,
        previousPrincipal: existing.principalComponent,
        previousInterest: existing.interestComponent,
        previousDate: existing.paymentDate,
        note: String(payload.revisionNote || 'Payment corrected').trim(),
      },
    ];

    next.peopleRepayments![repIdx] = {
      ...existing,
      paymentDate:
        payload.paymentDate !== undefined
          ? normalizeLocalISODate(String(payload.paymentDate)) || existing.paymentDate
          : existing.paymentDate,
      totalAmount: nextTotal,
      principalComponent: nextPrin,
      interestComponent: nextInt,
      paymentMethod:
        payload.paymentMethod !== undefined
          ? String(payload.paymentMethod).trim()
          : existing.paymentMethod,
      referenceNumber:
        payload.referenceNumber !== undefined
          ? String(payload.referenceNumber).trim()
          : existing.referenceNumber,
      notes: payload.notes !== undefined ? String(payload.notes).trim() : existing.notes,
      revisionHistory,
      updatedAt: now,
    };

    syncAgreementStatusAndSchedules(ag.id);
    log('PeopleRepayment', id, 'UPDATE', `Updated repayment ${id} to ${nextTotal} ${ag.currency}`);
    return next;
  }

  if (action === 'deletePeopleRepayment') {
    const id = String(payload.id || '').trim();
    const existing = next.peopleRepayments!.find((r) => r.id === id);
    if (!existing) throw new Error('Repayment record not found.');
    next.peopleRepayments = next.peopleRepayments!.filter((r) => r.id !== id);
    syncAgreementStatusAndSchedules(existing.agreementId);
    log('PeopleRepayment', id, 'DELETE', `Removed repayment ${id} (${existing.totalAmount} ${existing.currency})`);
    return next;
  }

  if (action === 'skipPeopleOccurrence' || action === 'unskipPeopleOccurrence') {
    const isSkip = action === 'skipPeopleOccurrence';
    const kind = String(payload.kind || 'installment');
    const occId = String(payload.occurrenceId || payload.id || '').trim();
    const agreementId = String(payload.agreementId || '').trim();

    if (kind === 'interest') {
      const ag = next.peopleAgreements!.find((a) => a.id === agreementId);
      if (!ag) throw new Error('Agreement not found.');
      const occs = buildInterestOccurrences(
        ag,
        next.peopleInterestOccurrences!,
        next.peopleRepayments!,
        todayISO
      );
      const target = occs.find((o) => o.id === occId);
      if (!target) throw new Error('Interest occurrence not found.');
      if (isSkip && target.status === 'Paid') {
        throw new Error('Cannot skip a paid interest occurrence.');
      }

      const otherOccs = next.peopleInterestOccurrences!.filter((o) => o.id !== occId);
      otherOccs.push({
        ...target,
        skipped: isSkip,
        skippedAt: isSkip ? now : undefined,
        status: isSkip ? 'Skipped' : computePeopleOccurrenceStatus(
          { scheduledAmount: target.expectedInterest, paidAmount: target.paidAmount, dueDate: target.dueDate, skipped: false },
          todayISO
        ),
        updatedAt: now,
      });
      next.peopleInterestOccurrences = otherOccs;
      syncAgreementStatusAndSchedules(agreementId);
      log('PeopleInterestOccurrence', occId, isSkip ? 'SKIP' : 'UNSKIP', `${isSkip ? 'Skipped' : 'Restored'} ${occId}`);
      return next;
    }

    const instIdx = next.peopleInstallments!.findIndex((i) => i.id === occId);
    if (instIdx === -1) throw new Error('Installment not found.');
    const inst = next.peopleInstallments![instIdx];
    if (isSkip && inst.status === 'Paid') {
      throw new Error('Cannot skip a paid installment.');
    }

    next.peopleInstallments![instIdx] = {
      ...inst,
      skipped: isSkip,
      skippedAt: isSkip ? now : undefined,
      status: isSkip ? 'Skipped' : computePeopleOccurrenceStatus(
        { scheduledAmount: inst.scheduledAmount, paidAmount: inst.paidAmount, dueDate: inst.dueDate, skipped: false },
        todayISO
      ),
      updatedAt: now,
    };
    syncAgreementStatusAndSchedules(inst.agreementId);
    log('PeopleInstallment', occId, isSkip ? 'SKIP' : 'UNSKIP', `${isSkip ? 'Skipped' : 'Restored'} ${occId}`);
    return next;
  }

  return dataset;
}
