import React from "react";
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "./hooks/useAuth";
import { useAuth } from "./hooks/authContext";
import Layout from "./components/Layout";
import PlantTree from "./pages/PlantTree";
import Environment from './pages/Environment';
import Certificate from './pages/Certificate';
import MyTree from "./pages/MyTree";
import Dashboard from "./pages/Dashboard";
import Map from "./pages/Map";
import Profile from "./pages/Profile";
import VerificationQueue from "./pages/VerificationQueue";
import Login from "./pages/Login";
import TreeDetails from "./pages/TreeDetails";
import ReportCut from "./pages/ReportCut";
import Debt from "./pages/Debt";
import Marketplace from "./pages/Marketplace";
import CarbonCredits from "./pages/CarbonCredits";
import AdminDashboard from "./pages/AdminDashboard";
import { Suspense, lazy } from 'react';

const LandingPage = lazy(() => import('./pages/Landing'));
const ExplorePage = lazy(() => import('./pages/Explore'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
    },
  },
});

const ProtectedRoute = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return <div className="h-screen flex items-center justify-center bg-eco-deep text-white text-sm font-black tracking-widest uppercase animate-pulse">Checking session...</div>;
  if (!user) return <Navigate to="/" replace />;
  return children ? children : <Outlet />;
};

// Enforces role-based access — redirects non-authorized users to dashboard
const RoleRoute = ({ children, allowedRoles }) => {
  const { user, loading } = useAuth();
  if (loading) return <div className="h-screen flex items-center justify-center bg-eco-bg text-sm text-eco-muted animate-pulse">Authenticating...</div>;
  if (!user) return <Navigate to="/" replace />;
  if (!allowedRoles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  return children;
};

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Router>
          <Routes>
            {/* Entry: show login immediately for unauthenticated visitors. */}
            <Route path="/" element={<Login />} />
            <Route path="/login" element={<Navigate to="/" replace />} />
            <Route path="/about" element={
              <Suspense fallback={
                <div className="min-h-screen bg-eco-bg flex items-center justify-center">
                  <div className="text-eco-deep font-semibold tracking-widest uppercase text-sm">Loading...</div>
                </div>
              }>
                <LandingPage />
              </Suspense>
            } />
            <Route path="/explore" element={
              <Suspense fallback={
                <div className="min-h-screen bg-eco-bg flex items-center justify-center">
                  <div className="text-eco-deep font-semibold tracking-widest uppercase text-sm">Loading...</div>
                </div>
              }>
                <ExplorePage />
              </Suspense>
            } />

            {/* Protected routes — require an authenticated session. Layout
              (with the sidebar) wraps all of them. */}
            <Route element={<ProtectedRoute />}>
              <Route element={<Layout />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/planttree" element={<PlantTree />} />
                <Route path="/mytrees" element={<MyTree />} />
                <Route path="/tree/:id" element={<TreeDetails />} />
                <Route path="/tree/:id/report-cut" element={<ReportCut />} />
                <Route path="/debt" element={<Debt />} />
                <Route path="/certificate/:id" element={<Certificate />} />
                <Route path="/environment" element={<Environment />} />
                <Route path="/marketplace" element={<Marketplace />} />
                <Route path="/carboncredits" element={<CarbonCredits />} />
                <Route path="/map" element={<Map />} />
                <Route path="/profile" element={<Profile />} />

                {/* Verifier / Admin - role enforced */}
                <Route path="/verification" element={
                  <RoleRoute allowedRoles={['verifier', 'admin']}>
                    <VerificationQueue />
                  </RoleRoute>
                } />

                {/* Admin only */}
                <Route path="/admin" element={
                  <RoleRoute allowedRoles={['admin']}>
                    <AdminDashboard />
                  </RoleRoute>
                } />
              </Route>
            </Route>
          </Routes>
        </Router>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
