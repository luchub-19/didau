# Ảnh quán (tầng ảnh cho thẻ quán, 0 đồng)

Gom từ `docs/phase10/PLAN.md` + `PROGRESS.md` (gđ10, T-116 → T-121) và CR-20 khi nhóm dọn `docs/phase*/` (2026-11-30).
Bản gốc đầy đủ (số đo, câu hỏi G1, ghi chú từng task): `git show 03feefb:docs/phase10/PLAN.md` (và `PROGRESS.md`,
`docs/CHANGE_REQUESTS.md` mục CR-20). Thuộc task T4.1 trên bảng giao việc nhóm.
Số đo độ phủ ảnh Mapillary/Commons (T-116): `docs/PHOTOS-PROBE.md`; chạy lại bằng `scripts/probe_place_photos.py`.

## 1. Luật
- Mỗi thẻ quán (`PlaceRow`, `DiscoveryCard`, `PhotoGallery` ở trang chi tiết) lấy **tầng cao nhất có**:
  1. Ảnh tuyển chọn (`frontend/src/curated/hcm.json`, 38 quán; ảnh có thể đến từ Commons đã duyệt).
  2. Ảnh thật **đúng quán** từ nguồn mở (Commons) — `frontend/src/curated/open.json`, khoá theo `external_id`.
  3. Ảnh đại diện thương hiệu (quán có `brand_key`, thiếu khoá thì khớp theo tên bằng `matchBrandKeyByName`) —
     `frontend/src/brands/brands.json`, chú thích "Ảnh của thương hiệu".
  3b. **Ảnh minh hoạ theo món / loại quán** (2026-12-04, mục 10) — `frontend/src/dishes/dishes.json`. KHÔNG phải ảnh quán:
     thẻ gợi ý có nhãn "Minh hoạ", trang chi tiết ghi "Ảnh minh hoạ · <món>" + tác giả · license.
  4. Bản đồ thu nhỏ quanh quán (`frontend/src/room/mapThumb.ts`) — luôn có khi quán có toạ độ.
  5. Icon loại quán — chỉ khi máy `lite`, `saveData`, không có WebGL, hoặc lúc bản đồ thu nhỏ chưa vẽ xong.
- Trang chi tiết / khung thảo luận / popup lịch còn một tầng cuối do nhóm thêm (`useVenuePhoto` → `GET /pois/photo`, tra
  Wikipedia/Commons theo TÊN): đo 2026-12-04 trên 50 quán ngẫu nhiên thì 0 ảnh đúng quán, 68 % lạc đề (ảnh chân dung người
  thật, núi, tài liệu cổ…), ghi công giả "CC / Open". Có tầng 3b thì tầng này không còn chạy cho ~80 % quán; chưa sửa/tắt.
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
- Mapillary (M1, xong 2026-12-04): `place_photos.py --curated-candidates` với `MAPILLARY_USER_TOKEN` thêm tối đa `--mapillary-max` (3) ứng viên
  Mapillary mỗi quán tuyển chọn (bbox ±50 m, không 360°, cách 5–50 m, nhìn về quán ≤ 45°, chấm điểm, mỗi chuỗi ảnh một ảnh),
  ghi `<k>.jpg` + `<k>.json` (CC BY-SA 4.0 + `mapillary.com/app/?pKey=`) cạnh ứng viên Commons; duyệt cùng checklist.
  Chưa vào tầng 2 (`open.json`). Cần **user** token (client token trả `/images` rỗng). `--no-mapillary` tắt, `--dry-run` chỉ đếm.
- Mapillary (M2, xong 2026-12-04): checklist ghi nhãn "Mapillary · ảnh đường phố"; `curated_images.py --keep` nhận ứng viên `via = "mapillary"` →
  `source = "mapillary"` + `credit.via = "mapillary"`; FE (`creditView` → `provider`) hiện dải "Ảnh đường phố · tác giả · CC BY-SA 4.0 · Mapillary" (i18n `place.detail.streetCredit`).
  Còn lưu ý: `curated_images.py --keep` vẫn ghi `source = "commons"` cho mọi ứng viên (nhãn, FE không dùng; ghi công đúng theo `credit`).

