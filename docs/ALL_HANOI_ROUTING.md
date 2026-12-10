# Dữ liệu và định tuyến toàn Hà Nội

Nhánh `allhanoi` dùng địa giới hành chính Hà Nội từ OSM relation `1903516`, thay cho khung khảo sát nhỏ ở trung tâm.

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

Mỗi lần chạy tạo một thư mục có timestamp. Chọn thư mục hoàn tất mới nhất làm `<snapshot>`.

## 2. Dựng graph

```powershell
$env:PYTHONUTF8='1'
py -3 tools/routing-rules/build_graph.py `
  --snapshot data/osm-survey-allhanoi/<snapshot> `
  --at '2026-12-10T09:30:00+07:00' `
  --scope study `
  --output data/routing-graph-allhanoi
```

Sau khi dựng lại, cập nhật hai đường dẫn `--graph` và `--snapshot` trong script `dev` của `package.json`.

Graph đang được ứng dụng sử dụng:

- Snapshot: `data/osm-survey-allhanoi/20261210T030532659546Z`
- Graph: `data/routing-graph-allhanoi/20261210T101313805324Z`

## 3. Chạy ứng dụng

```powershell
npm run dev
```

Graph toàn Hà Nội lớn nên lần khởi động router đầu tiên lâu hơn đáng kể. Sau khi graph nằm trong RAM, phép tìm tuyến nội đô thử nghiệm mất dưới một giây trên máy phát triển hiện tại.

Script `dev` dùng `graph_viewer.py --runtime`: dịch vụ mở cổng sau khi xác minh snapshot và chỉ nạp profile ô tô, xe máy hoặc đi bộ khi được yêu cầu lần đầu. Không dùng chế độ inspection mặc định để chạy web toàn Hà Nội vì chế độ đó nạp cả ba graph và tính lại component membership.

## Kết quả lần dựng hiện tại

- Snapshot: `osm-3bb8ada7a8708114`, 1.287.547 phần tử OSM duy nhất.
- Ô tô: 866.853 node, 1.768.935 cạnh có chi phí thời gian.
- Xe máy: 900.639 node, 1.859.031 cạnh có chi phí thời gian.
- Đi bộ: 1.039.015 node, 2.235.164 cạnh có chi phí thời gian.
- Tuyến thử nội đô dài 3,28 km: tìm kiếm 0,156 giây sau khi graph đã được nạp.

`strict_coverage_complete` hiện vẫn là `false` vì còn quan hệ hạn chế rẽ và barrier chưa định vị đầy đủ. Đây là cảnh báo chất lượng dữ liệu, không phải lỗi tải thiếu hình học đường.
