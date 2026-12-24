# Bộ xây dựng graph và Python router

Thư mục này chứa pipeline diễn giải OpenStreetMap, xây/nén graph đa phương tiện và dịch vụ tìm đường đang được Express sử dụng. Runtime hiện hỗ trợ `car`, `motorcycle`, `walking`, hai trọng số `distance`/`time`, polygon tránh ngập và hành lang tắc nghẽn.

## Runtime hiện tại

Từ thư mục gốc dự án, cách khuyến nghị là:

```powershell
npm.cmd run dev
```

Supervisor đọc `ROUTER_COMPACT_PATH` trong `server/.env`, rồi chạy tương đương:

```powershell
py -3 tools/routing-rules/graph_viewer.py `
  --compact data/routing-compact-allhanoi/20261210T115104576338Z `
  --port 8777
```

Endpoint kiểm tra router: `GET http://127.0.0.1:8777/api/info`.

## Pipeline chính

1. `access_rules.py`, `direction_rules.py`, `turn_rules.py`, `via_way_rules.py`, `barrier_speed_rules.py`: chuẩn hóa quyền, chiều, hạn chế rẽ, barrier và chi phí.
2. `build_graph.py`: tạo directed multigraph từ snapshot OSM.
3. `compact_graph.py`: nén ba profile vào dataset runtime dùng chung.
4. `compact_router.py` và `experimental_router.py`: snap điểm và tìm tuyến có lịch sử rẽ.
5. `flood_overlay.py`: loại cạnh giao polygon vùng tránh hợp lệ.
6. `traffic_overlay.py`: nhân chi phí thời gian trên cạnh giao hành lang tắc nghẽn do admin tạo và công bố; router không thu thập bài báo tắc nghẽn.
7. `graph_viewer.py`: HTTP runtime được backend gọi.

Đường dẫn graph không được ghi cố định trong `package.json`; thay dataset bằng `ROUTER_COMPACT_PATH`.

## Kiểm thử

```powershell
py -3 -m unittest discover -s tools/routing-rules -p "test_*.py"
```

Bộ test kiểm tra quy tắc OSM, graph, snap cạnh, Dijkstra, compact graph, HTTP API, ngập, tắc nghẽn và cô lập trạng thái giữa các request. Lần xác minh ngày **24/12/2026** đạt **353/353 test**. Con số này có thể tăng; kết quả của lệnh hiện tại là nguồn chính xác thay cho số cố định trong tài liệu mốc cũ.

## Tài liệu mốc lịch sử

Các tệp `README_*.md` còn lại mô tả các mốc kỹ thuật đang được checkpoint hoặc báo cáo khảo sát tham chiếu. Chúng phục vụ truy vết quyết định và bằng chứng, không phải hướng dẫn vận hành runtime hiện tại. Các tài liệu mốc không còn tham chiếu đã được loại khỏi repository.

## Giới hạn

- Quy tắc và tốc độ là mô hình nghiên cứu, không phải chứng nhận pháp lý hoặc an toàn thực địa.
- `strict_coverage_complete=true` là mức bao phủ theo policy của graph, không chứng minh OSM hoàn toàn chính xác.
- Overlay không sửa graph trên đĩa và phải được tạo riêng cho từng request.
- Mã có giấy phép MIT; dữ liệu OpenStreetMap tuân theo giấy phép của nguồn.