- Mapillary (M3, code xong 2026-12-04, **chưa chạy thật — cần `MAPILLARY_USER_TOKEN`**): `place_photos.py --mapillary-tier2 SIGHTSEEING`
  (mặc định chỉ `--regions hcm` = 509 quán) chọn tự động 1 ảnh tốt nhất/quán (cùng bộ lọc + điểm M1), ghi `open.json` với
  `via:"mapillary"` **sau** ảnh Commons (`VIA_RANK`); bỏ qua quán đã đủ `--per-place` (2) ảnh, đã có ảnh Mapillary hoặc đã loại tay.
  Chạy lại được, lưu manifest mỗi 25 quán. Cuối lượt sinh `curated-inbox/mapillary-sheet.html` (không commit): tích ảnh xấu → trang in lệnh
  `place_photos.py --mapillary-drop '<external_id>' …` (xoá ảnh khỏi manifest + `public/place-photos`, ghi `scripts/mapillary_rejected.json`
  để lượt sau không chọn lại). Dựng lại trang duyệt không cần token: `--mapillary-tier2 SIGHTSEEING --sheet-only`. `--refresh` của lượt Commons
  giữ nguyên ảnh Mapillary. FE không đổi (M2 đã hiện dải "Ảnh đường phố"); test manifest thật nhận `via:"mapillary"` (link `mapillary.com/app/?pKey=`).
  Dung lượng git dự kiến: ~509 × (≈60–90 KB + thumb ≈13 KB) ≈ 30–50 MB — đo lại bằng dòng `public/place-photos … MB` cuối lượt trước khi commit.

## 5. Việc còn mở
| Việc | Trạng thái | Còn thiếu |
| :--- | :--- | :--- |
| T-116 đo Mapillary/Commons | Xong 2026-12-02 (`scripts/probe_place_photos.py` + `docs/PHOTOS-PROBE.md`). Mapillary: 65,5 % quán ngẫu nhiên có ảnh nhìn về quán trong 50 m (ngưỡng G1 đề xuất 15 %); Commons: 21,9 % có ảnh license tự do, 2,6 % khớp tên | G1 câu 1 chờ bạn quyết. Lưu ý: `graph.mapillary.com/images` trả rỗng với client token nên script đọc vector tile z14; token này cũng không đọc được thumb theo id (HTTP 400), nên hiện ảnh Mapillary trên giao diện (T-119) cần token khác có quyền đọc ảnh |
| Ảnh Mapillary vào tầng 2 (phần Mapillary của T-119) | **Code xong, chạy thật, quyết định chỉ làm BACKUP (2026-12-04)**: ảnh quá xấu để trình bày (mục 7). M1 (ứng viên cho quán tuyển chọn), M2 (ghi công + duyệt), M3 (tự chọn hàng loạt → `open-mly.json`) đều có test. Đã chạy 507 quán ở 5 quận trung tâm (24 MB), FE **tắt mặc định** (`VITE_ENABLE_MAPILLARY_PHOTOS=1` để bật) | Muốn dùng lại: token Mapillary mới (hết hạn ~2027-01-03, lấy bằng OAuth `code` → đổi ở `graph.mapillary.com/token`), chạy tiếp lệnh ở mục 7, soát `curated-inbox/mapillary-sheet.html`. M1 chưa chạy trên 36 quán tuyển chọn với bộ lọc mới |
| T-120 kiểm Google UI Kit ở trang chi tiết | **Tạm hoãn (2026-12-04)**. Đã nghiên cứu giá + điều khoản (mục 8): chỉ UI Kit hợp lệ với bản đồ MapLibre (§15.2/16.1), ảnh thô Place Photos $7/1000 và cấm. Đã tạo project `hangout-planner-516705` nhưng **chưa có billing**: tài khoản billing cũ bị đóng "not in good standing"; tài khoản mới đòi thanh toán trước ₫800,000 (hoàn lại: xem mục 8 + `Payment overview → Request a refund`, chưa chắc chắn). Nhóm không ai có tài khoản Cloud billing | Billing Active → bật Maps JavaScript API/Places API (New)/Places UI Kit, đặt quota ngày (~300 UI Kit) TRƯỚC, tạo browser key (referrer `localhost` + domain Vercel) + server key, ghi vào `backend/.env` + `frontend/.env.local`, kiểm `GooglePlaceCard` + đường lùi, rồi ghép sẵn `place_id` cho 38 quán tuyển chọn |
| T-121 đo % thẻ theo tầng, thời gian/thẻ, GPU, pin | **Độ phủ theo tầng đã đo 2026-12-04** (mục 6). Chưa đo: thời gian/thẻ, GPU, pin | Cần trình duyệt thật + phòng có quán (`window.__mapThumbs.stats`), đo pin phải rút sạc trên máy người dùng |
| Duyệt ứng viên ảnh cho 38 quán tuyển chọn | Đã có 2/38 quán có ảnh Commons đã duyệt (`maison-marou`, `pho-le-nguyen-trai`) trong `frontend/public/curated/` + `photos.json` (2026-12-04) | Commons geosearch giới hạn 429 sau ~15 quán; còn 36 quán chờ duyệt/bổ sung thêm |
| Suy đoán `brand_key` theo tên ở `PlaceDetail` | Xong 2026-12-04 (`matchBrandKeyByName` trong `frontend/src/brands/brands.ts`) | Giúp quán thêm thủ công từ `PlaceForm` (thiếu `brand_key`) vẫn nhận ảnh tầng 3 trong `PlaceDetail` |
| Nối ảnh vào giao diện phòng mới (Kho quán `PoolPanel`, `ActivityCard`) | Chưa làm | Người dùng chọn giữ icon trên `ActivityCard`, chỉ xử lý hiển thị ảnh ở `PlaceDetail` |

