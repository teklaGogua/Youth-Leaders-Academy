import '../styles/global.scss';
import { Navigate, Route, Routes } from 'react-router-dom';
import PublicLayout from '../components/layout/PublicLayout';
import { AboutPage, CompetitionDetailsPage, CompetitionPage, FAQPage } from '../pages/PublicPages';
import StudentCabinetPage from '../features/registration/StudentCabinetPage';
import AuthLayout from '../features/auth/AuthLayout';
import {
  AuthCallbackPage,
  ForgotPasswordPage,
  LoginPage,
  ResetPasswordPage,
} from '../features/auth/AuthPages';
import AdminPage from '../features/admin/AdminPage';
import ProtectedRoute from '../features/auth/ProtectedRoute';
import { CompetitionRegistrationProvider } from '../features/competition/CompetitionRegistrationProvider';
import DashboardPage from '../features/registration/DashboardPage';
import ProfilePage from '../features/registration/ProfilePage';
import {
  GuardianVerificationPage,
  RegistrationPage,
} from '../features/registration/RegistrationPage';
import HomePage from './HomePage';
import NotFoundPage from './NotFoundPage';

export default function App() {
  return (
    <CompetitionRegistrationProvider>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/competition" element={<CompetitionPage />} />
          <Route path="/competition/:competitionId" element={<CompetitionDetailsPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/faq" element={<FAQPage />} />
          <Route path="/apply" element={<Navigate to="/competition#registration" replace />} />
        </Route>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<Navigate to="/registration" replace />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
        </Route>
        <Route path="/guardian-verification" element={<GuardianVerificationPage />} />
        <Route path="/registration" element={<RegistrationPage />} />
        <Route
          path="/profile"
          element={
            <ProtectedRoute allowIncompleteRegistration>
              <ProfilePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/*"
          element={
            <ProtectedRoute requiredRole="administrator">
              <AdminPage />
            </ProtectedRoute>
          }
        />
        <Route path="/cabinet" element={<StudentCabinetPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </CompetitionRegistrationProvider>
  );
}
