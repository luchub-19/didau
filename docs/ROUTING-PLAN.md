# Plan: chỉ đường host online (Stadia) + vẽ đúng đoạn quán → quán

Lập 2026-12-03. Mỗi task (R1…R7) là **một session CLI**; bàn giao bằng cách ghi vào bảng "Tiến độ" cuối file.
Mã R-x để tránh trùng mã Sheet nhóm (T1.1…T6.2) — muốn đưa lên Sheet thì người dùng tự thêm.

## 1. Hiện trạng (đã kiểm 2026-12-03)

**A. Valhalla phụ thuộc PC ở nhà.** Render gọi `VALHALLA_URL` = Funnel của PC `luckmintpc` → Caddy (khoá `X-Route-Key`)
→ Valhalla docker. PC tắt/mất mạng ⇒ mọi đường lùi về ước lượng (nét thẳng). Lần gọi thật gần nhất: 02/12, đều 200.

**B. Đoạn quán → quán luôn vẽ thẳng — lỗi code, không phải lỗi Valhalla.** Commit `3151b6d` ("luu", 02/12, merge qua
`7395045`) thêm vòng đa chặng nhà → quán 1 → … → quán K → nhà:
- `frontend/src/components/algo/useAlgoRoutes.ts:64-70` chỉ gọi `GET /routes/me` cho quán **đầu** và **cuối**;
- `frontend/src/components/algo/RouteLayer.ts:75-78` vẽ mọi đoạn quán i → quán i+1 bằng `straight(...)`, `real: false`,
  cứng — backend **không có API** trả đường giữa hai quán tuỳ ý (chỉ có `schedule/routes` cho mục đã vào lịch).

**Code backend liên quan** (`backend/app/domain/patterns/itinerary/travel.py`):
- `ValhallaEstimator` (dòng ~417): `POST {url}/route` (shape) + `POST {url}/sources_to_targets` (km), header `X-Route-Key`,
  lỗi → nghỉ `VALHALLA_COOLDOWN_S` = 60 s, không bao giờ ném lỗi ra ngoài.
- `DbCachedEstimator.warm` (dòng ~654): hỏi km các cặp thiếu bằng **một hình chữ nhật nhỏ nhất** nguồn × đích.
- `DbCachedEstimator.routes` (dòng ~690): thiếu shape → `/route` từng cặp, ghi `travel_legs` (không TTL).
- `backend/app/services/route_service.py`: `warm_room` (home↔quán hai chiều + quán↔quán mọi cặp → ma trận; rồi shape tối đa
  `ROUTE_WARM_SHAPE_LIMIT` = 60), `my_routes`, `schedule_routes`.
- Hợp đồng: `docs/CONTRACTS.md` mục 37 (`routes/me`) và 38 (`schedule/routes`).

## 2. Stadia Maps — sự thật đã tra (docs.stadiamaps.com, 2026-12-03)

| | |
|---|---|
| Route | `POST https://api.stadiamaps.com/route/v1` — thân kiểu Valhalla (`locations`, `costing`, `units`…) |
| Matrix | `POST https://api.stadiamaps.com/matrix/v1` — thân `sources`/`targets` `{lat, lon}`, `costing` |
| Khoá (server) | header `Authorization: Stadia-Auth <KEY>` hoặc `?api_key=` — **dùng header** (khoá không lọt vào log URL) |
| Gói Free | 200 000 credit/tháng, không thẻ, **phi thương mại / học thuật**; hết credit ⇒ mọi API trả **429** tới đầu tháng (không tính tiền) |
| Giá | route = **20 credit/lần**; matrix = **10 credit/ô** (nguồn × đích); matrix tối đa **625 ô/lần** |
| Giới hạn khác | route ≤ 50 điểm; nhóm "motor scooter" b-line ≤ 500 km (route), ≤ 200 km (matrix) |

**Chưa xác minh được — R1 phải thử thật:** (1) `costing: "motor_scooter"` có được nhận không (trang limits có nhóm
"motor scooter" nên khả năng cao là có); (2) phản hồi có đúng `trip.legs[].shape` (polyline 6) và `sources_to_targets`
như Valhalla không; (3) mã lỗi khi hết credit / quá 625 ô.

**Lưu ý điều khoản:** trang limits ghi "bulk downloading or caching is prohibited". Backend lưu km/shape vào
`travel_legs` vĩnh viễn → xem câu hỏi Q1.

### Ước lượng credit (phòng điển hình: 4 thành viên + điểm hẹn = H 5, P 10 quán)
| Việc | Code hiện tại | Sau R3 | Đo thật R3 (Stadia, local, 2026-12-03) |
|---|---|---|---|
| Làm ấm km lần đầu (2·H·P + P·(P−1) = 190 cặp) | hình chữ nhật 15×15 = 225 ô → 2 250 | đúng 190 ô → 1 900 | **190 ô / 1 900** ✓ (cộng 6 lượt làm ấm khi thành viên + quán vào dần; 12 yêu cầu) |
| Thêm 1 quán sau đó (cần 2·(H+P) = 30 cặp) | hình chữ nhật 16×16 = 256 ô → **2 560** | 30 ô → **300** | 2·(H+P) ô ✓ (quán thứ 13: 34 ô / 2 yêu cầu / 340) — **nếu không nhớ ô null**: +28 ô hỏi lại (580 thay 300) |
| Ô ma trận `null` (điểm xa đường xe máy) | hỏi lại MỖI lượt: ~2·(H+P)·10 credit/điểm/lượt | — | nhớ RAM 24 h ⇒ 0; mất khi process khởi động lại ⇒ hỏi lại 1 lần (đo: 58 ô = 580) |
| Shape lúc làm ấm | tới 60 route → 1 200 | chỉ chặng lịch (~3 route) → 60 | 0 route (phòng đo chưa có lịch); test tích hợp: đúng 1 route cho lịch 2 mục |
| Xem vòng của mình K = 3 (4 route, lần đầu) | — | 80 / người | `routes/me` 1 quán = 2 route = 40 ✓ |

