# Shopee Voucher Price

Extension cho Microsoft Edge / Google Chrome (Manifest V3) giúp tự động tính, so sánh và hiển thị **giá sau khi áp mã giảm giá** ngay trên Shopee Việt Nam (`https://shopee.vn/*`).

## Tính năng chính

- **Danh sách nhiều mã giảm giá trong popup**: Tự tạo, sửa, xóa, bật/tắt cả mã **giảm theo %** (có `giảm tối đa` `0` = không giới hạn) và **giảm thẳng VNĐ**, kèm điều kiện `đơn tối thiểu`.
- **Tự chọn mã lợi nhất & hiện tên mã trên badge**: Thẻ sản phẩm và trang chi tiết sản phẩm (PDP) hiển thị trực tiếp tên mã đang áp và giá sau giảm.
- **Bảng so sánh mã trên trang sản phẩm (PDP)**: Bấm nút `So sánh N mã ▾` ngay cạnh badge để xổ xuống danh sách toàn bộ mã xếp theo giá tốt nhất.
- **Tự đọc "Mã giảm giá của Shop" công khai trên PDP**: Quét các thẻ/popover mã giảm của shop đang hiển thị trên DOM trang sản phẩm (có tùy chọn bật/tắt) và gộp chung vào bảng so sánh; tự bỏ qua thông báo giao trễ, hoàn xu và freeship.
- Hỗ trợ cả **giá đơn** (`1.649.000₫`) và **khoảng giá** (`1.649.000₫ - 2.750.000₫`), tự cập nhật khi đổi **Phân loại hàng** hoặc cuộn tải thêm sản phẩm.
- Tùy chọn **highlight xanh** khi giá sau giảm nhỏ hơn hoặc bằng **ngân sách mục tiêu**.
- Lưu đồng bộ qua `chrome.storage.sync` và áp dụng trực tiếp không cần F5; tự động nâng cấp dữ liệu từ bản v1 (1 công thức) sang danh sách mã v2.

## Cài đặt nhanh (Load Unpacked)

1. Mở `edge://extensions` (Microsoft Edge) hoặc `chrome://extensions` (Google Chrome).
2. Bật **Developer mode** / **Chế độ nhà phát triển**.
3. Chọn **Load unpacked** / **Tải tiện ích đã giải nén** và trỏ tới thư mục gốc của repo này.
4. Truy cập `https://shopee.vn` và bấm vào icon extension để quản lý danh sách mã giảm giá.

## Kiểm thử

```bash
npm test
```

## Tài liệu

- [Đặc tả tính năng (`docs/spec.md`)](docs/spec.md)
- [Kiến trúc kỹ thuật (`docs/architecture.md`)](docs/architecture.md)
- [Hướng dẫn phát triển & cập nhật selector (`docs/development.md`)](docs/development.md)
- [Quy ước làm việc cho agent (`AGENTS.md`)](AGENTS.md)

## Giấy phép

Phát hành theo giấy phép [MIT](LICENSE).
