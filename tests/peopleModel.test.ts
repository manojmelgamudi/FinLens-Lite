import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyLocalDataset } from '../src/services/localStorageDb.ts';
import { applyOptimisticFinanceAction } from '../src/utils/customEmi.ts';
import {
  PRE_PEOPLE_MIGRATION_BACKUP_KEY,
  applyPeopleModuleAction,
  calculateMonthlyInterest,
  calculatePeopleEMI,
  computeAgreementState,
  computePeopleDashboardMetrics,
  computePeoplePersonSummary,
  computePeopleUpcomingFeed,
  migrateLegacyPeopleTransactions,
} from '../src/utils/peopleModel.ts';
import { createWorkbookInitialDataset } from '../src/utils/workbookSeed.ts';
import { FinanceDataset } from '../src/types/finance.ts';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

function makeBaseDataset(): FinanceDataset {
  let ds = createEmptyLocalDataset();
  ds = applyOptimisticFinanceAction(
    ds,
    'addPerson',
    { name: 'Rahul', relationship: 'Friend', defaultCurrency: 'INR' },
    'op-p1',
    '2026-01-01'
  );
  return ds;
}

describe('FinLens People Module — Lending & Borrowing Agreement Model', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: ReturnType<typeof createMemoryStorage> }).localStorage =
      createMemoryStorage();
  });

  it('handles One-time Lending & Borrowing with partial, multiple repayments and overpayment validation', () => {
    let ds = makeBaseDataset();

    // Create Lending ₹10,000 due 2026-01-10
    ds = applyPeopleModuleAction(
      ds,
      'createPeopleAgreement',
      {
        personId: ds.people[0].id,
        direction: 'Lending',
        title: 'Friend trip loan',
        repaymentType: 'One-time',
        principalAmount: 10000,
        currency: 'INR',
        transactionDate: '2026-01-01',
        dueDate: '2026-01-10',
      },
      'op-l1',
      '2026-01-15'
    );

    const agId = ds.peopleAgreements![0].id;
    let st = computeAgreementState(ds.peopleAgreements![0], [], [], ds.peopleRepayments, '2026-01-15');
    assert.equal(st.isOneTimeOverdue, true);
    assert.equal(st.outstandingPrincipal, 10000);
    assert.equal(st.effectiveStatus, 'Active');

    // First partial repayment: ₹3,000
    ds = applyPeopleModuleAction(
      ds,
      'recordPeopleRepayment',
      {
        agreementId: agId,
        paymentDate: '2026-01-12',
        principalComponent: 3000,
        interestComponent: 0,
        paymentMethod: 'UPI',
        referenceNumber: 'UTR001',
      },
      'op-r1',
      '2026-01-15'
    );

    // Second partial repayment: ₹2,000
    ds = applyPeopleModuleAction(
      ds,
      'recordPeopleRepayment',
      {
        agreementId: agId,
        paymentDate: '2026-01-14',
        principalComponent: 2000,
        interestComponent: 0,
      },
      'op-r2',
      '2026-01-15'
    );

    st = computeAgreementState(ds.peopleAgreements![0], [], [], ds.peopleRepayments, '2026-01-15');
    assert.equal(st.originalPrincipal, 10000);
    assert.equal(st.principalRepaid, 5000);
    assert.equal(st.outstandingPrincipal, 5000);
    assert.equal(st.effectiveStatus, 'Active');

    // Overpayment rejected
    assert.throws(() => {
      applyPeopleModuleAction(
        ds,
        'recordPeopleRepayment',
        { agreementId: agId, paymentDate: '2026-01-15', principalComponent: 6000 },
        'op-r-over',
        '2026-01-15'
      );
    }, /cannot exceed outstanding principal/i);

    // Final ₹5,000 settles agreement
    ds = applyPeopleModuleAction(
      ds,
      'recordPeopleRepayment',
      { agreementId: agId, paymentDate: '2026-01-15', principalComponent: 5000 },
      'op-r3',
      '2026-01-15'
    );
    st = computeAgreementState(ds.peopleAgreements![0], [], [], ds.peopleRepayments, '2026-01-15');
    assert.equal(st.outstandingPrincipal, 0);
    assert.equal(st.effectiveStatus, 'Completed');
    assert.equal(st.isOneTimeOverdue, false);
  });

  it('keeps multiple Lending and Borrowing agreements for the same person separate without hiding in net balance', () => {
    let ds = makeBaseDataset();
    ds = applyPeopleModuleAction(
      ds,
      'createPeopleAgreement',
      {
        personId: ds.people[0].id,
        direction: 'Lending',
        title: 'Loan A',
        repaymentType: 'One-time',
        principalAmount: 10000,
        currency: 'INR',
        transactionDate: '2026-01-01',
      },
      'op-m1',
      '2026-01-15'
    );
    ds = applyPeopleModuleAction(
      ds,
      'createPeopleAgreement',
      {
        personId: ds.people[0].id,
        direction: 'Borrowing',
        title: 'Borrow B',
        repaymentType: 'One-time',
        principalAmount: 5000,
        currency: 'INR',
        transactionDate: '2026-01-02',
      },
      'op-m2',
      '2026-01-15'
    );
    ds = applyPeopleModuleAction(
      ds,
      'createPeopleAgreement',
      {
        personId: ds.people[0].id,
        direction: 'Lending',
        title: 'Loan C',
        repaymentType: 'One-time',
        principalAmount: 3000,
        currency: 'INR',
        transactionDate: '2026-01-03',
      },
      'op-m3',
      '2026-01-15'
    );

    const summary = computePeoplePersonSummary(ds.people[0], ds, 'INR', '2026-01-15');
    assert.equal(summary.agreementStates.length, 3);
    assert.equal(summary.totalLentDisplay, 13000);
    assert.equal(summary.receivableOutstandingDisplay, 13000);
    assert.equal(summary.totalBorrowedDisplay, 5000);
    assert.equal(summary.payableOutstandingDisplay, 5000);
    assert.equal(summary.activeAgreementsCount, 3);
  });

  it('calculates EMI fixed_count and fixed_monthly schedules with remainder adjustment & month-end clamping', () => {
    const fixedCount = calculatePeopleEMI({
      principalAmount: 10000,
      emiMethod: 'fixed_count',
      emiInstallmentCount: 20,
    });
    assert.equal(fixedCount.installmentCount, 20);
    assert.equal(fixedCount.monthlyInstallmentAmount, 500);
    assert.equal(fixedCount.finalInstallmentAmount, 500);
    assert.equal(fixedCount.hasUnevenFinal, false);

    const fixedMonthly = calculatePeopleEMI({
      principalAmount: 10000,
      emiMethod: 'fixed_monthly',
      emiMonthlyAmount: 300,
    });
    assert.equal(fixedMonthly.installmentCount, 34);
    assert.equal(fixedMonthly.monthlyInstallmentAmount, 300);
    assert.equal(fixedMonthly.finalInstallmentAmount, 100);
    assert.equal(fixedMonthly.hasUnevenFinal, true);
    const totalScheduled = fixedMonthly.installmentAmounts.reduce((a, b) => a + b, 0);
    assert.equal(totalScheduled, 10000);

    // Month-end clamping (31st across Feb non-leap, leap year & April)
    let ds = makeBaseDataset();
    ds = applyPeopleModuleAction(
      ds,
      'createPeopleAgreement',
      {
        personId: ds.people[0].id,
        direction: 'Lending',
        title: 'Month-end EMI',
        repaymentType: 'EMI',
        principalAmount: 4000,
        currency: 'INR',
        transactionDate: '2024-01-01',
        emiMethod: 'fixed_count',
        emiInstallmentCount: 4,
        firstPaymentDate: '2024-01-31',
      },
      'op-emi-leap',
      '2024-03-15'
    );
    const insts = ds.peopleInstallments!;
    assert.deepEqual(
      insts.map((i) => i.dueDate),
      ['2024-01-31', '2024-02-29', '2024-03-31', '2024-04-30']
    );
    // Jan & Feb missed installments stay separate and Overdue
    assert.equal(insts[0].status, 'Overdue');
    assert.equal(insts[1].status, 'Overdue');
    assert.equal(insts[2].status, 'Pending');
    assert.equal(insts[3].status, 'Upcoming');

    // Partial payment on EMI #1
    ds = applyPeopleModuleAction(
      ds,
      'recordPeopleRepayment',
      {
        agreementId: ds.peopleAgreements![0].id,
        installmentId: insts[0].id,
        paymentDate: '2024-03-15',
        principalComponent: 400,
      },
      'op-emi-part',
      '2024-03-15'
    );
    let st = computeAgreementState(ds.peopleAgreements![0], ds.peopleInstallments, [], ds.peopleRepayments, '2024-03-15');
    assert.equal(st.installments[0].paidAmount, 400);
    assert.equal(st.installments[0].outstandingAmount, 600);
    assert.equal(st.installments[0].status, 'Overdue');
    assert.equal(st.outstandingPrincipal, 3600);

    // Skipping EMI #2 does NOT reduce principal
    ds = applyPeopleModuleAction(
      ds,
      'skipPeopleOccurrence',
      { kind: 'installment', occurrenceId: insts[1].id, agreementId: ds.peopleAgreements![0].id },
      'op-emi-skip',
      '2024-03-15'
    );
    st = computeAgreementState(ds.peopleAgreements![0], ds.peopleInstallments, [], ds.peopleRepayments, '2024-03-15');
    assert.equal(st.installments[1].status, 'Skipped');
    assert.equal(st.outstandingPrincipal, 3600);
    assert.equal(st.effectiveStatus, 'Active');
  });

  it('handles Interest-based agreements: interest-only, principal-only, combined split, no capitalization, preserves history', () => {
    assert.equal(calculateMonthlyInterest(10000, 3), 300);

    let ds = makeBaseDataset();
    ds = applyPeopleModuleAction(
      ds,
      'createPeopleAgreement',
      {
        personId: ds.people[0].id,
        direction: 'Lending',
        title: 'Interest Loan',
        repaymentType: 'Interest',
        principalAmount: 10000,
        currency: 'INR',
        transactionDate: '2026-01-01',
        monthlyInterestRate: 3,
        firstPaymentDate: '2026-02-01',
      },
      'op-int-1',
      '2026-02-01'
    );
    const agId = ds.peopleAgreements![0].id;
    let st = computeAgreementState(
      ds.peopleAgreements![0],
      [],
      ds.peopleInterestOccurrences,
      ds.peopleRepayments,
      '2026-02-01'
    );
    assert.equal(st.currentMonthlyInterest, 300);
    const m1 = st.interestOccurrences[0];
    assert.equal(m1.expectedInterest, 300);
    assert.equal(m1.principalBasis, 10000);

    // Month 1: Interest-only payment (₹300) does NOT reduce principal
    ds = applyPeopleModuleAction(
      ds,
      'recordPeopleRepayment',
      {
        agreementId: agId,
        interestOccurrenceId: m1.id,
        paymentDate: '2026-02-01',
        principalComponent: 0,
        interestComponent: 300,
      },
      'op-int-p1',
      '2026-02-01'
    );
    st = computeAgreementState(
      ds.peopleAgreements![0],
      [],
      ds.peopleInterestOccurrences,
      ds.peopleRepayments,
      '2026-02-01'
    );
    assert.equal(st.outstandingPrincipal, 10000);
    assert.equal(st.interestPaid, 300);
    assert.equal(st.interestOccurrences[0].status, 'Paid');

    // Principal-only reduction: ₹2,000 -> outstanding ₹8,000 -> next month ₹240
    ds = applyPeopleModuleAction(
      ds,
      'recordPeopleRepayment',
      {
        agreementId: agId,
        paymentDate: '2026-02-15',
        principalComponent: 2000,
        interestComponent: 0,
      },
      'op-int-p2',
      '2026-02-15'
    );
    st = computeAgreementState(
      ds.peopleAgreements![0],
      [],
      ds.peopleInterestOccurrences,
      ds.peopleRepayments,
      '2026-02-15'
    );
    assert.equal(st.outstandingPrincipal, 8000);
    assert.equal(st.currentMonthlyInterest, 240);
    // STRICT: Month 1 historical paid occurrence MUST remain ₹300 on ₹10,000 basis!
    assert.equal(st.interestOccurrences[0].principalBasis, 10000);
    assert.equal(st.interestOccurrences[0].expectedInterest, 300);
    // Month 2 unpaid recalculates to ₹240 on ₹8,000 basis!
    assert.equal(st.interestOccurrences[1].principalBasis, 8000);
    assert.equal(st.interestOccurrences[1].expectedInterest, 240);

    // Combined split payment on Month 2: ₹240 interest + ₹1,000 principal -> ₹7,000 left -> Month 3 ₹210
    ds = applyPeopleModuleAction(
      ds,
      'recordPeopleRepayment',
      {
        agreementId: agId,
        interestOccurrenceId: st.interestOccurrences[1].id,
        paymentDate: '2026-03-01',
        principalComponent: 1000,
        interestComponent: 240,
      },
      'op-int-p3',
      '2026-03-01'
    );
    st = computeAgreementState(
      ds.peopleAgreements![0],
      [],
      ds.peopleInterestOccurrences,
      ds.peopleRepayments,
      '2026-03-01'
    );
    assert.equal(st.outstandingPrincipal, 7000);
    assert.equal(st.interestPaid, 540);
    assert.equal(st.currentMonthlyInterest, 210);
    assert.equal(st.interestOccurrences[1].expectedInterest, 240);
    assert.equal(st.interestOccurrences[2].expectedInterest, 210);
  });

  it('tracks revisionHistory on repayment edit, recalculates on delete, enforces duplicate guard & module independence', () => {
    let ds = makeBaseDataset();
    const txLenBefore = ds.transactions.length;
    const debtLenBefore = ds.debts.length;
    const invLenBefore = ds.investments.length;

    ds = applyPeopleModuleAction(
      ds,
      'createPeopleAgreement',
      {
        personId: ds.people[0].id,
        direction: 'Lending',
        title: 'Independence Check',
        repaymentType: 'One-time',
        principalAmount: 5000,
        currency: 'INR',
        transactionDate: '2026-01-01',
      },
      'op-ind-1',
      '2026-01-10'
    );
    const agId = ds.peopleAgreements![0].id;

    // Record repayment twice with same operationId -> deduplicated
    ds = applyPeopleModuleAction(
      ds,
      'recordPeopleRepayment',
      { agreementId: agId, paymentDate: '2026-01-05', principalComponent: 2000 },
      'op-dup',
      '2026-01-10'
    );
    ds = applyPeopleModuleAction(
      ds,
      'recordPeopleRepayment',
      { agreementId: agId, paymentDate: '2026-01-05', principalComponent: 2000 },
      'op-dup',
      '2026-01-10'
    );
    assert.equal(ds.peopleRepayments!.length, 1);

    // Edit repayment -> saves revisionHistory
    const repId = ds.peopleRepayments![0].id;
    ds = applyPeopleModuleAction(
      ds,
      'updatePeopleRepayment',
      { id: repId, principalComponent: 2500, revisionNote: 'Corrected bank slip' },
      'op-edit-1',
      '2026-01-10'
    );
    assert.equal(ds.peopleRepayments![0].principalComponent, 2500);
    assert.equal(ds.peopleRepayments![0].revisionHistory?.length, 1);
    assert.equal(ds.peopleRepayments![0].revisionHistory?.[0].previousPrincipal, 2000);

    // Archive removes from active Upcoming feed while keeping history
    ds = applyPeopleModuleAction(
      ds,
      'updatePeopleAgreement',
      { id: agId, dueDate: '2026-01-08' },
      'op-due-1',
      '2026-01-10'
    );
    assert.equal(computePeopleUpcomingFeed(ds, '2026-01-10').activeItems.length, 1);
    ds = applyPeopleModuleAction(ds, 'archivePeopleAgreement', { id: agId }, 'op-arch-1', '2026-01-10');
    assert.equal(computePeopleUpcomingFeed(ds, '2026-01-10').activeItems.length, 0);
    assert.equal(ds.peopleRepayments!.length, 1);

    // Restore brings it back
    ds = applyPeopleModuleAction(ds, 'restorePeopleAgreement', { id: agId }, 'op-rest-1', '2026-01-10');
    assert.equal(computePeopleUpcomingFeed(ds, '2026-01-10').activeItems.length, 1);

    // Delete repayment restores full principal
    ds = applyPeopleModuleAction(ds, 'deletePeopleRepayment', { id: repId }, 'op-del-1', '2026-01-10');
    const st = computeAgreementState(ds.peopleAgreements![0], [], [], ds.peopleRepayments, '2026-01-10');
    assert.equal(st.outstandingPrincipal, 5000);

    // STRICT MODULE INDEPENDENCE: no Expenses/Income/Debts/Investments created
    assert.equal(ds.transactions.length, txLenBefore);
    assert.equal(ds.debts.length, debtLenBefore);
    assert.equal(ds.investments.length, invLenBefore);
  });

  it('safely migrates WORKBOOK_INITIAL_TRANSACTIONS non-destructively preserving balances & flagging Revanth needsReview', () => {
    const seed = createWorkbookInitialDataset();
    const originalTxCount = seed.transactions.length;
    let backupSaved = '';

    const migrated = migrateLegacyPeopleTransactions(seed, {
      saveBackup: (key, json) => {
        if (key === PRE_PEOPLE_MIGRATION_BACKUP_KEY) backupSaved = json;
      },
    });

    assert.ok(backupSaved.length > 100, 'Pre-migration backup snapshot must be saved');
    assert.equal(
      migrated.transactions.length,
      originalTxCount,
      'Original legacy transactions must never be deleted'
    );
    assert.equal(migrated.peopleMigrationMeta?.version, 1);

    // Re-running migration is idempotent
    const secondRun = migrateLegacyPeopleTransactions(migrated);
    assert.equal(secondRun.peopleAgreements!.length, migrated.peopleAgreements!.length);
    assert.equal(secondRun.peopleRepayments!.length, migrated.peopleRepayments!.length);

    // Check person balances match original workbook records
    const byId = new Map(migrated.people.map((p) => [p.id, p]));
    const sharath = computePeoplePersonSummary(byId.get('P001')!, migrated, 'INR', '2026-12-14');
    const kowtilya = computePeoplePersonSummary(byId.get('P002')!, migrated, 'INR', '2026-12-14');
    const revanth = computePeoplePersonSummary(byId.get('P003')!, migrated, 'INR', '2026-12-14');
    const anurag = computePeoplePersonSummary(byId.get('P004')!, migrated, 'INR', '2026-12-14');
    const nikhil = computePeoplePersonSummary(byId.get('P005')!, migrated, 'USD', '2026-12-14');
    const nithin = computePeoplePersonSummary(byId.get('P006')!, migrated, 'USD', '2026-12-14');

    assert.equal(sharath.receivableOutstandingDisplay, 87076.1);
    assert.equal(kowtilya.receivableOutstandingDisplay, 325000);
    assert.equal(anurag.receivableOutstandingDisplay, 12297);
    assert.equal(nikhil.receivableOutstandingDisplay, 6000);
    assert.equal(nithin.receivableOutstandingDisplay, 140);
    assert.equal(revanth.hasNeedsReview, true, 'Revanth T015/T016 reconcile note must be flagged');

    // Dashboard metrics run cleanly
    const metrics = computePeopleDashboardMetrics(migrated, 'INR', '2026-12-14');
    assert.ok(metrics.totalReceivables > 0);
  });
});
