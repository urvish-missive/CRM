import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageLoader } from '@/components/ui';
import { GuestOnly, RequireAuth } from '@/features/auth/RequireAuth';
import { AcceptInvitePage, LoginPage, RegisterPage } from '@/features/auth/AuthPages';

const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage'));
const ContactsPage = lazy(() => import('@/features/contacts/ContactsPage'));
const ContactDetailPage = lazy(() => import('@/features/contacts/ContactDetailPage'));
const CompaniesPage = lazy(() => import('@/features/companies/CompaniesPage'));
const CompanyDetailPage = lazy(() => import('@/features/companies/CompanyDetailPage'));
const EmailCampaignsPage = lazy(() => import('@/features/email/EmailCampaignsPage'));
const EmailSetupPage = lazy(() => import('@/features/email/EmailSetupPage'));
const LinkedInPage = lazy(() => import('@/features/linkedin/LinkedInPage'));
const LeadBoardPage = lazy(() => import('@/features/leads/LeadBoardPage'));
const AutomationsPage = lazy(() => import('@/features/automations/AutomationsPage'));
const TeamPage = lazy(() => import('@/features/team/TeamPage'));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'));

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route element={<GuestOnly />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
        </Route>
        <Route path="/invite/:token" element={<AcceptInvitePage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="contacts" element={<ContactsPage />} />
            <Route path="contacts/:id" element={<ContactDetailPage />} />
            <Route path="companies" element={<CompaniesPage />} />
            <Route path="companies/:id" element={<CompanyDetailPage />} />
            <Route path="email" element={<EmailCampaignsPage />} />
            <Route path="email/setup" element={<EmailSetupPage />} />
            <Route path="linkedin" element={<LinkedInPage />} />
            <Route path="board" element={<LeadBoardPage />} />
            <Route path="automations" element={<AutomationsPage />} />
            <Route path="team" element={<TeamPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
