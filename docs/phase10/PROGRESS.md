# Tiến độ giai đoạn 10 "Ảnh quán"

Mỗi ô ghi chú tối đa 6 gạch đầu dòng. Thứ tự, phụ thuộc, model: `PLAN.md` §6. Đặc tả: `PLAN.md` §4. Bắt đầu sau buổi trình bày
2026-11-23.

## Cổng chờ người dùng
| Cổng | Sau task | Nội dung | Trạng thái |
| :--- | :--- | :--- | :--- |
| G0 | plan | Duyệt `PLAN.md` (hướng đã chốt qua 3 đợt hỏi 2026-11-21: bản đồ thu nhỏ làm tầng đáy, ảnh thương hiệu, đo Mapillary trước, Google chỉ trang chi tiết sau cờ, không ảnh người dùng) | CHỜ |
| G1 | T-116, T-117 | Xem `PROBE.md` + ảnh bản đồ thu nhỏ, trả lời `PLAN.md` §5 (6 câu) | CHỜ |
| G2 | T-121 | Dùng thử bản build thật, duyệt ảnh | CHỜ |

## Bảng task
| Task | Trạng thái | Session | Ghi chú |
| :--- | :---: | :---: | :--- |
| T-116 | DOING | 4fb605b0 | - Xong: `scripts/probe_place_photos.py` (stdlib, cache `~/.cache/didau-probe-photos`, `--limit`/`--no-mapillary`) + `PROBE.md` phần **Commons** (744/747 quán đo được).<br>- **Còn thiếu: Mapillary** — máy chưa có `MAPILLARY_TOKEN` nên các cột Mapillary là `n/a`, G1 câu 1 chưa trả lời được. Việc còn lại: `MAPILLARY_TOKEN=... python3 scripts/probe_place_photos.py` (cache giữ Commons), rồi chuyển DONE.<br>- Số Commons: ảnh license tự do ≤100 m — 18,6 % (ngẫu nhiên 200) / 83,8 % (38 tuyển chọn) / 23,6 % (SIGHTSEEING); **khớp tên quán** chỉ 1,5 % / 21,6 % / 8,5 % ⇒ Commons chỉ hợp làm nguồn bổ sung cho quán nổi tiếng.<br>- Bẫy: Commons trả 429 khi chạy song song (dùng `--workers 1`–2); lỗi được đếm ở mục "Gọi mạng". Mẫu ngẫu nhiên chia theo tỉ lệ nên ENTERTAINMENT/SHOPPING chỉ 1–2 quán (không đủ kết luận theo loại).<br>- Chưa chạy `ruff` (máy không có). Chưa commit. |
| T-117 | DONE | 7573c8d7 | - Xong: `room/mapThumb.ts` (`ThumbQueue` FIFO + map ẩn dùng chung tạo khi có việc, huỷ sau 10 s rảnh, dừng khi tab ẩn; cache object URL LRU 300 + IndexedDB `didau-map-thumbs` dọn ô >30 ngày/khác phiên bản; style rút gọn `thumbStyle` + bảng màu tối; ghim canvas 2D màu `CATEGORY_COLORS`; hook `useMapThumb` xin khi ô vào khung nhìn ±200 px, huỷ khi rời). Nối `placeThumb().map`, `PlaceRow`, `DiscoveryCard` (`lat`/`lng`), `PhotoGallery` (`gallery-map` + ghi công OSM), `PlaceDetail`. Test: `map_thumb.test.ts` 15 ca; tổng FE 1065 xanh, lint + build xanh.<br>- Số đo (Chrome headless SwiftShader = CPU, cận trên; phòng mock 4 quán): tạo map 0,6–1,5 s (tải style + WebGL), vẽ một ô **trung bình 80–125 ms** ở 1280 DPR 1, **max 128–344 ms**; 390 DPR 2 trung bình 120–245 ms, max 433 ms (vượt mục tiêu 150 ms — T-121 đo lại trên GPU thật). Mở lại tab: 5/5 trúng IndexedDB, **0 map tạo**. Map ẩn bị huỷ sau 10 s rảnh (đã thấy `mapsDestroyed`).<br>- Ảnh: `screens/T-117/` (room/detail 1280 + 390, sáng/tối, VI/EN; `discovery-*`; `z17-*` = cùng cảnh ở zoom 17 cho G1 câu 3 — ô 84 px gần như trống, đề xuất giữ zoom 16). Chưa kiểm bằng Chrome thật/GPU thật; bàn phím: không thêm điểm dừng Tab mới (ảnh `aria-hidden`).<br>- Quyết định/lệch: tắt bản đồ thu nhỏ khi `lite` (máy ≤4 nhân/≤4 GB hoặc hạ cấp FPS), `saveData`, không WebGL — reduced-motion vẫn vẽ (ảnh tĩnh). Theme theo `resolvedTheme` (đề xuất G1 câu 2). Sửa thêm `DiscoveryRails.tsx` 2 dòng (truyền `lat`/`lng`) — ngoài danh sách sơ bộ, cần để thẻ gợi ý có toạ độ. Bỏ cả lớp dùng `fill-pattern` (cần sprite đã bỏ). Trang chi tiết đo bề rộng khung rồi mới xin ảnh (tránh vẽ 2 lần).<br>- Task sau cần biết: đổi zoom/style/ghim ⇒ tăng `THUMB_STYLE_VERSION` (khoá cache). `window.__mapThumbs.stats` (rendered/storeHits/renderMsTotal/Max/openMs/mapsCreated/Destroyed) để T-121 đo. Chưa nối: `LockedPlaces` (thẻ quán đã chốt ở giai đoạn ④, vẫn icon) và `TieBlock` (dùng `placeThumb` nhưng chỉ đọc `src`) — ngoài phạm vi.<br>- Cảnh báo console `Image "office"/"gate" could not be loaded` là của **bản đồ phòng chính** (có cả khi map ẩn không tạo), không phải T-117. |
| T-118 | TODO | – | Sau G1; kèm CR-20. |
| T-119 | TODO | – | Sau G1 + T-118. |
| T-120 | TODO | – | Cần key Google thật. |
| T-121 | TODO | – | Sau T-117 → T-120. |
