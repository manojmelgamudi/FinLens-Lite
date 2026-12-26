import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import { FinanceProvider, useFinance } from './context/FinanceContext';
import { useTheme } from './hooks/useTheme';
import { usePWANotifications } from './hooks/usePWANotifications';
import { Person, Transaction } from './types/finance';
import { PinScreen } from './components/auth/PinScreen';
import { BrandLogo, BrandName } from './components/common/BrandLogo';
import { AppShell, NavSection, QuickAddTarget } from './components/layout/AppShell';
import { GlobalSearchModal, SearchNavTarget } from './components/common/GlobalSearchModal';
import { PersonFormModal } from './components/modals/PersonFormModal';
import { TransactionModal } from './components/modals/TransactionModal';
import { PeopleAgreementModal } from './components/modals/PeopleAgreementModal';
import { AgreementDetailModal } from './components/modals/AgreementDetailModal';
import { TransactionDetailsModal } from './components/modals/TransactionDetailsModal';
import { TransactionOverviewModal } from './components/modals/TransactionOverviewModal';
import { UnifiedTransactionRow } from './utils/unifiedTransactions';
import { DashboardPage } from './pages/DashboardPage';
import { PeoplePage } from './pages/PeoplePage';
import { PersonProfilePage } from './pages/PersonProfilePage';
import { TransactionsPage } from './pages/TransactionsPage';
import { ExpenseTrackerPage } from './pages/ExpenseTrackerPage';
import { InvestmentsPage } from './pages/InvestmentsPage';
import { DebtsPage } from './pages/DebtsPage';
import { LendingPage } from './pages/LendingPage';
import { FinancialNotesPage } from './pages/FinancialNotesPage';
import { RemindersPage } from './pages/RemindersPage';
import { SettingsPage } from './pages/SettingsPage';

