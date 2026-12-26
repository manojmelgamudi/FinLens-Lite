import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyOptimisticFinanceAction } from '../src/utils/customEmi.ts';
import { computeDashboardSummary, computePersonSummary } from '../src/utils/calculations.ts';
import {
  computeLendingDashboard,
  computeLendingRecords,
  computeMonthlyInterestAmount,
  getLendingModulePersonIds,
  isLendingModulePerson,
  isLendingModuleTransaction,
} from '../src/utils/lending.ts';
import type { FinanceDataset } from '../src/types/finance.ts';

function createDataset(): FinanceDataset {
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
      transactionTypes: ['Expense', 'Lending', 'Repayment', 'Interest Earned', 'Interest Adjustment'],
      emiFrequencies: ['Monthly'],
      paymentStatuses: ['Upcoming', 'Pending', 'Partial', 'Paid', 'Overdue'],
      investmentCategories: ['Stocks'],
      relationshipTypes: ['Friend', 'Family'],
      categories: ['Private Lending', 'Lending Interest', 'Other'],
      paymentMethods: ['UPI', 'Bank Transfer', 'Cash'],
    },
    people: [
      {
        id: 'P001',
        name: 'Existing People Account',
        relationship: 'Friend',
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

describe('Private Lending Module & Interest Tracker', () => {
  it('computes monthly simple interest on fixed principal without reducing principal', () => {
    assert.equal(computeMonthlyInterestAmount(10000, 3), 300);
    assert.equal(computeMonthlyInterestAmount(25000, 2.5), 625);
    assert.equal(computeMonthlyInterestAmount(10000, 0), 0);

    let dataset = createDataset();

    // 1. Add lending of 10,000 at 3% monthly interest on 2026-09-15
    dataset = applyOptimisticFinanceAction(
      dataset,
      'addTransaction',
      {
        personId: '',
        personName: 'Rahul',
        transactionType: 'Lending',
        transactionMode: 'One-time',
        date: '2026-09-15',
        amount: 10000,
        currency: 'INR',
        description: 'Friend Loan',
        category: 'Private Lending',
        paymentMethod: 'UPI',
        customFields: {
          lendingModule: true,
          interestRatePct: 3,
          monthlyInterestAmount: 300,
        },
      },
      'op-1',
      '2026-12-06'
    );

    const loanId = dataset.transactions[0].id;

    // 2. Collect Oct interest (300) and partial Nov interest (150)
    dataset = applyOptimisticFinanceAction(
      dataset,
      'addTransaction',
      {
        personId: '',
        personName: 'Rahul',
        transactionType: 'Interest Earned',
        transactionMode: 'One-time',
        date: '2026-10-15',
        amount: 300,
        currency: 'INR',
        description: 'Friend Loan · Interest (Oct 2026)',
        category: 'Lending Interest',
        paymentMethod: 'UPI',
        customFields: {
          lendingModule: true,
          lendingParentId: loanId,
          interestMonth: '2026-10',
          interestRatePct: 3,
        },
      },
      'op-2',
      '2026-12-06'
    );

    dataset = applyOptimisticFinanceAction(
      dataset,
      'addTransaction',
      {
        personId: '',
        personName: 'Rahul',
        transactionType: 'Interest Earned',
        transactionMode: 'One-time',
        date: '2026-11-18',
        amount: 150,
        currency: 'INR',
        description: 'Friend Loan · Interest (Nov 2026)',
        category: 'Lending Interest',
        paymentMethod: 'Cash',
        customFields: {
          lendingModule: true,
          lendingParentId: loanId,
          interestMonth: '2026-11',
          interestRatePct: 3,
        },
      },
      'op-3',
      '2026-12-06'
    );

    const records = computeLendingRecords(dataset.transactions, '2026-12-06');
    assert.equal(records.length, 1);
    const loan = records[0];

    // Principal must stay 10,000 and never reduce when interest is collected
    assert.equal(loan.principal, 10000);
    assert.equal(loan.activePrincipal, 10000);
    assert.equal(loan.monthlyInterest, 300);
    assert.equal(loan.totalInterestCollected, 450);

    const oct = loan.cycles.find((c) => c.month === '2026-10');
    const nov = loan.cycles.find((c) => c.month === '2026-11');
    const dec = loan.cycles.find((c) => c.month === '2026-12');
    const jan = loan.cycles.find((c) => c.month === '2027-01');

    assert.equal(oct?.status, 'Paid');
    assert.equal(oct?.remainingAmount, 0);
    assert.equal(nov?.status, 'Partial');
    assert.equal(nov?.paidAmount, 150);
    assert.equal(nov?.remainingAmount, 150);
    assert.equal(dec?.status, 'Due');
    assert.equal(jan?.status, 'Upcoming');
  });

  it('creates a new Person ID for new names and stays separate from People lending and receivables', () => {
    let dataset = createDataset();

    // 1. New borrower name creates a unique local Person ID marked lendingModuleOnly (not P###)
    dataset = applyOptimisticFinanceAction(
      dataset,
      'addPerson',
      {
        name: 'Vikram',
        relationship: 'Private Lending',
        defaultCurrency: 'INR',
        status: 'Active',
        customFields: { lendingModuleOnly: true },
      },
      'op-person-1',
      '2026-12-06'
    );

    const createdPerson = dataset.people.find((p) => p.name === 'Vikram');
    assert.ok(createdPerson?.id);
    assert.notEqual(createdPerson?.id, 'P001');
    assert.equal(/^P\d{3}$/.test(createdPerson.id), false);

    // 2. Add Lending transaction referencing that generated Person ID
    dataset = applyOptimisticFinanceAction(
      dataset,
      'addTransaction',
      {
        personId: createdPerson.id,
        personName: 'Vikram',
        transactionType: 'Lending',
        transactionMode: 'One-time',
        date: '2026-11-01',
        amount: 50000,
        currency: 'INR',
        description: 'Private Loan',
        category: 'Private Lending',
        paymentMethod: 'Bank Transfer',
        customFields: {
          lendingModule: true,
          interestRatePct: 2,
          monthlyInterestAmount: 1000,
        },
      },
      'op-sep-1',
      '2026-12-06'
    );

    const personSummary = computePersonSummary(
      dataset.people[0],
      dataset.transactions,
      dataset.emiPlans,
      dataset.emiSchedule,
      dataset.settings,
      'INR',
      '2026-12-06'
    );
    assert.equal(personSummary.principalOutstandingDisplay, 0);

    const dashboardSummary = computeDashboardSummary(
      dataset,
      'INR',
      { preset: 'all' },
      '2026-12-06'
    );
    assert.equal(dashboardSummary.totalReceivablesDisplay, 0);
    assert.equal(dashboardSummary.peopleCount, 1);
    assert.equal(dashboardSummary.recentActivity.length, 0);

    // Even if Custom Fields JSON is stripped/empty on sheet reload, relationship & category still keep it isolated
    const strippedPerson = { ...createdPerson, customFields: {} };
    const strippedTx = { ...dataset.transactions[0], customFields: {} };
    assert.equal(isLendingModulePerson(strippedPerson), true);
    assert.equal(isLendingModuleTransaction(strippedTx), true);

    const lendingDash = computeLendingDashboard(dataset, 'INR', '2026-12-06');
    assert.equal(lendingDash.metrics.activeCount, 1);
    assert.equal(lendingDash.metrics.activePrincipalTotal, 50000);
    assert.equal(lendingDash.metrics.monthlyExpectedInterest, 1000);
  });

  it('supports editing lending terms and optional principal return settlement', () => {
    let dataset = createDataset();
    dataset = applyOptimisticFinanceAction(
      dataset,
      'addTransaction',
      {
        personId: '',
        personName: 'Anita',
        transactionType: 'Lending',
        transactionMode: 'One-time',
        date: '2026-10-01',
        amount: 20000,
        currency: 'INR',
        description: 'Shop Advance',
        category: 'Private Lending',
        paymentMethod: 'UPI',
        customFields: {
          lendingModule: true,
          interestRatePct: 2,
          monthlyInterestAmount: 400,
        },
      },
      'op-edit-1',
      '2026-12-06'
    );

    const loanId = dataset.transactions[0].id;
    dataset = applyOptimisticFinanceAction(
      dataset,
      'updateTransaction',
      {
        id: loanId,
        personName: 'Anita Rao',
        description: 'Shop Advance Updated',
        amount: 20000,
        date: '2026-10-01',
        currency: 'INR',
        customFields: {
          lendingModule: true,
          interestRatePct: 3,
          monthlyInterestAmount: 600,
        },
      },
      'op-edit-2',
      '2026-12-06'
    );

    let records = computeLendingRecords(dataset.transactions, '2026-12-06');
    assert.equal(records[0].personName, 'Anita Rao');
    assert.equal(records[0].monthlyInterest, 600);

    // Explicit principal return settles loan without affecting prior interest calculations
    dataset = applyOptimisticFinanceAction(
      dataset,
      'addTransaction',
      {
        personId: '',
        personName: 'Anita Rao',
        transactionType: 'Repayment',
        transactionMode: 'One-time',
        date: '2026-12-05',
        amount: 20000,
        currency: 'INR',
        description: 'Shop Advance Updated · Principal Return',
        category: 'Lending Principal Return',
        paymentMethod: 'Bank Transfer',
        reducesPrincipal: true,
        customFields: {
          lendingModule: true,
          lendingParentId: loanId,
          isPrincipalReturn: true,
        },
      },
      'op-ret-1',
      '2026-12-06'
    );

    records = computeLendingRecords(dataset.transactions, '2026-12-06');
    assert.equal(records[0].activePrincipal, 0);
    assert.equal(records[0].isSettled, true);
  });

  it('shows listings on LendingPage and excludes them from Ledger/Dashboard even if customFields and category are stripped by backend', () => {
    let dataset = createDataset();

    // Simulate a Private Lending person returned from Google Sheets with empty customFields
    dataset = applyOptimisticFinanceAction(
      dataset,
      'addPerson',
      {
        name: 'Kiran',
        relationship: 'Private Lending',
        defaultCurrency: 'INR',
        notes: 'Private Lending',
        status: 'Active',
        customFields: {},
      },
      'op-strip-person',
      '2026-12-06'
    );

    const kiran = dataset.people.find((p) => p.name === 'Kiran');
    assert.ok(kiran);
    assert.equal(isLendingModulePerson(kiran), true);

    // Simulate a Lending transaction whose customFields became {} and category defaulted to 'Personal Loan'
    dataset = applyOptimisticFinanceAction(
      dataset,
      'addTransaction',
      {
        personId: kiran.id,
        personName: 'Kiran',
        transactionType: 'Lending',
        transactionMode: 'One-time',
        date: '2026-11-05',
        amount: 10000,
        currency: 'INR',
        description: 'Hand Loan',
        category: 'Personal Loan',
        paymentMethod: 'UPI',
        notes: '[Lending: 3%/mo]',
        customFields: {},
      },
      'op-strip-loan',
      '2026-12-06'
    );

    const loanTx = dataset.transactions[0];
    dataset = applyOptimisticFinanceAction(
      dataset,
      'addTransaction',
      {
        personId: kiran.id,
        personName: 'Kiran',
        transactionType: 'Interest Earned',
        transactionMode: 'One-time',
        date: '2026-12-05',
        amount: 300,
        currency: 'INR',
        description: 'Hand Loan · Interest (Dec 2026)',
        category: 'Personal Loan',
        paymentMethod: 'UPI',
        notes: `[Loan: ${loanTx.id} | Month: 2026-12]`,
        customFields: {},
      },
      'op-strip-int',
      '2026-12-06'
    );

    const lendingPersonIds = getLendingModulePersonIds(dataset.people);
    assert.equal(isLendingModuleTransaction(dataset.transactions[0], lendingPersonIds), true);
    assert.equal(isLendingModuleTransaction(dataset.transactions[1], lendingPersonIds), true);

    // LendingPage dashboard lists the loan, computes 3% monthly interest, and matches the payment
    const lendingDash = computeLendingDashboard(dataset, 'INR', '2026-12-06');
    assert.equal(lendingDash.records.length, 1);
    assert.equal(lendingDash.records[0].personName, 'Kiran');
    assert.equal(lendingDash.records[0].interestRatePct, 3);
    assert.equal(lendingDash.records[0].monthlyInterest, 300);
    assert.equal(lendingDash.records[0].totalInterestCollected, 300);

    // Ledger, People summaries, and Dashboard recent activity exclude both transactions
    const ledgerVisible = dataset.transactions.filter(
      (t) => !isLendingModuleTransaction(t, lendingPersonIds)
    );
    assert.equal(ledgerVisible.length, 0);

    const dashboardSummary = computeDashboardSummary(
      dataset,
      'INR',
      { preset: 'all' },
      '2026-12-06'
    );
    assert.equal(dashboardSummary.totalReceivablesDisplay, 0);
    assert.equal(dashboardSummary.recentActivity.length, 0);
    assert.equal(dashboardSummary.peopleCount, 1);
  });

  it('groups multiple lending transactions for the same person into one borrower summary', () => {
    let dataset = createDataset();

    dataset = applyOptimisticFinanceAction(
      dataset,
      'addTransaction',
      {
        personId: '',
        personName: 'Rahul',
        transactionType: 'Lending',
        transactionMode: 'One-time',
        date: '2026-10-01',
        amount: 10000,
        currency: 'INR',
        description: 'Loan One',
        category: 'Private Lending',
        paymentMethod: 'UPI',
        customFields: { lendingModule: true, interestRatePct: 3 },
      },
      'op-grp-1',
      '2026-12-06'
    );

    dataset = applyOptimisticFinanceAction(
      dataset,
      'addTransaction',
      {
        personId: '',
        personName: 'rahul',
        transactionType: 'Lending',
        transactionMode: 'One-time',
        date: '2026-11-10',
        amount: 20000,
        currency: 'INR',
        description: 'Loan Two',
        category: 'Private Lending',
        paymentMethod: 'Cash',
        customFields: { lendingModule: true, interestRatePct: 2 },
      },
      'op-grp-2',
      '2026-12-06'
    );

    const lendingDash = computeLendingDashboard(dataset, 'INR', '2026-12-06');
    assert.equal(lendingDash.records.length, 2);
    assert.equal(lendingDash.borrowers.length, 1);

    const rahul = lendingDash.borrowers[0];
    assert.equal(rahul.loans.length, 2);
    assert.equal(rahul.activePrincipal, 30000);
    assert.equal(rahul.monthlyInterest, 700); // 300 + 400
  });
});