## 6. Độ phủ ảnh theo tầng (T-121, đo 2026-12-04)
Đo offline trên snapshot `places_hcm.json.gz` (44 226 quán) với `open.json` (49 quán), `brands.json` (25 hãng), `photos.json` (2 file tuyển chọn).
Mỗi quán tính một lần ở tầng cao nhất có. Tầng 1 chỉ tính quán tuyển chọn có **file ảnh thật** (không tính 36 quán chưa có ảnh).

| Tầng | Số quán | % |
| :--- | ---: | ---: |
| 1 tuyển chọn (ảnh thật) | 2 | 0,005 % |
| 2 Commons đúng quán | 30 | 0,068 % |
| 3 ảnh thương hiệu | 1 281 | 2,896 % |
| **Có ảnh thật (1–3)** | **1 313** | **2,97 %** |
| 4 bản đồ thu nhỏ (còn lại) | 42 913 | 97,03 % |

- Theo loại: SHOPPING 8,2 % · SIGHTSEEING 3,7 % · DRINK 4,6 % · FOOD 1,5 % · ENTERTAINMENT 0,3 %.
- Gần như toàn bộ thẻ rơi xuống bản đồ thu nhỏ, nên chi phí WebGL/pin của T-117 là chi phí thường trực, không phải ngoại lệ.
- Đòn bẩy rẻ nhất khi chưa có token Mapillary: `brand_key` có 862 hãng / 4 401 quán, mới có ảnh cho 25 hãng. Top hãng còn thiếu ảnh:
  Phúc Long (93), Mì cay Seoul (85), The Coffee House (75), Napoli (70), Starbucks (62), Passio (50). Phần lớn không có P18 trên Wikidata
  (script chỉ lấy P18, bỏ logo P154) nên cần xem tay từng hãng; chưa làm.
- Dung lượng: ảnh Commons TB 80 KB (thumb 13 KB), ảnh thương hiệu 104 KB (thumb 14 KB), ảnh tuyển chọn 204 KB (thumb 17 KB).
- Số đo còn thiếu (cần máy người dùng): thời gian ra ảnh/thẻ, GPU, pin. Chạy `window.__mapThumbs.stats` trong trình duyệt sau khi cuộn danh sách quán.
- Script đo: `python3 -I` đọc 4 file trên (chưa commit; logic ở mục này đủ để viết lại nếu cần).

## 7. Ảnh Mapillary hàng loạt (M3, 2026-12-04)
- `python3 scripts/place_photos.py --mapillary-tier2 FOOD,DRINK,ENTERTAINMENT,SHOPPING,SIGHTSEEING --districts Q1,Q3,Q5,"Phú Nhuận","Bình Thạnh" --workers 12`
  (cần `MAPILLARY_USER_TOKEN` trong `backend/.env`, token OAuth hết hạn ~30 ngày; chạy lại được, tiếp tục chỗ dở). Ghi `frontend/src/curated/open-mly.json`
  (`external_id → [id ảnh, tác giả]`, ~60 B/quán) + `frontend/public/place-photos/mly/<id>.webp` (640 px q62, ~27 KB) và `.thumb.webp` (288 px, ~7 KB).
  FE `openPhotos()` ghép ảnh Mapillary SAU ảnh Commons, ghi công suy ra từ id (CC BY-SA 4.0, link `mapillary.com/app/?pKey=`).
- **Đã đo ngoài đời, không đoán:** API `/images` ~3,4 s/lượt (tuần tự 44 000 quán ≈ 43 giờ ⇒ chạy 8–12 luồng, ~1,7 quán/s); `limit=200` cắt cụt ở 60 % quán ⇒ dùng 2000;
  `x-app-usage` vẫn 0 % ở 12 luồng. 5 quận trung tâm có ảnh đạt lọc ở ~88 % quán; toàn snapshot ~67 % (quận xa ít ảnh).
