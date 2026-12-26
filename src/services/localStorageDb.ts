import { FinanceDataset, PendingSyncOperation } from '../types/finance';
import { applyOptimisticFinanceAction } from '../utils/customEmi';
import { migrateLegacyPeopleTransactions } from '../utils/peopleModel';
import { DEFAULT_LISTS, DEFAULT_SETTINGS } from '../utils/workbookSeed';
import { clearFinancialNotesStorage } from '../utils/financialNotes';
import { clearRemindersStorage } from '../utils/reminders';
import { clearNotificationStorage } from '../utils/pwaNotifications';
import { clearExpenseTrackerStorage } from '../utils/expenseTracker';

export const LOCAL_DATASET_STORAGE_KEY = 'finlens_local_dataset_v1';
export const LOCAL_AUTH_STORAGE_KEY = 'finlens_local_auth_v1';
const LEGACY_SNAPSHOT_KEY = 'pf_offline_snapshot_v1';
const LEGACY_QUEUE_KEY = 'pf_pending_sync_queue_v1';

export interface LocalAuthRecord {
  pinHash: string;
  salt: string;
  pinLength: number;
  failedAttempts: number;
  lockedUntil: number;
  updatedAt: string;
}

export interface LocalSessionState {
  token: string;
  expiresAt: number;
}

let inMemorySession: LocalSessionState | null = null;

export function createEmptyLocalDataset(): FinanceDataset {
  return {
    people: [],
    transactions: [],
    emiPlans: [],
    emiSchedule: [],
    investments: [],
    debts: [],
    customFields: [],
    settings: {
      ...DEFAULT_SETTINGS,
      lastSyncedAt: new Date().toISOString(),
    },
    lists: {
      ...DEFAULT_LISTS,
    },
    activityLog: [],
    peopleAgreements: [],
    peopleInstallments: [],
    peopleInterestOccurrences: [],
    peopleRepayments: [],
  };
}

function safeStorageGet(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'QuotaExceededError'
        ? 'Device local storage is full. Export a JSON backup and archive or remove old records.'
        : 'Unable to write data to local device storage.';
    throw new Error(msg);
  }
}

function safeStorageRemove(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function loadLocalDataset(): FinanceDataset {
  const existingRaw = safeStorageGet(LOCAL_DATASET_STORAGE_KEY);
  if (existingRaw) {
    try {
      const parsed = JSON.parse(existingRaw) as Partial<FinanceDataset>;
      if (parsed && typeof parsed === 'object') {
        const merged: FinanceDataset = {
          ...createEmptyLocalDataset(),
          ...parsed,
        };
        const migrated = migrateLegacyPeopleTransactions(merged, {
          saveBackup: (k, v) => safeStorageSet(k, v),
        });
        if (migrated !== merged) {
          saveLocalDataset(migrated);
        }
        return migrated;
      }
    } catch {
      // fall through to legacy migration or clean init
    }
  }

  // Seamless migration from earlier local snapshot/queue if present on this device
  const legacyRaw = safeStorageGet(LEGACY_SNAPSHOT_KEY);
  if (legacyRaw) {
    try {
      let migrated: FinanceDataset = {
        ...createEmptyLocalDataset(),
        ...(JSON.parse(legacyRaw) as Partial<FinanceDataset>),
      };
      const queueRaw = safeStorageGet(LEGACY_QUEUE_KEY);
      if (queueRaw) {
        const queue = JSON.parse(queueRaw) as PendingSyncOperation[];
        if (Array.isArray(queue)) {
          for (const op of queue) {
            if (op?.action && op?.payload) {
              migrated = applyOptimisticFinanceAction(
                migrated,
                op.action,
                op.payload,
                op.operationId || `MIG-${Date.now()}`
              );
            }
          }
        }
        safeStorageRemove(LEGACY_QUEUE_KEY);
      }
      const finalized = migrateLegacyPeopleTransactions(migrated, {
        saveBackup: (k, v) => safeStorageSet(k, v),
      });
      saveLocalDataset(finalized);
      return finalized;
    } catch {
      // ignore corrupted legacy data
    }
  }

  const fresh = createEmptyLocalDataset();
  saveLocalDataset(fresh);
  return fresh;
}

export function saveLocalDataset(dataset: FinanceDataset): void {
  const stamped: FinanceDataset = {
    ...dataset,
    settings: {
      ...DEFAULT_SETTINGS,
      ...dataset.settings,
      lastSyncedAt: dataset.settings?.lastSyncedAt || new Date().toISOString(),
    },
  };
  safeStorageSet(LOCAL_DATASET_STORAGE_KEY, JSON.stringify(stamped));
}

export function resetLocalDatasetToEmpty(): FinanceDataset {
  const fresh = createEmptyLocalDataset();
  saveLocalDataset(fresh);
  safeStorageRemove(LEGACY_SNAPSHOT_KEY);
  safeStorageRemove(LEGACY_QUEUE_KEY);
  clearFinancialNotesStorage();
  clearRemindersStorage();
  clearNotificationStorage();
  clearExpenseTrackerStorage();
  return fresh;
}

export function getLocalStorageStats(): {
  datasetBytes: number;
  authBytes: number;
  totalBytes: number;
} {
  const datasetRaw = safeStorageGet(LOCAL_DATASET_STORAGE_KEY) || '';
  const authRaw = safeStorageGet(LOCAL_AUTH_STORAGE_KEY) || '';
  const datasetBytes = new Blob([datasetRaw]).size;
  const authBytes = new Blob([authRaw]).size;
  return {
    datasetBytes,
    authBytes,
    totalBytes: datasetBytes + authBytes,
  };
}

// ---------------------------------------------------------------------------
// Local Device PIN Authentication (Salted SHA-256 stored only in localStorage)
// ---------------------------------------------------------------------------

function generateRandomHex(bytes = 16): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let out = '';
  for (let i = 0; i < bytes * 2; i++) {
    out += Math.floor(Math.random() * 16).toString(16);
  }
  return out;
}

