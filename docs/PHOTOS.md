# Ảnh quán (tầng ảnh cho thẻ quán, 0 đồng)

Gom từ `docs/phase10/PLAN.md` + `PROGRESS.md` (gđ10, T-116 → T-121) và CR-20 khi nhóm dọn `docs/phase*/` (2026-11-30).
Bản gốc đầy đủ (số đo, câu hỏi G1, ghi chú từng task): `git show 03feefb:docs/phase10/PLAN.md` (và `PROGRESS.md`,
`docs/CHANGE_REQUESTS.md` mục CR-20). Thuộc task T4.1 trên bảng giao việc nhóm.
Số đo độ phủ ảnh Mapillary/Commons (T-116): `docs/PHOTOS-PROBE.md`; chạy lại bằng `scripts/probe_place_photos.py`.

## 1. Luật
- Mỗi thẻ quán (`PlaceRow`, `DiscoveryCard`, `PhotoGallery` ở trang chi tiết) lấy **tầng cao nhất có**:
  1. Ảnh tuyển chọn (`frontend/src/curated/hcm.json`, 38 quán; ảnh có thể đến từ Commons đã duyệt).
  2. Ảnh thật **đúng quán** từ nguồn mở (Commons) — `frontend/src/curated/open.json`, khoá theo `external_id`.
  3. Ảnh đại diện thương hiệu (quán có `brand_key`) — `frontend/src/brands/brands.json`, chú thích "Ảnh của thương hiệu".
  4. Bản đồ thu nhỏ quanh quán (`frontend/src/room/mapThumb.ts`) — luôn có khi quán có toạ độ.
  5. Icon loại quán — chỉ khi máy `lite`, `saveData`, không có WebGL, hoặc lúc bản đồ thu nhỏ chưa vẽ xong.
- **Không**: ảnh người dùng tải lên, cào Facebook/Foody/`og:image`, ảnh AI giả làm quán, Google Place Photos API ở thẻ.
  Google chỉ có ở trang chi tiết qua Places UI Kit (`GooglePlaceCard`), sau cờ + key; không đưa ảnh Google vào `PhotoGallery`.
- Chỉ nhận license tự do (CC0 / PD / CC-BY / CC-BY-SA). Ảnh nguồn mở và ảnh thương hiệu **phải hiện ghi công**
  (tác giả · license · link) ở dải `CreditStrip` của `PhotoGallery`.

## 2. Bản đồ thu nhỏ (T-117)
- **Một** MapLibre ẩn dùng chung, tạo khi hàng đợi có việc, **huỷ sau 10 s rảnh** (trả WebGL context), dừng khi tab ẩn.
  Hàng đợi FIFO, thẻ xin ảnh khi vào khung nhìn ±200 px (`useMapThumb`).
- Style rút gọn từ OpenFreeMap `liberty` (bỏ nhãn chữ + POI nền), zoom 16, ghim vẽ canvas 2D theo màu loại quán; theo theme.
- Cache: object URL LRU 300 + IndexedDB `didau-map-thumbs` (dọn ô > 30 ngày / khác phiên bản).
  **Đổi zoom/style/ghim ⇒ tăng `THUMB_STYLE_VERSION`.** Số đo runtime: `window.__mapThumbs.stats`.
- Ghi công "© OpenFreeMap © OpenMapTiles © OpenStreetMap" chỉ ở trang chi tiết.

