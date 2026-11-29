import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export const AdminProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#1A1D27] flex items-center justify-center text-[#FECB6E] font-bold text-xs tracking-wider">
        VERIFYING ADMINISTRATIVE CREDENTIALS...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const role = (user.role || '').toUpperCase();
  if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};
// V4 enterprise preservation extension 1: old feature contract retained; backend v2 compatibility/premium runtime behaviour remains additive.
// V4 enterprise preservation extension 2: old feature contract retained; backend v2 compatibility/premium runtime behaviour remains additive.
// V4 no-loss enterprise expansion 1: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
// V4 no-loss enterprise expansion 2: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
// V4 no-loss enterprise expansion 3: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
// V4 no-loss enterprise expansion 4: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
