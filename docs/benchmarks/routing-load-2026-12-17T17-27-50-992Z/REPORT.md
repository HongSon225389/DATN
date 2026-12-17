# Báo cáo kiểm thử tải compact graph Hà Nội

- Thời gian: 2026-12-17T17:32:51.751Z
- Graph: `data/routing-compact-allhanoi/20261210T115104576338Z`
- Graph version: `graph-ef713407364bb835`
- Kích thước dataset: 214.8 MB
- Máy chạy: win32 10.0.19045 x64, 4 logical CPUs, Node v24.15.0, Python C:\Python312\python.exe
- Mỗi mức chạy ít nhất 9 request và không ít hơn mức đồng thời; timeout: 65000 ms/request.

## Kết quả tải

| Đồng thời | Request | p50 (ms) | p95 (ms) | p99 (ms) | API 200 | Tìm thấy tuyến | search_limit | Timeout | Tổng thời gian (ms) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 9 | 2518.76 | 61147.15 | 61147.15 | 100% | 88.89% | 1 | 0 | 82734 |
| 5 | 9 | 10806.1 | 62424.53 | 62424.53 | 100% | 88.89% | 1 | 0 | 62426 |
| 10 | 10 | 12404.33 | 64961.54 | 64961.54 | 90% | 80% | 1 | 0 | 64963 |
| 20 | 20 | 21010.47 | 65008.54 | 65010.25 | 70% | 70% | 0 | 2 | 65012 |

API 200 đo độ ổn định dịch vụ; “Tìm thấy tuyến” chỉ tính trạng thái `found`. `search_limit` được báo riêng, không bị che trong tỷ lệ thành công.

Ở mức 10 có 1 lỗi kết nối sớm. Ở mức 20 có 4 lỗi kết nối sớm và 2 timeout; hai request xuyên Hà Nội bị hủy ở ngưỡng 65 giây trước khi router trả `search_limit`. Kết quả cho thấy cấu hình `ThreadingHTTPServer` hiện tại ổn định đến 5 request đồng thời, nhưng chưa đạt độ ổn định ở mức 10–20 request hỗn hợp.

## Bộ nhớ

| Mốc đo | Router RSS (MB) | RAM hệ thống đã dùng (MB) | RAM hệ thống trống (MB) |
|---|---:|---:|---:|
| Trước khi khởi động router | N/A | 10521.1 | 5465.9 |
| Sau khi nạp compact graph (preload car) | 217.9 | 10728.7 | 5258.3 |
| Sau warm-up ba phương tiện | 228.3 | 10699.4 | 5287.6 |
| Sau toàn bộ benchmark | 323.0 | 10274.6 | 5712.4 |

## Cô lập trạng thái giữa request

Kết luận: **ĐẠT**

- Flood overlay khớp 10 directed edges; không rò sang request thường: Đạt.
- Traffic overlay khớp 327 directed edges; hệ số không rò sang request thường: Đạt.
- Node ảo/partial edge không rò giữa hai endpoint chạy đồng thời: Đạt.

## Phạm vi kịch bản

Bộ tải luân phiên ô tô, xe máy, đi bộ; tuyến ngắn và dài; tối ưu khoảng cách và thời gian; không overlay, flood overlay, traffic overlay và cả hai overlay.

Chi tiết từng request nằm trong `requests.csv`; dữ liệu máy đọc và trạng thái đầy đủ nằm trong `results.json`.
