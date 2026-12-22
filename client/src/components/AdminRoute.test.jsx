import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";

import AuthContext from "../contexts/authContextValue";
import AdminRoute from "./AdminRoute";

const renderRoute = (user) => render(
  <AuthContext.Provider value={{ user }}>
    <MemoryRouter initialEntries={["/admin/events"]}>
      <Routes>
        <Route path="/login" element={<h1>Đăng nhập</h1>} />
        <Route element={<AdminRoute />}>
          <Route path="/admin/events" element={<h1>Nội dung quản trị</h1>} />
        </Route>
      </Routes>
    </MemoryRouter>
  </AuthContext.Provider>,
);

afterEach(cleanup);

test("khách chưa đăng nhập được chuyển tới trang đăng nhập", () => {
  renderRoute(null);
  expect(screen.getByRole("heading", { name: "Đăng nhập" })).toBeInTheDocument();
});

test("tài khoản thường bị chặn khỏi route quản trị", () => {
  renderRoute({ role: "user" });
  expect(screen.getByRole("heading", { name: /không có quyền truy cập/i })).toBeInTheDocument();
  expect(screen.queryByText("Nội dung quản trị")).not.toBeInTheDocument();
});

test("admin được phép mở nội dung quản trị", () => {
  renderRoute({ role: "admin" });
  expect(screen.getByRole("heading", { name: "Nội dung quản trị" })).toBeInTheDocument();
});
