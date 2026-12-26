import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  ChartNoAxesCombined,
  ChevronRight,
  HandCoins,
  House,
  Landmark,
  ListTodo,
  LockKeyhole,
  Menu,
  NotebookPen,
  Plus,
  Search,
  User,
  Users,
  WalletCards,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { BrandLogo, BrandName } from '../common/BrandLogo';
import { BottomSheet } from '../common/BottomSheet';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { NotificationCentre } from '../modals/NotificationCentre';

export type NavSection =
  | 'home'
  | 'people'
  | 'transactions'
  | 'expenses'
  | 'investments'
  | 'debts'
  | 'lending'
  | 'notes'
  | 'reminders'
  | 'settings';

export type QuickAddTarget = 'people' | 'expenses' | 'lending' | 'investments' | 'debts';

interface AppShellProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  onOpenSearch: () => void;
  onOpenAdd: () => void;
  onQuickAdd?: (target: QuickAddTarget) => void;
  onOpenAgreement?: (agreementId: string, occurrenceId?: string) => void;
  onOpenExpenses?: (tab?: 'all' | 'expense' | 'income' | 'recurring') => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeSection,
  onNavigate,
  onOpenSearch,
  onOpenAdd,
  onQuickAdd,
  onOpenAgreement,
  onOpenExpenses,
  children,
}) => {
  const { lockApp } = useFinance();

  const [moreOpen, setMoreOpen] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const sidebarItems: { id: NavSection; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: 'Home', icon: <House className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
    { id: 'people', label: 'People', icon: <Users className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
    { id: 'transactions', label: 'Transactions', icon: <ArrowLeftRight className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
    { id: 'expenses', label: 'Expenses', icon: <WalletCards className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
    { id: 'lending', label: 'Lending', icon: <HandCoins className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
    { id: 'investments', label: 'Investments', icon: <ChartNoAxesCombined className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
    { id: 'debts', label: 'Debt', icon: <Landmark className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
    { id: 'notes', label: 'Financial Notes', icon: <NotebookPen className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
    { id: 'reminders', label: 'Reminders', icon: <ListTodo className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
    { id: 'settings', label: 'Profile', icon: <User className="w-[18px] h-[18px]" strokeWidth={1.8} /> },
  ];

  const headerTitle =
    sidebarItems.find((item) => item.id === activeSection)?.label || 'FinLens';

  const isMoreActive = ['expenses', 'lending', 'investments', 'debts', 'notes', 'reminders'].includes(activeSection);

  return (
    <div className="min-h-screen flex bg-transparent text-[#1D1D1F] dark:text-[#F5F5F7]">
      {/* Desktop macOS-Style Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg-sidebar border-r z-30 no-print">
        <div className="px-5 h-16 flex items-center gap-3">
          <BrandLogo size={32} />
          <div className="min-w-0">
            <BrandName size="sm" />
            <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93] leading-tight">
              Finance, Clearly.
            </p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-2 space-y-0.5 overflow-y-auto">
          {sidebarItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 h-10 rounded-full text-[14px] transition ${
                  active
                    ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/18 text-[#007AFF] dark:text-[#0A84FF] font-semibold'
                    : 'text-[#6E6E73] dark:text-[#98989D] font-medium hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E5E5EA]/80 dark:border-[#38383A]/80 space-y-2">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={lockApp}
            className="w-full flex items-center justify-center gap-2 h-9 px-3.5 rounded-full text-[13px] font-medium text-[#6E6E73] dark:text-[#98989D] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] hover:text-[#FF3B30] dark:hover:text-[#FF453A] transition"
          >
            <LockKeyhole className="w-4 h-4" />
            <span>Lock Vault</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 print:pl-0 flex flex-col min-w-0">
        {/* Translucent Frosted Header */}
        <header
          data-scrolled={scrolled}
          className="sticky top-0 z-20 pt-[calc(env(safe-area-inset-top,0px)+6px)] lg:pt-0 lg-header border-b no-print"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
            <div className="min-w-0 flex items-center">
              {activeSection === 'home' ? (
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandLogo size={28} />
                  <p className="text-[20px] sm:text-[21px] font-bold tracking-tight bg-gradient-to-r from-[#007AFF] via-[#30B0C7] to-[#34C759] dark:from-[#0A84FF] dark:via-[#64D2FF] dark:to-[#30D158] bg-clip-text text-transparent select-none">
                    FinLens
                  </p>
                </div>
              ) : (
                <p className="text-[24px] sm:text-[26px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                  {headerTitle}
                </p>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onOpenSearch}
                className="apple-btn-icon"
                aria-label="Global search"
                title="Search"
              >
                <Search className="w-[18px] h-[18px]" strokeWidth={1.9} />
              </button>

              {onOpenAgreement && (
                <NotificationCentre
                  onOpenAgreement={onOpenAgreement}
                  onOpenExpenses={onOpenExpenses}
                />
              )}

              <button
                type="button"
                onClick={() => (onQuickAdd ? setAddMenuOpen(true) : onOpenAdd())}
                className="apple-btn-icon text-[#007AFF] dark:text-[#0A84FF] hover:text-[#0066D6] dark:hover:text-[#409CFF]"
                aria-label="Add new entry"
                title="Add New"
              >
                <Plus className="w-5 h-5" strokeWidth={2.2} />
              </button>
            </div>
          </div>
        </header>

        {/* Main Scrollable Viewport */}
        <main
          className={
            activeSection === 'notes' || activeSection === 'reminders'
              ? 'flex-1 w-full min-w-0 flex flex-col p-0 pb-20 lg:pb-0 print:max-w-none print:p-0'
              : 'flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 pb-28 lg:pb-12 print:max-w-none print:p-0'
          }
        >
          {children}
        </main>
      </div>

      {/* Floating Frosted iOS Pill Tab Bar (5 Tabs) */}
      <nav className="lg:hidden fixed bottom-[max(10px,calc(env(safe-area-inset-bottom,0px)-10px))] inset-x-4 z-30 no-print">
        <div className="rounded-full lg-tabbar border px-1.5 py-1.5">
          <div className="grid grid-cols-5 items-center gap-0.5">
            {(
              [
                { id: 'home', label: 'Home', icon: House },
                { id: 'people', label: 'People', icon: Users },
                { id: 'transactions', label: 'Ledger', icon: ArrowLeftRight },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-full transition ${
                    active
                      ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#0A84FF]'
                      : 'text-[#6E6E73] dark:text-[#98989D]'
                  }`}
                >
                  <Icon className="w-[19px] h-[19px]" strokeWidth={active ? 2.2 : 1.75} />
                  <span className="text-[10px] font-medium leading-tight">{item.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-full transition ${
                isMoreActive
                  ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#0A84FF]'
                  : 'text-[#6E6E73] dark:text-[#98989D]'
              }`}
            >
              <Menu className="w-[19px] h-[19px]" strokeWidth={isMoreActive ? 2.2 : 1.75} />
              <span className="text-[10px] font-medium leading-tight">More</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              aria-label="Profile"
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-full transition ${
                activeSection === 'settings'
                  ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#0A84FF]'
                  : 'text-[#6E6E73] dark:text-[#98989D]'
              }`}
            >
              <User className="w-[19px] h-[19px]" strokeWidth={activeSection === 'settings' ? 2.2 : 1.75} />
              <span className="text-[10px] font-medium leading-tight">Profile</span>
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile "More" Drawer (iOS grouped list) */}
      <BottomSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="More"
        subtitle="Expenses, Lending, Investments, Debt, Notes & Reminders"
      >
        <div className="pb-2">
          <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
            {(
              [
                { id: 'expenses', label: 'Expenses', icon: WalletCards, tint: 'bg-[#FF9500] dark:bg-[#FF9F0A]' },
                { id: 'lending', label: 'Lending', icon: HandCoins, tint: 'bg-[#007AFF]' },
                { id: 'investments', label: 'Investments', icon: ChartNoAxesCombined, tint: 'bg-[#34C759]' },
                { id: 'debts', label: 'Debt', icon: Landmark, tint: 'bg-[#FF3B30]' },
                { id: 'notes', label: 'Financial Notes', icon: NotebookPen, tint: 'bg-[#D99B00] dark:bg-[#FFD60A] dark:text-[#1D1D1F]' },
                { id: 'reminders', label: 'Reminders', icon: ListTodo, tint: 'bg-[#5856D6] dark:bg-[#5E5CE6]' },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onNavigate(item.id);
                    setMoreOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left transition ${
                    active
                      ? 'bg-[#007AFF]/10 dark:bg-[#0A84FF]/15 text-[#007AFF] dark:text-[#0A84FF]'
                      : 'text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`h-8 w-8 rounded-[9px] flex items-center justify-center shrink-0 text-white ${item.tint}`}
                    >
                      <Icon className="w-[17px] h-[17px]" strokeWidth={2} />
                    </div>
                    <span className="text-[15px] font-medium truncate">{item.label}</span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#86868B] dark:text-[#8E8E93] shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      </BottomSheet>

      {/* Header "+" Quick-Add Sheet */}
      <BottomSheet
        open={addMenuOpen}
        onClose={() => setAddMenuOpen(false)}
        title="Add New"
      >
        <div className="pb-2">
          <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
            {(
              [
                {
                  id: 'expenses',
                  label: 'Expenses',
                  icon: WalletCards,
                  tint: 'bg-[#FF9500] dark:bg-[#FF9F0A]',
                },
                {
                  id: 'people',
                  label: 'People',
                  icon: Users,
                  tint: 'bg-[#007AFF]',
                },
                {
                  id: 'lending',
                  label: 'Lending',
                  icon: HandCoins,
                  tint: 'bg-[#30B0C7]',
                },
                {
                  id: 'investments',
                  label: 'Investments',
                  icon: ChartNoAxesCombined,
                  tint: 'bg-[#34C759]',
                },
                {
                  id: 'debts',
                  label: 'Debt',
                  icon: Landmark,
                  tint: 'bg-[#FF3B30]',
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setAddMenuOpen(false);
                    onQuickAdd?.(item.id);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`h-8 w-8 rounded-[9px] flex items-center justify-center shrink-0 text-white ${item.tint}`}
                    >
                      <Icon className="w-[17px] h-[17px]" strokeWidth={2} />
                    </div>
                    <span className="text-[15px] font-medium truncate">{item.label}</span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#86868B] dark:text-[#8E8E93] shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
