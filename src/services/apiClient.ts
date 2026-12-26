import { FinanceDataset, PendingSyncOperation } from '../types/finance';
import { applyOptimisticFinanceAction } from '../utils/customEmi';
import { applyPeopleModuleAction, isPeopleModuleAction } from '../utils/peopleModel';
import {
  clearLocalSession,
  loadLocalDataset,
  localAuth,
  resetLocalDatasetToEmpty,
  saveLocalDataset,
} from './localStorageDb';

// Strictly in-memory PIN session token (never stored in localStorage or sessionStorage)
let sessionTokenInMemory: string | null = null;

export function setSessionToken(token: string | null) {
  sessionTokenInMemory = token;
  if (!token) {
    clearLocalSession();
  }
}

export function getSessionToken(): string | null {
  return sessionTokenInMemory;
}

export interface AuthStatusResponse {
  backendConfigured: boolean;
  adminError?: string;
  pinConfigured: boolean;
  pinLength: number;
  lockedUntil: number;
  failedAttempts: number;
  sessionTimeoutMinutes: number;
}

export interface SheetDatasetResponse {
  spreadsheetId?: string;
  title: string;
  sheetNames: string[];
  dataset: FinanceDataset;
}

export const authApi = {
  getStatus: async (): Promise<AuthStatusResponse> => localAuth.getStatus(),
  setupPin: async (pin: string, confirmPin: string) => {
    const data = await localAuth.setupPin(pin, confirmPin);
    setSessionToken(data.sessionToken);
    return data;
  },
  verifyPin: async (pin: string) => {
    const data = await localAuth.verifyPin(pin);
    setSessionToken(data.sessionToken);
    return data;
  },
  changePin: async (currentPin: string, newPin: string, confirmPin: string) =>
    localAuth.changePin(currentPin, newPin, confirmPin),
  validateSession: async () => localAuth.validateSession(),
  logout: async () => {
    localAuth.logout();
    setSessionToken(null);
  },
};

export const financeApi = {
  fetchDashboard: async (): Promise<SheetDatasetResponse> => {
    const dataset = loadLocalDataset();
    return {
      title: 'This Device (Local Storage)',
      sheetNames: ['People', 'Transactions', 'EMI Plans', 'EMI Schedule', 'Investments', 'Debts'],
      dataset,
    };
  },
  syncAction: async (
    action: string,
    payload: Record<string, unknown>,
    operationId: string
  ): Promise<SheetDatasetResponse> => {
    const current = loadLocalDataset();
    const updated =
      action === 'clearLocalData'
        ? resetLocalDatasetToEmpty()
        : isPeopleModuleAction(action)
        ? applyPeopleModuleAction(current, action, payload, operationId)
        : applyOptimisticFinanceAction(current, action, payload, operationId);
    saveLocalDataset(updated);
    return {
      title: 'This Device (Local Storage)',
      sheetNames: ['People', 'Transactions', 'Investments', 'Debts'],
      dataset: updated,
    };
  },
};

export function loadPendingQueue(): PendingSyncOperation[] {
  return [];
}

export function savePendingQueue(_queue: PendingSyncOperation[]) {
  // No remote sync queue needed when local device storage is the primary database
}

export function loadOfflineSnapshot(): FinanceDataset | null {
  return loadLocalDataset();
}

export function saveOfflineSnapshot(dataset: FinanceDataset) {
  saveLocalDataset(dataset);
}
