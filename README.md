# Hanoi Flood Routing

Hệ thống bản đồ và tìm đường đa phương tiện trên phạm vi Hà Nội. Runtime hiện hỗ trợ ô tô, xe máy và đi bộ; hiển thị điểm ngập do quản trị viên xác minh và vùng nguy cơ do mô hình mưa iHanoi dự đoán; so sánh tuyến cơ sở với tuyến tránh các `RoutingAvoidance` đang hoạt động; đồng thời tăng chi phí thời gian trên các đoạn tắc nghẽn đang có hiệu lực.

## Thành phần

- `client/`: giao diện React/Vite cho người dùng và quản trị viên.
- `server/`: REST API Express, xác thực và dữ liệu MongoDB.
- `tools/osm-survey/`: tải và kiểm tra snapshot OpenStreetMap theo địa giới Hà Nội.
- `tools/routing-rules/`: xây graph, nén compact graph, áp dụng overlay và tìm đường Python.
- `data/`: snapshot OSM, graph và dữ liệu kiểm thử cục bộ.

## Tài liệu hiện hành và tài liệu lịch sử

- `README.md`, `docs/ALL_HANOI_ROUTING.md`, `docs/RAINFALL_FLOOD_MODEL.md`, `docs/E2E_TESTING.md` và `docs/SECURITY.md` mô tả hệ thống hiện tại.
- `client/README.md`, `tools/osm-survey/README.md` và `tools/routing-rules/README.md` hướng dẫn từng thành phần đang dùng.
- Các tệp `tools/routing-rules/README_*.md` còn lại là bằng chứng kỹ thuật được checkpoint hoặc báo cáo khảo sát tham chiếu. Chúng ghi lại trạng thái tại từng mốc; hướng dẫn vận hành hiện tại nằm trong README gốc và README chính của từng công cụ.
- Khi nội dung mâu thuẫn, ưu tiên README gốc và metadata của dataset runtime được cấu hình bằng `ROUTER_COMPACT_PATH`.

## Kiến trúc runtime

```text
React/Vite
    |
    | GET /api/routing
    v
Express routingController
    |-- đọc vùng tránh ngập đã duyệt từ MongoDB
    |-- đọc TrafficEvent đã công bố và còn hiệu lực từ MongoDB
    |
    | GET /api/route hoặc POST /api/route-with-overlays
    v
graph_viewer.py
    |-- compact graph toàn Hà Nội: car / motorcycle / walking
    |-- flood_overlay.py: loại cạnh giao vùng ngập
    |-- traffic_overlay.py: nhân chi phí thời gian của cạnh tắc nghẽn
    v
Router.route_edges -> GeoJSON tuyến và thông tin so sánh
```

Luồng dữ liệu ngập tự động chạy độc lập với crawler bài báo:

```text
iHanoi (42 trạm, lượng mưa từng kỳ)
    -> monitor-ihanoi-flood.js ghi snapshot NDJSON
    -> rainfallFloodModel tính nước tồn, độ sâu dự đoán và bán kính
    -> rainfallFloodEventService tự tạo/cập nhật FloodEvent + FloodObservation
    -> tự công bố lên API; tự chuyển receded khi xuống ngưỡng
```

Vùng do luồng này tạo là **vùng nguy cơ ngập dự đoán**, không phải quan trắc độ sâu ngập trực tiếp và không thay thế xác minh hiện trường.

`npm.cmd run dev` và `npm.cmd start` đọc đường dẫn compact graph từ `ROUTER_COMPACT_PATH` trong `server/.env` (nếu không khai báo thì dùng giá trị mẫu):

```text
data/routing-compact-allhanoi/20261210T115104576338Z
```

Compact graph lưu topology dùng chung trong các mảng NumPy memory-mapped, kèm mask, adjacency, component và turn record riêng cho ba profile. Cấu trúc này tránh phải giữ đồng thời ba graph JSON mở rộng trong RAM. `RouterPool` nạp profile được yêu cầu và giới hạn cache để giữ mức sử dụng bộ nhớ ổn định; đổi phương tiện không cần dựng lại graph.

## Luồng tìm đường và overlay

