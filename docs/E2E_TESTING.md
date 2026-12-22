# Kiểm thử end-to-end

Bộ kiểm thử E2E chạy lại các luồng quan trọng bằng một lệnh và tạo bằng chứng riêng cho từng lần chạy.

## Chuẩn bị lần đầu

```powershell
npm install
npm run test:e2e:install
```

`server/.env` phải trỏ tới database thử nghiệm có tên chứa `test` hoặc `e2e`. Bộ kiểm thử tạo, sửa thời gian và xóa dữ liệu mang tiền tố `E2E-`; không chạy trên database production. Nếu chủ động dùng database tên khác, phải xác nhận bằng `E2E_ALLOW_DATABASE_MUTATION=true`.

Tài khoản admin phải tồn tại trong database thử nghiệm. Runner mặc định lấy `ADMIN_EMAIL` và `ADMIN_PASSWORD` từ `server/.env`, vì vậy sau khi cài Chromium chỉ cần chạy:

```powershell
npm run test:e2e
```

Nếu muốn dùng tài khoản admin E2E riêng, khai báo `E2E_ADMIN_EMAIL` và `E2E_ADMIN_PASSWORD` trong terminal. Không nhập nguyên các chuỗi ví dụ như `email-admin` hoặc `mat-khau-admin`.

Lệnh tự khởi động router, backend và frontend. Nếu ba dịch vụ đã chạy với `E2E_TEST_MODE=true`, có thể đặt `$env:E2E_REUSE_SERVER="true"`.

## Phạm vi

- Đăng ký, đăng nhập, quên mật khẩu, đặt lại mật khẩu và đăng xuất.
- Gửi hai báo cáo có ảnh; admin chấp nhận một báo cáo để tạo điểm ngập và từ chối báo cáo còn lại.
- Tạo vùng tránh cho ô tô, xe máy, đi bộ; cập nhật nước đã rút; xác minh điểm đã rút quá 24 giờ bị ẩn.
- Tạo tắc nghẽn nháp, tắc nghẽn hết hạn và tắc nghẽn đã công bố còn hiệu lực.
- Tìm đường bằng ba phương tiện, hai trọng số và bật/tắt hai overlay trên cùng cặp điểm.
- Chụp giao diện desktop/mobile; kiểm tra tuyến ngắn và tuyến dài.

Tuyến dài toàn Hà Nội được xem là đạt nếu trả `found`, hoặc trả `search_limit` với cả hai đầu đã bám graph và có số trạng thái đã duyệt. Trường hợp thứ hai chứng minh giới hạn 60 giây/500.000 trạng thái đang hoạt động; không được ghi nhầm thành `snap_not_found` hay “không có đường”.

Ảnh báo cáo vẫn được Sharp giải mã, kiểm tra và chuyển WebP thật. Trong E2E, bước tải Cloudinary dùng adapter cục bộ; email reset được ghi vào hộp thư JSONL. Hai adapter chỉ bật khi `E2E_TEST_MODE=true` và `NODE_ENV` không phải `production`.

## Bằng chứng

Mỗi lần chạy sinh `data/e2e-artifacts/<thời-gian>/` gồm:

- `run-summary.json`: thời gian bắt đầu/kết thúc, thời lượng và mã thoát;
- `results.json`: kết quả máy đọc được;
- `html/index.html`: báo cáo Playwright;
- `evidence/`: ảnh desktop/mobile, ma trận router và giải thích ca snap;
- `test-results/`: screenshot, trace, video khi lỗi;
- `mail-outbox.jsonl`: email reset giả lập.

Đặt `E2E_KEEP_DATA=true` nếu cần giữ dữ liệu MongoDB để trình diễn. Mặc định dữ liệu được dọn sau khi chạy.

### Lần xác minh gần nhất

Ngày 22/12/2026, bộ E2E chạy trên compact graph thật và đạt 8/8 ca, không có ca lỗi, bỏ qua hoặc flaky (`exitCode=0`, khoảng 122 giây). Bằng chứng cục bộ:

```text
data/e2e-artifacts/2026-12-22T16-53-01-989Z/
```

Thư mục `data/e2e-artifacts/` được Git bỏ qua vì chứa dữ liệu sinh theo từng lần chạy. Khi chuẩn bị bảo vệ, cần sao chép riêng `run-summary.json`, `results.json`, báo cáo HTML và thư mục `evidence/` sang nơi lưu minh chứng được quản lý.

## `snap_not_found`

Ca cũ tại `data/e2e-allhanoi/20261210T152908114833Z/result.json` có ứng viên điểm đi nhưng `end_candidates` rỗng. Điểm đến không gắn được vào cạnh hợp lệ trong bán kính `max_snap`; thuật toán chưa bước vào tìm đường. Đây là lỗi bám graph của đầu vào, không phải kết luận “không tồn tại tuyến”. Bộ E2E lưu bằng chứng phân loại này và dùng tọa độ đã bám graph cho ma trận tuyến.
