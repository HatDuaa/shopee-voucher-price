# AGENTS.md

## 1. Tổng quan dự án

**Shopee Voucher Price** là tiện ích mở rộng trình duyệt (Manifest V3) dành cho Microsoft Edge và Google Chrome, chạy trên `https://shopee.vn/*`. Extension đọc giá bán hiện tại hiển thị trên trang Shopee Việt Nam, tính giá sau khi áp mã giảm giá theo cấu hình người dùng lưu trong `chrome.storage.sync`, và hiển thị badge gọn nhẹ ngay cạnh giá.

Dự án ưu tiên **HTML/CSS/JS thuần, không cần bundler**, có thể **Load Unpacked** trực tiếp từ thư mục gốc repository và chạy kiểm thử bằng `node --test`.

## 2. Cấu trúc thư mục

```text
shopee-voucher-price/
├── AGENTS.md                 # Quy ước phát triển cho AI agent và cộng tác viên
├── LICENSE                   # Giấy phép MIT
├── README.md                 # Giới thiệu và hướng dẫn cài đặt nhanh
├── .editorconfig             # Chuẩn hóa định dạng file
├── package.json              # Script kiểm thử bằng Node built-in test runner
├── manifest.json             # (Phase 2) Cấu hình Manifest V3
├── docs/
│   ├── spec.md               # Đặc tả nghiệp vụ, công thức và edge cases
│   ├── architecture.md       # Kiến trúc MV3, schema storage, observer, selector
│   └── development.md        # Hướng dẫn Load Unpacked, test và bảo trì selector
├── assets/
│   └── icons/                # Icon PNG 16x16, 48x48, 128x128
├── src/
│   ├── shared/               # Hàm thuần dùng chung cho content script, popup và unit test
│   │   ├── config.js         # Hằng số mặc định, preset và chuẩn hóa cấu hình
│   │   └── voucher-math.js   # Parse giá VNĐ, tính giảm giá, format tiền VNĐ
│   ├── content/              # Content script + CSS gắn badge trên shopee.vn
│   │   ├── content.js        # Quét DOM, gắn/cập nhật badge, MutationObserver, SPA navigation
│   │   └── content.css       # Style cô lập cho badge và highlight ngân sách
│   └── popup/                # Giao diện cấu hình tiếng Việt
│       ├── popup.html
│       ├── popup.css
│       └── popup.js
└── tests/                    # Unit test bằng node:test cho src/shared/
```

## 3. Trách nhiệm từng module

- `src/shared/voucher-math.js`: Chỉ chứa **pure functions** (không phụ thuộc DOM hay `chrome.*`). Phụ trách parse giá đơn/khoảng giá VNĐ, tính giảm giá theo `%`, `maxCap`, `minOrder`, kiểm tra ngưỡng ngân sách và format số tiền VNĐ.
- `src/shared/config.js`: Định nghĩa `DEFAULT_CONFIG`, danh sách preset nhanh cho `maxDiscount`, và hàm `normalizeConfig` để ràng buộc kiểu dữ liệu và giá trị hợp lệ trước khi lưu hoặc tính toán.
- `src/content/content.js`: Tìm các node giá bán hiện tại theo chiến lược selector phân tầng, bỏ qua giá gốc gạch ngang và ngữ cảnh không hợp lệ, tính toán qua `ShopeeVoucherMath`, gắn/cập nhật badge có `data-*` marker, theo dõi DOM bằng `MutationObserver` + debounce và cập nhật live qua `chrome.storage.onChanged`.
- `src/content/content.css`: Chỉ style các class có tiền tố riêng `svp-` để tránh xung đột với CSS của Shopee.
- `src/popup/*`: Đọc/ghi cấu hình qua `chrome.storage.sync`, cung cấp preset nhanh và phản hồi trạng thái lưu tức thì.

## 4. Quy ước code

