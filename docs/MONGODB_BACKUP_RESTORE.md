# Chính sách sao lưu và khôi phục MongoDB

## Mục tiêu

- Production đề xuất `RPO <= 24 giờ`, `RTO <= 4 giờ`; điều chỉnh theo cam kết thực tế.
- Sao lưu hằng ngày, giữ 7 bản ngày + 4 bản tuần + 12 bản tháng.
- Mã hóa bản sao khi truyền và khi lưu; tài khoản backup chỉ có quyền cần thiết.
- Lưu ít nhất một bản ngoài máy/region chạy MongoDB. Cloudinary chứa ảnh cần chính sách backup/versioning riêng vì `mongodump` chỉ lưu metadata ảnh.

## Tạo bản sao

Cài MongoDB Database Tools trên máy vận hành. Không ghi URI có mật khẩu trực tiếp trong script hoặc lịch sử shell; lấy `MONGODB_URI` từ secret manager của môi trường chạy backup.

```powershell
$backupStamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupFile = "D:\secure-backups\hanoi-flood-$backupStamp.archive.gz"
mongodump --uri="$env:MONGODB_URI" --archive="$backupFile" --gzip
Get-FileHash -Algorithm SHA256 -LiteralPath $backupFile
```

Lưu checksum, thời điểm, phiên bản MongoDB/Database Tools, kích thước và trạng thái upload vào nhật ký vận hành. Job phải báo lỗi nếu `mongodump`, checksum hoặc upload thất bại.

## Kiểm tra định kỳ

- Hằng ngày: xác nhận file mới tồn tại, kích thước hợp lý và checksum đọc được.
- Hằng tuần: kiểm tra log backup và quyền truy cập kho lưu trữ.
- Hằng tháng: khôi phục thử vào database cô lập; không coi backup là hợp lệ nếu chưa restore thử.
- Hằng quý: diễn tập RTO, ghi thời gian và các bước còn thủ công.

## Khôi phục an toàn

Không restore đè thẳng production khi chưa xác minh. Tạo MongoDB/database cô lập và dùng credential riêng:

```powershell
mongorestore --uri="$env:MONGODB_RESTORE_URI" --archive="D:\secure-backups\hanoi-flood-YYYYMMDD-HHMMSS.archive.gz" --gzip --drop
```

Sau restore:

1. So sánh số lượng `users`, `floodevents`, `floodobservations`, `floodreports`, `routingavoidances`, `trafficevents` và `adminauditlogs` với manifest backup.
2. Kiểm tra index, quan hệ `latestObservationId`, điểm ngập công bố và tài khoản admin.
3. Chạy health check và bộ test smoke trên môi trường cô lập.
4. Ghi người phê duyệt, nguồn backup, checksum và kết quả xác minh.
5. Chỉ chuyển ứng dụng sang database đã khôi phục sau khi có phê duyệt; xoay credential tạm sau diễn tập.

## Sự cố và trách nhiệm

Chỉ định rõ người chịu trách nhiệm theo dõi job, người có quyền restore và người phê duyệt chuyển production. Khi mất dữ liệu hoặc lộ backup: cô lập quyền truy cập, bảo toàn log, xoay credential, xác định mốc dữ liệu tin cậy và ghi biên bản sự cố.