⇒ Sau R3 ~2 300 credit/phòng lần đầu ⇒ **~80 phòng/tháng** trong gói Free (đo xác nhận). Không sửa warm thì mỗi lần thêm quán tốn gấp ~8.
Phòng đo (H 5 = 4 thành viên + điểm hẹn, P 10 địa danh thật TP.HCM): 2/11 điểm (Landmark 81, một toạ độ Q7) có MỌI ô vào/ra `null` ⇒ ~13 % ô.
Render ngủ → process mới ⇒ lượt làm ấm đầu sau khi thức hỏi lại ô null của phòng đó một lần.

## 3. Quyết định đề xuất (session cứ theo, trừ khi người dùng đổi)
- **D1** Giữ nguyên `ROUTING_PROVIDER=valhalla` + cache DB. Thêm `VALHALLA_FLAVOR = self | stadia` (mặc định `self`):
  khác nhau ở đường dẫn (`/route` + `/sources_to_targets` ↔ `/route/v1` + `/matrix/v1`), cách gửi khoá
  (`X-Route-Key` ↔ `Authorization: Stadia-Auth`), trần ô ma trận (2 500 ↔ 625). PC ở nhà vẫn dùng lại được chỉ bằng đổi env.
- **D2** Làm ấm km gửi **đúng các cặp cần** (gom các nguồn có cùng tập đích thành một hình chữ nhật, cắt ≤ trần ô) thay
  cho một hình chữ nhật bao — áp cho cả hai flavor (vô hại với PC).
- **D3** Flavor `stadia`: shape lúc làm ấm chỉ cho chặng lịch; đường nhà ↔ quán lấy **khi có người xem** (đã có sẵn
  trong `routes/me`). Thêm trần credit/ngày trong process (`VALHALLA_DAILY_CREDITS`, mặc định 6 000 ≈ 200 000/31);
  vượt trần ⇒ coi như lỗi (lùi ước lượng). Gặp **429** ⇒ nghỉ dài (`VALHALLA_COOLDOWN_429_S`, mặc định 900 s).
- **D4** API mới `GET /api/v1/rooms/{room_id}/routes/me/chain?place_id=a&place_id=b&…` (1–8 quán, theo đúng thứ tự):
  `{ place_ids, to_first, legs: [{from_place_id, to_place_id, km, minutes, shape, source}], from_last }`.
  Chỉ nhà **người gọi** (CR-11), đoạn quán → quán không chứa toạ độ ai. Giữ `routes/me` cũ cho K = 1. Cặp liền nhau
  trùng quán ⇒ bỏ qua (không gọi mạng).
- **D5** Frontend vòng K ≥ 2 dùng API chain: đoạn nào có `shape` vẽ đường thật, không có mới vẽ thẳng nét đứt;
  chip "ước lượng" (`MultiStageOmpCard`) bật khi **bất kỳ** đoạn nào thiếu shape.
- **D6** `docs/CONTRACTS.md`: thêm mục mới cho D4 (repo không còn `CHANGE_REQUESTS.md` sau đợt dọn của nhóm — ghi lý do
  ngay trong mục). Thứ tự commit/push: chỉ khi người dùng bảo.
- **D7** (người dùng chốt 2026-12-03, lúc làm R3) Ô ma trận được trả lời `distance: null` **nhớ trong RAM**
  `ROUTE_NULL_CELL_TTL_S` = 24 h: làm ấm không hỏi lại; không ghi DB; vẫn hiện ước lượng. Yêu cầu lỗi / không phản hồi /
  chạm trần credit KHÔNG bị nhớ (lần sau hỏi lại). Không lùi sang `/route` cho ô null (đắt hơn, có thể cũng lỗi).

## 4. Câu hỏi cho người dùng — ĐÃ CHỐT 2026-12-03
- **Q1 → giữ cache `travel_legs` không TTL** (dự án học thuật, quy mô nhỏ, cache để khỏi gọi lặp); R6 ghi rõ rủi ro
  điều khoản "caching" của Stadia trong `docs/VALHALLA.md`. Không làm TTL.
- **Q2 → tắt hẳn Valhalla trên PC** sau khi Stadia chạy ổn trên Render (R6). Funnel của PC chỉ trỏ `:443` + `:8443` →
  gate `:8080` (kiểm 2026-12-03), không phục vụ open-webui/searxng ⇒ tắt được an toàn. Vẫn giữ flavor `self` trong code
  (bật lại PC chỉ cần đổi env).

## 5. Task

Lệnh kiểm chung (phải xanh trước khi đánh DONE):
```bash
cd backend && poetry run ruff check . && poetry run pytest      # cần `docker compose up -d db` cho test tích hợp
cd frontend && npm run lint && npm test && npm run build
```
Nếu `poetry run` trỏ venv rỗng: dùng `~/.cache/pypoetry/virtualenvs/didau-backend-*/bin/python -m pytest`.
Không test nào gọi mạng thật (httpx `MockTransport` / MSW). Chưa bật được DB ⇒ ghi "test tích hợp CHƯA chạy".

### R0 — Việc của người dùng (không phải session)
1. Đăng ký https://stadiamaps.com (gói Free, chọn mục đích học thuật/phi thương mại), tạo **API key**.
2. Đặt khoá vào `backend/.env` (local, không commit): `STADIA_API_KEY=` — R1 đọc từ đây.
3. ~~Trả lời Q1~~ — đã chốt (§4).

