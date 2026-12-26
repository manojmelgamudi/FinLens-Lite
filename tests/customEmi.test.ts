import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonthsWithDueDay,
  applyOptimisticFinanceAction,
  calculateCustomEMI,
  computeDynamicPlanState,
  computeEMIOverviewMetrics,
  computeExpenseSummary,
  computeInstallmentStatus,
  generateCustomEMISchedule,
  isEMIInstallmentExpenseTransaction,
  isFinancedEMIPurchaseTransaction,
  resolveFirstEMIDueDate,
} from '../src/utils/customEmi.ts';
import { computePersonSummary } from '../src/utils/calculations.ts';
import type { FinanceDataset } from '../src/types/finance.ts';

function createEmptyDataset(): FinanceDataset {
  return {
    settings: {
      appName: 'FinLens',
      defaultCurrency: 'INR',
      supportedCurrencies: ['INR', 'USD'],
      exchangeRatesToINR: { INR: 1, USD: 84.5 },
      dateFormat: 'YYYY-MM-DD',
      numberFormat: 'en-IN',
      theme: 'system',
      language: 'en',
      sessionTimeoutMinutes: 30,
      pinLength: 4,
      treatInterestAdjustmentAsBalanceReductionDefault: false,
      biometricEnabled: false,
      lastSyncedAt: '2026-01-01T00:00:00.000Z',
    },
    lists: {
      currencies: ['INR', 'USD'],
      transactionTypes: [
        'Expense',
        'Lending',
        'Borrowing',
        'Income',
        'Repayment',
        'Interest Earned',
        'Interest Adjustment',
      ],
      emiFrequencies: ['Monthly'],
      paymentStatuses: ['Upcoming', 'Pending', 'Partial', 'Paid', 'Overdue'],
      investmentCategories: ['Stocks'],
      relationshipTypes: ['Merchant', 'Friend', 'Family'],
      categories: ['EMI Purchase', 'EMI Payment', 'Other'],
      paymentMethods: ['UPI', 'Bank Transfer', 'Card', 'Cash'],
    },
    people: [
      {
        id: 'P001',
        name: 'Mac Store',
        relationship: 'Merchant',
        defaultCurrency: 'INR',
        phone: '',
        email: '',
        status: 'Active',
        notes: '',
        customFields: {},
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    transactions: [],
    emiPlans: [],
    emiSchedule: [],
    investments: [],
    debts: [],
    customFields: [],
    activityLog: [],
  };
}

describe('Custom EMI Calculation Engine', () => {
  it('calculates zero-interest fixed_count evenly and adjusts uneven final installment', () => {
    const even = calculateCustomEMI({
      purchaseAmount: 12000,
      calculationMethod: 'fixed_count',
      installmentCount: 6,
    });
    assert.equal(even.numberOfInstallments, 6);
    assert.equal(even.monthlyInstallmentAmount, 2000);
    assert.equal(even.finalInstallmentAmount, 2000);
    assert.equal(even.hasUnevenFinal, false);
    assert.equal(
      even.installmentAmounts.reduce((a, b) => a + b, 0),
      12000
    );

    const uneven = calculateCustomEMI({
      purchaseAmount: 10000,
      calculationMethod: 'fixed_count',
      installmentCount: 3,
    });
    assert.equal(uneven.numberOfInstallments, 3);
    assert.deepEqual(uneven.installmentAmounts, [3333.33, 3333.33, 3333.34]);
    assert.equal(uneven.hasUnevenFinal, true);
    assert.equal(
      Number(uneven.installmentAmounts.reduce((a, b) => a + b, 0).toFixed(2)),
      10000
    );
  });

  it('calculates fixed_monthly and adjusts final installment to remaining balance', () => {
    const uneven = calculateCustomEMI({
      purchaseAmount: 1000,
      calculationMethod: 'fixed_monthly',
      monthlyInstallmentAmount: 300,
    });
    assert.equal(uneven.numberOfInstallments, 4);
    assert.deepEqual(uneven.installmentAmounts, [300, 300, 300, 100]);
    assert.equal(uneven.finalInstallmentAmount, 100);
    assert.equal(uneven.hasUnevenFinal, true);

    const single = calculateCustomEMI({
      purchaseAmount: 500,
      calculationMethod: 'fixed_monthly',
      monthlyInstallmentAmount: 750,
    });
    assert.equal(single.numberOfInstallments, 1);
    assert.deepEqual(single.installmentAmounts, [500]);
    assert.equal(single.hasUnevenFinal, false);
  });
});

describe('Month-end & Leap Year Scheduling', () => {
  it('clamps month-end 31st dates across non-leap February and 30-day months', () => {
    assert.equal(addMonthsWithDueDay('2025-01-31', 0, 31), '2025-01-31');
    assert.equal(addMonthsWithDueDay('2025-01-31', 1, 31), '2025-02-28');
    assert.equal(addMonthsWithDueDay('2025-01-31', 2, 31), '2025-03-31');
    assert.equal(addMonthsWithDueDay('2025-01-31', 3, 31), '2025-04-30');
  });

  it('handles leap year Feb 29 accurately and clamps next year Feb 28', () => {
    assert.equal(addMonthsWithDueDay('2024-01-31', 1, 31), '2024-02-29');
    assert.equal(addMonthsWithDueDay('2024-01-31', 2, 31), '2024-03-31');
    assert.equal(addMonthsWithDueDay('2024-02-29', 12, 29), '2025-02-28');
    assert.equal(addMonthsWithDueDay('2024-02-29', 48, 29), '2028-02-29');
  });

  it('generates schedule with Upcoming, Pending, Partial, Paid, and Overdue statuses', () => {
    const { installments } = generateCustomEMISchedule(
      {
        id: 'EMI001',
        personId: '',
        personName: 'Personal Expense',
        planName: 'Laptop',
        purchaseAmount: 1000,
        calculationMethod: 'fixed_monthly',
        monthlyInstallmentAmount: 350,
        currency: 'USD',
        firstDueDate: '2026-02-05',
        dueDay: 5,
      },
      '2026-03-03'
    );

    assert.equal(installments.length, 3);
    assert.equal(installments[0].status, 'Overdue');
    assert.equal(installments[1].status, 'Pending');
    assert.equal(installments[2].status, 'Upcoming');

    const partialStatus = computeInstallmentStatus(
      { scheduledAmount: 350, paidAmount: 100, dueDate: '2026-03-15', status: 'Pending' },
      '2026-03-10'
    );
    assert.equal(partialStatus, 'Partial');

    const paidStatus = computeInstallmentStatus(
      { scheduledAmount: 350, paidAmount: 350, dueDate: '2026-01-05', status: 'Overdue' },
      '2026-03-10'
    );
    assert.equal(paidStatus, 'Paid');
  });
});

describe('Offline Sync, Partial Payments, Duplicate & Double-Counting Prevention', () => {
  it('links Expense purchase without creating future installment expenses and avoids double counting', () => {
    let ds = createEmptyDataset();

    // Add one-time expense (Rs 1500)
    ds = applyOptimisticFinanceAction(
      ds,
      'addTransaction',
      {
        date: '2026-03-01',
        personId: '',
        personName: 'Personal Expense',
        transactionType: 'Expense',
        transactionMode: 'One-time',
        description: 'Groceries',
        amount: 1500,
        currency: 'INR',
      },
      'op-1',
      '2026-03-01'
    );

    // Create Expense converted to Custom EMI (Rs 10,000 over 4 months = Rs 2500/mo)
    ds = applyOptimisticFinanceAction(
      ds,
      'createCustomEMIExpense',
      {
        date: '2026-03-05',
        personId: '',
        personName: 'Personal Expense',
        planName: 'Phone Purchase',
        purchaseAmount: 10000,
        calculationMethod: 'fixed_count',
        numberOfInstallments: 4,
        currency: 'INR',
        firstDueDate: '2026-04-05',
        dueDay: 5,
      },
      'op-2',
      '2026-03-05'
    );

    // Should have exactly 1 financed purchase transaction + 1 one-time expense (NO future installment transactions)
    assert.equal(ds.emiPlans.length, 1);
    assert.equal(ds.emiSchedule.length, 4);
    assert.equal(ds.transactions.length, 2);

    const planId = ds.emiPlans[0].id;
    const inst1Id = ds.emiSchedule[0].id;
    const parentTx = ds.transactions.find((t) => t.emiPlanId === planId)!;
    assert.equal(isFinancedEMIPurchaseTransaction(parentTx), true);
    assert.equal(ds.emiPlans[0].sourceTransactionId, parentTx.id);

    // Before paying any EMI installment, actual expense outflow must ONLY count Groceries (1500)
    const prePaySummary = computeExpenseSummary(ds.transactions, 'INR', (a) => a);
    assert.equal(prePaySummary.actualExpenseOutflow, 1500);
    assert.equal(prePaySummary.financedPurchasesExcluded, 10000);
    assert.equal(prePaySummary.emiInstallmentsPaid, 0);

    // Record partial payment (Rs 1000) on Installment #1
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: planId,
        planName: 'Phone Purchase',
        paymentDate: '2026-04-02',
        paymentMethod: 'UPI',
        referenceNumber: 'UTR-1001',
        notes: 'First partial payment',
        allocations: [{ installmentId: inst1Id, appliedAmount: 1000 }],
      },
      'op-3',
      '2026-04-02'
    );

    const inst1AfterPartial = ds.emiSchedule.find((i) => i.id === inst1Id)!;
    assert.equal(inst1AfterPartial.paidAmount, 1000);
    assert.equal(inst1AfterPartial.remainingAmount, 1500);
    assert.equal(inst1AfterPartial.status, 'Partial');
    assert.equal(inst1AfterPartial.paymentMethod, 'UPI');
    assert.equal(inst1AfterPartial.referenceNumber, 'UTR-1001');

    // Duplicate operationId retry must NOT create another transaction or double-add payment
    const beforeDupCount = ds.transactions.length;
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: planId,
        planName: 'Phone Purchase',
        paymentDate: '2026-04-02',
        paymentMethod: 'UPI',
        referenceNumber: 'UTR-1001',
        allocations: [{ installmentId: inst1Id, appliedAmount: 1000 }],
      },
      'op-3',
      '2026-04-02'
    );
    assert.equal(ds.transactions.length, beforeDupCount);

    // Complete remaining Rs 1500 on Installment #1 (attempt overpayment Rs 5000 -> clamped to 1500)
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: planId,
        planName: 'Phone Purchase',
        paymentDate: '2026-04-05',
        paymentMethod: 'Bank Transfer',
        referenceNumber: 'NEFT-2002',
        allocations: [{ installmentId: inst1Id, appliedAmount: 5000 }],
      },
      'op-4',
      '2026-04-05'
    );

    const inst1Paid = ds.emiSchedule.find((i) => i.id === inst1Id)!;
    assert.equal(inst1Paid.paidAmount, 2500);
    assert.equal(inst1Paid.remainingAmount, 0);
    assert.equal(inst1Paid.status, 'Paid');

    // Trying to pay Installment #1 again even with a new operationId must do nothing
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: planId,
        paymentDate: '2026-04-06',
        allocations: [{ installmentId: inst1Id, appliedAmount: 500 }],
      },
      'op-5',
      '2026-04-06'
    );
    assert.equal(inst1Paid.linkedTransactionIds.length, 2);

    // Verify expense totals after paying Rs 2500 on EMI: 1500 (Groceries) + 2500 (EMI payments) = 4000 (NO 10,000 double count!)
    const postPaySummary = computeExpenseSummary(ds.transactions, 'INR', (a) => a);
    assert.equal(postPaySummary.oneTimeExpenses, 1500);
    assert.equal(postPaySummary.emiInstallmentsPaid, 2500);
    assert.equal(postPaySummary.actualExpenseOutflow, 4000);
    assert.equal(postPaySummary.financedPurchasesExcluded, 10000);

    const paymentTxs = ds.transactions.filter(isEMIInstallmentExpenseTransaction);
    assert.equal(paymentTxs.length, 2);

    // Edit payment details on payment tx + installment
    ds = applyOptimisticFinanceAction(
      ds,
      'updateEMIPaymentDetails',
      {
        transactionId: paymentTxs[1].id,
        installmentId: inst1Id,
        paymentDate: '2026-04-04',
        paymentMethod: 'Card',
        referenceNumber: 'CARD-999',
        notes: 'Corrected reference',
      },
      'op-6',
      '2026-04-05'
    );
    const updatedTx = ds.transactions.find((t) => t.id === paymentTxs[1].id)!;
    assert.equal(updatedTx.date, '2026-04-04');
    assert.equal(updatedTx.paymentMethod, 'Card');
    assert.equal(updatedTx.referenceNumber, 'CARD-999');

    // Overview metrics check
    const overview = computeEMIOverviewMetrics(ds.emiPlans, ds.emiSchedule, 'INR', (a) => a, '2026-04-06');
    assert.equal(overview.activeEmiCount, 1);
    assert.equal(overview.originalPurchaseAmount, 10000);
    assert.equal(overview.totalMonthlyCommitments, 2500);
    assert.equal(overview.totalPaid, 2500);
    assert.equal(overview.remainingBalance, 7500);
    assert.equal(overview.nextDueDate, '2026-05-05');
  });
});

