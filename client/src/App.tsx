import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageLoader } from '@/components/ui';
import { GuestOnly, RequireAuth } from '@/features/auth/RequireAuth';
import { LoginPage, RegisterPage } from '@/features/auth/AuthPages';

const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage'));
const ContactsPage = lazy(() => import('@/features/contacts/ContactsPage'));
const ListsPage = lazy(() => import('@/features/lists/ListsPage'));
const ListDetailPage = lazy(() => import('@/features/lists/ListDetailPage'));
const TemplatesPage = lazy(() => import('@/features/templates/TemplatesPage'));
const TemplateEditorPage = lazy(() => import('@/features/templates/TemplateEditorPage'));
const CampaignsPage = lazy(() => import('@/features/campaigns/CampaignsPage'));
const CampaignEditorPage = lazy(() => import('@/features/campaigns/CampaignEditorPage'));
const CampaignDetailPage = lazy(() => import('@/features/campaigns/CampaignDetailPage'));
const ActivityPage = lazy(() => import('@/features/messages/ActivityPage'));
const SendersPage = lazy(() => import('@/features/senders/SendersPage'));

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route element={<GuestOnly />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="contacts" element={<ContactsPage />} />
            <Route path="lists" element={<ListsPage />} />
            <Route path="lists/:id" element={<ListDetailPage />} />
            <Route path="templates" element={<TemplatesPage />} />
            <Route path="templates/new" element={<TemplateEditorPage />} />
            <Route path="templates/:id" element={<TemplateEditorPage />} />
            <Route path="campaigns" element={<CampaignsPage />} />
            <Route path="campaigns/new" element={<CampaignEditorPage />} />
            <Route path="campaigns/:id/edit" element={<CampaignEditorPage />} />
            <Route path="campaigns/:id" element={<CampaignDetailPage />} />
            {/* Automations are now automatic campaigns. */}
            <Route path="automations/*" element={<Navigate to="/campaigns?kind=automatic" replace />} />
            <Route path="activity" element={<ActivityPage />} />
            <Route path="senders" element={<SendersPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
