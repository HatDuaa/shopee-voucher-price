# Đặc tả tính năng (Specification)

## 1. Mục tiêu

**Shopee Voucher Price** tự động đọc giá bán hiện tại trên Shopee Việt Nam (`https://shopee.vn/*`), tính giá sau khi áp mã giảm giá theo cấu hình người dùng và hiển thị ngay cạnh giá gốc để dễ so sánh nhanh khi tìm kiếm hoặc chọn phân loại sản phẩm.

## 2. Công thức tính giá sau mã

Đầu vào cho mỗi mức giá `price` (số nguyên dương, đơn vị VNĐ):

- `discountPercent` (`pct`): phần trăm giảm giá (`0` đến `100`, cho phép số thập phân, mặc định `20`).
- `maxDiscount` (`maxCap`): mức giảm tối đa tính theo VNĐ (số nguyên `>= 0`, mặc định `0`). **`maxCap = 0` có nghĩa là không giới hạn mức giảm.**
- `minOrder` (`minOrder`): giá trị đơn tối thiểu để mã có hiệu lực (số nguyên `>= 0`, mặc định `0`).

Quy tắc tính:

1. Nếu `price < minOrder` hoặc `pct <= 0`:
   - Mã **không áp dụng** (`applied = false`).
   - `discountAmount = 0`, `finalPrice = price`.
2. Nếu `price >= minOrder` và `pct > 0`:
   - `rawDiscount = (price * pct) / 100`.
   - Nếu `maxCap > 0`: `discountAmount = Math.min(rawDiscount, maxCap)`.
   - Nếu `maxCap === 0`: `discountAmount = rawDiscount`.
   - Làm tròn số tiền giảm / giá sau giảm về đồng VNĐ (`Math.round`), đảm bảo `0 <= finalPrice <= price`.
   - Gợi ý tính chuẩn: `discountAmount = Math.round(rawDiscountOrCapped)` và `finalPrice = Math.max(0, price - discountAmount)` để nhất quán giữa số hiển thị giảm và giá cuối.
   - Đánh dấu `capped = maxCap > 0 && rawDiscount > maxCap`.

Ví dụ kiểm chứng:

| Giá gốc | `% giảm` | Giảm tối đa | Đơn tối thiểu | Trạng thái | Giá sau mã |
| ---: | ---: | ---: | ---: | --- | ---: |
| `1.000.000₫` | `20%` | `0` (không GH) | `0` | Áp dụng | `800.000₫` |
| `1.000.000₫` | `20%` | `100.000` | `0` | Áp dụng (chạm trần) | `900.000₫` |
| `400.000₫` | `20%` | `100.000` | `500.000` | Chưa đủ đơn tối thiểu | `400.000₫` |
| `2.750.000₫` | `15%` | `300.000` | `1.000.000` | Áp dụng (chạm trần) | `2.450.000₫` |

## 3. Parse và xử lý khoảng giá VNĐ

- Định dạng giá đơn phổ biến trên Shopee VN:
  - `₫1.649.000`, `1.649.000₫`, `1.649.000 đ`, `1.649.000đ`
  - Giá bị tách thành nhiều text/element con, ví dụ `<span>₫</span><span>1.649.000</span>`
  - Ký tự khoảng trắng không ngắt (`\u00a0`) hoặc ký tự ẩn quanh ký hiệu tiền tệ.
- Định dạng khoảng giá:
  - `1.649.000₫ - 2.750.000₫`, `₫1.649.000 - ₫2.750.000`, hỗ trợ dấu gạch `-`, `–` (en dash), `—` (em dash).
  - Extension parse thành `[minPrice, maxPrice]` và tính độc lập cho cả 2 đầu mút.
  - Hiển thị khoảng giá sau giảm gọn gàng:
    - Ví dụ: `1.319.200₫ - 2.200.000₫` (hoặc nếu 2 đầu bằng nhau thì hiển thị 1 mức giá).
    - Nếu chỉ đầu `maxPrice` đạt `minOrder` còn `minPrice` chưa đạt: giữ nguyên `minPrice` và giảm `maxPrice`, đánh dấu trạng thái áp dụng một phần.
    - Nếu cả hai đều `< minOrder`: hiển thị thông báo ngắn (ví dụ `Chưa đạt đơn tối thiểu`) hoặc kiểu badge trung tính (không highlight xanh).
- Quy tắc an toàn khi parse chuỗi:
  - Không parse nhầm số lượng đã bán (`Đã bán 1,2k`, `10k+`), phần trăm giảm giá (`-20%`), đánh giá (`4.9`), trả góp (`12 tháng`), hay mã voucher phụ (`Giảm 15k`).
  - Chuỗi hợp lệ phải có ký hiệu tiền tệ (`₫` / `đ`) hoặc được xác nhận từ container giá chuyên biệt của Shopee kèm định dạng phân tách hàng nghìn hợp lệ (`>= 1.000` hoặc số nguyên có ký hiệu tiền tệ).

## 4. Phạm vi trang hỗ trợ

### 4.1. Trang tìm kiếm, danh mục, shop và trang chủ (product cards)

- Nhận diện các thẻ sản phẩm có chứa giá bán hiện tại.
- Gắn badge gọn ngay bên cạnh/dưới hàng giá hiện tại của thẻ sản phẩm (ví dụ `Sau mã: 1.319.200₫` hoặc `≈ 1.319.200₫` kèm tooltip chi tiết công thức và số tiền giảm).
- Hỗ trợ cuộn vô hạn (infinite scroll) và phân trang client-side của SPA.