const MainAppContent: React.FC = () => {
  useTheme();
  const {
    authLoading,
    isAuthenticated,
    hasDataLoaded,
    dataset,
    backendError,
    syncNow,
    toasts,
    dismissToast,
    pushToast,
  } = useFinance();

  const [section, setSection] = useState<NavSection>('home');
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  // Modals state
  const [personModalOpen, setPersonModalOpen] = useState(false);
  const [editingPerson, setEditingPerson] = useState<Person | null>(null);

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txDefaultPersonId, setTxDefaultPersonId] = useState<string | undefined>(undefined);

  const [agreementModalOpen, setAgreementModalOpen] = useState(false);
  const [agreementDefaultPersonId, setAgreementDefaultPersonId] = useState<string | undefined>(undefined);

  const [selectedAgreementId, setSelectedAgreementId] = useState<string | null>(null);
  const [focusOccurrenceId, setFocusOccurrenceId] = useState<string | null>(null);
  const [overviewRow, setOverviewRow] = useState<UnifiedTransactionRow | null>(null);
  const [viewingTx, setViewingTx] = useState<Transaction | null>(null);

  const [lendingAddKey, setLendingAddKey] = useState(0);
  const [investmentAddKey, setInvestmentAddKey] = useState(0);
  const [debtAddKey, setDebtAddKey] = useState(0);
  const [expenseAddKey, setExpenseAddKey] = useState(0);
  const [expenseInitialTab, setExpenseInitialTab] = useState<'all' | 'expense' | 'income' | 'recurring' | undefined>(undefined);
  const [focusExpenseId, setFocusExpenseId] = useState<string | null>(null);

  usePWANotifications({
    active: isAuthenticated && hasDataLoaded,
    dataset,
    pushToast,
    onOpenAgreement: (agreementId, occurrenceId) => {
      setFocusOccurrenceId(occurrenceId || null);
      setSelectedAgreementId(agreementId);
    },
    onOpenReminders: () => {
      setSection('reminders');
      setSelectedPersonId(null);
    },
    onOpenExpenses: () => {
      setExpenseInitialTab('recurring');
      setSection('expenses');
      setSelectedPersonId(null);
    },
  });

  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-transparent text-[13px] text-[#86868B] dark:text-[#8E8E93]">
        <BrandLogo size={52} />
        <BrandName size="lg" />
        <span>Initializing...</span>
      </div>
    );
  }

  // Strictly block access to financial dashboard until PIN authentication succeeds
  if (!isAuthenticated) {
    return <PinScreen />;
  }

  const handleNavigate = (next: NavSection) => {
    setSection(next);
    if (next !== 'people') {
      setSelectedPersonId(null);
    }
  };

  const handleSearchNavigate = (target: SearchNavTarget) => {
    if (target.page === 'person') {
      setSection('people');
      setSelectedPersonId(target.personId);
    } else if (target.page === 'agreement') {
      setSection('people');
      setSelectedPersonId(target.personId);
      setFocusOccurrenceId(null);
      setSelectedAgreementId(target.agreementId);
    } else if (target.page === 'transactions') {
      setSection('transactions');
      setSelectedPersonId(null);
    } else if (target.page === 'investments') {
      setSection('investments');
    } else if (target.page === 'debts') {
      setSection('debts');
    } else if (target.page === 'lending') {
      setSection('lending');
      setSelectedPersonId(null);
    }
  };

  const openAddTransaction = (personId?: string) => {
    setEditingTx(null);
    setTxDefaultPersonId(personId);
    setTxModalOpen(true);
  };

  const openEditTransaction = (tx: Transaction) => {
    setEditingTx(tx);
    setTxDefaultPersonId(tx.personId);
    setTxModalOpen(true);
  };

  const openAddAgreement = (personId?: string) => {
    setAgreementDefaultPersonId(personId);
    setAgreementModalOpen(true);
  };

  const openAgreementDetail = (agreementId: string, occurrenceId?: string) => {
    setFocusOccurrenceId(occurrenceId || null);
    setSelectedAgreementId(agreementId);
  };

  const handleViewFromOverview = (row: UnifiedTransactionRow) => {
    setOverviewRow(null);
    if (row.agreementId) {
      openAgreementDetail(row.agreementId, row.occurrenceId);
    } else if (row.source === 'expense' && row.expenseEntryId) {
      setExpenseInitialTab(
        row.visualKind === 'Income'
          ? 'income'
          : row.visualKind === 'Recurring'
          ? 'recurring'
          : 'expense'
      );
      setFocusExpenseId(row.expenseEntryId);
      handleNavigate('expenses');
    } else if (row.rawTx) {
      setViewingTx(row.rawTx);
    } else if (row.source === 'investment') {
      handleNavigate('investments');
    } else if (row.source === 'debt') {
      handleNavigate('debts');
    } else {
      handleNavigate('transactions');
    }
  };

  const openAddPerson = () => {
    setEditingPerson(null);
    setPersonModalOpen(true);
  };

  const openEditPerson = (person: Person) => {
    setEditingPerson(person);
    setPersonModalOpen(true);
  };

  const hasFatalBackendError = Boolean(backendError && !hasDataLoaded && section !== 'settings');

  const handleQuickAdd = (target: QuickAddTarget) => {
    if (target === 'expenses') {
      setExpenseInitialTab('all');
      handleNavigate('expenses');
      setExpenseAddKey((k) => k + 1);
    } else if (target === 'people') {
      openAddAgreement(selectedPersonId || undefined);
    } else if (target === 'lending') {
      handleNavigate('lending');
      setLendingAddKey((k) => k + 1);
    } else if (target === 'investments') {
      handleNavigate('investments');
      setInvestmentAddKey((k) => k + 1);
    } else if (target === 'debts') {
      handleNavigate('debts');
      setDebtAddKey((k) => k + 1);
    }
  };

  return (
    <>
      <AppShell
        activeSection={section}
        onNavigate={handleNavigate}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenAdd={() =>
          section === 'expenses'
            ? setExpenseAddKey((k) => k + 1)
            : section === 'transactions'
            ? openAddTransaction()
            : openAddAgreement(selectedPersonId || undefined)
        }
        onQuickAdd={handleQuickAdd}
        onOpenAgreement={openAgreementDetail}
        onOpenExpenses={(expTab) => {
          setExpenseInitialTab(expTab || 'recurring');
          handleNavigate('expenses');
        }}
      >
        {hasFatalBackendError ? (
          <div className="py-8 max-w-xl mx-auto">
            <div className="apple-card border-[#FF9F0A]/40 p-6 space-y-3">
              <div className="flex items-center gap-2.5 text-[15px] font-semibold text-[#FF9F0A]">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>Local Storage Error</span>
              </div>
              <p className="text-[14px] text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
                {backendError}
              </p>
              <button
                type="button"
                onClick={() => syncNow()}
                className="apple-btn-primary-sm"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reload Local Data</span>
              </button>
            </div>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={selectedPersonId ? `person-${selectedPersonId}` : section}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              {section === 'home' && (
                <DashboardPage
                  onOpenAddTransaction={() => openAddAgreement()}
                  onOpenPerson={(pid) => {
                    setSection('people');
                    setSelectedPersonId(pid);
                  }}
                  onOpenAgreement={openAgreementDetail}
                  onPreviewTransaction={(row) => setOverviewRow(row)}
                  onNavigateTab={(tab) => handleNavigate(tab)}
                />
              )}

              {section === 'people' && !selectedPersonId && (
                <PeoplePage
                  onSelectPerson={(pid) => setSelectedPersonId(pid)}
                  onAddPerson={openAddPerson}
                  onAddAgreement={openAddAgreement}
                  onEditPerson={openEditPerson}
                />
              )}

              {section === 'people' && selectedPersonId && (
                <PersonProfilePage
                  personId={selectedPersonId}
                  onBack={() => setSelectedPersonId(null)}
                  onEditPerson={openEditPerson}
                  onAddAgreement={openAddAgreement}
                  onOpenAgreement={openAgreementDetail}
                />
              )}

              {section === 'transactions' && (
                <TransactionsPage
                  onAddTransaction={() => openAddTransaction()}
                  onEditTransaction={openEditTransaction}
                  onSelectPerson={(pid) => {
                    setSection('people');
                    setSelectedPersonId(pid);
                  }}
                  onPreviewTransaction={(row) => setOverviewRow(row)}
                />
              )}

              {section === 'expenses' && (
                <ExpenseTrackerPage
                  initialTab={expenseInitialTab}
                  autoOpenAddKey={expenseAddKey}
                  onAutoOpenHandled={() => setExpenseAddKey(0)}
                  focusEntryId={focusExpenseId}
                  onFocusHandled={() => setFocusExpenseId(null)}
                />
              )}

              {section === 'investments' && (
                <InvestmentsPage
                  autoOpenAddKey={investmentAddKey}
                  onAutoOpenHandled={() => setInvestmentAddKey(0)}
                />
              )}
              {section === 'debts' && (
                <DebtsPage
                  autoOpenAddKey={debtAddKey}
                  onAutoOpenHandled={() => setDebtAddKey(0)}
                />
              )}
              {section === 'lending' && (
                <LendingPage
                  autoOpenAddKey={lendingAddKey}
                  onAutoOpenHandled={() => setLendingAddKey(0)}
                />
              )}
              {section === 'notes' && <FinancialNotesPage />}
              {section === 'reminders' && <RemindersPage />}
              {section === 'settings' && <SettingsPage onAddPerson={openAddPerson} />}
            </motion.div>
          </AnimatePresence>
        )}
      </AppShell>

      {/* Modals & Drawers */}
      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={handleSearchNavigate}
      />

      <PersonFormModal
        open={personModalOpen}
        onClose={() => setPersonModalOpen(false)}
        editingPerson={editingPerson}
      />

      <TransactionModal
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        editingTransaction={editingTx}
        defaultPersonId={txDefaultPersonId}
      />

      <PeopleAgreementModal
        open={agreementModalOpen}
        onClose={() => setAgreementModalOpen(false)}
        defaultPersonId={agreementDefaultPersonId}
      />

      <AgreementDetailModal
        open={Boolean(selectedAgreementId)}
        onClose={() => {
          setSelectedAgreementId(null);
          setFocusOccurrenceId(null);
        }}
        agreementId={selectedAgreementId}
        focusOccurrenceId={focusOccurrenceId}
      />

      <TransactionOverviewModal
        row={overviewRow}
        onClose={() => setOverviewRow(null)}
        onViewTransaction={handleViewFromOverview}
      />

      <TransactionDetailsModal
        open={Boolean(viewingTx)}
        onClose={() => setViewingTx(null)}
        transaction={viewingTx}
        onEditTransaction={(tx) => {
          setViewingTx(null);
          openEditTransaction(tx);
        }}
      />

      {/* Toast Notifications */}
      <div className="fixed bottom-24 lg:bottom-6 left-4 right-4 sm:left-auto sm:right-6 sm:w-full sm:max-w-sm z-[60] flex flex-col items-stretch sm:items-end gap-2 pointer-events-none no-print">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            aria-live="polite"
            className={`pointer-events-auto w-full sm:w-auto max-w-full flex items-center justify-between gap-3 rounded-[18px] px-4 py-2.5 text-[13px] font-medium border lg-toast ${
              t.type === 'error'
                ? 'bg-[#FF3B30]/92 dark:bg-[#FF453A]/92 text-white border-white/15'
                : t.type === 'success'
                ? 'bg-[#1D1D1F]/88 dark:bg-[#F5F5F7]/90 text-white dark:text-[#1D1D1F] border-white/10 dark:border-black/10'
                : 'bg-white/85 dark:bg-[#2C2C2E]/82 text-[#1D1D1F] dark:text-[#F5F5F7] border-black/[0.08] dark:border-white/[0.12]'
            }`}
          >
            <span className="min-w-0 break-words leading-snug">{t.text}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss"
              className="shrink-0 p-0.5 rounded-full hover:opacity-100 opacity-75 transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </>
  );
};

export default function App() {
  return (
    <FinanceProvider>
      <MainAppContent />
    </FinanceProvider>
  );
}
