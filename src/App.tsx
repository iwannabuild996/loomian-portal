import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './features/auth/AuthProvider';
import { LoginPage } from './features/auth/LoginPage';
import { RequireAuth } from './features/auth/RequireAuth';
import { AppLayout } from './components/AppLayout';
import { RequireRole } from './features/auth/RequireRole';
import { Acres99Page } from './features/acres99/Acres99Page';
import { AuditPage } from './features/admin/AuditPage';
import { LeadImportPage } from './features/leads/import/LeadImportPage';
import { LeadsPage } from './features/leads/LeadsPage';
import { LeadDetailPage } from './features/leads/LeadDetailPage';
import { TasksPage } from './features/tasks/TasksPage';
import { MeetingsPage } from './features/meetings/MeetingsPage';
import { BuildersPage, ConfigurationsPage, LeadSourcesPage, LeadStatusesPage, LocationsPage, TaskTypesPage, ProjectsPage, TypesPage } from './features/admin/pages';
import { UsersPage } from './features/admin/UsersPage';
import { InventorySheetPage } from './features/admin/InventorySheetPage';
import { ImportPage } from './features/admin/importer/ImportPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { ProjectDetailPage } from './features/projects/ProjectDetailPage';
import { CallsPage } from './features/calls/CallsPage';
import { InventoryPage } from './features/inventory/InventoryPage';


const queryClient = new QueryClient();

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {/* No transitions: the leads search box is bound to the URL, and a deferred update moves the cursor to the end. */}
        <BrowserRouter useTransitions={false}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<RequireAuth />}>
              <Route element={<AppLayout />}>
                <Route path="/" element={<Navigate to="/leads" replace />} />
                <Route path="/leads" element={<LeadsPage />} />
                <Route path="/leads/:id" element={<LeadDetailPage />} />
                <Route path="/tasks" element={<TasksPage />} />
                <Route path="/meetings" element={<MeetingsPage />} />
                <Route element={<RequireRole roles={['admin', 'editor', 'viewer']} redirectTo="/leads" />}>
                  <Route path="/inventory" element={<InventoryPage />} />
                  <Route path="/projects/:id" element={<ProjectDetailPage />} />
                </Route>
                <Route path="/settings" element={<SettingsPage />} />
                <Route element={<RequireRole roles={['admin', 'editor']} />}>
                  <Route path="/admin/inventory-sheet" element={<InventorySheetPage />} />
                  <Route path="/admin/import" element={<ImportPage />} />
                  <Route path="/leads/import" element={<LeadImportPage />} />
                  <Route path="/admin/projects" element={<ProjectsPage />} />
                  <Route path="/admin/types" element={<TypesPage />} />
                  <Route path="/admin/builders" element={<BuildersPage />} />
                  <Route path="/admin/locations" element={<LocationsPage />} />
                  <Route path="/admin/lead-sources" element={<LeadSourcesPage />} />
                  <Route path="/admin/lead-statuses" element={<LeadStatusesPage />} />
                  <Route path="/admin/task-types" element={<TaskTypesPage />} />
                  <Route path="/admin/configurations" element={<ConfigurationsPage />} />
                  <Route path="/calls" element={<CallsPage />} />
                  <Route path="/admin/99acres" element={<Acres99Page />} />
                  <Route path="/admin/audit" element={<AuditPage />} />
                </Route>
                <Route element={<RequireRole roles={['admin']} />}>
                  <Route path="/admin/users" element={<UsersPage />} />
                </Route>
              </Route>
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