1. `routingService.findRoute` gửi điểm đi, điểm đến, phương tiện, trọng số và lựa chọn `avoid_flood`/`use_traffic` tới `GET /api/routing`.
2. `routingController.getRoute` chỉ chuyển các tham số cho phép và luôn yêu cầu chế độ `strict`.
3. Nếu không bật overlay, Express gọi `GET /api/route` trên router Python.
4. Nếu bật tránh ngập, Express chỉ lấy `RoutingAvoidance` đang hoạt động, đúng phương tiện, còn hạn rà soát; sự kiện gốc phải được công bố và quan sát mới nhất phải có trạng thái `flooded`. Các polygon hợp lệ được gửi tới `flood_overlay.py`, nơi cạnh giao vùng bị loại rồi tuyến được tính lại.
5. Nếu bật tắc nghẽn, Express chỉ lấy `TrafficEvent` đã công bố, chưa kết thúc/xóa, đúng phương tiện và có `validFrom <= now < validUntil`. `traffic_overlay.py` ghép hành lang LineString với cạnh graph và tạo hệ số nhân cho `base_time_seconds`. Hệ số này làm thay đổi chi phí/tuyến khi chọn `weight=time`; với `weight=distance`, khoảng cách không bị thay đổi.
6. Khi bật cả hai, `/api/route-with-overlays` áp dụng vùng ngập và hệ số tắc nghẽn trong cùng yêu cầu. Khi tránh ngập, phản hồi có tuyến `baseline` và tuyến đã tránh để giao diện so sánh; nếu đồng thời bật tắc nghẽn thì cả hai phép tìm theo thời gian đều dùng các hệ số đang có hiệu lực.

Traffic overlay đã được tích hợp, nhưng đây **không phải luồng tốc độ giao thông trực tiếp từ cảm biến/camera**. Nó phản ánh các `TrafficEvent` do quản trị viên xác minh và công bố trong khoảng hiệu lực.

## Phân loại nguồn và mức tin cậy dữ liệu

| Lớp dữ liệu | Nơi lưu | Có tác động ngay đến tìm đường? | Ý nghĩa |
|---|---|---:|---|
| Crawler bài báo | `sourceArticles` | Không | Bài báo ngập được thu thập tự động, trích xuất sơ bộ và để `reviewStatus=pending` cho đến khi admin duyệt. |
| Báo cáo người dùng | `floodReports` | Không | Thông tin cộng đồng gửi lên, phải qua quy trình duyệt và chuyển thành sự kiện/quan sát phù hợp. |
| Điểm ngập do admin quản lý | `floodEvents`, `floodObservations`, `routingAvoidances` | Có, khi bật tránh ngập | Admin tạo trực tiếp hoặc duyệt báo cáo người dùng; sự kiện phải được công bố, quan sát mới nhất còn `flooded`, polygon tránh đang hoạt động và còn hạn rà soát. |
| Dự đoán mưa iHanoi | `floodEvents`, `floodObservations`, `routingAvoidances` với nguồn `rainfall_model` | Có, khi bật tránh ngập và dữ liệu trạm còn hiệu lực | Mô hình dùng lượng mưa từng kỳ của 42 trạm để ước tính nước tồn, độ sâu và vùng tròn quanh trạm; tự tạo/cập nhật điểm cùng vùng tránh, tự chuyển `receded` và kết thúc vùng tránh, không chờ admin duyệt. Đây là dự đoán, chưa phải đo ngập trực tiếp. |
| Tắc nghẽn đã xác minh | `trafficEvents` | Có, khi bật tính tắc nghẽn | Đoạn LineString do admin tạo thủ công và công bố; chưa kết thúc/xóa và đang trong khoảng hiệu lực. Crawler không tạo tắc nghẽn. |
| Dữ liệu thời gian thực trực tiếp | Chưa tích hợp | Không | Chưa có cảm biến độ sâu ngập, GPS, camera hoặc nhà cung cấp tốc độ trực tiếp. Snapshot mưa iHanoi là dữ liệu gần thời gian thực dùng làm đầu vào dự đoán, không phải phép đo ngập trực tiếp. |

