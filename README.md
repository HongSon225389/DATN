# Hanoi Flood Routing

Hệ thống bản đồ và tìm đường tại Hà Nội, có khả năng so sánh tuyến cơ sở với tuyến tránh các vùng ngập đã được quản trị viên xác nhận.

## Thành phần

- `client/`: giao diện React/Vite cho người dùng và quản trị viên.
- `server/`: REST API Express, xác thực và dữ liệu MongoDB.
- `tools/osm-survey/`: phân tích dữ liệu OpenStreetMap đã tải.
- `tools/routing-rules/`: dựng graph theo phương tiện và dịch vụ tìm đường Python.
- `data/`: snapshot OSM, graph và dữ liệu phục vụ demo cục bộ.

## Luồng tìm đường

1. Giao diện gọi `GET /api/routing` qua `routingService.findRoute`.
2. `routingController.getRoute` kiểm tra tham số và chuyển yêu cầu tới dịch vụ Python.
3. `graph_viewer.py` chọn graph theo phương tiện và gọi `Router.route_edges`.
4. Khi `avoid_flood=false`, hệ thống tìm đường trực tiếp trên graph gốc.
5. Khi `avoid_flood=true`, API đọc các vùng tránh đang hoạt động trong MongoDB, gửi GeoJSON sang `/api/route-with-flood`, loại các cạnh giao vùng ngập và chạy lại cùng thuật toán.

Hiện tại hệ thống **chưa tích hợp dữ liệu tắc nghẽn giao thông thời gian thực**. Không nên mô tả tuyến đang phản ánh ùn tắc cho đến khi mô hình và lớp phủ giao thông được triển khai.

## Dữ liệu MongoDB chính

- `sourcearticles`: bài viết thu thập tự động, chờ quản trị viên kiểm duyệt.
- `floodevents`: điểm/sự kiện ngập đã tạo.
- `floodobservations`: các lần quan sát hoặc cập nhật tình trạng ngập.
- `routingavoidances`: vùng tránh được dùng khi tìm đường tránh ngập.
- `floodreports`: báo cáo do người dùng gửi.
- `users`: tài khoản và vai trò.

## Cài đặt

Yêu cầu Node.js, npm, Python 3 và MongoDB.

```powershell
npm install
npm install --prefix client
npm install --prefix server
Copy-Item client/.env.example client/.env
Copy-Item server/.env.example server/.env
```

Cấu hình `MONGODB_URI` và các biến cần thiết trong `server/.env`. Không commit tệp `.env`.

## Chạy phát triển

```powershell
npm run dev
```

- Web: `http://localhost:5173`
- API health: `http://localhost:5000/api/health`
- Router Python: cổng `8777` theo script gốc

Lệnh `npm run dev` đang dùng các snapshot cụ thể trong `package.json`. Khi dựng graph mới, cần cập nhật đường dẫn graph và snapshot tại đó.

## Thu thập bài viết ngập

Chạy thử mà không ghi MongoDB:

```powershell
npm run crawl:flood --prefix server -- --source all --days 365 --limit 20 --max-pages 10
```

Thêm `--save` khi đã kiểm tra kết quả và muốn lưu các bài phù hợp. Bài crawler chỉ là dữ liệu nguồn chờ duyệt; nó không tự trở thành vùng tránh tìm đường.

## Thu thập bài viết ùn tắc

Xuất dữ liệu thô để đọc mẫu, chưa ghi MongoDB:

```powershell
npm run crawl:traffic --prefix server -- --source vov --days 365 --limit 20 --output ../data/traffic-articles.json
```

Crawler hợp nhất sitemap, trang chuyên mục và danh mục URL nguồn chính thức đã xác minh. Terminal mặc định chỉ in thông tin tóm tắt; thêm `--verbose` nếu cần in cả nội dung. Có thể truyền một hoặc nhiều `--url` để kiểm tra bài cụ thể. Chỉ thêm `--save` sau khi đọc tệp xuất và xác nhận chất lượng. Các bản ghi này vẫn là `SourceArticle` chờ duyệt, chưa phải `TrafficEvent` và chưa ảnh hưởng tới kết quả tìm đường.

## Kiểm tra

```powershell
npm run lint
npm run build
npm test --prefix server -- --runInBand
py -3 -m unittest discover -s tools/routing-rules -p "test_*.py"
```

## Giới hạn hiện tại

- Phạm vi demo phụ thuộc snapshot OSM và graph đang cấu hình, chưa phải toàn bộ Hà Nội.
- Dữ liệu crawler phụ thuộc cấu trúc và khả năng truy cập của từng trang nguồn.
- Bài viết cần được kiểm duyệt, xác định vị trí và tạo vùng tránh trước khi ảnh hưởng đến kết quả tìm đường.
- Chưa có lớp dữ liệu ùn tắc, tốc độ quan sát hay camera giao thông tự động.
