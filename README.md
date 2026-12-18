# Shopee Voucher Price

Extension cho Microsoft Edge / Google Chrome (Manifest V3) giúp tự động tính và hiển thị **giá sau khi áp mã giảm giá** ngay trên Shopee Việt Nam (`https://shopee.vn/*`).

## Tính năng chính

- Tự động tính giá sau mã giảm theo công thức `% giảm`, `giảm tối đa` (`0` = không giới hạn) và `đơn tối thiểu`.
- Hỗ trợ cả **giá đơn** (`1.649.000₫`) và **khoảng giá** (`1.649.000₫ - 2.750.000₫`).
- Hoạt động trên **trang tìm kiếm / danh sách** và **trang chi tiết sản phẩm** (tự cập nhật khi đổi **Phân loại hàng** hoặc cuộn tải thêm sản phẩm).
- Không ghi đè hay sửa text node gốc của Shopee; chỉ gắn badge riêng ngay cạnh giá hiện tại.
- Tùy chọn **highlight xanh** khi giá sau giảm nhỏ hơn hoặc bằng **ngân sách mục tiêu**.
- Giao diện popup tiếng Việt gọn nhẹ, kèm nút preset nhanh cho mức giảm tối đa (`Không GH`, `100k`, `300k`, `500k`, `1tr`), lưu đồng bộ qua `chrome.storage.sync` và áp dụng ngay không cần F5.

## Cài đặt nhanh (Load Unpacked)

1. Mở `edge://extensions` (Microsoft Edge) hoặc `chrome://extensions` (Google Chrome).
2. Bật **Developer mode** / **Chế độ nhà phát triển**.
3. Chọn **Load unpacked** / **Tải tiện ích đã giải nén** và trỏ tới thư mục gốc của repo này.
4. Truy cập `https://shopee.vn` và bấm vào icon extension để điều chỉnh thông số mã giảm giá.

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
