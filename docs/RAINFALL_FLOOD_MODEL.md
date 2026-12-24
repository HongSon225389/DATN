# Mô hình dự đoán ngập từ 42 trạm mưa iHanoi

> **Phạm vi kết luận:** đầu ra là vùng nguy cơ ngập dự đoán từ lượng mưa, không phải số đo độ sâu ngập trực tiếp. Tham số hiện tại phục vụ prototype và phải được hiệu chỉnh/đánh giá bằng dữ liệu ngập hiện trường trước khi dùng cho cảnh báo vận hành thực tế.

## Mục tiêu và phạm vi

Mô hình `ihanoi-rainfall-water-balance-v1` đọc chuỗi snapshot do `monitor-ihanoi-flood.js` thu thập và tính lượng nước tồn đọng tại từng trạm. Khi độ sâu dự đoán tại trạm vượt ngưỡng, mô hình dùng tọa độ trạm làm tâm và tạo một polygon hình tròn bao quanh trạm.

Mô hình có thể chạy ở hai chế độ: chỉ xuất GeoJSON để kiểm thử, hoặc tự tạo/cập nhật `FloodEvent`, `FloodObservation` và `RoutingAvoidance` đã công bố trong MongoDB mà không cần quản trị viên duyệt.

## Công thức

Với mỗi trạm và khoảng thời gian `Δt`:

```text
runoff_mm = rainfall_mm × runoff_coefficient

removed_mm =
  (drainage_rate_mm_h + infiltration_rate_mm_h) × Δt_hours

storage_mm(t) = max(
  0,
  storage_mm(t-1) + runoff_mm - removed_mm
)

estimated_depth_cm =
  storage_mm / ponding_area_ratio / 10
```

Giá trị mặc định:

| Tham số               | Giá trị | Ý nghĩa                                            |
| --------------------- | ------: | -------------------------------------------------- |
| `runoffCoefficient`   |    0,85 | 85% lượng mưa trở thành dòng chảy bề mặt           |
| `drainageRateMmH`     | 35 mm/h | Năng lực thoát nước giả định                       |
| `infiltrationRateMmH` |  3 mm/h | Khả năng thấm giả định                             |
| `pondingAreaRatio`    |    0,10 | Nước của lưu vực tập trung vào 10% diện tích trũng |
| `minimumFloodDepthCm` |   30 cm | Ngưỡng bắt đầu tạo vùng ngập quanh trạm            |
| `recededFloodDepthCm` |   10 cm | Xuống tới mức này thì tự ghi nhận nước đã rút      |
| `minimumObservationDepthChangeCm` | 2 cm | Chỉ ghi diễn biến mới khi độ sâu đổi đủ 2 cm |
| `minimumRadiusMeters` |   150 m | Bán kính ban đầu khi vừa đạt ngưỡng                |
| `radiusMetersPerDepthCm` | 20 m/cm | Mỗi cm vượt ngưỡng làm bán kính tăng thêm 20 m  |
| `maximumRadiusMeters` | 1.500 m | Giới hạn bán kính của một trạm                     |
| `circleSteps`         |      32 | Số cạnh dùng để xấp xỉ đường tròn GeoJSON          |
| `automaticAvoidanceReviewMinutes` | 20 phút | Vùng tránh tự hết hiệu lực nếu không có snapshot mới |
| `automaticAvoidanceVehicleTypes` | ô tô, xe máy, đi bộ | Phương tiện phải tránh vùng dự đoán tự động |

Các giá trị này phục vụ prototype và phải được hiệu chỉnh bằng quan trắc ngập, địa hình, mạng cống, hồ điều hòa và trạm bơm thực tế.

## Cách chạy

Monitor dữ liệu định kỳ:

```powershell
npm.cmd run monitor:ihanoi-flood --prefix server
```

Monitor và tự động ghi điểm ngập vào MongoDB:

```powershell
npm.cmd run monitor:ihanoi-auto-flood --prefix server
```

Lệnh này yêu cầu `MONGODB_URI` trong `server/.env`. Khi độ sâu tại trạm đạt từ 30 cm, hệ thống tự tạo và công bố một `FloodEvent` có mã cố định `HN-RAIN-STATION-{stationId}`, đồng thời tạo vùng tránh hình tròn tương ứng. Những lần chạy sau cập nhật sự kiện, bán kính và thời hạn vùng thay vì tạo trùng. Khi độ sâu giảm xuống 10 cm hoặc thấp hơn, hệ thống tự thêm quan sát `receded` và kết thúc vùng tránh ngay.

Tạo vùng ngập dự đoán:

```powershell
npm.cmd run model:ihanoi-flood --prefix server
```

Đầu ra mặc định:

- `server/tmp/ihanoi-predicted-flood.geojson`: các vùng tròn ngập dự đoán quanh trạm.
- `server/tmp/ihanoi-rainfall-model-report.json`: trạng thái cân bằng nước của 42 trạm.

Chạy với cấu hình riêng:

```powershell
node server/scripts/model-ihanoi-rainfall-flood.js `
  --input server/tmp/ihanoi-flood-monitor.ndjson `
  --config server/config/rainfall-flood-model.example.json `
  --output server/tmp/ihanoi-predicted-flood.geojson
