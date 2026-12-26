import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOCAL_AUTH_STORAGE_KEY,
  LOCAL_DATASET_STORAGE_KEY,
  clearLocalSession,
  loadLocalDataset,
  localAuth,
  resetLocalDatasetToEmpty,
  saveLocalDataset,
} from '../src/services/localStorageDb.ts';
import { applyOptimisticFinanceAction } from '../src/utils/customEmi.ts';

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

describe('Local Device Storage & PIN Auth', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: ReturnType<typeof createMemoryStorage> }).localStorage =
      createMemoryStorage();
    clearLocalSession();
  });

  it('persists people, transactions, investments, debts, settings, lists, and custom fields in localStorage', () => {
    let ds = loadLocalDataset();
    assert.equal(ds.people.length, 0);

    ds = applyOptimisticFinanceAction(
      ds,
      'addPerson',
      { name: 'Aarav', relationship: 'Friend', defaultCurrency: 'INR' },
      'op-p1',
      '2026-12-14'
    );
    assert.equal(ds.people.length, 1);
    const aaravId = ds.people[0].id;
    assert.ok(aaravId);
    assert.equal(/^P\d{3}$/.test(aaravId), false);

    ds = applyOptimisticFinanceAction(
      ds,
      'addTransaction',
      {
        personId: aaravId,
        transactionType: 'Lending',
        transactionMode: 'One-time',
        date: '2026-12-14',
        amount: 5000,
        currency: 'INR',
        description: 'Trip advance',
      },
      'op-t1',
      '2026-12-14'
    );

    ds = applyOptimisticFinanceAction(
      ds,
      'updatePerson',
      { id: aaravId, name: 'Aarav Sharma', relationship: 'Colleague', defaultCurrency: 'INR' },
      'op-p2',
      '2026-12-14'
    );
    assert.equal(ds.people[0].name, 'Aarav Sharma');
    assert.equal(ds.transactions[0].personName, 'Aarav Sharma');

    ds = applyOptimisticFinanceAction(
      ds,
      'addInvestment',
      {
        name: 'Index Fund',
        category: 'Mutual Funds',
        investmentDate: '2026-12-01',
        amountInvested: 15000,
        currency: 'INR',
        currentValue: 16500,
      },
      'op-inv1',
      '2026-12-14'
    );
    assert.equal(ds.investments.length, 1);
    assert.ok(ds.investments[0].id);
    assert.equal(/^INV\d{3}$/.test(ds.investments[0].id), false);

    ds = applyOptimisticFinanceAction(
      ds,
      'addDebt',
      {
        creditor: 'HDFC Card',
        description: 'Laptop purchase',
        date: '2026-12-05',
        amount: 40000,
        amountPaid: 10000,
        currency: 'INR',
      },
      'op-dbt1',
      '2026-12-14'
    );
    assert.equal(ds.debts[0].outstandingAmount, 30000);
    assert.equal(/^DBT\d{3}$/.test(ds.debts[0].id), false);
    ds = applyOptimisticFinanceAction(ds, 'settleDebt', { id: ds.debts[0].id }, 'op-dbt2', '2026-12-14');
    assert.equal(ds.debts[0].status, 'Settled');
    assert.equal(ds.debts[0].outstandingAmount, 0);

    ds = applyOptimisticFinanceAction(
      ds,
      'addCustomField',
      { entity: 'Transactions', label: 'Bank Reference', fieldType: 'Short text', required: false },
      'op-cf1',
      '2026-12-14'
    );
    assert.ok(ds.customFields[0].id);
    assert.equal(/^CF\d{3}$/.test(ds.customFields[0].id), false);

    ds = applyOptimisticFinanceAction(
      ds,
      'updateSettings',
      { settings: { defaultCurrency: 'USD', sessionTimeoutMinutes: 30 } },
      'op-set1',
      '2026-12-14'
    );
    assert.equal(ds.settings.defaultCurrency, 'USD');

    saveLocalDataset(ds);
    const reloaded = loadLocalDataset();
    assert.equal(reloaded.people[0].name, 'Aarav Sharma');
    assert.equal(reloaded.transactions[0].amount, 5000);
    assert.equal(reloaded.investments[0].currentValue, 16500);
    assert.equal(reloaded.debts[0].status, 'Settled');
    assert.equal(reloaded.customFields[0].label, 'Bank Reference');
    assert.equal(reloaded.settings.defaultCurrency, 'USD');

    const cleared = resetLocalDatasetToEmpty();
    assert.equal(cleared.people.length, 0);
    assert.equal(cleared.transactions.length, 0);
  });

  it('migrates legacy offline snapshot and pending queue into local primary storage', () => {
    const legacySnap = {
      people: [
        {
          id: 'P001',
          name: 'Kiran',
          relationship: 'Friend',
          defaultCurrency: 'INR',
          phone: '',
          email: '',
          notes: '',
          status: 'Active',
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
    const legacyQueue = [
      {
        operationId: 'MIG-OP-1',
        action: 'addTransaction',
        payload: {
          personId: 'P001',
          transactionType: 'Lending',
          transactionMode: 'One-time',
          date: '2026-12-10',
          amount: 2500,
          currency: 'INR',
          description: 'Pending offline loan',
        },
        createdAt: '2026-12-10T00:00:00.000Z',
        description: 'Pending offline loan',
        retries: 0,
      },
    ];

    globalThis.localStorage.setItem('pf_offline_snapshot_v1', JSON.stringify(legacySnap));
    globalThis.localStorage.setItem('pf_pending_sync_queue_v1', JSON.stringify(legacyQueue));

    const migrated = loadLocalDataset();
    assert.equal(migrated.people.length, 1);
    assert.equal(migrated.transactions.length, 1);
    assert.equal(migrated.transactions[0].amount, 2500);
    assert.ok(globalThis.localStorage.getItem(LOCAL_DATASET_STORAGE_KEY));
    assert.equal(globalThis.localStorage.getItem('pf_pending_sync_queue_v1'), null);
  });

  it('sets up, verifies, changes, and locks local salted SHA-256 PIN without server', async () => {
    let status = localAuth.getStatus();
    assert.equal(status.backendConfigured, true);
    assert.equal(status.pinConfigured, false);

    const setupRes = await localAuth.setupPin('2580', '2580');
    assert.ok(setupRes.sessionToken);

    const authRaw = globalThis.localStorage.getItem(LOCAL_AUTH_STORAGE_KEY) || '';
    assert.ok(!authRaw.includes('2580'), 'PIN must never be stored in plaintext');

    status = localAuth.getStatus();
    assert.equal(status.pinConfigured, true);

    await assert.rejects(() => localAuth.verifyPin('9999'), /Incorrect PIN/);
    const verifyRes = await localAuth.verifyPin('2580');
    assert.ok(verifyRes.sessionToken);

    await localAuth.changePin('2580', '1357', '1357');
    await assert.rejects(() => localAuth.verifyPin('2580'), /Incorrect PIN/);
    const newVerify = await localAuth.verifyPin('1357');
    assert.ok(newVerify.sessionToken);
  });
});
