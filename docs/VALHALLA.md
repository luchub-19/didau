# Chỉ đường: Stadia Maps (mặc định từ 2026-12-03) hoặc tự host Valhalla

> **Từ 2026-12-03 Render gọi Stadia Maps (`VALHALLA_FLAVOR=stadia`), không còn phụ thuộc PC ở nhà.** Mục "Stadia" ngay dưới
> là bản đang dùng; các mục §1–§7 là cách tự host Valhalla trên PC — vẫn chạy được, chỉ cần đổi env (xem "Quay lại PC").
> Plan + số đo: `docs/ROUTING-PLAN.md`.

## Stadia Maps (flavor `stadia`)

Cùng giao thức Valhalla, khác đường dẫn/khoá: `POST /route/v1` (shape) + `POST /matrix/v1` (km), `costing: motor_scooter`
(đã kiểm nhận được), header `Authorization: Stadia-Auth <KEY>` — **không bao giờ** `?api_key=` (khoá lọt vào log URL).
Không phản hồi/lỗi ⇒ vẫn lùi về ước lượng như trước, app không hỏng.

**Env trên Render** (backend; khoá thật chỉ đặt ở Render + `backend/.env` local đã ignore, không commit, không dán chat):
| Biến | Giá trị | Ghi chú |
|---|---|---|
| `ROUTING_PROVIDER` | `valhalla` | giữ nguyên |
| `VALHALLA_FLAVOR` | `stadia` | mặc định `self`; giá trị lạ ⇒ cảnh báo + dùng `self` |
| `VALHALLA_URL` | `https://api.stadiamaps.com` | |
| `VALHALLA_KEY` | khoá Stadia | gửi qua header `Authorization: Stadia-Auth` |
| `VALHALLA_DAILY_CREDITS` | `6000` (mặc định) | trần credit/ngày giờ VN, đếm trong RAM; vượt ⇒ không ra mạng, lùi ước lượng (không vào cooldown) |
| `VALHALLA_COOLDOWN_429_S` | `900` (mặc định) | nghỉ sau HTTP 429 (hết credit tháng / quá tốc độ) |
Local: `backend/.env` dùng `STADIA_API_KEY` cho `scripts/stadia_probe.py`; server local cần đặt cùng bộ biến trên.

**Credit (gói Free 200 000/tháng, phi thương mại/học thuật, không thẻ; hết ⇒ mọi API trả 429 tới đầu tháng, không tính tiền):**
route = 20/lần, matrix = 10/ô (≤ 625 ô/yêu cầu; code cắt khối ≤ `STADIA_MAX_PAIRS` = 625). Số đo thật (R3): làm ấm một phòng
điển hình (4 thành viên + điểm hẹn, 10 quán) = 190 ô ≈ **1 900 credit**; thêm một quán ≈ 300–340; xem vòng của mình K quán ≈ 20/đoạn
có shape ⇒ **~80 phòng/tháng** trong gói Free. Hai lượt thử R1 đã tiêu ~600–7 360 credit (đối chiếu dashboard).
Cách giảm: làm ấm chỉ hỏi đúng các cặp thiếu; flavor stadia chỉ lấy shape chặng lịch lúc làm ấm, đường nhà ↔ quán lấy khi có người xem;
ô matrix `null` (điểm xa đường xe máy, ~13 % ô trong phòng đo) nhớ trong RAM 24 h (`ROUTE_NULL_CELL_TTL_S`) nên không bị hỏi lại.
Render ngủ/khởi động lại ⇒ bộ đếm credit ngày và bộ nhớ ô null mất: lượt làm ấm đầu sau khi thức hỏi lại ô null một lần.
Theo dõi: log mỗi lượt làm ấm có dòng `Làm ấm phòng … ⇒ ~C credit Stadia … hôm nay X/Y credit`; dashboard Stadia là số thật.

**Rủi ro điều khoản (Q1, người dùng chấp nhận 2026-12-03):** trang limits của Stadia ghi *"bulk downloading or caching is prohibited"*.
Backend vẫn lưu km/shape vào `travel_legs` **không TTL** (dự án học thuật, quy mô nhỏ, cache để khỏi gọi lặp credit). Nếu Stadia
phản đối hoặc dự án thương mại hoá: (1) chuyển về flavor `self`; (2) hoặc thêm TTL cho `travel_legs` (chưa làm); (3) xoá bảng
`travel_legs` nếu bị yêu cầu. Chỉ dùng cho phi thương mại.

**Quay lại PC ở nhà (flavor `self`)** — PC `luckmintpc` đã tắt theo Q2 (2026-12-03, kiểm qua `ssh pc`): `tailscale funnel status`
= `No serve config`; container `valhalla` + `valhalla-gate` dừng, restart policy `no`; còn nguyên image `valhalla-pinned:latest`,
`caddy:2-alpine`, tile `~/valhalla/custom_files`, `~/valhalla/Caddyfile` + `route.env` (khoá). Cấu hình Funnel trước khi gỡ (kiểm 2026-12-03,
plan §4 Q2): `:443` và `:8443` → `http://127.0.0.1:8080` (gate Caddy); Render khi đó gọi bản `:443` (URL không cổng).
1. Trên PC (`ssh pc`): `docker update --restart unless-stopped valhalla valhalla-gate && docker start valhalla valhalla-gate`.
2. Mở lại Funnel (cần sudo, tailscale 1.104): `sudo tailscale funnel --bg 8080` (`:443`) và, nếu cần, `sudo tailscale funnel --bg --https=8443 8080`.
   Kiểm: `tailscale funnel status` thấy cả hai cổng → `http://127.0.0.1:8080`; từ ngoài `curl -s -H "X-Route-Key: <khoá>" https://luckmintpc.tailef8420.ts.net/status`.
