# Hướng dẫn phát triển (Development Guide)

## 1. Yêu cầu môi trường

- Microsoft Edge hoặc Google Chrome (hỗ trợ Manifest V3).
- Node.js `>= 20` (khuyến nghị Node 22/24) để chạy unit test bằng `node --test`.

## 2. Cài đặt extension dạng Load Unpacked

### Trên Microsoft Edge

1. Mở `edge://extensions`.
2. Bật công tắc **Developer mode** (Chế độ nhà phát triển) ở thanh bên trái.
3. Nhấn **Load unpacked** (Tải tiện ích đã giải nén).
4. Chọn thư mục gốc repo: `shopee-voucher-price`.
5. (Tùy chọn) Ghim icon **Shopee Voucher Price** lên thanh công cụ để mở popup nhanh.

### Trên Google Chrome

1. Mở `chrome://extensions`.
2. Bật công tắc **Developer mode** (Chế độ nhà phát triển) ở góc trên bên phải.
3. Nhấn **Load unpacked** (Tải tiện ích đã giải nén).
4. Chọn thư mục gốc repo: `shopee-voucher-price`.

Sau mỗi lần sửa code trong `src/` hoặc `manifest.json`:
- Nhấn nút **Reload** trên thẻ extension tại `edge://extensions` hoặc `chrome://extensions`.
- Tải lại tab `https://shopee.vn` đang mở (chỉ bắt buộc khi sửa `src/content/*` hoặc `manifest.json`; đổi cấu hình trong popup thì không cần F5).

## 3. Chạy unit test

Extension không cần `npm install` để chạy test:

```bash
npm test
```

Lệnh trên thực thi `node --test` cho toàn bộ file `tests/*.test.js`.

## 4. Kiểm tra và cập nhật selector khi Shopee đổi giao diện

Shopee Việt Nam là ứng dụng React SPA và có thể thay đổi tên class CSS theo từng đợt deploy. Toàn bộ selector được gom tại hằng số `SELECTORS` trong `src/content/content.js`.

### Cách kiểm tra bằng DevTools thủ công

1. Mở một trang tìm kiếm (`https://shopee.vn/search?keyword=...`) và một trang chi tiết sản phẩm (`https://shopee.vn/...-i.<shopId>.<itemId>`).
2. Chuột phải vào giá bán hiện tại → **Inspect** (Kiểm tra).
3. Xác định:
   - Container bao toàn bộ một mức giá (lưu ý trường hợp `₫` và phần số nằm ở 2 thẻ con khác nhau).
   - Container giá gốc gạch ngang (`line-through` / `<del>`) để đảm bảo bộ lọc loại trừ nhận ra được.
   - Container thẻ sản phẩm trên trang tìm kiếm (`a[href*="-i."]`).
   - Vị trí chèn badge sao cho không phá flexbox/grid của card hoặc vùng giá PDP.
4. Cập nhật `SELECTORS` và/hoặc điều kiện lọc ngữ cảnh trong `src/content/content.js`.
5. Thử các thao tác:
   - Cuộn xuống để tải thêm sản phẩm mới.
   - Trên PDP, click chuyển đổi qua lại nhiều **Phân loại hàng** (kể cả phân loại có giá khác nhau và hết hàng).
   - Bật/tắt extension và thay đổi `% giảm`, `Giảm tối đa`, `Ngân sách mục tiêu` trong popup.

### Cách kiểm tra bằng `chrome-devtools` MCP

Nếu môi trường AI agent đang kết nối với Edge/Chrome qua `chrome-devtools` MCP:

1. Gọi `list_pages` để tìm tab `shopee.vn` đang mở.
2. Dùng `evaluate_script` để khảo sát cấu trúc HTML quanh giá bán hiện tại, giá gạch ngang và vùng phân loại hàng (tránh in toàn bộ HTML quá lớn).
3. Sau khi cập nhật selector, kiểm tra lại badge gắn đúng node, không lặp và đúng giá trị sau mã.

## 5. Xử lý sự cố thường gặp

- **Không thấy badge xuất hiện**:
  - Kiểm tra công tắc extension trong popup đang bật.
  - Xác nhận URL tab khớp `https://shopee.vn/*`.
  - Mở Console (F12) xem có lỗi JS hay Shopee vừa đổi cấu trúc DOM khiến selector không khớp không.
- **Badge xuất hiện nhầm chỗ (giá gốc hoặc nhãn khuyến mãi)**:
  - Inspect phần tử đó để lấy class/cấu trúc đặc trưng, bổ sung vào danh sách loại trừ trong `src/content/content.js` và cập nhật `docs/architecture.md` nếu cần.
- **Icon extension không hiển thị**:
  - Đảm bảo 3 file `assets/icons/icon-16.png`, `icon-48.png`, `icon-128.png` tồn tại và khớp đường dẫn khai báo trong `manifest.json`.