## 3. Ảnh thương hiệu (T-118) + CR-20 (APPLIED)
- CR-20: cột `places.brand_key VARCHAR(120) NULL` (migration `database/backend/alembic/versions/007_place_brand_key.py`),
  `CreatePlaceRequest.brand_key` (tuỳ chọn, `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤ 120) + `PlaceResponse.brand_key`. **Frontend gửi**
  `Poi.brand_key` khi thêm quán từ POI; backend không tra snapshot; `PATCH` không đổi; quán cũ giữ NULL. Không chứa dữ liệu
  thành viên (CR-11). Chi tiết hợp đồng: `docs/CONTRACTS.md`.
- `scripts/brand_images.py` (chạy tay, Pillow): Q-id lấy từ thẻ OSM `brand:wikidata` + ghi đè tay `scripts/brand_wikidata.json`,
  ảnh Wikidata **P18** (không lấy logo P154), hãng ≥ 3 chi nhánh → `frontend/public/brands/<brand_key>.webp` (+ `.thumb.webp`).
  Hiện có 19 ảnh / 25 `brand_key` (~2,7 % mọi quán). Cache `~/.cache/didau-brand-images`, `--refresh` để làm lại.

## 4. Ảnh nguồn mở đúng quán (T-119, chỉ Commons)
- `scripts/place_photos.py` → `frontend/public/place-photos/*.webp` + manifest `frontend/src/curated/open.json`
  (`external_id → [{file, thumb, author, license, license_url, source_url, via}]`). Nguồn: thẻ OSM của quán
  (`wikimedia_commons`/`image`/`wikidata`) và nhãn Wikidata **trùng nguyên** tên quán ≤ 150 m (FOOD/DRINK ≤ 60 m).
  Hiện có 49 quán. Commons geosearch tắt mặc định (bị 429 sau vài lượt), bật lại bằng `--geosearch SIGHTSEEING`.
- 38 quán tuyển chọn: `place_photos.py --curated-candidates` tải ứng viên vào `curated-inbox/candidates/` (gitignore) →
  `python3 scripts/curated_checklist.py` sinh `curated-inbox/checklist.html` → tích giữ/bỏ → chạy lệnh `curated_images.py --keep …`
  in ở cuối trang. Xem `frontend/src/curated/README.md`.
- Thêm Mapillary sau này: thêm `via: "mapillary"` vào `VIA_RANK` + nguồn ứng viên; frontend không đổi (manifest chung).

## 5. Việc còn mở
| Việc | Trạng thái | Còn thiếu |
| :--- | :--- | :--- |
| T-116 đo Mapillary/Commons | Xong 2026-12-02 (`scripts/probe_place_photos.py` + `docs/PHOTOS-PROBE.md`). Mapillary: 65,5 % quán ngẫu nhiên có ảnh nhìn về quán trong 50 m (ngưỡng G1 đề xuất 15 %); Commons: 21,9 % có ảnh license tự do, 2,6 % khớp tên | G1 câu 1 chờ bạn quyết. Lưu ý: `graph.mapillary.com/images` trả rỗng với client token nên script đọc vector tile z14; token này cũng không đọc được thumb theo id (HTTP 400), nên hiện ảnh Mapillary trên giao diện (T-119) cần token khác có quyền đọc ảnh |
| Ảnh Mapillary vào tầng 2 (phần Mapillary của T-119) | **Đã quyết đưa vào** (G1 câu 1, 2026-12-02, dựa trên số đo ở `docs/PHOTOS-PROBE.md`). Chưa code | Token Mapillary có quyền đọc ảnh theo id: client token hiện tại đọc được vector tile nhưng `GET /{id}`, `/images?image_ids=` và `/images?bbox|radius` đều trả lỗi/rỗng (thử lại 2026-12-02), nên chưa lấy được URL thumb. Cần user access token (OAuth) hoặc app có đủ quyền; sau đó tách snapshot id ảnh (đã có bộ giải mã tile ở `probe_place_photos.py`) + tầng 2 ở FE + ghi công CC-BY-SA |
| T-120 kiểm Google UI Kit ở trang chi tiết | Đã kiểm bằng đọc code, chưa kiểm thật | Key Google thật (`VITE_GOOGLE_MAPS_BROWSER_KEY`, `GOOGLE_MAPS_SERVER_KEY`, `PLACES_PROVIDER=google`) |
| T-121 đo % thẻ theo tầng, thời gian/thẻ, GPU, pin | Chưa làm | Sau T-120 |
| Duyệt ứng viên ảnh cho 38 quán tuyển chọn | Đã có 2/38 quán có ảnh Commons đã duyệt (`maison-marou`, `pho-le-nguyen-trai`) trong `frontend/public/curated/` + `photos.json` (2026-12-04) | Commons geosearch giới hạn 429 sau ~15 quán; còn 36 quán chờ duyệt/bổ sung thêm |
| Suy đoán `brand_key` theo tên ở `PlaceDetail` | Xong 2026-12-04 (`matchBrandKeyByName` trong `frontend/src/brands/brands.ts`) | Giúp quán thêm thủ công từ `PlaceForm` (thiếu `brand_key`) vẫn nhận ảnh tầng 3 trong `PlaceDetail` |
| Nối ảnh vào giao diện phòng mới (Kho quán `PoolPanel`, `ActivityCard`) | Chưa làm | Người dùng chọn giữ icon trên `ActivityCard`, chỉ xử lý hiển thị ảnh ở `PlaceDetail` |