Crawler bài báo chạy định kỳ mặc định mỗi 30 phút khi backend hoạt động, nhưng kết quả vẫn chỉ là `SourceArticle` chờ duyệt. Việc crawler tìm thấy một bài không tự tạo vùng ngập hoặc tự chặn đường. Luồng mưa iHanoi là luồng riêng và có thể tự tạo/cập nhật điểm dự đoán khi chạy monitor với `--auto-sync`.

Đồng bộ mô hình mưa tự tạo một `RoutingAvoidance` hình tròn có tâm tại trạm và bán kính do mô hình tính. Mỗi snapshot mới gia hạn hiệu lực vùng; mặc định nếu quá 20 phút không có dữ liệu mới thì vùng hết hạn. Khi độ sâu xuống ngưỡng nước rút, vùng tránh được kết thúc ngay. Người dùng vẫn phải bật tùy chọn tránh ngập để áp dụng overlay.

## Các collection MongoDB chính

- `sourceArticles`: bài nguồn ngập/cảnh báo ngập, trạng thái xử lý và trạng thái kiểm duyệt. Tắc nghẽn không lấy từ crawler mà do admin tự tạo và xác minh.
- `floodEvents`: sự kiện/địa điểm ngập do quản trị quản lý.
- `floodObservations`: lịch sử quan sát và trạng thái ngập/rút của sự kiện.
- `routingAvoidances`: polygon tránh ngập được duyệt, theo phương tiện và thời hạn rà soát.
- `trafficEvents`: đoạn tắc nghẽn, hướng ảnh hưởng, hệ số thời gian, phương tiện và khoảng hiệu lực.
- `floodReports`: báo cáo ngập do người dùng gửi.
- `users`: tài khoản và vai trò.
- `adminauditlogs`: nhật ký các request ghi dưới `/api/admin`, không lưu request body, JWT hay mật khẩu.

## Cài đặt

Yêu cầu Node.js 22, npm, Python 3.12 và MongoDB. Đây cũng là các phiên bản chính được CI sử dụng.

```powershell
npm.cmd install
npm.cmd install --prefix client
npm.cmd install --prefix server
Copy-Item client/.env.example client/.env
Copy-Item server/.env.example server/.env
```

Cấu hình `MONGODB_URI` và các biến cần thiết trong `server/.env`. Không commit tệp `.env`.

## Chạy phát triển

```powershell
npm.cmd run dev
```

- Web: `http://localhost:5173`
- API health: `http://localhost:5000/api/health`
- Router Python: `http://127.0.0.1:8777`

## Chạy production/demo ổn định

```powershell
npm.cmd start
```

`prestart:all` build frontend, sau đó supervisor Node khởi động đúng thứ tự router → API → web. Router phải trả `/api/info` trước khi API được mở; API phải trả `/api/health/ready` trước khi web được mở. Nếu router chết, supervisor tự khởi động lại theo `ROUTER_RESTART_LIMIT`; nếu API hoặc web chết, toàn bộ nhóm tiến trình dừng để process manager/Docker/PM2 khởi động lại sạch.

- Liveness API: `GET /api/health/live` — tiến trình Express còn sống.
- Readiness API: `GET /api/health/ready` — MongoDB đã kết nối và Python router/compact graph trả lời.
- Web production preview mặc định: `http://localhost:5173`.

Các biến `ROUTER_COMPACT_PATH`, `ROUTER_PORT`, `WEB_PORT`, `PYTHON_COMMAND` và giới hạn restart nằm trong `server/.env.example`. Khi tạo compact graph mới chỉ cần đổi biến môi trường, không sửa `package.json`.

MongoDB Atlas phải cho phép IP của máy triển khai trong Network Access; nếu Atlas từ chối kết nối, API không đạt readiness và supervisor chủ động không mở web.

## Crawler tin ngập

Chạy thử mà không lưu MongoDB:

```powershell
npm.cmd run crawl:flood --prefix server -- --source all --days 365 --limit 20 --max-pages 10
```

Thêm `--save` khi muốn upsert các bài phù hợp vào `sourceArticles`. URL là khóa chống nhập trùng; bài đã tồn tại không được tạo bản ghi thứ hai. Dù được lưu, bài vẫn phải được quản trị viên chấp nhận và dùng làm căn cứ tạo dữ liệu sự kiện chuẩn hóa.