### R1 — Thử Stadia thật, chốt các điểm chưa xác minh · **Sonnet 5.5, effort medium** · cần R0
- **Sửa/tạo:** `scripts/stadia_probe.py` (chạy tay, được gọi mạng như `build_osm_pois.py`), mục "Kết quả R1" ở file này.
- **Làm:** 10 cặp điểm TP.HCM (Bến Thành ↔ Phú Mỹ Hưng, Q1 ↔ Thủ Đức, Gò Vấp ↔ Q7…): gọi Stadia `route/v1` +
  `matrix/v1` với `motor_scooter`, và Valhalla PC (Funnel + khoá trong `~/valhalla/route.env` trên PC, qua SSH) cùng cặp.
  Ghi: costing có nhận không; dạng phản hồi (có `trip.legs[0].shape`, `trip.summary.length`, `sources_to_targets[i][j].distance`?);
  độ chính xác polyline (giải bằng precision 6 có ra toạ độ hợp lý); bảng km Stadia vs PC (chênh %); mã lỗi khi gửi
  matrix 26×26 (> 625 ô) — **đừng** cố tình tiêu hết credit. Tổng tiêu < 2 000 credit.
- **Xong khi:** mục "Kết quả R1" trả lời đủ 3 câu ở §2 + bảng 10 tuyến; nếu `motor_scooter` bị từ chối ⇒ dừng, ghi
  phương án (`motorcycle`?) và hỏi người dùng trước R2.
- **Kiểm lỗi:** script chạy lại được (idempotent, chỉ đọc), không in khoá ra màn hình/log; `ruff check scripts/stadia_probe.py`.

### R2 — Backend: flavor Stadia trong `ValhallaEstimator` · **Sonnet 5.5, effort high** · cần R1 + Q1
- **Sửa:** `backend/app/config.py`, `backend/app/core/algo_config.py`, `backend/app/domain/patterns/itinerary/travel.py`
  (chỉ `ValhallaEstimator` + `get_travel_estimator`), `backend/.env.example`, `backend/tests/unit/test_valhalla_estimator.py`.
- **Làm (D1, phần 429/trần của D3):** `VALHALLA_FLAVOR`; bảng đường dẫn + cách gửi khoá theo flavor; trần ô theo flavor
  (625 cho stadia) thay cho hằng `VALHALLA_MAX_PAIRS` cố định; parse theo đúng dạng R1 ghi lại; 429 ⇒ nghỉ
  `VALHALLA_COOLDOWN_429_S`; bộ đếm credit/ngày (route 20, matrix 10/ô, đặt lại theo ngày giờ VN) ⇒ vượt trần thì không gọi.
  Khoá singleton `get_travel_estimator` phải gồm biến mới.
- **Test thêm (MockTransport):** đường dẫn + header đúng cho từng flavor; khoá không bao giờ nằm trong URL; 429 ⇒ nghỉ dài
  và lần gọi kế không ra mạng; vượt trần credit ⇒ không ra mạng, trả ước lượng; ma trận 30×30 với flavor stadia bị cắt
  thành các yêu cầu ≤ 625 ô và ghép đúng chỉ số; flavor `self` giữ nguyên hành vi cũ (test cũ xanh nguyên).
- **Xong khi:** lệnh kiểm backend xanh; đặt env stadia ở local, gọi `routes/me` một phòng thật ⇒ `source: VALHALLA` + có shape.

### R3 — Backend: làm ấm tiết kiệm credit · **Opus 5.5, effort high** · cần R2
- **Sửa:** `travel.py` (`DbCachedEstimator.warm`), `backend/app/services/route_service.py` (`warm_room`),
  `algo_config.py`, `backend/tests/unit/test_travel_estimator.py` (hoặc file test warm hiện có), `scripts/warm_routes.py`
  (chỉ docstring nếu cần).
- **Làm (D2, D3):** gom cặp thiếu theo nguồn → nhóm nguồn có cùng tập đích → mỗi nhóm một hình chữ nhật đúng, cắt theo
  trần ô; flavor stadia: shape lúc làm ấm chỉ chặng lịch. Log một dòng số ô + credit ước tính mỗi lần làm ấm.
- **Test:** thêm 1 quán vào phòng đã ấm (H 5, P 10) ⇒ tổng ô gửi đi đúng 30 (không 256); không cặp nào bị hỏi hai lần;
  cặp lỗi không ghi cache; flavor self vẫn làm ấm đủ như cũ.
- **Xong khi:** lệnh kiểm backend xanh; bảng §2 "Sau R3" được đo lại bằng log trên phòng thật (local) và sửa số nếu lệch.

### R4 — Backend: API vòng đường của tôi (`routes/me/chain`) · **Sonnet 5.5, effort high** · không cần R1–R3 (làm song song được)
- **Sửa:** `backend/app/api/v1/routes.py`, `backend/app/schemas/route.py`, `backend/app/services/route_service.py`
  (thêm `my_chain_routes`, không sửa hàm cũ), `backend/tests/integration/test_phase7_t95.py` (hoặc file test mới cạnh nó),
  `docs/CONTRACTS.md` (mục mới sau mục 38).
- **Làm (D4, D6):** validate 1–8 `place_id`, mọi quán thuộc phòng và có toạ độ (lỗi như mục 37: `PLACE_NOT_FOUND`,
  `NO_PLACE_COORDS`, `NO_ORIGIN`, 422 khi rỗng/quá 8); các cặp `[(home, q1), (q1, q2), …, (qK, home)]` qua **một** lần
  `routes_for(...)`; còn ô ước lượng ⇒ `request_warm`.
