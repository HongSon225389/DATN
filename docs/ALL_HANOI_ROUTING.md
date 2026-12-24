# Dữ liệu và định tuyến toàn Hà Nội

Runtime hiện sử dụng dữ liệu OSM theo địa giới hành chính Hà Nội, relation `1903516`, và compact graph đa phương tiện dùng chung cho ô tô, xe máy và đi bộ.

## 1. Tải snapshot OSM

```powershell
$env:PYTHONUTF8='1'
py -3 tools/osm-survey/survey.py `
  --bbox 105.2889615 20.5645154 106.0200407 21.3854176 `
  --area-relation 1903516 `
  --timeout 1800 `
  --max-response-mib 512 `
  --output data/osm-survey-allhanoi
```

Mỗi lần chạy tạo một thư mục timestamp mới. Chỉ dùng snapshot có `metadata.status=completed` và hash hợp lệ.

Snapshot đang tương ứng với runtime:

```text
data/osm-survey-allhanoi/20261210T030532659546Z
dataset_version = osm-94f40b3ca5e7da36
```

## 2. Dựng graph mở rộng

```powershell
$env:PYTHONUTF8='1'
py -3 tools/routing-rules/build_graph.py `
  --snapshot data/osm-survey-allhanoi/20261210T030532659546Z `
  --at '2026-12-10T17:15:00+07:00' `
  --scope study `
  --output data/routing-graph-allhanoi
```

Graph nguồn hiện tại:

```text
data/routing-graph-allhanoi/20261210T115104576338Z
graph_version = graph-ef713407364bb835
```

`build_graph.py` tạo riêng quyết định cho từng profile và kết hợp:

- quyền đi theo loại phương tiện;
- chiều lưu thông;
- giới hạn vật lý và barrier;
- restriction rẽ, restriction theo thời gian và via-way;
- chiều dài và thời gian cơ sở của cạnh.

Thời điểm `--at` đóng băng các luật có điều kiện khi xây graph; đây không phải thời gian đến dự kiến tại từng giao lộ.

## 3. Tạo compact graph ba phương tiện

```powershell
npm run graph:compact
```

Lệnh hiện tại tương đương:

```powershell
py -3 tools/routing-rules/compact_graph.py `
  --source data/routing-graph-allhanoi/20261210T115104576338Z `
  --output data/routing-compact-allhanoi/20261210T115104576338Z
```

Compact graph không đơn giản ghép ba file graph vào RAM. Quá trình build dùng SQLite tạm trên đĩa để tạo hợp của node/cạnh, sau đó xuất:

- `nodes.npy`, `edges.npy`: topology và thuộc tính dùng chung;
- `access_mask`, `from_node`, `to_node`, `time_seconds`: giá trị theo ba profile;
- `adjacency-<profile>-*.npy`: adjacency riêng từng phương tiện;
- `components-<profile>-*.npy`: thành phần liên thông theo khoảng cách/thời gian;
- `turn-records-<profile>.json.gz`: luật chuyển hướng riêng từng profile;
- `metadata.json`: hash, phiên bản và coverage nguồn.

Các mảng `.npy` được đọc memory-map. Vì vậy hệ điều hành có thể nạp trang dữ liệu khi cần thay vì giải nén đồng thời ba graph JSON lớn. Runtime có thể phục vụ cả ba phương tiện từ một bộ compact graph; `RouterPool` giới hạn router profile được cache và chỉ thay profile view khi cần, không dựng lại graph.

## 4. Metadata hiện tại

Compact graph đang chạy:

```text
data/routing-compact-allhanoi/20261210T115104576338Z
schema_version = hanoi-compact-multimodal-0.1.0
node_count = 1.046.120
edge_count = 2.255.937
profiles = car, motorcycle, walking
```

Thông tin từng profile lấy trực tiếp từ `metadata.json`:

| Profile | Node topology theo khoảng cách | Cạnh khoảng cách | Cạnh có chi phí thời gian | `strict_coverage_complete` |
|---|---:|---:|---:|---|
| Ô tô | 867.195 | 1.781.526 | 1.769.568 | `true` |
| Xe máy | 900.923 | 1.871.871 | 1.859.563 | `true` |
| Đi bộ | 1.039.015 | 2.240.062 | 2.235.186 | `true` |

Cả ba profile hiện đều có:

```text
unlocated_pending_turn_relations = 0
unsupported_shape_barriers = 0
strict_routing_ready = true
strict_coverage_complete = true
```

Các relation chưa giải quyết nhưng đã định vị cục bộ vẫn được chặn theo chính sách thận trọng: ô tô 24, xe máy 7, đi bộ 0. Vì chúng đã có `incoming_guards`, chúng không còn là restriction chưa xác định vị trí toàn cục.

Coverage `true` là mức đầy đủ theo bộ quy tắc và snapshot của mô hình, không phải chứng nhận pháp lý hoặc xác minh hiện trường.

## 5. Chạy ứng dụng

```powershell
npm run dev
```

Script `dev` khởi động:

1. `graph_viewer.py --compact ... --port 8777`;
2. Express API tại cổng 5000;
3. React/Vite tại cổng 5173.

Không cần dùng `npm run dev:car`, `dev:motorcycle` hoặc `dev:walking`. Cùng một runtime nhận tham số `profile` và sử dụng dữ liệu tương ứng trong compact graph.

`dev:legacy` chỉ dành cho graph mở rộng cũ và không phải cấu hình mặc định.

Khi chạy demo/production, dùng `npm start`. Supervisor đọc `ROUTER_COMPACT_PATH` từ `server/.env`, build frontend, chờ router sẵn sàng, chờ API readiness rồi mới mở web. `GET /api/health/live` kiểm tra tiến trình Express; `GET /api/health/ready` chỉ trả 200 khi MongoDB và router đều sẵn sàng. Router được tự khởi động lại có giới hạn nếu tiến trình lỗi.

## 6. Luồng overlay ngập và tắc nghẽn

```text
MongoDB runtime data
    |-- admin tạo/duyệt: RoutingAvoidance + FloodEvent + FloodObservation
    |-- rainfall_model: tự tạo FloodEvent + FloodObservation + RoutingAvoidance hình tròn
    |-- TrafficEvent
    v