### 4.2. Trang chi tiết sản phẩm (PDP)

- Gắn badge rõ ràng ngay khu vực giá chính của sản phẩm (kích thước chữ lớn hơn một chút so với card tìm kiếm để dễ đọc).
- Khi người dùng click đổi **Phân loại hàng** (màu sắc, dung lượng, kích thước...), giá chính thay đổi → badge tự tính lại và cập nhật ngay mà không nhân bản badge.
- Hiển thị thêm thông tin ngắn gọn như số tiền được giảm và trạng thái chạm trần giảm tối đa / chưa đạt đơn tối thiểu.
- Với các khối sản phẩm đề xuất / tương tự bên dưới PDP, chỉ gắn badge nếu xác định đúng container thẻ sản phẩm có giá bán hiện tại; tuyệt đối không gắn nhầm vào nhãn voucher, phí vận chuyển hay giá gạch ngang.

## 5. Highlight theo ngân sách mục tiêu

- Người dùng có thể nhập **Ngân sách mục tiêu (VNĐ)** (`targetBudget`, mặc định `0` = tắt kiểm tra ngân sách).
- Khi `targetBudget > 0`:
  - Chỉ đánh dấu đạt ngân sách khi mã đang áp dụng được (`appliedState !== 'none'`) và so sánh giá sau giảm:
    - Với giá đơn: đạt ngân sách khi `finalPrice <= targetBudget`.
    - Với khoảng giá: đạt ngân sách khi `minFinalPrice <= targetBudget` (trường hợp `maxFinalPrice <= targetBudget` hiển thị mức đạt rõ ràng hơn qua tooltip và chip trên PDP).
  - Nếu đạt: gắn trạng thái **highlight xanh** (badge xanh nổi bật và viền/nền xanh dịu trên thẻ sản phẩm hoặc khung badge PDP).
  - Nếu chưa đạt đơn tối thiểu (`appliedState === 'none'`): giữ badge trung tính, không highlight xanh.
- Nếu `targetBudget === 0`: không áp dụng highlight ngân sách, vẫn hiển thị badge giá sau mã bình thường.

## 6. Giao diện Popup (Tiếng Việt)

Popup mở từ icon extension trên thanh công cụ trình duyệt, gồm các trường:

1. **Bật/tắt extension** (`toggle`, mặc định bật).
2. **% giảm** (`number`, mặc định `20`, giới hạn `0–100`, step phù hợp như `0.5` hoặc `1`).
3. **Giảm tối đa (VNĐ)** (`number`, mặc định `0` = không giới hạn), kèm hàng **preset nhanh**:
   - `Không GH` (`0`)
   - `100k` (`100000`)
   - `300k` (`300000`)
   - `500k` (`500000`)
   - `1tr` (`1000000`)
4. **Đơn tối thiểu (VNĐ)** (`number`, mặc định `0`).
5. **Ngân sách mục tiêu (VNĐ)** (`number`, mặc định `0` = tắt highlight).
6. **Bản xem trước (Preview) công thức** nhỏ gọn ngay trong popup (ví dụ thử với giá `1.000.000₫` hoặc hiển thị tóm tắt quy tắc đang áp dụng).
7. **Tự động lưu & áp dụng live** vào `chrome.storage.sync` (kèm debounce nhẹ khi gõ phím) để mọi tab `shopee.vn` đang mở cập nhật ngay lập tức mà không cần bấm F5.
8. Nút **Đặt lại mặc định** để khôi phục nhanh cấu hình ban đầu.

## 7. Các edge cases bắt buộc xử lý

1. **Giá gốc gạch ngang vs giá bán hiện tại**: Không gắn badge vào phần tử có thẻ `<del>`, `<s>`, `<strike>`, CSS `text-decoration-line: line-through`, hoặc class giá gốc.
2. **Phần tử giá bị tách DOM node**: Đọc kết hợp nội dung text trong container giá (ví dụ `<span>₫</span><span>1.649.000</span>`), tránh chỉ xét từng `<span>` đơn lẻ làm mất ký hiệu tiền tệ hoặc tách số.
3. **Khoảng giá và đổi phân loại trên PDP**: Khi chưa chọn đủ phân loại, PDP hiển thị khoảng giá; khi chọn xong, DOM chuyển sang giá đơn (hoặc đổi text tại chỗ). Badge phải cập nhật chính xác và không lưu lại badge cũ.
4. **Re-render của React / infinite scroll**: Nhiều card xuất hiện dần khi cuộn hoặc DOM bị thay thế; không được sinh 2 badge trở lên cho cùng một mức giá.
5. **Chuyển trang SPA**: Đổi từ trang tìm kiếm sang PDP hoặc chuyển từ khóa tìm kiếm trên cùng tab mà không reload toàn trang; observer và hook URL phải phát hiện và quét lại.
6. **Ngữ cảnh giá sai**: Bỏ qua giá nằm trong phần đánh giá, bình luận, badge voucher của Shopee (ví dụ `Giảm ₫50k`), phí vận chuyển, số xu hoàn (`+2.000 xu`), hoặc text trả góp (`₫200.000/tháng`).
7. **Cấu hình không hợp lệ từ storage**: Nếu người dùng nhập rỗng, âm, `NaN`, hoặc `% > 100`, `normalizeConfig` tự đưa về biên hợp lệ và không làm crash content script.
8. **Chạy trên giá rất nhỏ hoặc rất lớn**: Xử lý đúng số nguyên VNĐ hàng chục triệu (`50.000.000₫`) và giá nhỏ (`1.000₫`) không lỗi dấu phẩy/dấu chấm.
