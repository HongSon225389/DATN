# Bảo mật hệ thống

## Token đăng nhập

Frontend hiện lưu JWT trong `localStorage` để phiên đăng nhập được đồng bộ giữa các tab. Đây là lựa chọn thuận tiện cho bản demo, nhưng JavaScript chạy trong cùng origin có thể đọc token. Nếu xảy ra XSS, kẻ tấn công có thể lấy token và sử dụng cho đến khi token hết hạn hoặc `tokenVersion` của tài khoản được tăng.

Biện pháp đang áp dụng:

- Helmet thiết lập các HTTP security header và API không trả trường nội bộ/mật khẩu.
- JWT có thời hạn, issuer, audience và `tokenVersion`; khóa tài khoản hoặc đặt lại mật khẩu làm phiên cũ mất hiệu lực.
- Không đưa token vào URL, log, audit log hoặc thông báo lỗi.
- React escape nội dung văn bản mặc định; không thêm `dangerouslySetInnerHTML` với dữ liệu chưa làm sạch.

Khi triển khai production, nên chuyển JWT sang cookie có `HttpOnly`, `Secure` và `SameSite=Lax` hoặc `Strict`. Khi chuyển sang cookie phải đồng thời:

1. Chỉ phục vụ ứng dụng qua HTTPS.
2. Giới hạn `Domain`/`Path`, đặt thời hạn ngắn và xoay refresh token.
3. Bật `credentials` cho CORS đúng origin, tuyệt đối không dùng origin `*`.
4. Thêm CSRF token cho thao tác thay đổi dữ liệu nếu cookie được gửi tự động.
5. Có quy trình thu hồi phiên và đăng xuất xóa cookie phía server.

## Rate limit

| Nhóm API | Giới hạn mặc định |
|---|---:|
| Đăng nhập sai | 10 lần / IP / 15 phút; đăng nhập thành công không tính |
| Quên mật khẩu | 5 lần / IP / 15 phút |
| Đặt lại mật khẩu | 20 lần / IP / 15 phút |
| Upload/gửi báo cáo | 20 lần / IP và 3 lần / tài khoản / 15 phút |
| Tìm kiếm địa điểm | 10 lần / IP / phút |
| Tìm đường | 30 lần / IP / phút, cộng semaphore phía backend |
| Thao tác ghi `/api/admin/*` | 60 lần / IP / 15 phút |

Các giá trị routing và admin có thể cấu hình trong `server/.env`. Khi chạy sau reverse proxy, chỉ bật `trust proxy` với số hop/proxy cụ thể; cấu hình sai cho phép giả mạo IP và làm mất tác dụng rate limit.

## Nhật ký quản trị

Mọi request thay đổi dữ liệu (`POST`, `PATCH`, `PUT`, `DELETE`) dưới `/api/admin` được ghi vào collection `adminauditlogs`, gồm admin thực hiện, phương thức, đường dẫn, kết quả HTTP, IP, user-agent, request ID và thời gian xử lý.

Audit log cố ý không lưu request body, JWT, header `Authorization`, mật khẩu hoặc secret. Chỉ cấp quyền đọc log cho người vận hành được ủy quyền; sao lưu log cùng MongoDB và rà soát định kỳ các thao tác bị từ chối/thất bại.

## Quản lý secret

- `.env` và `.env.*` bị Git bỏ qua; chỉ `.env.example` được commit và phải để giá trị rỗng/giả.
- Không commit JWT secret, mật khẩu email, MongoDB URI có mật khẩu, Cloudinary secret, ORS/API key, private key hoặc file credential.
- Secret production phải nằm trong secret manager/biến môi trường của nền tảng triển khai, không nằm trong image Docker hay file frontend. Mọi biến `VITE_*` đều được công khai trong bundle trình duyệt nên không được chứa secret.
- Nếu secret từng xuất hiện trong Git hoặc log: thu hồi/xoay secret ngay, sau đó mới làm sạch lịch sử Git. Chỉ xóa file khỏi commit mới là chưa đủ.

Kiểm tra trước khi push:

```powershell
git status --short
git ls-files | rg -i "(^|/)(\.env|.*secret.*|.*credential.*|.*\.pem|.*\.key)$"
git diff --cached --check
```

Nên chạy thêm secret scanner như Gitleaks trong CI và bật secret scanning/push protection trên GitHub.

## Sao lưu dữ liệu

Quy trình backup, kiểm tra và khôi phục MongoDB nằm tại [MONGODB_BACKUP_RESTORE.md](./MONGODB_BACKUP_RESTORE.md).