- Dùng JavaScript (ES2020+), CSS và HTML thuần; không thêm bundler (Webpack/Vite/Rollup) hay dependency npm runtime nếu chưa có yêu cầu rõ ràng.
- File trong `src/shared/` dùng pattern UMD gọn nhẹ gắn vào `module.exports` (cho Node `node --test`) và `globalThis` (cho content script và popup).
- Toàn bộ logic tính toán, parse chuỗi và chuẩn hóa cấu hình phải là hàm thuần đặt trong `src/shared/` để test tự động được.
- Định dạng theo `.editorconfig`: UTF-8, LF, thụt lề 2 khoảng trắng, không để khoảng trắng thừa cuối dòng.
- Giao diện người dùng (popup, tooltip, label badge, README, docs) viết bằng tiếng Việt rõ ràng, súc tích.

## 5. Quy ước an toàn DOM & React hydration trên Shopee

Shopee sử dụng React/SPA render động và thường xuyên re-render khi cuộn trang, lọc hoặc đổi phân loại hàng. Vì vậy bắt buộc tuân thủ:

1. **Không sửa đổi text node giá gốc** và không bọc (wrap) lại node giá của Shopee vào thẻ cha mới.
2. **Chỉ chèn element riêng** (ví dụ `<span class="svp-badge" data-svp-badge="true">`) ở vị trí an toàn bên cạnh container giá (hoặc ngay sau phần tử giá) và gán `data-svp-*` để theo dõi trạng thái.
3. **Chống nhân bản badge (idempotent)**: Trước khi tạo badge mới cho một anchor giá, luôn kiểm tra badge hiện có gắn với anchor/container đó; nếu đã có thì cập nhật text/class tại chỗ, không tạo thêm. Lưu khóa tính toán (`data-svp-key`) để bỏ qua ghi DOM khi không có gì thay đổi.
4. **Chống vòng lặp `MutationObserver`**: Bỏ qua mọi mutation phát sinh bên trong `[data-svp-badge="true"]` hoặc chỉ do attribute `data-svp-*` / class `svp-*` của extension gây ra.
5. **Làm sạch khi tắt extension hoặc dữ liệu không còn hợp lệ**: Khi `enabled = false` hoặc node không còn chứa giá hợp lệ, gỡ badge và class highlight do extension gắn vào.
6. **Không phá layout card/PDP**: Badge gọn, `white-space: nowrap`, xuống dòng hợp lý trên card hẹp, không dùng CSS reset toàn cục.

## 6. Quy trình kiểm thử & xác minh

### Unit test

```bash
npm test
```

- Sử dụng `node:test` và `node:assert/strict` (có sẵn trong Node >= 20).
- Mọi thay đổi trong `src/shared/` phải kèm unit test mới hoặc cập nhật test tương ứng trong `tests/`.

### Kiểm thử thực tế bằng `chrome-devtools` MCP

Khi cần kiểm tra selector hoặc verify trực tiếp trên Shopee Việt Nam:

1. Dùng `list_pages` để xem trình duyệt có đang mở tab `shopee.vn` hay không.
2. Kiểm tra DOM thực tế trên trang tìm kiếm (`/search?...`) và trang chi tiết sản phẩm (`/...-i.<shopId>.<itemId>`), bao gồm lúc click đổi **Phân loại hàng** và cuộn tải thêm kết quả.
3. Kiểm tra các tiêu chí:
   - Badge chỉ gắn vào giá bán hiện tại, không gắn nhầm giá gốc gạch ngang (`line-through` / `<del>`).
   - Không có badge bị nhân bản khi re-render hoặc đổi phân loại nhiều lần.
   - Đổi cấu hình trong popup cập nhật live không cần F5.
   - Layout thẻ sản phẩm và khu vực giá PDP không bị tràn hay lệch nặng.

Lưu ý: Nếu cần truy cập extension API qua MCP (`install_extension`, `trigger_extension_action`), MCP server cần chạy với cờ `--categoryExtensions`.

## 7. Quy tắc commit

- Sử dụng **Conventional Commits**:
  - `chore:` khởi tạo cấu trúc, cấu hình, tài liệu nền tảng
  - `feat:` thêm tính năng mới
  - `fix:` sửa lỗi tính toán, selector hoặc UI
  - `docs:` cập nhật tài liệu
  - `test:` bổ sung hoặc chỉnh sửa test
  - `refactor:` tái cấu trúc không đổi hành vi
- Không commit `node_modules/`, `.env`, file build/zip tạm hoặc dữ liệu phiên duyệt web cá nhân.
- Đảm bảo `npm test` pass trước khi commit các thay đổi mã nguồn.