routingController
    v
POST /api/route-with-overlays
    |-- flood_overlay.py: chặn cạnh giao polygon
    |-- traffic_overlay.py: nhân thời gian cạnh trong hành lang
    v
Router trên compact graph
```

### Ngập

Một polygon chỉ được gửi vào router khi:

- `RoutingAvoidance.isActive=true`, chưa kết thúc và còn hạn `reviewAt`;
- áp dụng cho profile đang tìm;
- `FloodEvent` đã công bố, chưa xóa;
- `latestObservation` tồn tại, đã công bố và còn `status=flooded`.

`flood_overlay.py` xác định các cạnh giao polygon và loại chúng khỏi lần tìm tuyến tránh. Tuyến cơ sở vẫn được tính để so sánh.

### Tắc nghẽn

Một đoạn chỉ được gửi vào router khi `TrafficEvent`:

- đã công bố và chưa xóa;
- chưa kết thúc;
- có `LineString` hợp lệ;
- áp dụng cho profile đang tìm;
- thỏa `validFrom <= now < validUntil`.

`traffic_overlay.py` chọn cạnh nằm trong hành lang `corridorWidthMeters`, xét hướng ảnh hưởng và tạo hệ số `timeMultiplier` cho cạnh. Router chỉ dùng hệ số đó trong phép tìm `weight=time`; tìm `weight=distance` vẫn tối ưu theo chiều dài. Overlay tắc nghẽn không cấm cạnh như vùng ngập.

## 7. Vòng đời dữ liệu

```text
Web nguồn
   ↓ crawler định kỳ/thủ công
SourceArticle (pending)
   ↓ admin đọc và duyệt
SourceArticle (accepted/rejected)
   ↓ admin xác định tọa độ, phạm vi, hiệu lực và căn cứ
FloodEvent/FloodObservation/RoutingAvoidance hoặc TrafficEvent
   ↓ công bố
Overlay runtime
```

Các lớp cần phân biệt:

1. **Crawler chờ duyệt:** chỉ là bài và gợi ý địa điểm; không tác động định tuyến.
2. **Báo cáo người dùng:** chỉ trở thành sự kiện ngập sau khi admin duyệt.
3. **Dữ liệu quản trị viên xác minh:** sự kiện đã chuẩn hóa, công bố và còn hiệu lực; được dùng làm overlay.
4. **Dự đoán mưa iHanoi:** snapshot lượng mưa từng kỳ của 42 trạm được mô hình hóa thành vùng nguy cơ, tự tạo/cập nhật và tự chuyển nước đã rút. Đây không phải phép đo độ sâu ngập trực tiếp.
5. **Dữ liệu thời gian thực trực tiếp:** cảm biến độ sâu, GPS hoặc camera; hiện chưa tích hợp. Scheduler crawler bài báo và snapshot mưa gần thời gian thực không đồng nghĩa với quan trắc ngập trực tiếp.

Điểm `rainfall_model` tự xuất hiện trên API/bản đồ và service đồng thời tạo/cập nhật `RoutingAvoidance` hình tròn liên kết với `FloodEvent`. Vùng chỉ tác động khi người dùng bật tránh ngập, đúng phương tiện, quan sát mới nhất còn `flooded` và `reviewAt` chưa hết hạn. Khi nước rút, service kết thúc vùng ngay; nếu crawler ngừng gửi dữ liệu, vùng tự hết hạn theo thời gian rà soát.

## 8. Kiểm thử

```powershell
npm run lint
npm run build
npm.cmd test --prefix client
npm.cmd test --prefix server
py -3 -m unittest discover -s tools/routing-rules -p "test_*.py"
npm run test:e2e
```

Khi thay snapshot, graph hoặc compact graph, cần chạy lại kiểm thử, kiểm tra hash/metadata và cập nhật đường dẫn trong `package.json` trước khi demo.

## 9. Giới hạn cần trình bày đúng

- Graph bao phủ địa giới Hà Nội theo snapshot OSM hiện tại, nhưng không đảm bảo mọi đường hoặc biển báo ngoài thực tế đều đã có trên OSM.
- `strict_coverage_complete=true` là coverage theo chính sách mô hình, không phải chứng nhận tuyến hợp pháp/an toàn tuyệt đối.
- Tốc độ graph là tốc độ cơ sở ước tính và giới hạn đọc được từ OSM; chưa phải tốc độ quan sát trực tiếp.
- Traffic overlay là sự kiện đã được admin xác minh, chưa phải luồng giao thông thời gian thực tự động.
- Chất lượng overlay phụ thuộc polygon ngập, đoạn tắc nghẽn, hướng, phương tiện, hệ số và khoảng hiệu lực do admin xác lập.
- Vùng `rainfall_model` là dự đoán thực nghiệm quanh trạm; chưa dùng DEM, lưu vực và công suất thoát nước thực địa nên phải trình bày là vùng nguy cơ, không phải kết luận chắc chắn đang ngập.
