import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAppSelector } from '@/app/hooks';
import { selectIsAuthenticated } from './authSlice';

export function RequireAuth() {
  const authed = useAppSelector(selectIsAuthenticated);
  const location = useLocation();
  if (!authed) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

export function GuestOnly() {
  const authed = useAppSelector(selectIsAuthenticated);
  if (authed) return <Navigate to="/" replace />;
  return <Outlet />;
}
