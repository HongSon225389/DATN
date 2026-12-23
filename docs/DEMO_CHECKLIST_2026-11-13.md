# Checklist demo hiện hành

Tài liệu này ban đầu được lập ngày 13/11/2026 và đã được cập nhật theo runtime ngày **22/12/2026**. Các số liệu graph nhỏ, yêu cầu bật diagnostic và nhận định “Python router chưa tích hợp vào web” của bản cũ không còn áp dụng.

## Trạng thái đã xác minh

- Web React gọi Express `GET /api/routing`; Express gọi Python router trên compact graph toàn Hà Nội.
- Compact graph dùng chung cho `car`, `motorcycle`, `walking`; metadata hiện có `strict_coverage_complete=true` cho cả ba profile.
- Overlay ngập chặn cạnh giao polygon; overlay tắc nghẽn tăng chi phí thời gian của sự kiện đã công bố và còn hiệu lực.
- Điểm ngập có thể đến từ admin, báo cáo người dùng đã duyệt hoặc mô hình mưa iHanoi tự động. Dữ liệu `rainfall_model` phải được giới thiệu là dự đoán.
- Bộ kiểm thử hiện có 33 test backend, 12 test frontend và 353 test Python: tổng cộng 398 test đạt.
- E2E ngày 22/12/2026 đạt 8/8 ca, không lỗi/flaky/skipped, thời gian khoảng 122 giây.

## Chuẩn bị máy demo

1. Kiểm tra `server/.env` và `client/.env`; không trình chiếu hoặc commit secret.
2. Kiểm tra MongoDB truy cập được và thư mục compact graph tồn tại:

   ```text
   data/routing-compact-allhanoi/20261210T115104576338Z
   ```

3. Khởi động toàn bộ môi trường phát triển:

   ```powershell
   npm run dev
   ```

4. Mở `http://localhost:5173`, kiểm tra `http://localhost:5000/api/health` và router `http://127.0.0.1:8777/api/info`.

## Luồng nên trình diễn

1. Đăng nhập người dùng, gửi báo cáo ngập có ảnh.
2. Đăng nhập admin, duyệt báo cáo và tạo điểm ngập/vùng tránh.
3. Tìm cùng một cặp điểm với ô tô, xe máy và đi bộ; so sánh khoảng cách/thời gian.
4. Bật/tắt tránh ngập và tắc nghẽn để so sánh tuyến cơ sở với tuyến overlay.
5. Mở một điểm nguồn `rainfall_model`, giải thích đây là vùng nguy cơ tự động quanh trạm iHanoi, không phải độ sâu đo trực tiếp.
6. Trình bày ảnh desktop/mobile và ma trận tuyến trong bộ bằng chứng E2E.

## Lệnh kiểm tra trước buổi bảo vệ

```powershell
npm run lint
npm run build
npm.cmd test --prefix client
npm.cmd test --prefix server
py -3 -m unittest discover -s tools/routing-rules -p "test_*.py"
npm run test:e2e
```

Kết quả E2E gần nhất nằm tại:

```text
data/e2e-artifacts/2026-12-22T16-53-01-989Z/
```

## Giới hạn phải nói rõ

- Graph phản ánh snapshot OSM, không bảo đảm mọi thay đổi đường ngoài thực tế đã được cập nhật.
- Thời gian cơ sở dùng tốc độ từ OSM/giả định nghiên cứu; chưa có luồng GPS/camera trực tiếp.
- `TrafficEvent` hiện do admin tạo và công bố, không phải crawler giao thông tự động.
- Mô hình mưa dùng cân bằng nước và vùng tròn quanh trạm; chưa xét DEM, lưu vực/cống/bơm và chưa được hiệu chỉnh đầy đủ bằng dữ liệu ngập thật.
- E2E phải dùng database test/e2e riêng; không chạy trên database production.

## Tài liệu liên quan

- [README](../README.md)
- [Định tuyến toàn Hà Nội](./ALL_HANOI_ROUTING.md)
- [Mô hình mưa - ngập](./RAINFALL_FLOOD_MODEL.md)
- [Kiểm thử E2E](./E2E_TESTING.md)
- [Bảo mật](./SECURITY.md)
- [Backup/restore MongoDB](./MONGODB_BACKUP_RESTORE.md)
