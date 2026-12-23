# Demo baseline và có tắc nghẽn

> **Kịch bản thí nghiệm.** Demo file tĩnh này được giữ để kiểm tra thuật toán; ứng dụng hiện lấy `TrafficEvent` đã công bố từ MongoDB qua Express.

Demo giữ nguyên điểm đi, điểm đến, graph, phương tiện và trọng số thời gian.
Một sự kiện tắc nghẽn giả lập được đặt trên cạnh thuộc tuyến baseline và làm tăng
chi phí thời gian, không xóa hoặc cấm cạnh.

```powershell
py -3 tools/routing-rules/traffic_routing_demo.py `
  --graph data/routing-graph/b1-assumption/20261118-163242-738/20261118T093245067576Z `
  --output data/traffic-routing-demo
```

Mỗi lần chạy tạo một thư mục chứa:

- `baseline.json` và `baseline.geojson`;
- `with-traffic.json` và `with-traffic.geojson`;
- `traffic-event.synthetic.geojson`;
- `traffic-overlay.json`;
- `comparison.json` và `comparison.csv`.

`comparison.json` là bằng chứng chính: hai lần chạy dùng cùng tọa độ, đồng thời
ghi nhận tuyến có đổi hay không, số cạnh bị áp hệ số, chênh lệch quãng đường và
chênh lệch thời gian.

Đây là dữ liệu giả lập phục vụ kiểm thử thuật toán, không phải thông báo tắc
nghẽn thực tế.
