import { lazy, Suspense } from "react";
import { Link, Navigate, Route, Routes } from "react-router";

import App from "./App";

// Layout và kiểm tra quyền.
import PublicLayout from "./components/PublicLayout";
import PrivateRoute from "./components/PrivateRoute";
import AdminRoute from "./components/AdminRoute";

// Xác thực.
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import PasswordPage from "./pages/PasswordPage";

// Báo cáo của người dùng.
import ReportListPage from "./pages/ReportListPage";
import ReportCreatePage from "./pages/ReportCreatePage";
import ReportDetailPage from "./pages/ReportDetailPage";
import ReportEditPage from "./pages/ReportEditPage";

import ScrollToTop from "./components/ScrollToTop";

// Chỉ tải mã quản trị sau khi người dùng thực sự mở một route /admin.
const AdminUsersPage = lazy(() => import("./pages/AdminUsersPage"));
const AdminAvoidancePage = lazy(() => import("./pages/AdminAvoidancePage"));
const AdminSourceArticlesPage = lazy(() => import("./pages/AdminSourceArticlesPage"));
const AdminEventsPage = lazy(() => import("./pages/AdminEventsPage"));
const AdminEventCreatePage = lazy(() => import("./pages/AdminEventCreatePage"));

const AdminPageFallback = () => (
  <main className="admin-page" aria-busy="true" aria-live="polite">
    <p>Đang tải trang quản trị…</p>
  </main>
);

const lazyAdminPage = (page) => (
  <Suspense fallback={<AdminPageFallback />}>{page}</Suspense>
);

export default function AppRoutes() {
  return (
    <>
      <ScrollToTop />
      <Routes>
      {/* Bản đồ và báo cáo dùng chung navbar công khai. */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<App />} />

        {/* Chỉ tài khoản người dùng đã đăng nhập. */}
        <Route element={<PrivateRoute />}>
          <Route path="/reports" element={<ReportListPage />} />

          <Route path="/reports/new" element={<ReportCreatePage />} />

          <Route path="/reports/:id" element={<ReportDetailPage />} />

          <Route path="/reports/:id/edit" element={<ReportEditPage />} />
        </Route>
      </Route>

      {/* Đăng nhập, đăng ký và khôi phục mật khẩu. */}
      <Route path="/login" element={<LoginPage />} />

      <Route path="/register" element={<RegisterPage />} />

      <Route
        path="/forgot-password"
        element={<PasswordPage key="forgot" mode="forgot" />}
      />

      <Route
        path="/reset-password"
        element={<PasswordPage key="reset" mode="reset" />}
      />

      {/* Quản trị: kiểm tra quyền và hiển thị navbar admin. */}
      <Route element={<AdminRoute />}>
        <Route path="/admin/events" element={lazyAdminPage(<AdminEventsPage />)} />
        <Route path="/admin/events/new" element={lazyAdminPage(<AdminEventCreatePage />)} />
        <Route path="/admin/flood-events" element={<Navigate to="/admin/events?type=flood" replace />} />

        <Route
          path="/admin/flood-events/new"
          element={<Navigate to="/admin/events/new?type=flood" replace />}
        />

        <Route
          path="/admin/flood-reports"
          element={<ReportListPage key="admin-reports" admin />}
        />

        <Route
          path="/admin/flood-reports/:id"
          element={<ReportDetailPage admin />}
        />

        <Route path="/admin/users" element={lazyAdminPage(<AdminUsersPage />)} />
        <Route path="/admin/routing-avoidances" element={lazyAdminPage(<AdminAvoidancePage />)} />
        <Route path="/admin/source-articles" element={lazyAdminPage(<AdminSourceArticlesPage />)} />
        <Route path="/admin/traffic-events" element={<Navigate to="/admin/events?type=traffic" replace />} />
      </Route>

      {/* Đường dẫn không tồn tại. */}
      <Route
        path="*"
        element={
          <main className="auth-page">
            <section className="auth-card">
              <h1>Không tìm thấy trang</h1>
              <Link to="/">Về bản đồ</Link>
            </section>
          </main>
        }
      />
      </Routes>
    </>
  );
}