- **Chất lượng (bài học chính):** lượt đầu chỉ lọc hướng/khoảng cách ⇒ 24/24 ảnh mẫu toàn camera hành trình ban đêm/mưa/kính xe, quán không nhận ra.
  Chụp ngoài 8:00–17:00 giờ VN đều xấu. Nay lọc thêm: ban ngày + `quality_score` ≥ 0,4 (đưa vào điểm), cắt 16 % đáy ảnh (capô). Sau lọc: ảnh sáng, đúng khu,
  nhưng đa số là **cảnh đường phố**, chỉ ~1/4 thấy rõ mặt tiền quán; vài camera in nhãn dán vàng. Ghi công "Ảnh đường phố" nói đúng bản chất.
  Soát bằng mắt: `curated-inbox/mapillary-sheet.html` (tích ảnh xấu → lệnh `--mapillary-drop`; quán bị loại không bị chọn lại).
- Dung lượng: ~34 KB/quán ⇒ 5 quận ≈ 10 800 ảnh ≈ 370 MB trong git (không gỡ được khỏi lịch sử). Cân nhắc trước khi commit.
- **Quyết định 2026-12-04: ẢNH MAPILLARY CHỈ LÀM BACKUP.** Nhóm xem contact sheet, thấy chưa đủ đẹp để trình bày. Lượt chạy dừng ở 507 quán (24 MB, `public/place-photos/mly/` +
  `open-mly.json`, chưa commit; chạy lại tiếp được). FE **không** hiện ảnh Mapillary trừ khi build với `VITE_ENABLE_MAPILLARY_PHOTOS=1` (`MAPILLARY_PHOTOS_ENABLED` ở `room/curated.ts`).
  Đừng commit thư mục `mly/` nếu không dùng.