Scheduler backend mặc định chạy crawler tin ngập mỗi 30 phút. Các biến cấu hình chính:

- `CRAWLER_SCHEDULER_ENABLED`
- `CRAWLER_INTERVAL_MINUTES`
- `CRAWLER_RUN_ON_START`
- `CRAWLER_DAYS`, `CRAWLER_LIMIT`, `CRAWLER_MAX_PAGES`
- `CRAWLER_FLOOD_SOURCES`

Scheduler có khóa trong tiến trình: nếu lượt trước chưa xong thì lượt mới bị bỏ qua, tránh hai lượt crawler chồng lên nhau trong cùng backend.

## Kiểm tra

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd test --prefix client
npm.cmd test --prefix server
py -3 -m unittest discover -s tools/routing-rules -p "test_*.py"
```

`npm.cmd test --prefix server` chạy cả test crawler và test nghiệp vụ backend trên MongoDB tạm biệt lập. Có thể chạy riêng bằng `npm.cmd run test:crawler --prefix server` hoặc `npm.cmd run test:business --prefix server`. Bộ test nghiệp vụ bao phủ xác thực, đặt lại mật khẩu, điểm ngập/quan sát, báo cáo được duyệt đồng thời, vùng tránh, tắc nghẽn, lọc overlay và dữ liệu API công khai.

### End-to-end một lệnh

```powershell
npm.cmd run test:e2e
```

Mặc định runner dùng tài khoản `ADMIN_EMAIL`/`ADMIN_PASSWORD` trong `server/.env`. Bộ E2E xuất JSON, HTML, ảnh desktop/mobile, trace/video lỗi và thời gian chạy. Xem yêu cầu database thử nghiệm và cách đọc bằng chứng tại [docs/E2E_TESTING.md](docs/E2E_TESTING.md).

Lần xác minh gần nhất ngày **22/12/2026** đạt **8/8 ca**, không có ca lỗi, bỏ qua hoặc flaky; thời gian chạy khoảng 122 giây. Bằng chứng cục bộ nằm trong `data/e2e-artifacts/2026-12-22T16-53-01-989Z/` (thư mục này không commit Git vì có dữ liệu sinh theo từng lần chạy).

## Trạng thái graph toàn Hà Nội

Runtime dùng compact graph tạo từ snapshot theo địa giới hành chính Hà Nội, OSM relation `1903516`:

- Dataset: `osm-94f40b3ca5e7da36`.
- Graph: `graph-ef713407364bb835`.
- Compact schema: `hanoi-compact-multimodal-0.1.0`.
- 1.046.120 node dùng chung và 2.255.937 cạnh duy nhất trong compact graph.
- Ba profile: `car`, `motorcycle`, `walking`.
- `strict_coverage_complete=true` cho cả ba profile trong metadata hiện tại.

`strict_coverage_complete=true` chỉ có nghĩa các trường hợp restriction/barrier chưa giải quyết đã được định vị hoặc xử lý theo chính sách thận trọng của mô hình. Nó không chứng minh dữ liệu OSM, biển báo hoặc điều kiện hiện trường hoàn toàn chính xác.

## Giới hạn hiện tại

- Phạm vi graph là địa giới Hà Nội theo snapshot OSM hiện hành; chất lượng tuyến vẫn phụ thuộc độ đầy đủ và độ mới của OSM.
- Tốc độ cơ sở là tham số nghiên cứu theo loại đường, không phải tốc độ đo trực tiếp.
- Traffic overlay dùng sự kiện do admin xác minh, chưa có dữ liệu GPS/cảm biến/camera thời gian thực.
- Crawler phụ thuộc cấu trúc và khả năng truy cập từng trang nguồn; kết quả trích xuất có thể thiếu hoặc sai vị trí và luôn cần duyệt.
- Polygon do admin tạo và hành lang tắc nghẽn phụ thuộc thao tác xác minh của quản trị viên. Polygon từ `rainfall_model` là hình tròn thực nghiệm quanh trạm, chưa xét DEM, lưu vực thoát nước hoặc công suất cống thực tế và cần được hiệu chỉnh bằng dữ liệu ngập quan sát.
