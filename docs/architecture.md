# Kiến trúc kỹ thuật (Architecture)

## 1. Tổng quan Manifest V3

Extension chọn kiến trúc tối giản, **không bundler, không background service worker**:

- **Permissions**: Chỉ yêu cầu `storage` (dùng `chrome.storage.sync`). Không yêu cầu `tabs`, `scripting` hay `host_permissions` dư thừa.
- **Content scripts**: Khai báo trực tiếp trên `https://shopee.vn/*`, chạy tại `document_idle`, nạp theo thứ tự:
  1. `src/shared/config.js`
  2. `src/shared/voucher-math.js`
  3. `src/content/content.js`
  4. CSS: `src/content/content.css`
- **Popup action**: `src/popup/popup.html` nạp cùng `src/shared/config.js`, `src/shared/voucher-math.js` và `src/popup/popup.js`.

Lợi ích:
- Không phụ thuộc bước build (Load Unpacked ngay).
- `src/shared/*` dùng pattern UMD gọn nhẹ nên hoạt động đồng thời trên Content Script, Popup và Node.js (`node --test`).
- Bề mặt quyền hạn nhỏ nhất có thể.

```mermaid
flowchart LR
  Popup["Popup UI (src/popup)"] -->|"chrome.storage.sync.set"| Storage[("chrome.storage.sync")]
  Storage -->|"chrome.storage.onChanged"| Content["Content Script (src/content)"]
  Content -->|"Gọi hàm thuần"| Shared["Shared Logic (src/shared)"]
  Popup -->|"Gọi hàm thuần"| Shared
  Content -->|"Chèn / cập nhật .svp-badge"| DOM["Shopee VN DOM"]
```

## 2. Schema cấu hình (`chrome.storage.sync`)

Lưu dưới key gốc `svpConfig` (hoặc các key phẳng thống nhất trong một object):

```json
{
  "enabled": true,
  "discountPercent": 20,
  "maxDiscount": 0,
  "minOrder": 0,
  "targetBudget": 0
}
```

Ràng buộc chuẩn hóa qua `normalizeConfig(raw)`:

| Trường | Kiểu | Mặc định | Ràng buộc |
| --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | Ép kiểu boolean (`true` nếu `undefined`) |
| `discountPercent` | `number` | `20` | `0 <= x <= 100` |
| `maxDiscount` | `number` | `0` | Số nguyên `>= 0` (`0` = không giới hạn) |
| `minOrder` | `number` | `0` | Số nguyên `>= 0` |
| `targetBudget` | `number` | `0` | Số nguyên `>= 0` (`0` = tắt highlight) |

Hằng số preset cho `maxDiscount`:

- `0` → `Không GH`
- `100000` → `100k`
- `300000` → `300k`
- `500000` → `500k`
- `1000000` → `1tr`

## 3. Giao tiếp cập nhật live giữa Popup và Content Script

1. Khi người dùng thay đổi bất kỳ ô nhập / nút preset / công tắc nào trong popup, `popup.js` chuẩn hóa cấu hình và ghi vào `chrome.storage.sync.set({ svpConfig: nextConfig })`.
2. Mọi tab `https://shopee.vn/*` đang mở đều lắng nghe `chrome.storage.onChanged` (với `areaName === 'sync'` và thay đổi ở `svpConfig`).
3. Content script nhận cấu hình mới:
   - Nếu `enabled === false`: gỡ toàn bộ badge `[data-svp-badge="true"]` và class highlight `svp-budget-hit`.
   - Nếu `enabled === true`: tính lại và cập nhật toàn bộ node giá hiện đang có trên trang mà không cần reload (F5).

## 4. Cơ chế `MutationObserver`, debounce và SPA navigation