## 8. Hướng Google (nghiên cứu 2026-12-04, đọc từ tài liệu chính thức, chưa gọi thử vì chưa có key)
**Giá (USD, toàn cầu; mỗi SKU có hạn mức miễn phí riêng mỗi tháng, tính theo tháng)** — nguồn: [Pricing](https://developers.google.com/maps/billing-and-pricing/pricing),
[Places SKU details](https://developers.google.com/maps/billing-and-pricing/sku-details/places).
| Việc | SKU | Miễn phí/tháng | Sau đó /1000 |
| :--- | :--- | ---: | ---: |
| Ghép quán → `place_id` (backend đã dùng `places.id`) | Text Search Essentials **IDs Only** | không giới hạn | 0 |
| Gửi `photos` ở Place Details | Place Details Essentials IDs Only | không giới hạn | 0 |
| **Place Photos (New)** (ảnh thô qua API) | Place Details **Photos** (Enterprise) | **1 000** | **7,00** |
| Thẻ **Places UI Kit** (Place Details/Search) | Places UI Kit Query (Essentials) | 10 000 | 1,00 |
| UI Kit bản "Advanced" | Places UI Kit Pro | 5 000 | 5,00 |
| `photos` ở Text/Nearby Search | Pro (khác IDs Only) | 5 000 | 32,00 |
- Mức nào trong field mask cao nhất thì tính theo mức đó. Quota theo ngày ≈ hạn mức tháng / 31 (UI Kit ≈ 322/ngày, khớp "≤ 300" ở CLAUDE.md).
- **Trần chi phí cứng = quota theo ngày** (Cloud Console → Google Maps Platform → Quotas): chạm trần thì request lỗi đến hết ngày. **Budget alert KHÔNG chặn chi**, chỉ báo ([Manage costs](https://developers.google.com/maps/billing-and-pricing/manage-costs)).
**Điều khoản (quan trọng hơn giá)** — nguồn: [Maps Service Specific Terms](https://cloud.google.com/maps-platform/terms/maps-service-terms), [Policies](https://developers.google.com/maps/documentation/places/web-service/policies), [Place Photos](https://developers.google.com/maps/documentation/places/web-service/place-photos).
- §15.2: nội dung **Places API (kể cả Place Photos) không được dùng cùng bản đồ không phải của Google** — app dùng MapLibre ⇒ Place Photos trong thẻ/danh sách là vi phạm theo cách đọc chặt. §16.1: **Places UI Kit được dùng với bản đồ khác**.
- Không được cache/lưu/pre-fetch ảnh Google; tên ảnh (`photo name`) không được lưu và hết hạn; chỉ `place_id` lưu vô thời hạn, lat/lng ≤ 30 ngày. ⇒ không thể "đóng gói ảnh Google vào repo".
- Phải ghi công tác giả ảnh (thumbnail được bỏ nếu mở ảnh lớn có ghi công), cho người dùng xem ảnh gốc trên Google Maps, không che/sửa logo Google.
**Kết luận:** đường duy nhất vừa rẻ vừa đúng điều khoản là **Places UI Kit** (đã code: `GooglePlaceCard`, `loadPlacesUiKit`; backend ghép bằng `places.id` miễn phí + quota ngày). Dùng Place Photos thô: $7/1000 sau 1 000 ảnh/tháng và vi phạm §15.2.
**Chưa kiểm:** thẻ `<gmp-place-details>` bản web có tính vào "Query" Essentials hay Pro (không tải được trang SKU của UI Kit web); xem Billing report sau lượt đầu (trễ tới 48 giờ) — nên đặt quota ngày TRƯỚC khi mở key.

## 9. Tóm tắt phiên 2026-12-04 (để session sau không làm lại)
- **Đã làm:** kiểm tra M1–M3 bằng API thật (phát hiện `limit` 200 cắt cụt, chất lượng ảnh kém, định dạng manifest không chứa nổi hàng chục nghìn quán) → sửa; manifest gọn `open-mly.json`;
  chạy song song 12 luồng; lọc ban ngày + `quality_score`; đo độ phủ ảnh theo tầng (mục 6); nghiên cứu giá + điều khoản Google (mục 8); tạo project Google Cloud.
- **Quyết định:** ảnh Mapillary chỉ là backup, FE tắt mặc định. Google tạm bỏ vì billing (trả trước ₫800,000, hoàn chưa chắc). Buổi trình bày thứ Hai 2026-12-07 dùng ảnh tuyển chọn + Commons + thương hiệu + bản đồ thu nhỏ.
- **Chưa làm / việc mở:** Google billing + key (T-120); đo hiệu năng/pin (T-121); 36 quán tuyển chọn còn thiếu ảnh (Commons 429, cần người duyệt); thêm ảnh thương hiệu (862 hãng, mới 25 có ảnh).
- **Bẫy:** shell Claude không có Pillow trong poetry env nên test ghi ảnh bị skip (chạy `python3` hệ thống); `npm test` frontend còn 9 test lỗi có từ trước ở file không thuộc ảnh (landing/autoplan/i18n_guard).

## 10. Ảnh minh hoạ theo món + ảnh chuỗi chọn tay (2026-12-04)
- **Đoán món** (`frontend/src/dishes/dishes.ts`, có test `dish_photo.test.tsx`): theo thứ tự luật trên tên (cụm có dấu; tên toàn ASCII
  so bản bỏ dấu nhưng chặn âm tiết mơ hồ `de/com/mi/cua/oc…`, "pho" chỉ ở đầu tên) → `cuisine` → `kind`. Món cụ thể đứng trước món chung
  (`bún bò` trước `bún`, `bánh mì` trước `mì`). Cố ý KHÔNG có `restaurant`/`eatery`/`park`/`museum`/`play`: quán ăn không rõ món,
  công viên, bảo tàng vẫn ra bản đồ thu nhỏ (ảnh chung chung gây hiểu nhầm hơn).
- Thêm/đổi món: thêm luật + khoá vào `DISH_KEYS`, nhãn `place.dish.<khoá>` ở vi + en (thiếu nhãn = lỗi kiểu), ảnh vào `scripts/dish_images.json`,
  chạy `python3 scripts/dish_images.py` (Pillow; chỉ nhận CC0/PD/CC-BY/CC-BY-SA ≥ 800 px; ghi `frontend/public/dishes/` + manifest).
- **Ảnh phải duyệt bằng mắt**: tìm theo từ khoá trên Commons trả rất nhiều ảnh lạc đề ("lẩu dê" → ảnh Lưu Đức Hoa, "ốc Sài Gòn" → hiện vật
  bảo tàng). Tiêu chí: đúng món, không mặt người nhận ra được, không chữ/watermark/logo chuỗi khác. Món nhiều quán có nhiều biến thể
  (`ca-phe` 3, `tra-sua` 2), chọn ổn định theo băm `external_id`.
- **Ảnh chuỗi chọn tay**: `scripts/brand_wikidata.json` mục `file` (brand_key → tệp Commons) thắng P18 và không cần Q-id;
  có mục `file` thì brand_key bị gỡ khỏi `skip`.