describe('People EMI Integration (Lending, Borrowing, Interest, Lump-sum & Ledger)', () => {
  it('creates Lending EMI linked via sourceTransactionId (+1 mo default), computes interest split, partial, lump-sum & Income ledger entries', () => {
    let ds = createEmptyDataset();
    ds.people.push({
      id: 'P002',
      name: 'Rohan',
      relationship: 'Friend',
      defaultCurrency: 'INR',
      phone: '',
      email: '',
      status: 'Active',
      notes: '',
      customFields: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    // Verify +1 month default rule & optional custom override
    assert.equal(resolveFirstEMIDueDate('2026-03-10', undefined, true), '2026-04-10');
    assert.equal(resolveFirstEMIDueDate('2026-03-10', '2026-05-01', true), '2026-05-01');

    // Create People Lending EMI: 12,000 @ 12% p.a. over 6 months starting 2026-03-10
    ds = applyOptimisticFinanceAction(
      ds,
      'createPeopleEMI',
      {
        personId: 'P002',
        personName: 'Rohan',
        planCategory: 'Lending',
        planName: 'Rohan Personal Loan',
        description: 'Rohan Personal Loan',
        date: '2026-03-10',
        startDate: '2026-03-10',
        totalPrincipal: 12000,
        calculationMethod: 'fixed_count',
        numberOfInstallments: 6,
        interestRate: 12,
        currency: 'INR',
      },
      'p-op-1',
      '2026-03-10'
    );

    // Exactly 1 main Lending transaction + 1 EMIPlan linked by sourceTransactionId (no duplicates, no pre-created repayments)
    assert.equal(ds.transactions.length, 1);
    assert.equal(ds.emiPlans.length, 1);
    const mainTx = ds.transactions[0];
    const plan = ds.emiPlans[0];
    assert.equal(mainTx.transactionType, 'Lending');
    assert.equal(mainTx.transactionMode, 'EMI');
    assert.equal(plan.sourceTransactionId, mainTx.id);
    assert.equal(plan.firstDueDate, '2026-04-10');
    assert.equal(plan.interestRate, 12);

    // Passing due date 2026-04-15 does NOT mark installment #1 Paid; it marks Overdue
    let state = computeDynamicPlanState(plan, ds.emiSchedule, ds.transactions, '2026-04-15');
    assert.equal(state.schedule[0].dueDate, '2026-04-10');
    assert.equal(state.schedule[0].status, 'Overdue');
    assert.equal(state.schedule[0].interestComponent, 120); // 1% of 12,000
    assert.equal(state.completedInstallmentCount, 0);

    // Record partial payment of 500 on Installment #1 (covers 120 interest + 380 principal)
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: plan.id,
        planName: 'Rohan Personal Loan',
        paymentDate: '2026-04-12',
        paymentMethod: 'UPI',
        referenceNumber: 'UPI-111',
        notes: 'Partial April payment',
        allocations: [{ installmentId: state.schedule[0].id, appliedAmount: 500 }],
      },
      'p-op-2',
      '2026-04-12'
    );

    // Repayment for Lending must be recorded as Income
    assert.equal(ds.transactions.length, 2);
    const partialIncomeTx = ds.transactions[1];
    assert.equal(partialIncomeTx.transactionType, 'Income');
    assert.equal(partialIncomeTx.amount, 500);
    assert.equal(partialIncomeTx.customFields.interestComponent, 120);
    assert.equal(partialIncomeTx.customFields.principalComponent, 380);

    // Partial payment preserves remaining installment balance (never marks Paid early or upon due date passing)
    state = computeDynamicPlanState(ds.emiPlans[0], ds.emiSchedule, ds.transactions, '2026-04-08');
    assert.equal(state.schedule[0].status, 'Partial');
    assert.ok(state.schedule[0].remainingAmount > 1000);
    const overdueState = computeDynamicPlanState(
      ds.emiPlans[0],
      ds.emiSchedule,
      ds.transactions,
      '2026-04-12'
    );
    assert.equal(overdueState.schedule[0].status, 'Overdue');
    assert.equal(overdueState.schedule[0].remainingAmount, state.schedule[0].remainingAmount);
    assert.equal(state.completedInstallmentCount, 0);
    assert.equal(state.interestPaid, 120);
    assert.equal(state.principalRepaid, 380);
    assert.equal(state.outstandingPrincipal, 11620);
    assert.equal(state.paymentHistory.length, 1);
    assert.equal(state.paymentHistory[0].monthIndex, 0);

    // Complete remainder of Installment #1
    const inst1Rem = state.schedule[0].remainingAmount;
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: plan.id,
        planName: 'Rohan Personal Loan',
        paymentDate: '2026-04-14',
        paymentMethod: 'UPI',
        allocations: [{ installmentId: state.schedule[0].id, appliedAmount: inst1Rem }],
      },
      'p-op-3',
      '2026-04-14'
    );

    state = computeDynamicPlanState(ds.emiPlans[0], ds.emiSchedule, ds.transactions, '2026-04-14');
    assert.equal(state.schedule[0].status, 'Paid');
    assert.equal(state.completedInstallmentCount, 1);
    assert.equal(state.remainingInstallments, 5);

    // Check People summary before lump-sum prepayment
    const rohan = ds.people.find((p) => p.id === 'P002')!;
    let summary = computePersonSummary(
      rohan,
      ds.transactions,
      ds.emiPlans,
      ds.emiSchedule,
      ds.settings,
      'INR',
      '2026-04-14'
    );
    assert.equal(summary.totalLentDisplay, 12000);
    assert.equal(summary.principalOutstandingDisplay, state.outstandingPrincipal);
    assert.equal(summary.interestEarnedDisplay, 120);

    // Record general Lump-sum prepayment for entire remaining principal (monthIndex = null)
    const remainingPrin = state.outstandingPrincipal;
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: plan.id,
        planName: 'Rohan Personal Loan',
        isLumpSum: true,
        monthIndex: null,
        amount: remainingPrin,
        paymentDate: '2026-04-20',
        paymentMethod: 'Bank Transfer',
        referenceNumber: 'NEFT-CLOSE',
        notes: 'Early full foreclosure',
        allocations: [],
      },
      'p-op-4',
      '2026-04-20'
    );

    state = computeDynamicPlanState(ds.emiPlans[0], ds.emiSchedule, ds.transactions, '2026-04-20');
    assert.equal(state.outstandingPrincipal, 0);
    assert.equal(state.emiStatus, 'Completed');
    assert.equal(ds.emiPlans[0].status, 'Completed');
    assert.ok(state.paymentHistory.some((p) => p.monthIndex === null && p.amount === remainingPrin));

    // People ledger principal outstanding must now be 0
    summary = computePersonSummary(
      rohan,
      ds.transactions,
      ds.emiPlans,
      ds.emiSchedule,
      ds.settings,
      'INR',
      '2026-04-20'
    );
    assert.equal(summary.principalOutstandingDisplay, 0);
  });

  it('links existing One-time Borrowing tx via attachEMIPlanToTransaction and records Expense repayments without duplicate main tx', () => {
    let ds = createEmptyDataset();
    ds.people.push({
      id: 'P003',
      name: 'Anita',
      relationship: 'Family',
      defaultCurrency: 'INR',
      phone: '',
      email: '',
      status: 'Active',
      notes: '',
      customFields: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    // Step 1: User adds normal Borrowing transaction
    ds = applyOptimisticFinanceAction(
      ds,
      'addTransaction',
      {
        personId: 'P003',
        personName: 'Anita',
        transactionType: 'Borrowing',
        transactionMode: 'One-time',
        description: 'Emergency Medical Borrowing',
        amount: 6000,
        currency: 'INR',
        date: '2026-02-01',
      },
      'b-op-1',
      '2026-02-01'
    );
    assert.equal(ds.transactions.length, 1);
    const borrowTxId = ds.transactions[0].id;

    // Step 2: Attach EMI agreement via sourceTransactionId
    ds = applyOptimisticFinanceAction(
      ds,
      'attachEMIPlanToTransaction',
      {
        sourceTransactionId: borrowTxId,
        personId: 'P003',
        personName: 'Anita',
        planCategory: 'Borrowing',
        planName: 'Repay Anita',
        totalPrincipal: 6000,
        calculationMethod: 'fixed_count',
        numberOfInstallments: 3,
        interestRate: 0,
        currency: 'INR',
        startDate: '2026-02-01',
      },
      'b-op-2',
      '2026-02-01'
    );

    // No duplicate main transaction
    assert.equal(ds.transactions.length, 1);
    assert.equal(ds.transactions[0].transactionMode, 'EMI');
    assert.equal(ds.emiPlans[0].sourceTransactionId, borrowTxId);
    assert.equal(ds.emiPlans[0].firstDueDate, '2026-03-01');

    // Step 3: Record installment #1 payment -> creates Expense transaction
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: ds.emiPlans[0].id,
        planName: 'Repay Anita',
        paymentDate: '2026-03-01',
        allocations: [{ installmentId: ds.emiSchedule[0].id, appliedAmount: 2000 }],
      },
      'b-op-3',
      '2026-03-01'
    );

    assert.equal(ds.transactions.length, 2);
    assert.equal(ds.transactions[1].transactionType, 'Expense');
    assert.equal(isEMIInstallmentExpenseTransaction(ds.transactions[1]), true);
    assert.equal(isFinancedEMIPurchaseTransaction(ds.transactions[1]), false);

    // Step 4: General lump-sum Borrowing repayment (Expense) must NOT be excluded as financed purchase
    ds = applyOptimisticFinanceAction(
      ds,
      'recordEMIPayment',
      {
        emiPlanId: ds.emiPlans[0].id,
        planName: 'Repay Anita',
        isLumpSum: true,
        monthIndex: null,
        amount: 4000,
        paymentDate: '2026-03-10',
        allocations: [],
      },
      'b-op-4',
      '2026-03-10'
    );

    assert.equal(ds.emiPlans[0].status, 'Completed');
    const expSummary = computeExpenseSummary(ds.transactions, 'INR', (a) => a);
    assert.equal(expSummary.actualExpenseOutflow, 6000);

    const anita = ds.people.find((p) => p.id === 'P003')!;
    const anitaSummary = computePersonSummary(
      anita,
      ds.transactions,
      ds.emiPlans,
      ds.emiSchedule,
      ds.settings,
      'INR',
      '2026-03-10'
    );
    assert.equal(anitaSummary.totalBorrowedDisplay, 6000);
    assert.equal(anitaSummary.borrowedOutstandingDisplay, 0);
    assert.equal(anitaSummary.principalOutstandingDisplay, 0);
  });

  it('handles legacy/incomplete EMI plans with zero totalPrincipal safely without throwing', () => {
    const ds = createEmptyDataset();
    ds.emiPlans.push({
      id: 'EMI-LEGACY-0',
      personId: 'P001',
      personName: 'Mac Store',
      planName: 'Incomplete Legacy Plan',
      planType: 'Fixed',
      planCategory: 'Expense',
      totalPrincipal: 0,
      installmentAmount: 0,
      currency: 'INR',
      frequency: 'Monthly',
      startDate: '2026-01-01',
      firstDueDate: '2026-01-01',
      dueDay: 1,
      numberOfInstallments: 0,
      endDate: '',
      status: 'Active',
      notes: '',
      customFields: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    const st = computeDynamicPlanState(ds.emiPlans[0], ds.emiSchedule, ds.transactions, '2026-03-01');
    assert.equal(st.originalPrincipal, 0);
    assert.equal(st.schedule.length, 0);
    assert.equal(st.emiStatus, 'Active');

    const overview = computeEMIOverviewMetrics(ds.emiPlans, ds.emiSchedule, 'INR', (a) => a, '2026-03-01');
    assert.equal(overview.activeEmiCount, 1);
    assert.equal(overview.originalPurchaseAmount, 0);
  });
});


