# Kiểm tra và demo ngày 13/11/2026

Đã chạy trên Windows ngày 12/11/2026: 338 test routing, 26 test khảo sát, 9/9 ca regression đều đạt. Bộ weekly demo chạy thành công 12 tuyến và 24 dòng lịch trình. HTTP trang chủ trả 200; API thật trả tuyến thường, tránh ngập và lịch trình. Chưa kiểm tra trực quan trong trình duyệt.

## Trạng thái từng yêu cầu

| Yêu cầu | Kết quả và giới hạn |
|---|---|
| Python lấy và phân tích OSM | Có: `tools/osm-survey/survey.py`; snapshot thật ngày 28/10/2026 đã lưu, không cần tải lại khi demo. |
| Node, way, relation → graph | Có: `build_graph.py`; node là tọa độ/điểm kết nối, way chứa chuỗi node và tags, restriction relation mô tả from/via/to. Graph có hướng theo các cặp node liên tiếp, giữ các cạnh song song. Không tự nối cầu/đường chỉ vì giao nhau trên hình. |
| Chiều đi và quyền theo phương tiện | Có ba profile car/motorcycle/walking. Ô tô còn 16, xe máy còn 4 relation hạn chế rẽ chưa định vị được; strict chặn tìm tuyến cho hai profile này, cần diagnostic khi demo. Đi bộ đủ coverage theo mô hình. |
| Tuyến ngắn nhất | Có Dijkstra theo chiều dài, có trạng thái lịch sử cạnh để xét hạn chế rẽ. |
| Tuyến thời gian nhỏ nhất | Có Dijkstra theo thời gian cơ sở; chưa có giao thông, đèn đỏ hay chi phí chờ rẽ. Tốc độ một số cạnh là giả định nghiên cứu. |
| Chọn giờ đi/đến | Có giao diện và phép cộng/trừ thời lượng tuyến. Chưa định tuyến phụ thuộc thời gian; đổi giờ không đánh giá lại đường/ngập, chưa có arrive-by đầy đủ. |
| Tìm tuyến có ngập | Có polygon → chặn cạnh → tìm lại và so sánh baseline. Mẫu demo là giả lập, chưa phải dữ liệu ngập thực tế hoặc tự đồng bộ MongoDB. |
| Web chính React/Express | Bộ Python có viewer/API riêng; chưa tích hợp bộ định tuyến này vào web chính. |

## Lệnh chạy

Mở PowerShell tại `E:\hanoi-flood-routing`. Bật UTF-8 để tránh lỗi in tiếng Việt:

```powershell
$env:PYTHONUTF8='1'
$demoGraph = 'data/routing-graph/20261029T111208298189Z'
py -3 tools/routing-rules/graph_viewer.py --graph $demoGraph --snapshot data/osm-survey/20261028T094314131389Z --flood tools/routing-rules/flood-demo.synthetic.geojson
```

Mở http://localhost:8766. Nếu đã chạy server thì dùng trang hiện có; Ctrl+C ở terminal chạy server để dừng.

1. Chọn Ô tô, Khoảng cách, bật “Cho phép chế độ chẩn đoán thiếu coverage”.
2. Bấm “Nạp cặp điểm thử tránh ngập”, bấm “Tính tuyến Dijkstra”. Cặp mẫu Nguyễn Trãi → Giải Phóng.
3. So sánh tuyến thường xám nét đứt với tuyến tránh và polygon đỏ giả lập: thường 4070,08 m; tránh 4228,54 m.
4. Bỏ chọn so sánh tránh ngập rồi tính lại để xem tuyến thường riêng.
5. Đổi “Mạng trọng số” sang “Thời gian cơ sở”, tính lại: đây là tối ưu thời gian theo mô hình.
6. Đổi Xe máy và Đi bộ để trình bày graph riêng từng phương tiện; Đi bộ có thể tắt diagnostic.
7. Chọn giờ khởi hành `2026-10-29T08:00`, sau đó thử giờ muốn đến `2026-10-29T09:00`. Giải thích đây chỉ là lịch trình ước tính của tuyến cố định.

Giữ mốc graph 08:00 ngày 29/10/2026: vùng ngập mẫu hiệu lực từ 07:00 đến trước 09:00 cùng ngày. Đây là phát lại thí nghiệm, không phải tình trạng đường ngày demo.

Để trình bày OSM gốc, mở PowerShell thứ hai:

```powershell
$env:PYTHONUTF8='1'
py -3 tools/osm-survey/viewer.py --snapshot data/osm-survey/20261028T094314131389Z --port 8765
```

Mở http://localhost:8765; chọn đường để xem way/tags, bật hạn chế rẽ để xem relation from/via/to, bật rào chắn để xem node. Mở thêm `osm-raw.json`, `survey-summary.csv`, `survey-issues.csv` trong snapshot để giải thích đầu vào và báo cáo. Bản đồ nền cần mạng; có thể tắt nền nếu mất mạng.

Nếu cần chạy dựng graph trực tiếp (không bắt buộc trước mỗi demo):

```powershell
$env:PYTHONUTF8='1'
py -3 tools/routing-rules/build_graph.py --snapshot data/osm-survey/20261028T094314131389Z --at '2026-10-29T08:00:00+07:00' --output data/routing-graph
```

Tiếp tục dùng đường dẫn graph đã kiểm tra ở trên khi demo. Graph đó lấy 15.534 way nguồn; số node/cạnh có hướng: ô tô 29.771/54.692; xe máy 36.149/72.260; đi bộ 50.602/113.958 (mạng khoảng cách).

## Kết quả đã lưu trên máy

- `data/weekly-routing-demo/20261112T151108114607Z/summary.csv`: 24 dòng lịch trình, đủ 12 tuyến.
- `data/weekly-routing-demo/20261112T151108114607Z/results.json`: tuyến và audit ngập.
- `data/routing-regression/20261112T151157471556Z/results.json`: 9/9 ca đạt.

Chạy lại bộ demo khi cần:

```powershell
$env:PYTHONUTF8='1'
py -3 tools/routing-rules/weekly_routing_demo.py --graph data/routing-graph/20261029T111208298189Z --output data/weekly-routing-demo
```

Lời trình bày: “Em đã xây dựng pipeline Python từ dữ liệu OSM sang graph có hướng cho ba phương tiện, chạy Dijkstra theo khoảng cách/thời gian cơ sở và so sánh tránh polygon ngập giả lập. Phần chọn giờ hiện mới ước tính lịch trình; định tuyến theo thời gian, dữ liệu ngập thực tế và tích hợp web chính còn cần hoàn thiện.”
