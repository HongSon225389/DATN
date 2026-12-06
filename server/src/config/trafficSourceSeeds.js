// Các URL nguồn chính thức đã được xác minh nhưng không còn xuất hiện trong
// sitemap tin mới của VOV. Danh mục này chỉ bổ sung bước khám phá URL; nội dung
// vẫn luôn được crawler tải trực tiếp từ trang nguồn và lọc lại.
const VOV_TRAFFIC_SEEDS = [
  "https://vovgiaothong.vn/newsaudio/ach-tac-vanh-dai-25--nguyen-trai-bat-hop-ly-trong-to-chuc-d57143.html",
  "https://vovgiaothong.vn/newsaudio/ha-noi-quyet-liet-thao-go-cac-diem-nghen-keo-giam-un-tac-d56177.html",
  "https://vovgiaothong.vn/newsaudio/ha-noi-dang-bi-nen-chat-muon-tim-loi-thoat-d50456.html",
  "https://vovgiaothong.vn/newsaudio/ha-noi-sap-van-hanh-36-man-hinh-led-thong-bao-un-tac-ngap-ung-tai-cac-nut-giao-d53853.html",
  "https://vovgiaothong.vn/newsaudio/so-xay-dung-ha-noi-bo-lan-dung-khan-cap-vanh-dai-3-co-the-tao-them-nut-that-co-chai-d55782.html",
  "https://vovgiaothong.vn/newsaudio/ha-noi-chu-dong-xu-ly-51-diem-nghen-ve-un-tac-giao-thong-d49771.html",
  "https://vovgiaothong.vn/newsaudio/xen-dai-phan-cach-mo-rong-duong-nut-giao-thong-phia-nam-ha-noi-bot-un-tac-d55935.html",
  "https://vovgiaothong.vn/newsaudio/ha-noi-tap-trung-giai-quyet-un-tac-tai-cong-trinh-trong-diem-d51987.html",
  "https://vovgiaothong.vn/newsaudio/can-can-nhac-ky-viec-xen-via-he-de-giam-un-tac-d56681.html",
  "https://vovgiaothong.vn/newsaudio/trung-tam-du-lieu-giao-thong-thong-nhat-khi-du-lieu-di-theo-hanh-trinh-d55625.html",
  "https://vovgiaothong.vn/news/ha-noi-phan-luong-tu-som-giam-ap-luc-tai-nut-giao-nuoc-ngam-va-co-linh-ngay-cuoi-nghi-le-d54990.amp",
  "https://vovgiaothong.vn/news/ngay-dau-ky-nghi-le-giao-thong-on-dinh-d54915.amp",
  "https://vovgiaothong.vn/newsaudio/khong-the-cham-hon-ha-noi-bat-dau-tu-nhung-ngay-cuoi-tuan-xanh-d52141.html",
  "https://vovgiaothong.vn/newsaudio/giai-bai-toan-un-tac-nhung-khong-duoc-xem-nhe-an-toan-d56272.html",
  "https://vovgiaothong.vn/newsaudio/ha-noi-quyet-liet-xu-ly-vi-pham-trat-tu-do-thi-tai-phuong-hoang-liet-d48263.html",
  "https://vovgiaothong.vn/news/them-doi-mat-giup-nguoi-dan-tranh-un-tac-d53972.amp",
  "https://vovgiaothong.vn/news/ha-noi-tu-09-10-dieu-chinh-giao-thong-tren-vanh-dai-1-doan-hoang-cau--voi-phuc-d55913.amp",
  "https://vovgiaothong.vn/news/ha-noi-phat-nguoi-hon-4000-truong-hop-vi-pham-trat-tu-an-toan-giao-thong-trong-1-tuan-qua-camera-ai-d55637.amp",
];

export { VOV_TRAFFIC_SEEDS };