3. Render: `VALHALLA_FLAVOR=self`, `VALHALLA_URL=https://luckmintpc.tailef8420.ts.net`, `VALHALLA_KEY=<ROUTE_KEY trong ~/valhalla/route.env>`
   (xoá/để mặc định `VALHALLA_DAILY_CREDITS`; chỉ có tác dụng ở stadia). Render tự khởi động lại khi đổi env.
Code không cần đổi — cache `travel_legs` dùng chung giữa hai flavor.

---

# Tự host Valhalla trên PC (flavor `self`; việc của người)

Backend (Render) gọi Valhalla trên PC của nhóm qua tunnel có khoá. PC hỏng/tắt → app tự lùi về ước lượng; phòng demo đã
có km trong cache DB nên kết quả không đổi. Yêu cầu: Docker (Linux, hoặc Windows + WSL2), RAM ≥ 8 GB, PC bật suốt buổi.

Vì sao Valhalla: miễn phí, có chế độ xe máy (`motor_scooter`: tránh đường cấp cao, tốc độ trần mặc định 45 km/h), có API
ma trận và trả hình dạng đường đi. Đúng tới đâu phụ thuộc OpenStreetMap: đường lớn/cầu/một chiều tốt; hẻm thiếu trên OSM
thì đường dài hơn thật; không có kẹt xe (ALGO-03 đã có biên giờ cao điểm). Kiểm bằng §6.

## 1. Tải bản đồ (cắt TP.HCM cho nhẹ)
```bash
mkdir -p ~/valhalla/custom_files && cd ~/valhalla
wget https://download.geofabrik.de/asia/vietnam-latest.osm.pbf
# TP.HCM sau sáp nhập 2025 gồm cả Bình Dương, Bà Rịa–Vũng Tàu
osmium extract -b 106.30,10.30,107.60,11.50 vietnam-latest.osm.pbf -o custom_files/hcm.osm.pbf
# không cắt: cp vietnam-latest.osm.pbf custom_files/
```

## 2. Chạy Valhalla (image chính thức, tự dựng tile từ `.pbf` trong `custom_files`)
```bash
docker run -dt --name valhalla --restart unless-stopped -p 8002:8002 \
  -v $PWD/custom_files:/custom_files ghcr.io/valhalla/valhalla-scripted:latest
docker logs -f valhalla   # đợi dựng xong
```
Tài liệu: https://github.com/valhalla/valhalla/blob/master/docker/README.md

## 3. Thử nhanh (Bến Thành → Phú Mỹ Hưng)
```bash
curl -s localhost:8002/route -d '{"locations":[{"lat":10.7725,"lon":106.698},{"lat":10.7290,"lon":106.7180}],"costing":"motor_scooter","units":"kilometers"}' | head -c 400
curl -s localhost:8002/sources_to_targets -d '{"sources":[{"lat":10.7725,"lon":106.698}],"targets":[{"lat":10.7290,"lon":106.7180}],"costing":"motor_scooter","units":"kilometers"}'
```

## 4. Đặt khoá (Valhalla không có đăng nhập)
```
# Caddyfile
:8080 {
  @ok header X-Route-Key {env.ROUTE_KEY}
  handle @ok { reverse_proxy localhost:8002 }
  respond 403
}
```
```bash
ROUTE_KEY=<chuỗi-bí-mật-dài> caddy run --config Caddyfile
```

## 5. Mở tunnel
- **Tailscale Funnel** (nên dùng, địa chỉ cố định `https://<máy>.<tailnet>.ts.net`): `tailscale funnel 8080`.
- Cloudflare quick tunnel: `cloudflared tunnel --url http://localhost:8080` — địa chỉ **đổi mỗi lần chạy**, phải sửa env
  Render và chờ restart; tránh dùng hôm demo.
- Đặt trên Render: `ROUTING_PROVIDER=valhalla`, `VALHALLA_URL=<địa chỉ tunnel>`, `VALHALLA_KEY=<ROUTE_KEY>`.
  Gửi cho người cài đặt bằng kênh riêng, không dán lên chat nhóm.

## 6. Kiểm 10 tuyến (số cho báo cáo + hiệu chỉnh `MOTORBIKE_KMH`)
So km Valhalla với Google Maps chế độ xe máy (mở tay), ghi vào bảng:
| # | Từ | Đến | Valhalla (km) | Google xe máy (km / phút) | Chênh km |
| :-: | :--- | :--- | :-: | :-: | :-: |
| 1 | | | | | |

## 7. Hôm thuyết trình
Tắt chế độ ngủ của PC; kiểm `curl` qua địa chỉ tunnel (kèm header khoá) trước giờ; mở app trước 5′ (Render ngủ ~1′);
có video dự phòng.
