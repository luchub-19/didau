# Ảnh xuất lịch trình: "Vé đi chơi"

Thiết kế lại thẻ PNG trong modal **Xuất kế hoạch** (tab Ảnh), chốt với người dùng ngày 2026-12-05 qua 4 vòng hỏi
và 2 vòng mock HTML. Mục tiêu: đẹp hơn, **dễ nhìn hơn** (đọc được ở cỡ thumbnail chat ~280px) và thú vị hơn
(thẻ cũ bị đánh giá là "trống, đơn giản").

## 1. Quyết định đã chốt

| Chủ đề | Chốt |
|---|---|
| Nơi xem | Nhóm chat Zalo/Messenger, chiếu demo, story Instagram/Facebook |
| Khung | **Cả hai**, có nút chọn: chat 4:5 (1080×1350) và story 9:16 (1080×1920) |
| Phong cách | **Vé máy bay đầy đủ**: "THẺ LÊN XE / BOARDING PASS", số chuyến `TRP <mã phòng>`, ô NGÀY / CỔNG / HẠNG / HÀNH LÝ |
| "Mã sân bay" | **Giờ đầu – giờ cuối** cỡ lớn (địa chỉ trong DB chỉ 18/80 có quận nên không dùng quận) |
| Giọng chữ | Vui, chơi chữ; bản vi **không** trộn chữ Anh (luật i18n) |
| Chơi chữ | Theo dữ liệu + xoay theo mã phòng (cùng phòng luôn ra cùng câu); mỗi câu ≤ 12 ký tự (`MAX_PUN_CHARS`) để không đè dấu |
| Sáng/tối | Giữ cả hai ("Sài Gòn nắng" / "Sài Gòn đêm"), độc lập với giao diện app |
| Trang trí | Con dấu mực + hoạ tiết Sài Gòn (ảnh WebP của hero landing) + **QR thật** vào phòng |
| Con dấu | Phòng FINALIZED / COMPLETED / ARCHIVED → "ĐÃ CHỐT" mực đỏ + ngày; còn lại → "BẢN NHÁP" mực xanh |
| Bản đồ | Giữ, thành "sơ đồ chuyến đi" (tuyến cong kiểu đường bay). Chat: ô nhỏ cạnh danh sách; story: ô rộng cạnh QR; 1 điểm → bản đồ quanh quán |
| Hành khách | Avatar + tên + số ghế (A1, A2… theo thứ tự vào phòng), ★ đỏ ở avatar host; quá 6 người → "+N" |
| Dòng điểm | Giờ bắt đầu–kết thúc, tên quán, địa chỉ ngắn, ghi chú, chặng (phút · km, "(ước lượng)" nếu không phải đường thật) |
| Không làm | Ảnh từng quán, số liệu tổng (ngân sách, "còn dư … phút"). Mọi con số trên vé là dữ liệu thật |

## 2. Bố cục

- **Phần trên (pass):** dải phố nhà ống (chỉ khung chat, tiêu đề ngắn) → logo + "THẺ LÊN XE / CHUYẾN TRP …" → tên buổi
  → `17:30 ··· 🛵 ··· 22:30` (dưới là quán đầu / quán cuối, giữa là "3 điểm · 15′ đi xe") → hàng NGÀY / CỔNG / HẠNG / HÀNH LÝ.
- **Đường xé:** hai khuyết tròn + hàng lỗ đục thật (CSS `mask-composite`), nếp gấp nhẹ. Con dấu vắt qua đường xé ở góc phải;
  bản đồ chừa lề góc trên-phải (`mapSpec().padding`) để dấu không che ghim.
- **Cuống:** chat = lịch trình bên trái | sơ đồ + hành khách + QR bên phải. Story = (QR | sơ đồ) → lịch trình → hàng hành khách.
  Story nghiêng −1,4°, sau vé là Landmark 81 / Đức Bà / Bitexco, chân là phố nhà ống.
- **Đường nối số:** chấm tròn liền từ số 1 qua hàng chặng tới số 2, 3… (`.tk-join` + `.tk-rail`).
- **Giấy:** sợi + vân mây dưới chữ, hạt in phủ trên chữ (`soft-light`), ánh bóng chéo, mép tối nhẹ, hoa văn chống giả mờ sau dải giờ.
  Texture là tile WebP trong `frontend/src/stage/card/art/` (sinh bằng ImageMagick, tổng ~38 kB).

## 3. Quy tắc chống tràn khung

- Số điểm tối đa: 5 (`MAX_STOPS`), story có tiêu đề 2 dòng còn 4 (`maxStopsFor`); dư → "+N điểm nữa".
- Mật độ (`stopDensity`): ≤ 3 điểm đầy đủ; 4 điểm bỏ ghi chú; ≥ 5 bỏ cả địa chỉ. Story tiêu đề 2 dòng gọn thêm một bậc.
- Tiêu đề (`titleStyle`): chat ≤ 28 ký tự 27px 1 dòng + dải phố; dài hơn 21px 2 dòng, bỏ dải phố.
  Story ≤ 24 ký tự 32px; ≤ 30 ký tự 27px; dài hơn 24px 2 dòng, đường xé dịch xuống 30px.
- Giờ tiếng Anh tách hậu tố AM/PM in nhỏ (`bigTime`) để "10:30 PM" vừa khung.

## 4. Code

| File | Vai trò |
|---|---|
| `stage/card/TripCard.tsx` | Vé (props mới: `format`, `qr`; bỏ `photo`, `feasibility`) |
| `stage/card/ticket.css` | Toàn bộ style vé, chỉ dùng phần tử thật (không `::before/::after`) để `html-to-image` chép đủ |
| `stage/card/TicketStamp.tsx` | Con dấu SVG: vành kép, chữ theo vòng, dải ngang, filter mực (seed theo mã phòng) |
| `stage/card/ticketCopy.ts` | Hàm thuần: chơi chữ, ghế, ngày, giờ lớn, mật độ |
| `stage/card/ticketLayout.ts` | Kích thước khung, vị trí đường xé, khung bản đồ, quy tắc tiêu đề |
| `stage/card/qr.ts` | QR → path SVG (`qrcode-generator`, MIT, chỉ trong chunk lười của modal) |
| `stage/card/routeMapSnapshot.ts` | Bản đồ nền tô theo giấy vé, tuyến cong, hỗ trợ 1 điểm, lề chừa góc dấu |
| `stage/card/ExportPlanModal.tsx` | Nút "Gửi chat 4:5 / Đăng tin 9:16", tính QR, tên tệp `tripper-<mã>[-story].png` |

Đã kiểm: dựng PNG thật qua `html-to-image` trên **Chrome và Firefox 161** (headless), cả 4 tổ hợp khung × màu, các ca
1 điểm / 6 điểm + tiêu đề dài + 7 người / tiếng Anh; mỗi ảnh ~1,3–1,8 s, PNG 1,6–3,5 MB (hạt giấy làm ảnh nặng hơn thẻ cũ).
`StyleGuide` nạp `TripCard` kiểu lười để CSS/QR của vé không vào bundle chính.
