import { lazy, Suspense } from 'react';
import { useFeatures } from './context/features';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';

// Import our Layouts
import PublicLayout from './layouts/PublicLayout';
import ResidentLayout from './layouts/ResidentLayout';
import AdminLayout from './layouts/AdminLayout';
const Login = lazy(() => import('./pages/public/Login'));
const Register = lazy(() => import('./pages/public/Register'));
const Home = lazy(() => import('./pages/public/Home'));
const ForgotPassword = lazy(() => import('./pages/public/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/public/ResetPassword'));
const VerifyEmail = lazy(() => import('./pages/public/VerifyEmail'));
const ResidentDashboard = lazy(() => import('./pages/resident/Dashboard'));
const Notifications = lazy(() => import('./pages/resident/Notifications'));
const RequestWizard = lazy(() => import('./pages/resident/RequestWizard'));
const MyRequests = lazy(() => import('./pages/resident/MyRequests'));
const Profile = lazy(() => import('./pages/resident/Profile'));
const AdminDashboard = lazy(() => import('./pages/admin/Dashboard'));
const RequestsQueue = lazy(() => import('./pages/admin/RequestsQueue'));
const PaymentsQueue = lazy(() => import('./pages/admin/PaymentsQueue'));
const ManageResidents = lazy(() => import('./pages/admin/ManageResidents'));
const Announcements = lazy(() => import('./pages/admin/ManageAnnouncements'));
const MyProfile = lazy(() => import('./pages/admin/MyProfile'));
const ManageDocuments = lazy(() => import('./pages/admin/ManageDocuments'));
const SuperAdminDashboard = lazy(() => import('./pages/admin/SuperAdminDashboard'));
const ManageOfficials = lazy(() => import('./pages/admin/ManageOfficials'));
const AuditLogs = lazy(() => import('./pages/admin/AuditLogs'));
const Analytics = lazy(() => import('./pages/admin/Analytics'));
const SystemSettings = lazy(() => import('./pages/admin/SystemSettings'));
const BackupManagement = lazy(() => import('./pages/admin/BackupManagement'));
const WalkinRequest = lazy(() => import('./pages/admin/WalkinRequest'));

const VerifyQR = lazy(() => import('./pages/public/VerifyQR'));


function Protected({ roles, children }) {
  const token=localStorage.getItem('token');
  const role=localStorage.getItem('role');
  if(!token || !roles.includes(role)) return <Navigate to="/login" replace />;
  return children;
}
const officials=['Admin','Secretary','Treasurer','Captain','Super Admin'];
function FeatureRoute({name,children}) {
  const {isEnabled,loaded}=useFeatures();
  if(!loaded) return null;
  return isEnabled(name)?children:<Navigate to="/" replace/>;
}
export default function App() {
  return (
    <BrowserRouter><Suspense fallback={<main role="status" style={{padding:24}}>Loading…</main>}>
      <Routes>
        
        {/* ============================== */}
        {/* 1. PUBLIC ROUTES               */}
        {/* ============================== */}
        <Route path="/" element={<PublicLayout />}>
          <Route index element={<Home />} />
          <Route path="login" element={<Login />} />
          <Route path="register" element={<FeatureRoute name="resident_registration_enabled"><Register /></FeatureRoute>} />
          <Route path="verify/:hash?" element={<VerifyQR />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="reset-password" element={<ResetPassword />} />
          <Route path="verify-email" element={<VerifyEmail />} />
        </Route>

        {/* ============================== */}
        {/* 2. RESIDENT PROTECTED ROUTES   */}
        {/* ============================== */}
        <Route path="/resident" element={<Protected roles={['Resident']}><ResidentLayout /></Protected>}>
          {/* Automatically redirect /resident to /resident/dashboard */}
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<ResidentDashboard />} />
          <Route path="wizard" element={<FeatureRoute name="document_requests_enabled"><RequestWizard /></FeatureRoute>} />
          <Route path="requests" element={<MyRequests />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="verify/:hash?" element={<VerifyQR />} />
          <Route path="profile" element={<Profile />} />
        </Route>

        {/* ============================== */}
        {/* 3. ADMIN PROTECTED ROUTES      */}
        {/* ============================== */}
      <Route path="/admin" element={<Protected roles={officials}><AdminLayout /></Protected>}>
        <Route index element={<AdminDashboard />} />
        <Route path="dashboard" element={<AdminDashboard />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="requests" element={<RequestsQueue />} />
        <Route path="residents" element={<ManageResidents />} />
        <Route path="announcements" element={<Announcements />} />
        <Route path="profile" element={<MyProfile />} />
        <Route path="payments" element={<PaymentsQueue />} />  
        <Route path="documents" element={<ManageDocuments />} />   
        <Route path="superadmin" element={<Protected roles={['Super Admin']}><SuperAdminDashboard /></Protected>} />
        <Route path="officials" element={<Protected roles={['Super Admin']}><ManageOfficials /></Protected>} />
        <Route path="audit" element={<Protected roles={['Super Admin']}><AuditLogs /></Protected>} />
        <Route path="settings" element={<Protected roles={['Super Admin']}><SystemSettings /></Protected>} />
        <Route path="backups" element={<Protected roles={['Super Admin']}><BackupManagement /></Protected>} />
        <Route path="walkin" element={<WalkinRequest />} />
        <Route path="verify/:hash?" element={<VerifyQR />} />
      </Route>

        {/* Catch-All 404 Route */}
        <Route path="*" element={<h1>404 - Page Not Found</h1>} />

      </Routes>
    </Suspense></BrowserRouter>
  );
}
