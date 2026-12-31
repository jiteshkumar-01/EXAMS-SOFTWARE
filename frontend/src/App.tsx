import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminUploadTestPage } from './pages/admin/AdminUploadTestPage';
import { AdminTestsPage } from './pages/admin/AdminTestsPage';
import { AdminTestExtractionPage } from './pages/admin/AdminTestExtractionPage';
import { AdminLockedPage } from './pages/admin/AdminLockedPage';
import { AdminLiveMonitorPage } from './pages/admin/AdminLiveMonitorPage';
import { AdminStudentsPage } from './pages/admin/AdminStudentsPage';
import { AdminTimetablesPage } from './pages/admin/AdminTimetablesPage';
import { AdminCutoffsPage } from './pages/admin/AdminCutoffsPage';
import { StudentDashboardPage } from './pages/student/StudentDashboardPage';
import { StudentMockTestsPage } from './pages/student/StudentMockTestsPage';
import { StudentStudyPlannerPage } from './pages/student/StudentStudyPlannerPage';
import { StudentCutoffsPage } from './pages/student/StudentCutoffsPage';
import { StudentHistoryPage } from './pages/student/StudentHistoryPage';
import { StudentProfilePage } from './pages/student/StudentProfilePage';
import { StudentExamPage } from './pages/student/StudentExamPage';
import { StudentResultPage } from './pages/student/StudentResultPage';
import { StudentInstructionsPage } from './pages/student/StudentInstructionsPage';
import { StudentLeaderboardPage } from './pages/student/StudentLeaderboardPage';
import { StudentWrongQuestionsPage } from './pages/student/StudentWrongQuestionsPage';

function RootRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === 'admin' ? '/admin' : '/student'} replace />;
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<RootRedirect />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />

              {/* Admin Routes */}
              <Route
                path="/admin"
                element={
                  <ProtectedRoute role="admin">
                    <AdminDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/monitor"
                element={
                  <ProtectedRoute role="admin">
                    <AdminLiveMonitorPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/upload"
                element={
                  <ProtectedRoute role="admin">
                    <AdminUploadTestPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/tests"
                element={
                  <ProtectedRoute role="admin">
                    <AdminTestsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/tests/:id/review"
                element={
                  <ProtectedRoute role="admin">
                    <AdminTestExtractionPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/locked"
                element={
                  <ProtectedRoute role="admin">
                    <AdminLockedPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/students"
                element={
                  <ProtectedRoute role="admin">
                    <AdminStudentsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/timetables"
                element={
                  <ProtectedRoute role="admin">
                    <AdminTimetablesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/cutoffs"
                element={
                  <ProtectedRoute role="admin">
                    <AdminCutoffsPage />
                  </ProtectedRoute>
                }
              />

              {/* Student Routes */}
              <Route
                path="/student"
                element={
                  <ProtectedRoute role="student">
                    <StudentDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/tests"
                element={
                  <ProtectedRoute role="student">
                    <StudentMockTestsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/study-planner"
                element={
                  <ProtectedRoute role="student">
                    <StudentStudyPlannerPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/cutoffs"
                element={
                  <ProtectedRoute role="student">
                    <StudentCutoffsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/history"
                element={
                  <ProtectedRoute role="student">
                    <StudentHistoryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/profile"
                element={
                  <ProtectedRoute role="student">
                    <StudentProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/tests/:id/instructions"
                element={
                  <ProtectedRoute role="student">
                    <StudentInstructionsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/tests/:id/leaderboard"
                element={
                  <ProtectedRoute role="student">
                    <StudentLeaderboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/exam/:id"
                element={
                  <ProtectedRoute role="student">
                    <StudentExamPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/results/:id"
                element={
                  <ProtectedRoute role="student">
                    <StudentResultPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/wrong-questions"
                element={
                  <ProtectedRoute role="student">
                    <StudentWrongQuestionsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/wrong-questions/:attemptId"
                element={
                  <ProtectedRoute role="student">
                    <StudentWrongQuestionsPage />
                  </ProtectedRoute>
                }
              />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