- **Test:** thứ tự `legs` đúng thứ tự gửi; phản hồi không có toạ độ nào (CR-11: duyệt JSON tìm khoá lat/lng); người khác
  trong phòng gọi cùng danh sách ⇒ `to_first/from_last` là nhà của họ; quán phòng khác ⇒ 404; 9 quán ⇒ 422;
  quán trùng liền nhau ⇒ không leg rỗng/không gọi mạng; estimator giả (không mạng).
- **Xong khi:** lệnh kiểm backend xanh; `docs/CONTRACTS.md` có mục mới đủ Method/Auth/Response/Error như mục 37.

### R5 — Frontend: vẽ đường thật cho đoạn quán → quán · **Sonnet 5.5, effort high** · cần R4
- **Sửa:** `frontend/src/services/api/algoApi.ts`, `frontend/src/types/api.ts`, `frontend/src/store/useAlgoStore.ts`,
  `frontend/src/components/algo/useAlgoRoutes.ts`, `frontend/src/components/algo/RouteLayer.ts`,
  `frontend/src/components/activities/MultiStageOmpCard.tsx` (chỉ cờ ước lượng), `frontend/src/mocks/handlers.ts`,
  `frontend/src/__tests__/algo_t96.test.tsx` (+ test mới nếu cần).
- **Làm (D5):** K ≥ 2 gọi `getMyChainRoutes(roomId, recommendedIds)` (debounce như cũ, chống gói trễ bằng seq như
  `mySeq`); K = 1 giữ `routes/me`. `buildRouteFeatures`: mỗi leg có shape ⇒ `real: true`, không ⇒ thẳng nét đứt.
  Không thêm chuỗi hiển thị mới nếu không cần; nếu thêm phải có cả `vi.ts` + `en.ts`.
- **Test:** `buildRouteFeatures` với chain có shape ở mọi đoạn ⇒ không feature nào `real: false`; thiếu shape 1 đoạn ⇒
  đúng 1 nét đứt; cờ ước lượng; MSW handler cho endpoint mới; đổi danh sách đề xuất nhanh ⇒ phản hồi cũ bị bỏ.
- **Xong khi:** lệnh kiểm frontend xanh; chạy dev (backend local + Valhalla/Stadia) với phòng có đề xuất ≥ 2 quán ⇒
  ảnh chụp bản đồ không còn nét thẳng giữa các quán (lưu `docs/screens/routing-chain.png`).

### R6 — Tài liệu + triển khai · **Sonnet 5.5, effort medium** · cần R2, R3, R5 (+ người dùng)
- **Sửa:** `docs/VALHALLA.md` (thêm mục "Stadia": env, credit, cách quay lại PC, rủi ro điều khoản theo Q1), `docs/DEPLOY.md`
  (env Render), mục Tiến độ ở file này.