// Pure-JS SHA-256 fallback when crypto.subtle is unavailable (e.g., plain HTTP LAN testing)
function sha256FallbackHex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) {
      W[t] = view.getUint32(i + t * 4, false);
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H, (n) => n.toString(16).padStart(8, '0')).join('');
}

async function hashPin(pin: string, salt: string): Promise<string> {
  const input = `${salt}:${pin}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return sha256FallbackHex(input);
}

function loadAuthRecord(): LocalAuthRecord | null {
  const raw = safeStorageGet(LOCAL_AUTH_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as LocalAuthRecord;
    return parsed?.pinHash && parsed?.salt ? parsed : null;
  } catch {
    return null;
  }
}

function saveAuthRecord(record: LocalAuthRecord): void {
  safeStorageSet(LOCAL_AUTH_STORAGE_KEY, JSON.stringify(record));
}

function getTimeoutMinutes(): number {
  const ds = loadLocalDataset();
  return Math.max(1, Number(ds.settings?.sessionTimeoutMinutes) || 15);
}

function issueSession(): LocalSessionState {
  const expiresAt = Date.now() + getTimeoutMinutes() * 60 * 1000;
  inMemorySession = {
    token: `local_${generateRandomHex(16)}`,
    expiresAt,
  };
  return inMemorySession;
}

export function getActiveLocalSession(): LocalSessionState | null {
  if (!inMemorySession) return null;
  if (inMemorySession.expiresAt <= Date.now()) {
    inMemorySession = null;
    return null;
  }
  return inMemorySession;
}

export function clearLocalSession(): void {
  inMemorySession = null;
}

export const localAuth = {
  getStatus() {
    const rec = loadAuthRecord();
    const now = Date.now();
    const lockedUntil = rec && rec.lockedUntil > now ? rec.lockedUntil : 0;
    return {
      backendConfigured: true,
      adminError: '',
      pinConfigured: Boolean(rec),
      pinLength: rec?.pinLength || 4,
      lockedUntil,
      failedAttempts: rec?.failedAttempts || 0,
      sessionTimeoutMinutes: getTimeoutMinutes(),
    };
  },

  async setupPin(pin: string, confirmPin: string) {
    const cleanPin = String(pin || '').trim();
    const cleanConfirm = String(confirmPin || '').trim();
    if (!/^\d{4,8}$/.test(cleanPin)) {
      throw new Error('PIN must be between 4 and 8 digits.');
    }
    if (cleanPin !== cleanConfirm) {
      throw new Error('PIN confirmation does not match.');
    }
    const salt = generateRandomHex(16);
    const pinHash = await hashPin(cleanPin, salt);
    saveAuthRecord({
      pinHash,
      salt,
      pinLength: cleanPin.length,
      failedAttempts: 0,
      lockedUntil: 0,
      updatedAt: new Date().toISOString(),
    });
    const session = issueSession();
    return {
      sessionToken: session.token,
      expiresAt: session.expiresAt,
      pinLength: cleanPin.length,
    };
  },

  async verifyPin(pin: string) {
    const rec = loadAuthRecord();
    if (!rec) {
      throw new Error('PIN is not configured on this device yet.');
    }
    const now = Date.now();
    if (rec.lockedUntil > now) {
      const waitSec = Math.ceil((rec.lockedUntil - now) / 1000);
      const err = new Error(`Too many incorrect attempts. Try again in ${waitSec}s.`) as Error & {
        status?: number;
        code?: string;
        lockedUntil?: number;
      };
      err.status = 429;
      err.code = 'PIN_LOCKED';
      err.lockedUntil = rec.lockedUntil;
      throw err;
    }

    const cleanPin = String(pin || '').trim();
    const candidateHash = await hashPin(cleanPin, rec.salt);
    if (candidateHash !== rec.pinHash) {
      const nextAttempts = (rec.failedAttempts || 0) + 1;
      if (nextAttempts >= 5) {
        const lockedUntil = Date.now() + 5 * 60 * 1000;
        saveAuthRecord({ ...rec, failedAttempts: 0, lockedUntil });
        const err = new Error('Maximum attempts reached. Locked for 5 minutes.') as Error & {
          status?: number;
          code?: string;
          lockedUntil?: number;
        };
        err.status = 429;
        err.code = 'PIN_LOCKED';
        err.lockedUntil = lockedUntil;
        throw err;
      }
      saveAuthRecord({ ...rec, failedAttempts: nextAttempts, lockedUntil: 0 });
      const remaining = 5 - nextAttempts;
      const err = new Error(`Incorrect PIN. ${remaining} attempt(s) remaining.`) as Error & {
        status?: number;
        code?: string;
      };
      err.status = 401;
      err.code = 'INVALID_PIN';
      throw err;
    }

    saveAuthRecord({ ...rec, failedAttempts: 0, lockedUntil: 0 });
    const session = issueSession();
    return {
      sessionToken: session.token,
      expiresAt: session.expiresAt,
    };
  },

  async changePin(currentPin: string, newPin: string, confirmPin: string) {
    const rec = loadAuthRecord();
    if (!rec) {
      throw new Error('PIN is not configured.');
    }
    const cleanCurrent = String(currentPin || '').trim();
    const currentHash = await hashPin(cleanCurrent, rec.salt);
    if (currentHash !== rec.pinHash) {
      throw new Error('Current PIN is incorrect.');
    }
    const cleanNew = String(newPin || '').trim();
    const cleanConfirm = String(confirmPin || '').trim();
    if (!/^\d{4,8}$/.test(cleanNew)) {
      throw new Error('New PIN must be between 4 and 8 digits.');
    }
    if (cleanNew !== cleanConfirm) {
      throw new Error('PIN confirmation does not match.');
    }
    const newSalt = generateRandomHex(16);
    const newHash = await hashPin(cleanNew, newSalt);
    saveAuthRecord({
      pinHash: newHash,
      salt: newSalt,
      pinLength: cleanNew.length,
      failedAttempts: 0,
      lockedUntil: 0,
      updatedAt: new Date().toISOString(),
    });
    return { pinLength: cleanNew.length };
  },

  validateSession() {
    const session = getActiveLocalSession();
    if (!session) {
      const err = new Error('Session expired. Please unlock with your PIN.') as Error & {
        status?: number;
      };
      err.status = 401;
      throw err;
    }
    session.expiresAt = Date.now() + getTimeoutMinutes() * 60 * 1000;
    return { valid: true, expiresAt: session.expiresAt };
  },

  logout() {
    clearLocalSession();
  },
};