```

## Dữ liệu giả dựa trên 42 trạm thật

Tạo fixture giữ nguyên ID, tên và tọa độ của 42 trạm từ snapshot iHanoi mới nhất, nhưng giả lập trạm 43 có lượng mưa từng kỳ `0 → 25 → 25 mm`, cách nhau 15 phút:

```powershell
npm.cmd run fixture:ihanoi-flood --prefix server
```

File được tạo tại `server/test/fixtures/ihanoi-rainfall-flood.synthetic.ndjson`. Chạy mô hình với fixture:

```powershell
node server/scripts/model-ihanoi-rainfall-flood.js `
  --input server/test/fixtures/ihanoi-rainfall-flood.synthetic.ndjson `
  --config server/config/rainfall-flood-model.example.json `
  --output server/tmp/ihanoi-predicted-flood.synthetic.geojson `
  --report server/tmp/ihanoi-rainfall-model-report.synthetic.json
```

Có thể chọn trạm và kịch bản mưa khác:

```powershell
node server/scripts/generate-ihanoi-rainfall-fixture.js `
  --station-id 52 `
  --rain-values 0,30,30 `
  --interval-minutes 15
```

## Ý nghĩa `display_value`

Dữ liệu thực tế cho thấy `display_value` là lượng mưa của từng kỳ đo: giá trị thường có dạng `0 → giá trị dương → 0` ở các snapshot cách nhau khoảng 5 phút. Mô hình vì vậy dùng trực tiếp `display_value` làm `intervalRainMm`, không còn nhánh bộ đếm mưa tích lũy.

## Tạo vùng ngập quanh trạm

Mỗi trạm được xét độc lập. Nếu `estimated_depth_cm < minimumFloodDepthCm`, trạm không sinh vùng ngập. Nếu đạt ngưỡng, bán kính được tính bằng:

```text
radius_m = min(
  maximumRadiusMeters,
  minimumRadiusMeters
    + (estimated_depth_cm - minimumFloodDepthCm)
      × radiusMetersPerDepthCm
)
```

Với cấu hình mặc định:

| Độ sâu dự đoán | Bán kính |
|---:|---:|
| Dưới 30 cm | Không tạo vùng |
| 30 cm | 150 m |
| 35 cm | 250 m |
| 40 cm | 350 m |
| 55 cm | 650 m |
| Rất lớn | Tối đa 1.500 m |

Polygon luôn chứa `station_id`, tên trạm, tọa độ tâm, bán kính, lượng mưa, lượng nước tồn và độ sâu dự đoán. Cách mở rộng hình tròn là giả định thực nghiệm, chưa mô tả hướng nước chảy. Để nâng cấp hình dạng vùng ngập cần:

1. DEM để xác định độ dốc và vùng trũng.
2. Ranh giới lưu vực thoát nước để thay vòng tròn bằng vùng lan truyền theo địa hình.
3. Công suất cống, hồ điều hòa và trạm bơm theo khu vực.
4. Dữ liệu mực nước sông/hồ và tình trạng vận hành bơm.
5. Các cặp dữ liệu lịch sử `(mưa, vị trí ngập, độ sâu, thời gian rút)` để hiệu chỉnh tham số.

## Luồng tự động

```text
42 trạm mưa → mô hình cân bằng nước
                         ↓
              depth >= 30 cm?
               ↓ có          ↓ không
     tự tạo/cập nhật       không tạo mới
     FloodEvent flooded
               ↓
       tự công bố lên API
               ↓
       depth <= 10 cm?
               ↓ có
     tự ghi trạng thái receded
```

Trên API/giao diện, bản ghi tự động mang nguồn `rainfall_model` và cần hiển thị là “Mô hình mưa iHanoi (dự đoán tự động)” để không bị hiểu nhầm thành báo cáo người dùng hoặc dữ liệu đã được admin xác minh.

Service đồng bộ tự tạo/cập nhật `FloodEvent`, `FloodObservation` và một `RoutingAvoidance` hình tròn cho mỗi trạm vượt ngưỡng. Tâm polygon là tọa độ trạm; bán kính dùng cùng công thức với GeoJSON dự đoán. Snapshot mới cập nhật hình học và gia hạn `reviewAt`; nếu không còn dữ liệu mới thì vùng tự hết hiệu lực. Khi độ sâu xuống `recededFloodDepthCm`, service ghi quan sát `receded` và kết thúc vùng tránh ngay.

`RoutingAvoidance` tự động có `sourceType=rainfall_model`, `stationId` của trạm và không gắn tài khoản admin. Chạy lại không tạo vùng trùng trong cùng đợt ngập. Khi người dùng bật tránh ngập, router dùng polygon này giống vùng admin đã xác minh, nhưng giao diện và tài liệu vẫn phải ghi rõ đây là dự đoán tự động.

## Kiểm định cần bổ sung

Để đánh giá độ chính xác khoa học, cần thu thập các cặp dữ liệu cùng thời điểm gồm lượng mưa tại trạm, vị trí ngập thực tế, độ sâu và thời gian nước rút. Từ đó tách tập hiệu chỉnh/tập kiểm định, đo tỷ lệ phát hiện đúng, cảnh báo sai, bỏ sót và sai số độ sâu; sau đó mới chốt `drainageRateMmH`, `pondingAreaRatio`, các ngưỡng và bán kính theo khu vực.
