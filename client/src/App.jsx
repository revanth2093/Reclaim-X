import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { AppLayout } from './layouts/AppLayout.jsx';
import { AdminGuard } from './layouts/AdminLayout.jsx';

import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import ReportItem from './pages/ReportItem.jsx';
import Investigation from './pages/Investigation.jsx';
import VerifyOwnership from './pages/VerifyOwnership.jsx';
import Notifications from './pages/Notifications.jsx';
import DisputeCenter from './pages/DisputeCenter.jsx';
import Recovery from './pages/Recovery.jsx';

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-walnut">
        Restoring investigation session...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />

            <Route
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/report" element={<ReportItem />} />
              <Route path="/investigations/:id" element={<Investigation />} />
              <Route path="/verify" element={<VerifyOwnership />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/recovery" element={<Recovery />} />

              <Route element={<AdminGuard />}>
                <Route path="/admin/disputes" element={<DisputeCenter />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </MotionConfig>
  );
}