- **Người dùng làm:** trên Render đặt `VALHALLA_FLAVOR=stadia`, `VALHALLA_URL=https://api.stadiamaps.com`,
  `VALHALLA_KEY=<khoá Stadia>` và (tuỳ) `VALHALLA_DAILY_CREDITS`. Quy trình triển khai từ `From-haven/Hangout-planner/main`
  nằm trong [hướng dẫn deploy](DEPLOY.md#41-chuyển-nguồn-deploy-sang-repo-đồ-án).
- **Session kiểm sau deploy:** `scripts/warm_routes.py` trên một phòng demo ⇒ thoát 0; xác nhận log gate PC
  (`docker logs valhalla-gate`) không có `/route` mới sau deploy ⇒ Render đang gọi Stadia; xem dashboard Stadia số credit
  đã dùng (người dùng chụp gửi).
- **Tắt PC (Q2), chỉ sau khi bước trên pass — người dùng chạy (cần sudo) trên PC qua `ssh luckng19@100.67.185.8`:**
  `sudo tailscale funnel reset` (gỡ cả `:443` và `:8443`); rồi
  `docker update --restart=no valhalla valhalla-gate && docker stop valhalla valhalla-gate` (giữ image + tile để bật lại).
  Session kiểm: `curl https://luckmintpc.tailef8420.ts.net/status` không còn trả lời; app trên deploy vẫn có đường thật.
  Ghi vào `docs/VALHALLA.md` cách bật lại (ngược các lệnh trên + đổi env Render về `self`).

### R7 — Kiểm lỗi cuối toàn bộ · **Opus 5.5, effort high** · cần R1–R6
- **Không sửa code** trừ lỗi tìm ra (mỗi lỗi sửa ghi rõ vào Tiến độ).
- **Làm:** (1) chạy đủ lệnh kiểm backend + frontend; (2) `/code-review high` trên diff từ commit trước R2 tới HEAD;
  (3) rà CR-11: grep mọi response mới không có lat/lng của người khác; (4) rà khoá Stadia không nằm trong repo
  (`git log -p | grep -i stadia-auth`/`api_key=`), không in ra log; (5) thử tay trên bản deploy: phòng K = 1, K = 3, lịch
  ≥ 2 mục, thành viên chưa chia sẻ vị trí, và **Stadia lỗi** (đặt khoá sai ở local) ⇒ app vẫn chạy bằng ước lượng,
  không màn trắng; (6) theo dõi console + network trình duyệt không có lỗi đỏ.
- **Xong khi:** mọi mục trên pass hoặc có ghi chú lỗi còn mở + task sửa đề xuất.

### Thứ tự & song song
```
R0 (người) ──► R1 ──► R2 ──► R3 ──┐
R4 ──► R5 ────────────────────────┼──► R6 ──► R7
```
R4/R5 (sửa nét thẳng) không phụ thuộc Stadia — làm trước được, hiệu lực ngay với Valhalla PC.
R5 đụng code Quốc Học viết (`3151b6d`) — báo bạn ấy trước khi làm để tránh xung đột.

## 6. Tiến độ
| Task | Trạng thái | Ghi chú bàn giao |
|---|---|---|
| R0 | DONE 2026-12-03 | Khoá ở `backend/.env` (`STADIA_API_KEY`, đã ignore); gọi thử matrix 1×1 OK (xem Kết quả R1) |
| R1 | DONE 2026-12-03 | `scripts/stadia_probe.py` (chạy lại được, chỉ đọc, che khoá). `motor_scooter` nhận được; `route/v1` + `matrix/v1` đúng dạng Valhalla ⇒ R2 dùng lại parser, chỉ đổi đường dẫn + header. **Phát hiện cho R2/R3:** (a) ô matrix `distance: null` xảy ra cả ở Stadia lẫn PC dù `/route` cùng cặp vẫn ra (Bùi Viện → Landmark 81); (b) matrix 676 ô vẫn trả 200 (xem bên dưới) nhưng vẫn cắt ≤ 625 theo tài liệu; (c) hai lần chạy + matrix 676 ô tiêu ~600 + (có thể) 6 760 credit — người dùng kiểm dashboard. |
| R2 | DONE 2026-12-03 (backend 857 pass / 4 skip, ruff check xanh; thêm `test_val21…val32`, test cũ giữ nguyên) | `ValhallaEstimator(flavor="self"\|"stadia", daily_credits, cooldown_429_s, today)`. **stadia:** `/matrix/v1` + `/route/v1`, header `Authorization: Stadia-Auth` (không bao giờ `?api_key=`), trần 625 ô (`cfg.STADIA_MAX_PAIRS`; thuộc tính `est.max_pairs` theo flavor, flavor self vẫn đọc `cfg.VALHALLA_MAX_PAIRS` lúc gọi nên monkeypatch cũ chạy), credit route 20 / matrix 10·ô trừ TRƯỚC khi gọi (lỗi vẫn tính), đặt lại theo ngày giờ VN, vượt `VALHALLA_DAILY_CREDITS` ⇒ không ra mạng + KHÔNG vào cooldown. HTTP 429 (chỉ stadia) ⇒ nghỉ `VALHALLA_COOLDOWN_429_S` (900 s); lỗi khác vẫn 60 s. Env mới: `VALHALLA_FLAVOR`, `VALHALLA_DAILY_CREDITS`, `VALHALLA_COOLDOWN_429_S` (Settings + `.env.example`); khoá singleton `get_travel_estimator` gồm cả ba; flavor lạ ⇒ cảnh báo + dùng `self`. **R3 cần biết:** `fetcher.max_pairs`, `fetcher.credits_used_today` (RAM theo process, mất khi restart), `fetcher.flavor` để log/quyết định shape; `amatrix` vẫn chỉ nhận đích ≤ trần (đích > trần ⇒ trả ước lượng, không cắt cột). **Đã kiểm thật:** `ValhallaEstimator(flavor=stadia)` + khoá `backend/.env` ⇒ matrix 1×1 `VALHALLA` 8,319 km, route `VALHALLA` 8,318 km + shape (30 credit). **CHƯA làm:** gọi `routes/me` trên một phòng thật qua server+DB (chỉ kiểm ở mức estimator) — làm khi R3/R6. Chưa commit. |
| R3 | DONE 2026-12-03 (backend 865 pass / 4 skip, ruff xanh; thêm `test_val33…val38` unit + `test_val31` tích hợp; sửa `val12`, t95 `val23`/`val24` vốn giả định "một yêu cầu ma trận") | **Đã làm:** `plan_matrix_blocks(pairs, max_pairs)` (travel.py): gom cặp thiếu theo nguồn → nguồn cùng tập đích thành một hình chữ nhật ĐÚNG, cắt cột rồi hàng ≤ trần ô ⇒ không ô thừa, không cặp hỏi hai lần; `warm` chạy các khối song song `ROUTE_WARM_MATRIX_CONCURRENCY` = 4 (áp cả flavor self). `warm_room`: flavor stadia chỉ lấy shape chặng lịch (D3); log MỘT dòng/lượt `Làm ấm phòng … ma trận N ô / M yêu cầu, R route ⇒ ~C credit Stadia; … ô null đang nhớ bỏ qua; hôm nay X/Y credit`. **Lệch plan (D7, người dùng chốt):** đo thật thấy điểm xa đường (Landmark 81) có mọi ô `null` ⇒ trước đây bị hỏi lại mỗi lượt ⇒ thêm nhớ ô null trong RAM 24 h (`ROUTE_NULL_CELL_TTL_S`). **Task sau cần biết:** `ValhallaEstimator.amatrix_cells(o, d)` = một yêu cầu, trả `None` khi không phản hồi (khác ô null) — `_fetch_matrix` giờ trả `list \| None`; `FetchStats` (`matrix_cells`, `matrix_requests`, `routes`, `known_null`, `stadia_credits`) truyền qua `warm(..., stats=)`/`routes(..., stats=)`; `DbCachedEstimator(null_ttl_s=, clock=)`. Tạo mục lịch KHÔNG hẹn làm ấm (chỉ chia sẻ vị trí / thêm-sửa quán) — shape chặng lịch có khi `schedule/routes` được gọi. **Đo:** bảng §2 cột "Đo thật R3" (backend tạm `:8011` với env stadia, phòng `a70a072e…` + phòng dở `a45962f3…` còn trong DB local `tripper`); tổng tiêu ~4 460 credit. Cũng xác nhận mục "CHƯA làm" của R2: `routes/me` trên phòng thật qua server+DB ⇒ `VALHALLA` + có shape. Chưa commit. |
| R4 | DONE 2026-12-03 (backend 845 pass / 4 skip trên `tripper`, ruff xanh; skip thêm = đo tốc độ `pois` chưa nạp snapshot) | `GET /rooms/{id}/routes/me/chain?place_id=…` (1–8, theo thứ tự) → `{place_ids, to_first, legs[{from_place_id,to_place_id,km,minutes,shape,source}], from_last}`; `RouteService.my_chain_routes` (MỘT lần `routes_for`, còn ESTIMATE ⇒ `request_warm`); schema `ChainRoutesResponse`/`ChainRouteLeg`; CONTRACTS mục **41**. **Quyết định:** quán lặp liền nhau gộp một và `place_ids` trả danh sách ĐÃ gộp (R5 nên dùng `place_ids` của phản hồi để ghép với `legs`, không dùng danh sách gửi đi); K=1 ⇒ `legs=[]`; thứ tự lỗi quán → nhà (như mục 37). Test `test_val27…val30` thêm vào `test_phase7_t95.py` (thứ tự, CR-11 quét khoá lat/lng, người khác ⇒ nhà của họ, 404/401/422, 9 quán ⇒ 422, trùng liền nhau không ra mạng, tự lành, cờ tắt). **Môi trường:** DB test = `tripper_db` của repo này (`docker compose up -d db`, rồi `poetry run alembic upgrade head`; mặc định `config.py` trỏ `.../tripper`). Container cũ `didau_*` (compose `demo-project`, DB `didau` kẹt ở alembic 006) đã bị dừng (`docker stop`, không xoá) vì nó chiếm :5432 — người dùng xác nhận 2026-12-03 không còn dùng didau. |
| R5 | DONE 2026-12-03 (ảnh `docs/screens/routing-chain.png`). Frontend: lint xanh, build xanh, `algo_t96` 23/23 (thêm 10 test), toàn bộ 56 file xanh; 6 test hỏng ở `auth_and_admin`/`autoplan`/`room_shell`/`ui_room_places_voting` **hỏng sẵn** (đã kiểm bằng `git stash` frontend: cùng 6 lỗi, không liên quan). | `getMyChainRoutes` (algoApi, `place_id` lặp qua URLSearchParams) → `useAlgoStore.fetchMyChain` + `myChain {key, routes}` (dùng chung `mySeq` với `fetchMyRoutes` ⇒ đổi K 1↔≥2 hoặc đổi danh sách nhanh thì phản hồi cũ bị bỏ; lỗi khác giữ vòng cũ, `NO_ORIGIN` bật `myRoutesNoOrigin`). `useAlgoRoutes`: K=1 vẫn `routes/me`, K≥2 gọi chain với đủ `recommendedIds`; phần ghép tách thành hàm thuần `deriveChainSummary` (zustand SSR không thấy `setState` nên không test được qua render tĩnh), bỏ vòng có `key` lệch đề xuất, ghép bằng `place_ids` của phản hồi. `RecommendedChainInput.legs` mới (bắt buộc); `buildRouteFeatures`: đoạn có shape ⇒ `real: true`, thiếu ⇒ thẳng nét đứt; chấp nhận 1 quán sau khi gộp trùng. `chain.estimated` bật khi BẤT KỲ đoạn nào thiếu shape. MSW handler chain + `mockRouteLeg`. **Lệch plan:** không sửa `MultiStageOmpCard` (chip "ước lượng" nằm ở `MapView` đọc `chain.estimated` từ hook, không cần đổi); không thêm chuỗi i18n. **Đã kiểm thật:** UI dev (vite → backend local Stadia, phòng `524N6N`: Q1 + Thủ Đức, đề xuất Bùi Viện → Phú Mỹ Hưng) ⇒ chip "Your route (2 stops) · 45′" không ước lượng, vòng nhà → Bùi Viện → Phú Mỹ Hưng → nhà đều bám đường, không nét thẳng, console không lỗi (banner "Connection lost" = WS qua proxy vite, không liên quan). Trước đó qua API: backend local `:8011` + Stadia (`VALHALLA_FLAVOR=stadia`) trên phòng mới 2 người + 3 quán TP.HCM ⇒ `routes/me/chain` 200 trong 0,4 s, cả `to_first`, 2 `legs`, `from_last` đều `VALHALLA` + có shape. **Việc còn:** báo Quốc Học trước khi commit (code `3151b6d`). Chưa commit. Cách dựng lại cảnh chụp: tạo phòng qua API (`max_places_per_member` 5), gài localStorage `tripper.room.plan.v1.<roomId>` với 2 activity (act 1: 2 quán tranh nhau; act 2: 1 quán khoá), mở `/room/<roomId>`. |
| R6 | DONE 2026-12-03 (tài liệu xong; đã push `047c417`; Render `didau-backend` đã sửa build (Root Directory trống, Dockerfile `backend/Dockerfile`, context `.`) + env stadia, deploy xanh; `warm_routes.py` phòng S579BE thoát 0. **Stadia được gọi thật — chứng minh ở R7:** container Valhalla PC dừng từ 14:19, yêu cầu cuối ở gate là 02/12, mà phòng MỚI `PKH8FB` (toạ độ chưa có trong cache) vẫn ra đường thật mọi đoạn. **PC đã tắt (Q2)** — kiểm qua `ssh pc`: `tailscale funnel status` = `No serve config`, `valhalla`/`valhalla-gate` dừng + restart `no`, image/tile/Caddyfile còn; `curl` Funnel `:443`/`:8443` không kết nối được; Render vẫn 200. Cấu hình Funnel cũ + lệnh bật lại (cú pháp theo `tailscale funnel --help` 1.104.7, chưa chạy thử) ghi ở `docs/VALHALLA.md` mục "Quay lại PC". Còn của người dùng, không chặn DONE: chụp dashboard Stadia; báo Quốc Học (R5 đã nằm trong `047c417`)) | **Đã làm:** `docs/VALHALLA.md` thêm mục "Stadia" đầu file (env, bảng credit đo thật, rủi ro điều khoản Q1 — cache `travel_legs` không TTL, cách quay lại PC); `docs/DEPLOY.md` §2.1 thêm 5 env (`ROUTING_PROVIDER`, `VALHALLA_FLAVOR/URL/KEY/DAILY_CREDITS/COOLDOWN_429_S`). **Đã xong phần người dùng + kiểm:** env Render + push (`047c417`); kiểm sau deploy (xem cột trạng thái); tắt PC (người dùng tự chạy `funnel reset` + dừng container lúc ~14:19, không kịp chụp `funnel status` trước — cấu hình cũ lấy từ plan §4 Q2). |
| R7 | DONE 2026-12-03 (backend 868 pass / 4 skip trên `tripper_db`, ruff xanh; frontend lint + build xanh, 990 pass, 6 hỏng = đúng 6 test hỏng sẵn R5 đã ghi). **Sửa ở R7 CHƯA commit/deploy.** | **Kiểm:** (1) lệnh kiểm xanh như trên (venv `didau-backend-9ytkEAsm`, `poetry run` trỏ venv rỗng). (2) `/code-review high 65beca0..HEAD`: 8 phát hiện, tự kiểm lại từng cái — sửa 3 (dưới), bỏ: thứ tự lỗi chain (CONTRACTS mục 41 ghi "quán trước, nhà sau… như mục 37" nhưng mục 37 thực kiểm nhà trước — lệch câu chữ, frontend lọc quán thiếu toạ độ nên không ảnh hưởng), 2 quán trùng toạ độ ⇒ chip ước lượng mãi (hiếm), timeout 4 s cho khối ma trận Stadia lớn (để ý nếu log có `TimeoutError` ở `/matrix/v1`), CONTRACTS sửa không qua CR + commit gộp R2–R6 (đúng D6/ý người dùng). (3) CR-11: schema `ChainRoutesResponse`/`RouteLegOut` không trường toạ độ; quét JSON thật local + deploy không có khoá lat/lng; log Stadia chỉ ghi tên lớp lỗi. (4) Khoá: giá trị khoá trong `backend/.env` không xuất hiện trong `git log --all -p` hay cây repo; `.env` bị ignore; khoá chỉ đi header. (5) Local khoá SAI (`:8012`): `routes/me`, chain K=3, `schedule/routes` đều 200 `ESTIMATE`, UI chip "estimate · 3 stops" + nét đứt, console sạch. Deploy (phòng thử `PKH8FB`, toạ độ mới): K=3 + chặng lịch đều đường thật, K=1 `VALHALLA`+shape, thành viên chưa chia sẻ ⇒ `NO_ORIGIN` 404, 9 quán ⇒ 422. **Bằng chứng cho R6:** container `valhalla`/`valhalla-gate` trên PC đã DỪNG từ 14:19 (yêu cầu cuối ở gate 02/12) mà phòng mới vẫn có shape ⇒ Render đang gọi Stadia. (6) Console: không lỗi đỏ ngoài lúc Render sập. **Lỗi sửa:** (a) **Render OOM khi mở phòng** (có từ trước, ngoài routing): trang gửi 4 `/pois` song song, `get_poi_service` (`lru_cache`, dependency đồng bộ ⇒ threadpool) nạp snapshot 4 lần ⇒ RSS đỉnh 604 MB > 512 MB ⇒ Render sập ~1,5′ (tái hiện 3 lần trên deploy) → khoá `threading.Lock` + `_build_poi_service` + lifespan nạp sẵn (`main.py`); đo lại 244 MB dù 1 hay 4 yêu cầu; test `tests/unit/test_poi_service_singleton.py`. (b) **K > 8 không vẽ gì** (OMP không trần số hoạt động, chain 422) → `algoApi.getMyChainRoutes` chia khúc ≤ 8 gối đầu (`splitChain`/`mergeChainChunks`), không đổi CONTRACTS; mỗi khúc thừa +2 route. (c) **`/route` "không có đường"** tốn lại 20 credit mỗi lượt xem VÀ (phát hiện thêm) HTTP 400 làm cả estimator nghỉ 60 s → 400 + `error_code` Valhalla ⇒ `NO_ROUTE` không nghỉ (`aroute_checked`); `DbCachedEstimator.routes` nhớ cặp NO_ROUTE trong RAM `ROUTE_NULL_CELL_TTL_S`, tách khỏi bộ nhớ ô ma trận null (R1: ô null mà `/route` vẫn có đường); test `val39`, `val40`. (d) `fetchMyChain` lỗi khác `NO_ORIGIN` giờ tắt cờ nhắc chia sẻ (như `fetchMyRoutes`). **Chưa kiểm:** dạng 400 thật của Stadia khi không có đường (thử 1 điểm giữa biển thì Stadia vẫn ra đường qua phà) — theo tài liệu Valhalla; 400 không `error_code` vẫn xử lý như lỗi cũ. **Việc còn:** commit + push để deploy (a); sau deploy mở phòng `PKH8FB` vài lần, `curl /healthz` không còn 429/503; xem Render Events có "Out of memory" trước giờ deploy để xác nhận (a). |

### Kết quả R1
Thử sớm lúc làm R0 (2026-12-03, 10 credit): `POST /matrix/v1`, header `Authorization: Stadia-Auth`, `costing: "motor_scooter"`,
Bến Thành (10.7725, 106.6980) → Phú Mỹ Hưng (10.7290, 106.7190) ⇒ **HTTP 200**, phản hồi đúng dạng Valhalla
`{"sources_to_targets": [[{"from_index":0,"to_index":0,"distance":8.319,"time":750,…}]], "units":"kilometers", "algorithm":"costmatrix"}`
⇒ `motor_scooter` được nhận; `_parse_matrix` hiện tại đọc được nguyên dạng này. R1 còn phải kiểm: `route/v1` (shape),
bảng 10 tuyến so với PC, lỗi khi > 625 ô.

**Chạy đầy đủ 2026-12-03** (`scripts/stadia_probe.py --over-limit`; script lấy khoá từ `backend/.env`, PC gọi `localhost:8002` qua SSH nên không cần `X-Route-Key`).

1. **`motor_scooter` có được nhận không → CÓ**, cả `route/v1` lẫn `matrix/v1` (HTTP 200 cho 10 route + 10 ma trận 1×1; PC có 2 ô null). Không cần `motorcycle`.
2. **Dạng phản hồi → giống Valhalla.** `route/v1`: `trip.{summary,legs,locations,status,…}`, `trip.summary.length` (km, vì `units: kilometers`),
   `trip.legs[0].shape` là polyline **precision 6**; chấp nhận `directions_type: "none"` (như code hiện tại). Giải ra toạ độ hợp lý
   (nằm trong khung TP.HCM, điểm đầu/cuối cách điểm yêu cầu 22–59 m; số điểm 110–743/tuyến). `matrix/v1`: `sources_to_targets[i][j]`
   có `from_index`, `to_index`, `distance` (km), `time` (s), `cost` + vài khoá phụ (`begin_lat`… — **không** được chuyển cho client, CR-11);
   `_parse_matrix` đọc nguyên dạng này. Ô không có đường: `distance: null` (parser đã bỏ qua đúng).
3. **Lỗi khi quá 625 ô → KHÔNG có lỗi:** matrix 26×26 = 676 ô vẫn trả **HTTP 200** (đã nhận về dữ liệu, chưa đếm đủ hàng/ô vì lúc chạy
   script chỉ in 400 ký tự đầu; bản script hiện tại đã in số hàng/ô/null). Trần 625 trong tài liệu có vẻ không được cưỡng chế ở gói Free, nhưng
   **đừng dựa vào**: R2 vẫn cắt ≤ 625 ô/yêu cầu. Chưa biết mã khi hết credit (429 theo tài liệu — chưa thử, không nên thử).
   Credit: mỗi lần chạy thường 300 (10 route × 20 + 10 matrix 1×1 × 10); lần có `--over-limit`
   thêm matrix 676 ô = **có thể 6 760 credit** (≈ 3,4 % gói tháng). Tổng hai lần chạy ≈ 7 360. ⇒ **người dùng nhìn dashboard Stadia để
   biết số thật** (nếu ~600 thì Stadia chỉ tính theo trần, nếu ~7 360 thì tính đủ ô). **Đừng chạy lại `--over-limit`.**

**Bảng 10 tuyến** (km; "S" = Stadia, "PC" = Valhalla trên PC; `—` = không có):
| Tuyến | Thẳng | S route | S matrix | PC route | PC matrix | S/PC route |
|---|---:|---:|---:|---:|---:|---:|
| Bến Thành → Phú Mỹ Hưng | 5,35 | 8,32 | 8,32 | 7,30 | 7,30 | +14,0 % |
| Q1 (Nhà Thờ) → Thủ Đức | 11,06 | 13,27 | 13,27 | 13,65 | 13,65 | −2,8 % |
| Gò Vấp → Quận 7 | 13,20 | 24,48 | 24,48 | 23,97 | 24,54 | +2,1 % |
| Tân Sơn Nhất → Chợ Lớn | 7,51 | 9,04 (*) | — | — | — | — |
| Bùi Viện → Landmark 81 | 4,40 | 6,40 | — | 6,41 | — | −0,2 % |
| Quận 3 → Quận 10 | 2,15 | 3,29 | 3,29 | 3,29 | 3,29 | 0,0 % |
| Bình Thạnh → Phú Nhuận | 3,40 | 4,82 | 4,82 | 4,82 | 4,82 | 0,0 % |
| Quận 4 → Quận 8 | 9,22 | 12,78 | 14,26 | 12,91 | 12,91 | −1,0 % |
| Tân Bình → Quận 12 | 7,44 | 11,18 | 11,19 | 11,18 | 11,34 | 0,0 % |
| Thảo Điền → Chợ Bến Thành | 5,62 | 8,19 | 8,19 | 7,62 | 7,62 | +7,4 % |

Chênh route Stadia vs PC (9 tuyến so được): trung bình 3,1 %, tối đa 14,0 % (Stadia thường **dài hơn** ở tuyến qua nội đô — dữ liệu/luật rẽ khác;
chấp nhận được). (*) Tân Sơn Nhất: PC không có đường; Stadia có nhưng điểm cuối bị gán cách 577 m ⇒ điểm trong sân bay/khu hạn chế, không phải lỗi.
Điều R2/R3 cần biết: (i) ô matrix `null` là bình thường (cùng ở cả hai engine) ⇒ ô đó lùi ước lượng, **đừng ghi cache**; (ii) matrix và route
của cùng cặp có thể lệch (Q4 → Q8: 14,26 vs 12,78 trên Stadia) ⇒ đừng so km giữa hai nguồn trong cùng một phép tính; (iii) Stadia nhanh hơn PC không đo được ở đây.
