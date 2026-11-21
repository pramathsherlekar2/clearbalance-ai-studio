/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AuthScreen, LoadingScreen } from './components/auth/AuthScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppShell } from './components/layout/AppShell';
import { AnomaliesPage } from './components/pages/AnomaliesPage';
import { CalendarPage } from './components/pages/CalendarPage';
import { CategoryLearningPage } from './components/pages/CategoryLearningPage';
import { DashboardPage } from './components/pages/DashboardPage';
import { DataConfidencePage } from './components/pages/DataConfidencePage';
import { DebtPlannerPage } from './components/pages/DebtPlannerPage';
import { FinancialTwinPage } from './components/pages/FinancialTwinPage';
import { GoalsPage } from './components/pages/GoalsPage';
import { HouseholdPage } from './components/pages/HouseholdPage';
import { LearnPage } from './components/pages/LearnPage';
import { LifeEventPage } from './components/pages/LifeEventPage';
import { NudgesPage } from './components/pages/NudgesPage';
import { ProfilePage } from './components/pages/ProfilePage';
import { RecurringPage } from './components/pages/RecurringPage';
import { ReportsPage } from './components/pages/ReportsPage';
import { SettingsPage } from './components/pages/SettingsPage';
import { StatementsPage } from './components/pages/StatementsPage';
import { SubscriptionsPage } from './components/pages/SubscriptionsPage';
import { TransactionsPage } from './components/pages/TransactionsPage';
import { WhatIfPage } from './components/pages/WhatIfPage';
import { FinanceProvider, useFinance } from './context/FinanceContext';
import { AppRoute, Transaction, TransactionCategory } from './types/finance';

const VALID_ROUTES: AppRoute[] = [
  'dashboard',
  'transactions',
  'category-learning',
  'statements',
  'recurring',
  'subscriptions',
  'calendar',
  'profile',
  'goals',
  'debt-planner',
  'what-if',
  'life-event',
  'anomalies',
  'data-confidence',
  'household',
  'reports',
  'learn',
  'financial-twin',
  'nudges',
  'settings',
];

function getInitialRoute(): AppRoute {
  const hash = window.location.hash.replace(/^#\/?/, '') as AppRoute;
  return VALID_ROUTES.includes(hash) ? hash : 'dashboard';
}

function ClearBalanceApp() {
  const { user, authReady } = useFinance();
  const [route, setRoute] = useState<AppRoute>(getInitialRoute);
  const [txCategoryFilter, setTxCategoryFilter] = useState<TransactionCategory | 'All'>('All');
  const [correctionTx, setCorrectionTx] = useState<Transaction | null>(null);

  useEffect(() => {
    const onHashChange = () => setRoute(getInitialRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleNavigate = (nextRoute: AppRoute, filterCategory?: TransactionCategory) => {
    if (filterCategory) {
      setTxCategoryFilter(filterCategory);
    } else if (nextRoute === 'transactions' && route !== 'transactions') {
      setTxCategoryFilter('All');
    }
    setRoute(nextRoute);
    window.location.hash = nextRoute === 'dashboard' ? '' : `#/${nextRoute}`;
  };

  if (!authReady) {
    return <LoadingScreen />;
  }

  if (!user) {
    return <AuthScreen />;
  }

  return (
    <AppShell activeRoute={route} onNavigate={(r) => handleNavigate(r)}>
      {route === 'dashboard' && <DashboardPage onNavigate={handleNavigate} />}
      {route === 'transactions' && (
        <TransactionsPage
          initialCategoryFilter={txCategoryFilter}
          onNavigate={(r) => handleNavigate(r)}
          onSelectForCorrection={(tx) => {
            setCorrectionTx(tx);
            handleNavigate('category-learning');
          }}
        />
      )}
      {route === 'category-learning' && (
        <CategoryLearningPage preselectedTransaction={correctionTx} />
      )}
      {route === 'statements' && <StatementsPage />}
      {route === 'recurring' && <RecurringPage onNavigate={(r) => handleNavigate(r)} />}
      {route === 'subscriptions' && <SubscriptionsPage />}
      {route === 'calendar' && <CalendarPage />}
      {route === 'profile' && <ProfilePage onNavigate={(r) => handleNavigate(r)} />}
      {route === 'goals' && <GoalsPage />}
      {route === 'debt-planner' && <DebtPlannerPage onNavigate={(r) => handleNavigate(r)} />}
      {route === 'what-if' && <WhatIfPage />}
      {route === 'life-event' && <LifeEventPage />}
      {route === 'anomalies' && <AnomaliesPage onNavigate={(r) => handleNavigate(r)} />}
      {route === 'data-confidence' && <DataConfidencePage onNavigate={(r) => handleNavigate(r)} />}
      {route === 'household' && <HouseholdPage />}
      {route === 'reports' && <ReportsPage />}
      {route === 'learn' && <LearnPage />}
      {route === 'financial-twin' && <FinancialTwinPage onNavigate={(r) => handleNavigate(r)} />}
      {route === 'nudges' && <NudgesPage onNavigate={(r) => handleNavigate(r)} />}
      {route === 'settings' && <SettingsPage />}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FinanceProvider>
        <ClearBalanceApp />
      </FinanceProvider>
    </ErrorBoundary>
  );
}
