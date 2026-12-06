# Giao diện Hanoi Flood Routing

Ứng dụng React/Vite cung cấp bản đồ ngập, biểu mẫu tìm đường và các màn hình quản trị bài crawler, điểm ngập, báo cáo và người dùng.

## Chạy cục bộ

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Mặc định Vite chạy tại `http://localhost:5173`. API và dịch vụ router phải được chạy riêng hoặc khởi động đồng thời bằng `npm run dev` tại thư mục gốc dự án.

## Kiểm tra

```powershell
npm run lint
npm run build
```

Frontend chỉ thu thập tham số và trình bày kết quả. Thuật toán tìm đường, quy tắc phương tiện và xử lý vùng ngập nằm ở backend cùng `tools/routing-rules/`.
