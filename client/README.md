# Giao diện Hanoi Flood Routing

Frontend React/Vite hiển thị bản đồ ngập, tìm đường cho ô tô/xe máy/đi bộ và các màn hình quản trị điểm ngập, vùng tránh, tắc nghẽn, báo cáo người dùng, bài crawler ngập và tài khoản. Bài crawler chỉ dùng cho luồng ngập; tắc nghẽn do admin tự tạo và xác minh.

Frontend không tự tính tuyến. Yêu cầu được gửi tới Express API; backend lọc overlay hợp lệ rồi gọi Python router dùng compact graph toàn Hà Nội.

## Cấu hình

Từ thư mục `client`:

```powershell
Copy-Item .env.example .env
npm.cmd install
```

Biến cấu hình:

```env
VITE_API_BASE_URL=http://localhost:5000/api
```

Không đưa secret vào biến `VITE_*` vì mọi giá trị này được đóng gói vào JavaScript phía trình duyệt.

## Chạy

Cách khuyến nghị là khởi động router, API và web cùng lúc từ thư mục gốc:

```powershell
npm.cmd run dev
```

Web mặc định ở `http://localhost:5173`. Chỉ chạy riêng frontend khi API và router đã hoạt động:

```powershell
npm.cmd run dev --prefix client -- --port 5173 --strictPort
```

## Kiểm tra và build

Từ thư mục gốc:

```powershell
npm.cmd test --prefix client
npm.cmd run lint
npm.cmd run build
```

Các trang quản trị được lazy-load để giảm bundle ban đầu. Component test hiện bao phủ form, phân quyền route và thông báo lỗi định tuyến; kiểm thử end-to-end toàn hệ thống chạy bằng `npm.cmd run test:e2e` tại thư mục gốc.

## Giới hạn trách nhiệm

- Marker ngập chỉ cung cấp thông tin; router chỉ tránh polygon `RoutingAvoidance` đang hoạt động và hợp lệ.
- Vùng từ mô hình mưa iHanoi là dự đoán, không phải phép đo độ sâu trực tiếp.
- Token hiện được lưu trong `localStorage`; xem rủi ro và hướng chuyển sang cookie HttpOnly tại `../docs/SECURITY.md`.
