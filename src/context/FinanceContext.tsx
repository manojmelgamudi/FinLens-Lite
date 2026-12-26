import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  authApi,
  AuthStatusResponse,
  financeApi,
  getSessionToken,
  setSessionToken,
} from '../services/apiClient';
import { saveLocalDataset } from '../services/localStorageDb';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  CurrencyCode,
  DateRangeFilter,
  FinanceDataset,
  PendingSyncOperation,
  SyncState,
} from '../types/finance';
import { hydrateEMIPlan } from '../utils/customEmi';
import { isLendingModulePerson } from '../utils/lending';
import { DEFAULT_LISTS, DEFAULT_SETTINGS } from '../utils/workbookSeed';

const EMPTY_DATASET: FinanceDataset = {
  people: [],
  transactions: [],
  emiPlans: [],
  emiSchedule: [],
  investments: [],
  debts: [],
  customFields: [],
  settings: DEFAULT_SETTINGS,
  lists: DEFAULT_LISTS,
  activityLog: [],
  peopleAgreements: [],
  peopleInstallments: [],
  peopleInterestOccurrences: [],
  peopleRepayments: [],
};

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface FinanceContextValue {
  // PIN Auth & Session
  authStatus: AuthStatusResponse | null;
  isAuthenticated: boolean;
  authLoading: boolean;
  refreshAuthStatus: () => Promise<void>;
  setupPin: (pin: string, confirmPin: string) => Promise<void>;
  verifyPin: (pin: string) => Promise<void>;
  lockApp: () => Promise<void>;

  // Local Device Storage & Dataset State
  spreadsheetTitle: string | null;
  backendError: string | null;
  dataset: FinanceDataset;
  hasDataLoaded: boolean;
  syncState: SyncState;
  syncError: string | null;
  pendingQueue: PendingSyncOperation[];
  isOnline: boolean;
  syncNow: () => Promise<void>;
  retryPendingQueue: () => Promise<void>;
  performSyncAction: (
    action: string,
    payload: Record<string, unknown>,
    description: string
  ) => Promise<boolean>;
  ensurePersonForLending: (
    personName: string,
    currency: CurrencyCode
  ) => Promise<{ ok: boolean; personId: string }>;

  // Display state
  displayCurrency: CurrencyCode;
  setDisplayCurrency: (c: CurrencyCode) => void;
  dateFilter: DateRangeFilter;
  setDateFilter: (f: DateRangeFilter) => void;

  // Toasts
  toasts: ToastMessage[];
  pushToast: (type: ToastMessage['type'], text: string) => void;
  dismissToast: (id: string) => void;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

export const FinanceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isOnline = useOnlineStatus();

  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

  const [spreadsheetTitle, setSpreadsheetTitle] = useState<string | null>('This Device (Local Storage)');
  const [backendError, setBackendError] = useState<string | null>(null);

  // Never load or expose financial data before PIN authentication succeeds
  const [dataset, setDataset] = useState<FinanceDataset>(EMPTY_DATASET);
  const [hasDataLoaded, setHasDataLoaded] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>('synced');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [pendingQueue] = useState<PendingSyncOperation[]>([]);

  const [displayCurrency, setDisplayCurrency] = useState<CurrencyCode>('INR');
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>({ preset: 'all' });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const inactivityTimerRef = useRef<number | null>(null);

  const pushToast = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await authApi.getStatus();
      setAuthStatus(status);
      setBackendError(null);
    } catch (err) {
      setAuthStatus({
        backendConfigured: true,
        adminError: '',
        pinConfigured: false,
        pinLength: 4,
        lockedUntil: 0,
        failedAttempts: 0,
        sessionTimeoutMinutes: 15,
      });
      setBackendError(err instanceof Error ? err.message : 'Unable to read local security settings.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuthStatus();
  }, [refreshAuthStatus]);

  const clearAuthenticatedState = useCallback(() => {
    setIsAuthenticated(false);
    setSessionToken(null);
    setDataset(EMPTY_DATASET);
    setHasDataLoaded(false);
    setSpreadsheetTitle('This Device (Local Storage)');
  }, []);

  const lockApp = useCallback(async () => {
    await authApi.logout();
    clearAuthenticatedState();
    await refreshAuthStatus();
  }, [clearAuthenticatedState, refreshAuthStatus]);

  // Inactivity session timeout tracker + periodic local session renewal
  useEffect(() => {
    if (!isAuthenticated) return;
    const timeoutMs =
      Math.max(1, dataset.settings.sessionTimeoutMinutes || authStatus?.sessionTimeoutMinutes || 15) *
      60 *
      1000;

    const resetTimer = () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = window.setTimeout(() => {
        lockApp();
        pushToast('info', 'Session locked due to inactivity.');
      }, timeoutMs);
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();

    const renewInterval = window.setInterval(() => {
      if (!getSessionToken()) return;
      authApi.validateSession().catch((err) => {
        if ((err as Error & { status?: number }).status === 401) {
          clearAuthenticatedState();
          pushToast('info', 'Session expired. Please unlock with your PIN.');
        }
      });
    }, 4 * 60 * 1000);

    return () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current);
      window.clearInterval(renewInterval);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [
    isAuthenticated,
    dataset.settings.sessionTimeoutMinutes,
    authStatus?.sessionTimeoutMinutes,
    lockApp,
    clearAuthenticatedState,
    pushToast,
  ]);

  const setupPin = async (pin: string, confirmPin: string) => {
    await authApi.setupPin(pin, confirmPin);
    setIsAuthenticated(true);
    await refreshAuthStatus();
  };

  const verifyPin = async (pin: string) => {
    await authApi.verifyPin(pin);
    setIsAuthenticated(true);
    await refreshAuthStatus();
  };

  const sanitizeDataset = useCallback((raw: FinanceDataset): FinanceDataset => {
    const cleanList = <T extends string>(arr: unknown, fallback: T[]): T[] => {
      const source = Array.isArray(arr) && arr.length > 0 ? arr : fallback;
      const seen = new Set<string>();
      const out: T[] = [];
      for (const item of source) {
        const s = String(item ?? '').trim();
        if (s && !seen.has(s)) {
          seen.add(s);
          out.push(s as T);
        }
      }
      return out;
    };

    return {
      ...EMPTY_DATASET,
      ...raw,
      people: Array.isArray(raw?.people) ? raw.people : [],
      transactions: Array.isArray(raw?.transactions) ? raw.transactions : [],
      emiPlans: Array.isArray(raw?.emiPlans) ? raw.emiPlans.map(hydrateEMIPlan) : [],
      emiSchedule: Array.isArray(raw?.emiSchedule) ? raw.emiSchedule : [],
      investments: Array.isArray(raw?.investments) ? raw.investments : [],
      debts: Array.isArray(raw?.debts) ? raw.debts : [],
      customFields: Array.isArray(raw?.customFields) ? raw.customFields : [],
      activityLog: Array.isArray(raw?.activityLog) ? raw.activityLog : [],
      peopleAgreements: Array.isArray(raw?.peopleAgreements) ? raw.peopleAgreements : [],
      peopleInstallments: Array.isArray(raw?.peopleInstallments) ? raw.peopleInstallments : [],
      peopleInterestOccurrences: Array.isArray(raw?.peopleInterestOccurrences)
        ? raw.peopleInterestOccurrences
        : [],
      peopleRepayments: Array.isArray(raw?.peopleRepayments) ? raw.peopleRepayments : [],
      settings: {
        ...DEFAULT_SETTINGS,
        ...(raw?.settings || {}),
      },
      lists: {
        transactionTypes: cleanList(
          [
            ...(Array.isArray(raw?.lists?.transactionTypes) ? raw.lists.transactionTypes : []),
            'Expense',
            'Lending',
            'Borrowing',
            'Repayment',
            'Income',
          ],
          DEFAULT_LISTS.transactionTypes
        ),
        categories: cleanList(
          [
            ...(Array.isArray(raw?.lists?.categories) ? raw.lists.categories : []),
            'EMI Payment',
            'EMI Purchase',
          ],
          DEFAULT_LISTS.categories
        ),
        paymentMethods: cleanList(raw?.lists?.paymentMethods, DEFAULT_LISTS.paymentMethods),
        emiFrequencies: DEFAULT_LISTS.emiFrequencies,
        currencies: cleanList(raw?.lists?.currencies, DEFAULT_LISTS.currencies),
        relationshipTypes: cleanList(raw?.lists?.relationshipTypes, DEFAULT_LISTS.relationshipTypes),
        investmentCategories: cleanList(raw?.lists?.investmentCategories, DEFAULT_LISTS.investmentCategories),
        paymentStatuses: DEFAULT_LISTS.paymentStatuses,
      },
    };
  }, []);

  const applyLoadedDataset = useCallback(
    (nextDataset: FinanceDataset, title?: string) => {
      const cleanDataset = sanitizeDataset(nextDataset);
      setDataset(cleanDataset);
      setHasDataLoaded(true);
      setDisplayCurrency(cleanDataset.settings?.defaultCurrency || 'INR');
      saveLocalDataset(cleanDataset);
      if (title) {
        setSpreadsheetTitle(title);
      }
      setBackendError(null);
      setSyncState('synced');
      setSyncError(null);
    },
    [sanitizeDataset]
  );

  const syncNow = useCallback(async () => {
    if (!isAuthenticated || !getSessionToken()) return;
    setSyncState('syncing');
    setSyncError(null);
    try {
      const res = await financeApi.fetchDashboard();
      applyLoadedDataset(res.dataset, res.title);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load data from local storage.';
      setSyncState('failed');
      setSyncError(msg);
      pushToast('error', msg);
    }
  }, [isAuthenticated, applyLoadedDataset, pushToast]);

  // Load local device dataset ONLY after PIN authentication succeeds
  useEffect(() => {
    if (isAuthenticated) {
      syncNow();
    }
  }, [isAuthenticated, syncNow]);

  const retryPendingQueue = useCallback(async () => {
    await syncNow();
  }, [syncNow]);

  const performSyncAction = async (
    action: string,
    payload: Record<string, unknown>,
    description: string
  ): Promise<boolean> => {
    if (!isAuthenticated || !getSessionToken()) {
      pushToast('error', 'Session locked. Please unlock with your PIN.');
      return false;
    }

    const operationId = crypto.randomUUID ? crypto.randomUUID() : `OP-${Date.now()}-${Math.random()}`;
    setSyncError(null);
    try {
      const res = await financeApi.syncAction(action, payload, operationId);
      applyLoadedDataset(res.dataset, res.title);
      pushToast('success', description);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save to local storage.';
      setSyncState('failed');
      setSyncError(msg);
      pushToast('error', msg);
      return false;
    }
  };

  const ensurePersonForLending = async (
    personName: string,
    currency: CurrencyCode
  ): Promise<{ ok: boolean; personId: string }> => {
    const cleanName = personName.trim();
    if (!cleanName) return { ok: false, personId: '' };

    const normalized = cleanName.toLowerCase();
    const existingLendingPerson = dataset.people.find(
      (p) =>
        p.status !== 'Archived' &&
        isLendingModulePerson(p) &&
        p.name.trim().toLowerCase() === normalized
    );
    if (existingLendingPerson) {
      return { ok: true, personId: existingLendingPerson.id };
    }

    if (!isAuthenticated || !getSessionToken()) {
      pushToast('error', 'Session locked. Please unlock with your PIN.');
      return { ok: false, personId: '' };
    }

    const operationId = crypto.randomUUID ? crypto.randomUUID() : `OP-${Date.now()}-${Math.random()}`;
    const payload = {
      name: cleanName,
      relationship: 'Private Lending',
      defaultCurrency: currency || dataset.settings.defaultCurrency || 'INR',
      notes: 'Private Lending',
      status: 'Active',
      customFields: { lendingModuleOnly: true },
    };

    setSyncError(null);
    try {
      const res = await financeApi.syncAction('addPerson', payload, operationId);
      const cleanDataset = sanitizeDataset(res.dataset);
      applyLoadedDataset(cleanDataset, res.title);
      const created =
        cleanDataset.people.find(
          (p) =>
            p.status !== 'Archived' &&
            isLendingModulePerson(p) &&
            p.name.trim().toLowerCase() === normalized
        ) ||
        cleanDataset.people
          .slice()
          .reverse()
          .find((p) => p.status !== 'Archived' && p.name.trim().toLowerCase() === normalized);

      if (!created?.id) {
        pushToast('error', `Could not resolve generated Person ID for "${cleanName}".`);
        return { ok: false, personId: '' };
      }
      return { ok: true, personId: created.id };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create person ID for lending.';
      setSyncState('failed');
      setSyncError(msg);
      pushToast('error', msg);
      return { ok: false, personId: '' };
    }
  };

  return (
    <FinanceContext.Provider
      value={{
        authStatus,
        isAuthenticated,
        authLoading,
        refreshAuthStatus,
        setupPin,
        verifyPin,
        lockApp,
        spreadsheetTitle,
        backendError,
        dataset,
        hasDataLoaded,
        syncState,
        syncError,
        pendingQueue,
        isOnline,
        syncNow,
        retryPendingQueue,
        performSyncAction,
        ensurePersonForLending,
        displayCurrency,
        setDisplayCurrency,
        dateFilter,
        setDateFilter,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </FinanceContext.Provider>
  );
};

export function useFinance() {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error('useFinance must be used inside FinanceProvider');
  return ctx;
}
