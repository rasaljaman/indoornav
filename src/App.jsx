import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth';
import Navbar from './components/ui/Navbar';
import ProtectedRoute from './components/ui/ProtectedRoute';

// Eager public entry pages
import LandingPage from './pages/public/LandingPage';
import OrgVisitorPage from './pages/public/OrgVisitorPage';

// Lazy-loaded admin, auth, and QR print routes
const LoginPage = lazy(() => import('./pages/public/LoginPage'));
const PasswordResetPage = lazy(() => import('./pages/public/PasswordResetPage'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const MapEditor = lazy(() => import('./pages/admin/MapEditor'));
const QRPrintLayout = lazy(() => import('./pages/admin/QRPrintLayout'));
const SuperAdminDashboard = lazy(() => import('./pages/super-admin/SuperAdminDashboard'));

function RouteFallback() {
  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface-variant flex items-center justify-center text-sm font-body">
      Loading…
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Navbar />
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            {/* Public routes (no login required) */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/super-admin/login" element={<LoginPage />} />
            <Route path="/:orgSlug/admin/login" element={<LoginPage />} />
            <Route path="/auth/reset" element={<PasswordResetPage />} />

            {/* Super Admin routes (protected, super_admin only) */}
            <Route
              path="/super-admin"
              element={
                <ProtectedRoute requiredRole="super_admin">
                  <SuperAdminDashboard />
                </ProtectedRoute>
              }
            />

            {/* Org Admin routes (protected, org_admin only) */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute requiredRole="org_admin">
                  <AdminDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/buildings/:buildingId/floors/:floorId/editor"
              element={
                <ProtectedRoute requiredRole="org_admin">
                  <MapEditor />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/buildings/:buildingId/floors/:floorId/print-qrs"
              element={
                <ProtectedRoute requiredRole="org_admin">
                  <QRPrintLayout />
                </ProtectedRoute>
              }
            />

            {/* Public visitor app (no login, loaded by org slug) */}
            <Route path="/:orgSlug" element={<OrgVisitorPage />} />
            <Route path="/v/:orgSlug" element={<OrgVisitorPage />} />
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}