- **Quét ban đầu**: Chạy ngay sau khi tải cấu hình từ `chrome.storage.sync`.
- **MutationObserver**: Theo dõi `document.body` với `{ childList: true, subtree: true, characterData: true }`.
  - Lọc bỏ mutation xảy ra bên trong `[data-svp-badge="true"]` hoặc node vừa được chính extension chỉnh sửa để ngăn vòng lặp vô hạn.
  - Đưa yêu cầu quét vào hàng đợi **debounce** (khoảng `150ms`) kết hợp gộp nhịp để tránh giật khi cuộn trang hoặc React batch update.
- **Theo dõi SPA navigation**: Kiểm tra thay đổi `location.href` định kỳ nhẹ hoặc khi mutation diễn ra (kèm hook an toàn qua event `popstate`/`hashchange`). Khi URL đổi (chuyển sang PDP khác hoặc từ khóa tìm kiếm mới), dọn badge mồ côi và lên lịch quét lại.

## 5. Chiến lược selector trên Shopee VN

Vì Shopee thường xuyên đổi class hash (CSS modules / obfuscated class), chiến lược nhận diện giá áp dụng **3 lớp bảo vệ**:

1. **Lớp 1 — Selector ngữ cảnh ưu tiên (đã đối chiếu DOM thực tế trên `shopee.vn`)**:
   - Trang chi tiết sản phẩm (PDP): khung giá chính `<section aria-live="polite">`; chọn node con hiển thị không gạch ngang có `fontSize` lớn nhất (parse khớp chặt giá đơn hoặc khoảng giá).
   - Thẻ sản phẩm tìm kiếm / danh mục / đề xuất: `a[href*="-i."] [data-testid="a11y-label"][aria-label="promotion price"]` (lấy `parentElement` làm khung giá bán hiện tại).
   - Highlight ngân sách trên card: kiểm tra `getComputedStyle(link).display === 'contents'`; nếu đúng thì gắn `.svp-budget-hit` lên `link.firstElementChild` (khung nền trắng hiển thị của card) thay vì thẻ `<a>` để viền `outline` hiển thị đúng.
   - Dự phòng khi Shopee bỏ `aria-label="promotion price"`: quét `.text-shopee-primary` bên trong `a[href*="-i."]` không gạch ngang và khớp `parsePriceText`.
2. **Lớp 2 — Ghép text từ node bị tách & kiểm tra kiểu giá**:
   - Đọc text đã chuẩn hóa từ container giá (hỗ trợ cả `<span>₫</span><span>1.649.000</span>` và khoảng giá có `-`).
   - Bỏ qua các element nằm trong `<del>`, `<s>`, `<strike>`, có `computedStyle.textDecorationLine` chứa `line-through`.
   - Bỏ qua container chứa từ khóa ngữ cảnh sai (`đã bán`, `sold`, `xu`, `tháng`, `trả góp`, `giảm`, `hoàn`, `phí vận chuyển`, `voucher`, `mã giảm`).
3. **Lớp 3 — Gắn badge không xâm lấn & chống nhân bản**:
   - Mỗi anchor giá chỉ đi kèm tối đa 1 badge `<span class="svp-badge" data-svp-badge="true">`.
   - So sánh `data-svp-key` (ghép từ giá gốc parse được + cấu hình hiện tại). Nếu khớp thì không đụng DOM.
   - Khi React thay thế nội dung trong anchor hoặc container cha, kiểm tra badge mồ côi hoặc badge trùng lặp trong cùng container để loại bỏ bản thừa.
   - Giá trị selector chi tiết được gom tập trung trong một object cấu hình `SELECTORS` ở đầu `src/content/content.js` để dễ cập nhật khi Shopee đổi giao diện.

## 6. Bảo mật và quyền riêng tư

- Không gửi bất kỳ dữ liệu duyệt web, giá cả hay cấu hình nào ra máy chủ bên ngoài.
- Không sử dụng `innerHTML` với dữ liệu lấy từ DOM Shopee (chỉ dùng `textContent` và `createElement`).
- Chỉ dùng `chrome.storage.sync` cục bộ của trình duyệt.
