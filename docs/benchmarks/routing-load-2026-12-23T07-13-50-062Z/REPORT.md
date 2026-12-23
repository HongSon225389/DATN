# Báo cáo kiểm thử tải compact graph Hà Nội

- Thời gian: 2026-12-23T07:19:00.536Z
- Graph: `data/routing-compact-allhanoi/20261210T115104576338Z`
- Graph version: `graph-ef713407364bb835`
- Kích thước dataset: 214.8 MB
- Máy chạy: win32 10.0.19045 x64, 4 logical CPUs, Node v24.15.0, Python C:\Python312\python.exe
- Mỗi mức chạy ít nhất 9 request và không ít hơn mức đồng thời; timeout: 65000 ms/request.

## Kết quả tải

| Đồng thời | Request | p50 (ms) | p95 (ms) | p99 (ms) | API 200 | Tìm thấy tuyến | search_limit | Timeout | Tổng thời gian (ms) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 9 | 3239.76 | 61551.15 | 61551.15 | 100% | 88.89% | 1 | 0 | 88634 |
| 5 | 9 | 11311.65 | 62946.76 | 62946.76 | 100% | 88.89% | 1 | 0 | 62948 |
| 10 | 10 | 16187.35 | 25980.78 | 25980.78 | 90% | 90% | 0 | 1 | 65009 |
| 20 | 20 | 6153.08 | 64704.07 | 64704.07 | 25% | 20% | 1 | 0 | 64705 |

p50/p95/p99 chỉ tính request nhận được HTTP 200; lỗi kết nối và timeout được báo riêng để không làm percentile thấp giả tạo. “Tìm thấy tuyến” chỉ tính trạng thái `found`. `search_limit` được báo riêng, không bị che trong tỷ lệ thành công.

## Kết luận vận hành

- Mức đồng thời 1 và 5: 100% request nhận HTTP 200.
- Mức 10: 9/10 request nhận HTTP 200, một request timeout 65 giây.
- Mức 20: 5/20 request nhận HTTP 200; 15 request bị `ECONNREFUSED` trong lúc router bão hòa.
- Router RSS sau bài test khoảng 300,1 MB, nên thất bại ở mức 20 không phải do hết RAM mà chủ yếu do khả năng nhận/xử lý đồng thời của HTTP server và thuật toán tìm kiếm.
- API Express mặc định giới hạn `ROUTING_MAX_CONCURRENT=4` và hàng đợi 20 request để không dồn mức tải 10–20 trực tiếp xuống router. Khi triển khai nhiều người dùng cần scale router theo tiến trình/instance và dùng load balancer, thay vì chỉ tăng RAM.

## Bộ nhớ

| Mốc đo | Router RSS (MB) | RAM hệ thống đã dùng (MB) | RAM hệ thống trống (MB) |
|---|---:|---:|---:|
| Trước khi khởi động router | N/A | 8252.5 | 7734.5 |
| Sau khi nạp compact graph (preload car) | 217.9 | 8483.0 | 7504.0 |
| Sau warm-up ba phương tiện | 228.3 | 8473.1 | 7513.9 |
| Sau toàn bộ benchmark | 300.1 | 8501.3 | 7485.7 |

## Cô lập trạng thái giữa request

Kết luận: **ĐẠT**

- Flood overlay khớp 10 directed edges; không rò sang request thường: Đạt.
- Traffic overlay khớp 327 directed edges; hệ số không rò sang request thường: Đạt.
- Node ảo/partial edge không rò giữa hai endpoint chạy đồng thời: Đạt.

## Phạm vi kịch bản

Bộ tải luân phiên ô tô, xe máy, đi bộ; tuyến ngắn và dài; tối ưu khoảng cách và thời gian; không overlay, flood overlay, traffic overlay và cả hai overlay.

Chi tiết từng request nằm trong `requests.csv`; dữ liệu máy đọc và trạng thái đầy đủ nằm trong `results.json`.
