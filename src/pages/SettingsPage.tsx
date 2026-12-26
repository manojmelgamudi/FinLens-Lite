import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Bell,
  BellOff,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  HardDrive,
  KeyRound,
  ListChecks,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  Share,
  SlidersHorizontal,
  Trash2,
  Upload,
  User,
  Users,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../hooks/useTheme';
import { authApi } from '../services/apiClient';
import {
  AppSettings,
  CustomFieldEntity,
  CustomFieldType,
  FinanceDataset,
  ListsConfig,
  ThemeMode,
} from '../types/finance';
import { exportFullWorkbookXLSX, exportJSONBackup } from '../utils/exportUtils';
import { isLendingModulePerson } from '../utils/lending';
import {
  getNotificationEnvironment,
  loadNotificationPrefs,
  NOTIFICATION_PREFS_UPDATED_EVENT,
  NotificationPrefs,
  requestNotificationPermission,
  updateNotificationPrefs,
} from '../utils/pwaNotifications';

type SettingsTab = 'general' | 'notifications' | 'people' | 'fields' | 'lists' | 'security' | 'sync';

interface SettingsPageProps {
  onAddPerson: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ onAddPerson }) => {
  const {
    dataset,
    syncState,
    syncError,
    syncNow,
    performSyncAction,
    lockApp,
    pushToast,
  } = useFinance();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const { theme, setTheme } = useTheme();
  const [activePanel, setActivePanel] = useState<SettingsTab | null>(null);

  // Notifications state
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs());
  const [notifEnvTick, setNotifEnvTick] = useState(0);
  const [notifBusy, setNotifBusy] = useState(false);

  useEffect(() => {
    const syncNotif = () => {
      setNotifPrefs(loadNotificationPrefs());
      setNotifEnvTick((t) => t + 1);
    };
    window.addEventListener(NOTIFICATION_PREFS_UPDATED_EVENT, syncNotif);
    window.addEventListener('focus', syncNotif);
    return () => {
      window.removeEventListener(NOTIFICATION_PREFS_UPDATED_EVENT, syncNotif);
      window.removeEventListener('focus', syncNotif);
    };
  }, []);

  const notifEnv = getNotificationEnvironment();
  void notifEnvTick;

  // General form
  const [userName, setUserName] = useState(dataset.settings.userName || '');
  const [defaultCurrency, setDefaultCurrency] = useState(dataset.settings.defaultCurrency || 'INR');
  const [usdRate, setUsdRate] = useState(String(dataset.settings.exchangeRatesToINR?.USD || 84.5));
  const [dateFormat, setDateFormat] = useState<AppSettings['dateFormat']>(dataset.settings.dateFormat || 'DD/MM/YYYY');
  const [numberFormat, setNumberFormat] = useState<AppSettings['numberFormat']>(dataset.settings.numberFormat || 'en-IN');
  const [sessionTimeout, setSessionTimeout] = useState(String(dataset.settings.sessionTimeoutMinutes || 15));

  useEffect(() => {
    setUserName(dataset.settings.userName || '');
    setDefaultCurrency(dataset.settings.defaultCurrency || 'INR');
    setUsdRate(String(dataset.settings.exchangeRatesToINR?.USD || 84.5));
    setDateFormat(dataset.settings.dateFormat || 'DD/MM/YYYY');
    setNumberFormat(dataset.settings.numberFormat || 'en-IN');
    setSessionTimeout(String(dataset.settings.sessionTimeoutMinutes || 15));
  }, [dataset.settings]);

  // Custom Fields builder
  const [cfEntity, setCfEntity] = useState<CustomFieldEntity>('Transactions');
  const [cfLabel, setCfLabel] = useState('');
  const [cfType, setCfType] = useState<CustomFieldType>('Short text');
  const [cfOptions, setCfOptions] = useState('');
  const [cfRequired, setCfRequired] = useState(false);
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [editingFieldLabel, setEditingFieldLabel] = useState('');

  // Lists editor
  const [selectedList, setSelectedList] = useState<keyof ListsConfig>('paymentMethods');
  const [newListItem, setNewListItem] = useState('');

  // Security: Change PIN
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);

  const savedUserName = dataset.settings.userName || '';
  const settingsRef = useRef(dataset.settings);
  settingsRef.current = dataset.settings;
  const saveNameTimerRef = useRef<number | null>(null);
  const lastSavedNameRef = useRef(savedUserName.trim());

  useEffect(() => {
    lastSavedNameRef.current = (dataset.settings.userName || '').trim();
  }, [dataset.settings.userName]);

  const clearPendingNameSave = () => {
    if (saveNameTimerRef.current !== null) {
      window.clearTimeout(saveNameTimerRef.current);
      saveNameTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearPendingNameSave();
  }, []);

  const commitProfileName = async (rawValue: string) => {
    clearPendingNameSave();
    const trimmed = rawValue.trim();
    if (trimmed === lastSavedNameRef.current) return;
    lastSavedNameRef.current = trimmed;
    const latest = settingsRef.current;
    const ok = await performSyncAction(
      'updateSettings',
      {
        settings: {
          ...latest,
          userName: trimmed,
        },
      },
      trimmed ? 'Name saved' : 'Name cleared'
    );
    if (!ok) {
      lastSavedNameRef.current = (settingsRef.current.userName || '').trim();
    }
  };

  const handleProfileNameChange = (value: string) => {
    setUserName(value);
    clearPendingNameSave();
    if (value.trim() === lastSavedNameRef.current) return;
    saveNameTimerRef.current = window.setTimeout(() => {
      saveNameTimerRef.current = null;
      void commitProfileName(value);
    }, 650);
  };

  const saveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    const rateNum = Number(usdRate) || 84.5;
    await performSyncAction(
      'updateSettings',
      {
        settings: {
          ...dataset.settings,
          userName: dataset.settings.userName || '',
          appName: dataset.settings.appName || 'FinLens',
          defaultCurrency,
          exchangeRatesToINR: {
            ...dataset.settings.exchangeRatesToINR,
            USD: rateNum,
          },
          dateFormat,
          numberFormat,
          theme,
          sessionTimeoutMinutes: Math.max(1, Number(sessionTimeout) || 15),
        },
      },
      'Updated general settings'
    );
  };

  const handleAddCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfLabel.trim()) return;
    await performSyncAction(
      'addCustomField',
      {
        entity: cfEntity,
        label: cfLabel.trim(),
        fieldType: cfType,
        options:
          cfType === 'Dropdown'
            ? cfOptions
                .split(',')
                .map((x) => x.trim())
                .filter(Boolean)
            : [],
        required: cfRequired,
        visible: true,
        order: dataset.customFields.filter((f) => f.entity === cfEntity).length + 1,
      },
      `Added custom field "${cfLabel.trim()}" to ${cfEntity}`
    );
    setCfLabel('');
    setCfOptions('');
    setCfRequired(false);
  };

  const handleAddListItem = async () => {
    const val = newListItem.trim();
    if (!val) return;
    const currentArr = dataset.lists[selectedList] as string[];
    if (currentArr.includes(val)) return;
    await performSyncAction(
      'updateLists',
      {
        lists: {
          ...dataset.lists,
          [selectedList]: [...currentArr, val],
        },
      },
      `Added "${val}" to ${selectedList}`
    );
    setNewListItem('');
  };

  const handleRemoveListItem = async (item: string) => {
    const currentArr = dataset.lists[selectedList] as string[];
    if (currentArr.length <= 1) return;
    await performSyncAction(
      'updateLists',
      {
        lists: {
          ...dataset.lists,
          [selectedList]: currentArr.filter((x) => x !== item),
        },
      },
      `Removed "${item}" from ${selectedList}`
    );
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinBusy(true);
    try {
      await authApi.changePin(currentPin, newPin, confirmPin);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      pushToast('success', 'PIN changed successfully.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to change PIN.');
    } finally {
      setPinBusy(false);
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<FinanceDataset>;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.transactions)) {
        pushToast('error', 'Invalid FinLens JSON backup file.');
        return;
      }
      await performSyncAction(
        'restoreBackup',
        { dataset: parsed },
        `Restored backup from ${file.name}`
      );
    } catch {
      pushToast('error', 'Unable to parse the selected JSON backup file.');
    }
  };

  const inputClass = 'apple-input';

  const settingsOptions: {
    id: SettingsTab;
    label: string;
    description: string;
    iconBg: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'general',
      label: 'General',
      description: 'Currency, exchange rate, theme & formats',
      iconBg: 'bg-[#007AFF]',
      icon: <Settings2 className="w-[17px] h-[17px] text-white" />,
    },
    {
      id: 'notifications',
      label: 'Notifications',
      description: 'Payment alerts (3 days & today) and reminder alarms',
      iconBg: 'bg-[#FF3B30]',
      icon: <Bell className="w-[17px] h-[17px] text-white" />,
    },
    {
      id: 'people',
      label: 'Manage People',
      description: 'View directory, add, archive & restore contacts',
      iconBg: 'bg-[#34C759]',
      icon: <Users className="w-[17px] h-[17px] text-white" />,
    },
    {
      id: 'fields',
      label: 'Manage Fields',
      description: 'Create and organize custom fields across modules',
      iconBg: 'bg-[#5856D6]',
      icon: <SlidersHorizontal className="w-[17px] h-[17px] text-white" />,
    },
    {
      id: 'lists',
      label: 'Manage Lists',
      description: 'Payment methods, currencies & dropdowns',
      iconBg: 'bg-[#FF9F0A]',
      icon: <ListChecks className="w-[17px] h-[17px] text-white" />,
    },
    {
      id: 'security',
      label: 'Security',
      description: 'Change PIN, inactivity timeout & lock vault',
      iconBg: 'bg-[#8E8E93]',
      icon: <LockKeyhole className="w-[17px] h-[17px] text-white" />,
    },
    {
      id: 'sync',
      label: 'Data & Storage',
      description: 'Local device storage, Excel export & JSON backups',
      iconBg: 'bg-[#30B0C7]',
      icon: <Database className="w-[17px] h-[17px] text-white" />,
    },
  ];

  const activeOption = settingsOptions.find((opt) => opt.id === activePanel) || null;
  const profileInitial = (userName.trim() || savedUserName.trim()).charAt(0).toUpperCase();

  return (
    <div className="space-y-6 max-w-3xl">
      {activePanel === null ? (
        <>
          {/* Top Section: Minimal Profile (Avatar + Auto-Saving Name) */}
          <section className="space-y-2">
            <h2 className="text-[12px] font-medium uppercase tracking-[0.06em] text-[#6E6E73] dark:text-[#98989D] px-2">
              Profile
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void commitProfileName(userName);
              }}
              className="apple-card p-4 sm:p-5"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="h-12 w-12 rounded-full bg-[#007AFF] dark:bg-[#0A84FF] text-white flex items-center justify-center text-[18px] font-semibold shrink-0 select-none">
                  {profileInitial || <User className="w-5 h-5" />}
                </div>
                <input
                  id="profile-name-input"
                  aria-label="Name"
                  type="text"
                  value={userName}
                  onChange={(e) => handleProfileNameChange(e.target.value)}
                  onBlur={() => void commitProfileName(userName)}
                  placeholder="Enter name"
                  className={`${inputClass} flex-1 min-w-0`}
                />
              </div>
            </form>
          </section>

          {/* Bottom Section: Apple Settings Grouped Inset List */}
          <section className="space-y-2">
            <h2 className="text-[12px] font-medium uppercase tracking-[0.06em] text-[#6E6E73] dark:text-[#98989D] px-2">
              Settings
            </h2>
            <div className="apple-card overflow-hidden">
              {settingsOptions.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActivePanel(item.id)}
                  className="w-full flex items-center gap-3.5 px-4 py-3 text-left hover:bg-[#F5F5F7]/75 dark:hover:bg-[#2C2C2E]/60 transition relative"
                >
                  <div
                    className={`h-8 w-8 rounded-[9px] ${item.iconBg} flex items-center justify-center shrink-0`}
                  >
                    {item.icon}
                  </div>
                  <div
                    className={`flex-1 min-w-0 flex items-center justify-between gap-3 py-0.5 ${
                      idx < settingsOptions.length - 1
                        ? 'border-b border-[#E5E5EA]/85 dark:border-[#38383A]/85 pb-3 -mb-3'
                        : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {item.label}
                      </p>
                      <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] truncate">
                        {item.description}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#C7C7CC] dark:text-[#48484A] shrink-0" />
                  </div>
                </button>
              ))}
            </div>
          </section>
        </>
      ) : (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setActivePanel(null)}
            className="inline-flex items-center gap-0.5 text-[15px] font-medium text-[#007AFF] dark:text-[#0A84FF] hover:opacity-80 transition -ml-1"
          >
            <ChevronLeft className="w-5 h-5" />
            <span>Profile</span>
          </button>
          <div>
            <h2 className="text-[24px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
              {activeOption?.label}
            </h2>
            {activeOption?.description && (
              <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93]">
                {activeOption.description}
              </p>
            )}
          </div>
        </div>
      )}

      {/* 1. General */}
      {activePanel === 'general' && (
        <form onSubmit={saveGeneral} className="apple-card p-6 space-y-5 max-w-2xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="apple-label">Default Currency</label>
              <select
                value={defaultCurrency}
                onChange={(e) => setDefaultCurrency(e.target.value)}
                className={inputClass}
              >
                {dataset.lists.currencies.map((c, idx) => (
                  <option key={`${c}-${idx}`} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="apple-label">USD to INR Rate</label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={usdRate}
                onChange={(e) => setUsdRate(e.target.value)}
                className={`${inputClass} tabular-nums`}
              />
            </div>
            <div>
              <label className="apple-label">Theme</label>
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as ThemeMode)}
                className={inputClass}
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
                <option value="system">System</option>
              </select>
            </div>
            <div>
              <label className="apple-label">Date Format</label>
              <select
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value as AppSettings['dateFormat'])}
                className={inputClass}
              >
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
              </select>
            </div>
            <div>
              <label className="apple-label">Number Format</label>
              <select
                value={numberFormat}
                onChange={(e) => setNumberFormat(e.target.value as AppSettings['numberFormat'])}
                className={inputClass}
              >
                <option value="en-IN">Indian (1,00,000.00)</option>
                <option value="en-US">International (100,000.00)</option>
              </select>
            </div>
          </div>

          <button type="submit" className="apple-btn-primary">
            <Check className="w-4 h-4" />
            Save General Settings
          </button>
        </form>
      )}

      {/* 1b. Notifications */}
      {activePanel === 'notifications' && (
        <div className="space-y-4 max-w-2xl">
          <div className="apple-card p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`h-10 w-10 rounded-[12px] flex items-center justify-center shrink-0 ${
                    notifEnv.permission === 'granted' && notifPrefs.enabled
                      ? 'bg-[#34C759]/14 text-[#34C759] dark:text-[#30D158]'
                      : notifEnv.permission === 'denied'
                      ? 'bg-[#FF3B30]/14 text-[#FF3B30] dark:text-[#FF453A]'
                      : 'bg-[#007AFF]/14 text-[#007AFF] dark:text-[#0A84FF]'
                  }`}
                >
                  {notifEnv.permission === 'denied' || (notifEnv.permission === 'granted' && !notifPrefs.enabled) ? (
                    <BellOff className="w-5 h-5" />
                  ) : (
                    <Bell className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {notifEnv.needsIOSHomeScreen
                      ? 'Add to Home Screen Required'
                      : !notifEnv.supported
                      ? 'Not Supported Here'
                      : notifEnv.permission === 'granted'
                      ? notifPrefs.enabled
                        ? 'Notifications Enabled'
                        : 'Notifications Paused'
                      : notifEnv.permission === 'denied'
                      ? 'Notifications Blocked'
                      : 'Enable Device Notifications'}
                  </h3>
                  <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] leading-snug mt-0.5">
                    {notifEnv.needsIOSHomeScreen
                      ? 'iOS requires installing FinLens via Share → Add to Home Screen before notifications can be enabled.'
                      : !notifEnv.supported
                      ? 'This browser does not expose the Web Notifications API.'
                      : notifEnv.permission === 'denied'
                      ? 'Allow notifications for FinLens in your browser or system app settings.'
                      : 'Get alerts for upcoming payments and scheduled reminders on this device.'}
                  </p>
                </div>
              </div>
            </div>

            {notifEnv.needsIOSHomeScreen && (
              <div className="rounded-[14px] lg-well border px-3.5 py-3 flex items-start gap-2.5 text-[12px] text-[#1D1D1F] dark:text-[#F5F5F7]">
                <Share className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF] shrink-0 mt-0.5" />
                <span>
                  Open FinLens in Safari, tap <strong>Share</strong>, then tap <strong>Add to Home Screen</strong>. Launch FinLens from the Home Screen icon to turn on alerts.
                </span>
              </div>
            )}

            {notifEnv.supported && notifEnv.permission === 'default' && (
              <button
                type="button"
                disabled={notifBusy}
                onClick={async () => {
                  setNotifBusy(true);
                  const perm = await requestNotificationPermission();
                  setNotifBusy(false);
                  setNotifEnvTick((t) => t + 1);
                  if (perm === 'granted') {
                    pushToast('success', 'Notifications enabled on this device.');
                  } else if (perm === 'denied') {
                    pushToast('error', 'Permission denied. Enable it in browser settings.');
                  }
                }}
                className="apple-btn-primary w-full"
              >
                <Bell className="w-4 h-4" />
                <span>{notifBusy ? 'Requesting Permission...' : 'Allow Notifications'}</span>
              </button>
            )}
          </div>

          {/* Toggle Controls */}
          <div className="apple-card overflow-hidden divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
            {[
              {
                key: 'enabled' as const,
                title: 'Allow Notifications',
                subtitle: 'Master switch for all FinLens device alerts',
                checked: notifPrefs.enabled,
              },
              {
                key: 'paymentAlerts' as const,
                title: 'Upcoming Payment Alerts',
                subtitle: 'Notify 3 days before a payment is due and again on the due date',
                checked: notifPrefs.paymentAlerts,
              },
              {
                key: 'recurringAlerts' as const,
                title: 'Recurring Payment Alerts',
                subtitle: 'Notify for subscriptions & bills due in the next 7 days',
                checked: notifPrefs.recurringAlerts,
              },
              {
                key: 'reminderAlerts' as const,
                title: 'Reminder Alerts',
                subtitle: 'Notify at each reminder’s scheduled date and time',
                checked: notifPrefs.reminderAlerts,
              },
            ].map((row) => {
              const disabled = row.key !== 'enabled' && !notifPrefs.enabled;
              return (
                <div
                  key={row.key}
                  className={`px-4 py-3.5 flex items-center justify-between gap-4 ${
                    disabled ? 'opacity-50' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {row.title}
                    </p>
                    <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] mt-0.5">
                      {row.subtitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={row.checked}
                    aria-label={row.title}
                    disabled={disabled}
                    onClick={() => {
                      const next = updateNotificationPrefs({ [row.key]: !row.checked });
                      setNotifPrefs(next);
                    }}
                    className={`relative h-[30px] w-[50px] rounded-full transition-colors shrink-0 ${
                      row.checked
                        ? 'bg-[#34C759] dark:bg-[#30D158]'
                        : 'bg-[#E5E5EA] dark:bg-[#39393D]'
                    }`}
                  >
                    <span
                      className={`block h-[26px] w-[26px] rounded-full bg-white shadow transition-transform ${
                        row.checked ? 'translate-x-[22px]' : 'translate-x-[2px]'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>

          <p className="px-1 text-[12px] text-[#86868B] dark:text-[#8E8E93] leading-relaxed">
            Alerts run locally on this device in real time while FinLens is open or resumed (no cloud server).
          </p>
        </div>
      )}

      {/* 2. Manage People */}
      {activePanel === 'people' && (
        <div className="apple-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              People Directory ({dataset.people.filter((p) => !isLendingModulePerson(p)).length})
            </h3>
            <button
              type="button"
              onClick={onAddPerson}
              className="apple-btn-primary-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Person
            </button>
          </div>

          <div className="divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
            {dataset.people
              .filter((p) => !isLendingModulePerson(p))
              .map((p, idx) => (
                <div
                  key={`${p.id || 'p'}-${idx}`}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {p.name}
                    </p>
                    <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93] truncate">
                      {p.relationship} · {p.defaultCurrency} · {p.status}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      performSyncAction(
                        p.status === 'Archived' ? 'restorePerson' : 'archivePerson',
                        { id: p.id },
                        p.status === 'Archived' ? `Restored ${p.name}` : `Archived ${p.name}`
                      )
                    }
                    className="apple-btn-secondary-sm shrink-0"
                  >
                    {p.status === 'Archived' ? (
                      <>
                        <RotateCcw className="w-3.5 h-3.5 text-[#34C759] dark:text-[#30D158]" />{' '}
                        Restore
                      </>
                    ) : (
                      <>
                        <Archive className="w-3.5 h-3.5 text-[#86868B]" /> Archive
                      </>
                    )}
                  </button>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* 3. Manage Fields */}
      {activePanel === 'fields' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleAddCustomField}
            className="lg:col-span-5 apple-card p-5 space-y-4 h-fit"
          >
            <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Add Custom Field
            </h3>
            <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">
              Mandatory system fields (Record IDs, Amount, Currency, Date) are protected and cannot be removed.
            </p>
            <div>
              <label className="apple-label">Module / Sheet</label>
              <select
                value={cfEntity}
                onChange={(e) => setCfEntity(e.target.value as CustomFieldEntity)}
                className={inputClass}
              >
                {(
                  ['People', 'People Agreements', 'Transactions', 'Investments', 'Debts'] as CustomFieldEntity[]
                ).map((ent) => (
                  <option key={ent} value={ent}>
                    {ent === 'People Agreements' ? 'People Transactions' : ent}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="apple-label">Field Label *</label>
              <input
                type="text"
                required
                value={cfLabel}
                onChange={(e) => setCfLabel(e.target.value)}
                placeholder="e.g., Collateral / Bank Account"
                className={inputClass}
              />
            </div>
            <div>
              <label className="apple-label">Field Type</label>
              <select
                value={cfType}
                onChange={(e) => setCfType(e.target.value as CustomFieldType)}
                className={inputClass}
              >
                {(
                  [
                    'Short text',
                    'Long text',
                    'Number',
                    'Currency',
                    'Date',
                    'Dropdown',
                    'Checkbox',
                    'Yes/No',
                  ] as CustomFieldType[]
                ).map((ft) => (
                  <option key={ft} value={ft}>
                    {ft}
                  </option>
                ))}
              </select>
            </div>
            {cfType === 'Dropdown' && (
              <div>
                <label className="apple-label">Dropdown Options (comma separated)</label>
                <input
                  type="text"
                  value={cfOptions}
                  onChange={(e) => setCfOptions(e.target.value)}
                  placeholder="Option A, Option B, Option C"
                  className={inputClass}
                />
              </div>
            )}
            <label className="flex items-center gap-2.5 text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer">
              <input
                type="checkbox"
                checked={cfRequired}
                onChange={(e) => setCfRequired(e.target.checked)}
                className="h-4 w-4 rounded accent-[#007AFF]"
              />
              <span>Required field</span>
            </label>
            <button type="submit" className="apple-btn-primary w-full">
              Add Custom Field
            </button>
          </form>

          <div className="lg:col-span-7 apple-card p-5 space-y-3">
            <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Custom Fields for {cfEntity === 'People Agreements' ? 'People Transactions' : cfEntity}
            </h3>
            {dataset.customFields.filter((f) => f.entity === cfEntity && !f.archived).length === 0 ? (
              <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93] py-6">
                No custom fields defined yet.
              </p>
            ) : (
              <div className="divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
                {(() => {
                  const entityFields = dataset.customFields
                    .filter((f) => f.entity === cfEntity && !f.archived)
                    .sort((a, b) => a.order - b.order);

                  const handleMoveField = async (index: number, direction: -1 | 1) => {
                    const targetIndex = index + direction;
                    if (targetIndex < 0 || targetIndex >= entityFields.length) return;
                    const currentField = entityFields[index];
                    const swapField = entityFields[targetIndex];
                    await performSyncAction(
                      'updateCustomField',
                      { id: currentField.id, order: swapField.order },
                      `Reordered ${currentField.label}`
                    );
                    await performSyncAction(
                      'updateCustomField',
                      { id: swapField.id, order: currentField.order },
                      `Reordered ${swapField.label}`
                    );
                  };

                  return entityFields.map((field, idx) => (
                    <div
                      key={`${field.id || 'cf'}-${idx}`}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        {editingFieldId === field.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editingFieldLabel}
                              onChange={(e) => setEditingFieldLabel(e.target.value)}
                              className="apple-input h-9 text-[13px]"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const trimmed = editingFieldLabel.trim();
                                if (!trimmed) return;
                                await performSyncAction(
                                  'updateCustomField',
                                  { id: field.id, label: trimmed },
                                  `Renamed custom field to ${trimmed}`
                                );
                                setEditingFieldId(null);
                              }}
                              className="apple-btn-primary-sm h-9"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingFieldId(null)}
                              className="apple-btn-secondary-sm h-9"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <p className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                              {field.label}
                            </p>
                            <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">
                              {field.fieldType} · {field.required ? 'Required' : 'Optional'} ·{' '}
                              {field.visible ? 'Visible' : 'Hidden'}
                            </p>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveField(idx, -1)}
                          className="apple-btn-icon h-8 w-8"
                          title="Move up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === entityFields.length - 1}
                          onClick={() => handleMoveField(idx, 1)}
                          className="apple-btn-icon h-8 w-8"
                          title="Move down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFieldId(field.id);
                            setEditingFieldLabel(field.label);
                          }}
                          className="apple-btn-icon h-8 w-8"
                          title="Rename field"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            performSyncAction(
                              'updateCustomField',
                              { id: field.id, visible: !field.visible },
                              `Toggled visibility for ${field.label}`
                            )
                          }
                          className="apple-btn-icon h-8 w-8"
                          title={field.visible ? 'Hide field' : 'Show field'}
                        >
                          {field.visible ? (
                            <Eye className="w-4 h-4" />
                          ) : (
                            <EyeOff className="w-4 h-4 text-[#86868B]" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            performSyncAction(
                              'archiveCustomField',
                              { id: field.id },
                              `Archived field ${field.label}`
                            )
                          }
                          className="apple-btn-icon h-8 w-8 text-[#FF3B30] dark:text-[#FF453A] hover:bg-[#FF3B30]/10"
                          title="Archive field"
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ));
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. Manage Lists */}
      {activePanel === 'lists' && (
        <div className="apple-card p-5 space-y-4 max-w-2xl">
          <div className="flex flex-col sm:flex-row gap-3">
            <select
              value={selectedList}
              onChange={(e) => setSelectedList(e.target.value as keyof ListsConfig)}
              className={`${inputClass} sm:w-52 shrink-0`}
            >
              <option value="paymentMethods">Payment Methods</option>
              <option value="currencies">Currencies</option>
              <option value="relationshipTypes">Relationship Types</option>
              <option value="transactionTypes">Transaction Types</option>
            </select>
            <div className="flex gap-2 flex-1">
              <input
                type="text"
                value={newListItem}
                onChange={(e) => setNewListItem(e.target.value)}
                placeholder="Add new item..."
                className={inputClass}
              />
              <button
                type="button"
                onClick={handleAddListItem}
                className="apple-btn-primary shrink-0"
              >
                Add
              </button>
            </div>
          </div>

          <div className="divide-y divide-[#E5E5EA]/80 dark:divide-[#38383A]/80">
            {(dataset.lists[selectedList] as string[]).map((item, idx) => (
              <div
                key={`${item}-${idx}`}
                className="py-2.5 flex items-center justify-between text-[14px]"
              >
                <span className="text-[#1D1D1F] dark:text-[#F5F5F7]">{item}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveListItem(item)}
                  className="text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] hover:opacity-75 transition"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. Security */}
      {activePanel === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={handleChangePin} className="apple-card p-5 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />
              <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                Change PIN
              </h3>
            </div>
            <div>
              <label className="apple-label">Current PIN</label>
              <input
                type="password"
                inputMode="numeric"
                required
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="apple-label">New PIN (4–8 digits)</label>
              <input
                type="password"
                inputMode="numeric"
                required
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="apple-label">Confirm New PIN</label>
              <input
                type="password"
                inputMode="numeric"
                required
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                className={inputClass}
              />
            </div>
            <button type="submit" disabled={pinBusy} className="apple-btn-primary">
              {pinBusy ? 'Updating...' : 'Update PIN'}
            </button>
          </form>

          <div className="apple-card p-5 space-y-4 h-fit">
            <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Session &amp; Recovery
            </h3>
            <div>
              <label className="apple-label">Inactivity Timeout (minutes)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min="1"
                  max="120"
                  value={sessionTimeout}
                  onChange={(e) => setSessionTimeout(e.target.value)}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={saveGeneral}
                  className="apple-btn-secondary shrink-0"
                >
                  Save
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={lockApp}
              className="apple-btn-danger-outline w-full"
            >
              Lock &amp; Logout
            </button>
          </div>
        </div>
      )}

      {/* 6. Data & Storage */}
      {activePanel === 'sync' && (
        <div className="space-y-4">
          <div className="apple-card p-5 space-y-4">
            <div className="space-y-3.5">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-[10px] bg-[#30B0C7] flex items-center justify-center shrink-0">
                  <HardDrive className="w-5 h-5 text-white" />
                </div>
                <h3 className="text-[16px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Local Storage
                </h3>
              </div>

              {syncError && (
                <p className="text-[13px] text-[#FF3B30] dark:text-[#FF453A]">{syncError}</p>
              )}

              <button
                type="button"
                onClick={() => syncNow()}
                className="apple-btn-primary w-full"
              >
                <RefreshCw className={`w-4 h-4 ${syncState === 'syncing' ? 'animate-spin' : ''}`} />
                Refresh Local Data
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { label: 'People', value: dataset.people.length },
                { label: 'Transactions', value: dataset.transactions.length },
                { label: 'Investments', value: dataset.investments.length },
                { label: 'Debts', value: dataset.debts.length },
              ].map((stat) => (
                <div key={stat.label} className="apple-subsurface px-3.5 py-2.5">
                  <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">{stat.label}</p>
                  <p className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mt-0.5">
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-[#E5E5EA] dark:border-[#38383A]">
              <button
                type="button"
                onClick={() => exportFullWorkbookXLSX(dataset)}
                className="apple-btn-secondary w-full px-3 text-[13px]"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#34C759] dark:text-[#30D158] shrink-0" />
                <span className="truncate">Export Excel</span>
              </button>
              <button
                type="button"
                onClick={() => exportJSONBackup(dataset)}
                className="apple-btn-secondary w-full px-3 text-[13px]"
              >
                <Download className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF] shrink-0" />
                <span className="truncate">Export JSON</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportBackup}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="apple-btn-secondary w-full px-3 text-[13px]"
              >
                <Upload className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF] shrink-0" />
                <span className="truncate">Import JSON</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearOpen((prev) => !prev)}
                className="apple-btn-danger-outline w-full px-3 text-[13px]"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span className="truncate">Clear Data</span>
              </button>
            </div>

            {confirmClearOpen && (
              <div className="rounded-[16px] border border-[#FF3B30]/35 bg-[#FF3B30]/8 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-[13px]">
                  <p className="font-semibold text-[#FF3B30] dark:text-[#FF453A]">
                    Erase all financial data stored on this device?
                  </p>
                  <p className="text-[#6E6E73] dark:text-[#98989D] mt-0.5 text-[12px]">
                    This clears all people, transactions, investments, and debts from local storage. Download a JSON backup first if needed.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmClearOpen(false)}
                    className="apple-btn-secondary-sm"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await performSyncAction('clearLocalData', {}, 'Cleared local device data');
                      setConfirmClearOpen(false);
                    }}
                    className="apple-btn-danger h-9 px-4 text-[13px]"
                  >
                    Yes, Clear All Data
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
