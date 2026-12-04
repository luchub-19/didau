<p align="center">
  <a href="https://didau-omega.vercel.app">
    <img src="frontend/public/logo-tripper.png" width="84" alt="Logo Tripper">
  </a>
</p>

<h1 align="center">Tripper</h1>

<p align="center">
  Lên kế hoạch đi chơi cho cả nhóm theo chuỗi hoạt động trong một phòng realtime.<br>
  Khi hoà phiếu, chọn lộ trình công bằng nhất cho người ở xa nhất bằng OMP + Quy hoạch động theo lớp.
</p>

<p align="center">
  <a href="https://didau-omega.vercel.app">Dùng thử</a> ·
  <a href="https://github.com/From-haven/Hangout-planner">Repo đồ án</a> ·
  <a href="docs/ALGORITHMS.md">Thuật toán</a> ·
  <a href="docs/CONTRACTS.md">API</a> ·
  <a href="docs/DEPLOY.md">Triển khai</a>
</p>

<br>

![Trang chủ Tripper: bản đồ 3D TP.HCM](docs/proposal/mvp/screens/01-trang-chu.jpg)

> [!NOTE]
> Backend chạy gói miễn phí của Render, nên lần mở đầu tiên có thể mất khoảng một phút để máy chủ khởi động.

## Giới thiệu

"Tối nay đi đâu?" thường kéo dài cả buổi trong nhóm chat: người gửi link quán, người thả tim, rồi hai quán bằng phiếu
và không ai muốn quyết. **Tripper** gom việc đó vào một phòng chung theo luồng tự nhiên của một buổi đi chơi:
**Kho quán (Idea Pool) → Chuỗi Hoạt động → Bình chọn từng chặng → Chốt linh hoạt & Lịch giờ → Sổ ghi chú chung**.

Không cần tài khoản. Chủ phòng gửi mã 6 ký tự hoặc link qua Zalo/Messenger, bạn bè vào bằng một nickname và chia sẻ
nơi xuất phát. Bố cục giữ ổn định 3 cột trên desktop (`Kho quán | Chuỗi Hoạt động | Bản đồ / Lịch giờ`) và 4 tab trên
mobile để cả nhóm vừa thả quán vừa bình chọn theo từng điểm dừng.

<table>
  <tr>
    <td width="50%" valign="top">
      <b>1 · Gom quán vào Kho & Chia Hoạt động</b><br>
      <sub>Khoảng 70 000 quán thật ở TP.HCM và Hà Nội trên bản đồ; ai có quán hay cứ bỏ vào Kho trước rồi kéo sang từng Hoạt động (Ăn tối, Cafe, Tăng 2…).</sub>
      <br><br>
      <img src="docs/phase8/screens/t109/1366-z100-01-phong.png" alt="Danh sách quán và bản đồ">
    </td>
    <td width="50%" valign="top">
      <b>2 · Bình chọn từng chặng & Sổ ghi chú chung</b><br>
      <sub>Chỉ bình chọn trong các Hoạt động; mỗi quán có Sổ ghi chú chung (tối đa 400 ký tự) để cả nhóm dặn món ngon, chỗ gửi xe. Khi hoà nhiều chặng, OMP + Layered DP gợi ý tuyến tối ưu.</sub>
      <br><br>
      <img src="docs/phase8/screens/t109/1366-z100-02-hoa-realtime.png" alt="Hoà phiếu và thẻ đề xuất">
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>3 · Chốt linh hoạt từng hoạt động</b><br>
      <sub>Chủ phòng chốt hoặc mở lại từng chặng độc lập mà không khoá cứng cả phòng; có thể chốt cả chuỗi gợi ý từ OMP + DP chỉ bằng 1 chạm.</sub>
      <br><br>
      <img src="docs/phase8/screens/t109/1366-z100-05-chot.png" alt="Màn chốt quán">
    </td>
    <td width="50%" valign="top">
      <b>4 · Xếp lịch giờ & Xuất kế hoạch</b><br>
      <sub>Chuyển sang tab Lịch giờ bất cứ lúc nào để kéo thả giờ từng chặng, kiểm tra cảnh báo di chuyển, theo dõi ngân sách và xuất PNG / .ics / link.</sub>
      <br><br>
      <img src="docs/proposal/mvp/screens/07-ke-hoach-sau-chot.jpg" alt="Lịch chung của nhóm">
    </td>
  </tr>
</table>

<p align="center">
  <sub>
    Xem chuyển động:
    <a href="docs/phase4/screens/final/hero-1440.gif">trang chủ</a> ·
    <a href="docs/phase5/screens/final/flow-4-steps-1440.gif">các bước trên desktop</a> ·
    <a href="docs/phase4/screens/final/swipe-1440.gif">quẹt thẻ bỏ phiếu</a> ·
    <a href="docs/phase5/screens/final/flow-mobile-explore-detail-vote-500.gif">trên điện thoại</a>
  </sub>
</p>

## Phá hoà công bằng

Bốc thăm hay "ai đề xuất trước" không quan tâm ai phải đi bao xa. Chọn quán có tổng quãng đường cả nhóm ít nhất thì tốt
hơn, nhưng vẫn có thể bắt một người đi rất xa để những người còn lại đỡ vài cây số.

Tripper dùng **Ordered Median Problem (OMP)** kết hợp **Quy hoạch động theo lớp (Layered DP)** trên chuỗi hoạt động. Với mỗi tổ hợp địa điểm qua các chặng, app tính tổng thời gian di chuyển (đi từ nhà → qua các điểm dừng → về nhà) của từng người, bình phương lên (k = 2), xếp tăng dần rồi nhân với trọng số tăng dần (λ = 1), hỗ trợ 3 chế độ công bằng (*Tiết kiệm tổng km*, *Cân bằng OMP*, *Cứu người xa nhất*). Quãng đường lấy từ máy chủ định tuyến **Valhalla** tự host với hồ sơ xe máy và được lưu cache trong Postgres. Khi không gọi được Valhalla, app lùi về ước lượng (đường chim bay × hệ số uốn lượn).

<img src="docs/phase8/screens/t109/1366-z100-04-vi-sao.png" alt="Bảng Vì sao? so sánh thời gian đi của người xa nhất">

Trong ví dụ trên, ba quán cùng 3 phiếu và bốn người xuất phát từ Q.1, Bình Thạnh, Thủ Đức, Q.7:

| Quán | Người xa nhất đi + về | |
| :--- | --: | :--- |
| **Pizza 4P's Thiso Mall Sala** | **60′** | đề xuất |
| Haidilao Giga Mall | 74′ | tổng km cả nhóm ít nhất |
| Dookki SC VivoCity | 94′ | |

Nếu chỉ cộng tổng km, máy sẽ chọn Haidilao và người xa nhất phải đi thêm 14 phút. Màn mặc định chỉ hiện một câu ngắn
"người xa nhất bớt 14′". Bảng chi tiết nằm sau nút **Vì sao?**.

- **Bộ giải.** Quy hoạch động theo lớp cho lộ trình nhiều chặng. Trên 20 bộ dữ liệu mô phỏng, kết quả khớp vét cạn ở mọi
  case vét cạn chạy được. Case lớn nhất có 3,3 × 10¹² tổ hợp và được giải trong khoảng 4 ms. Số đo và cách tái lập nằm ở
  [`ALGORITHMS.md` §9](docs/ALGORITHMS.md).
- **Người quyết là người.** Máy chỉ đề xuất, chủ phòng bấm chốt. Chồng giờ hay thiếu giờ trên lịch chỉ được cảnh báo,
  app không tự sửa.
- **Riêng tư.** Không phản hồi API nào chứa toạ độ của thành viên khác. Mỗi người chỉ thấy đường đi của chính mình.

## Tính năng

- **Phòng không cần tài khoản.** Vào bằng nickname và mã 6 ký tự. Có hai vai trò: chủ phòng và thành viên.
- **Kho quán & Chuỗi Hoạt động cộng tác.** Gom mọi ý tưởng vào Kho quán trước, tạo các chặng theo thứ tự (`Ăn tối`, `Cafe`, `Vui chơi`, hoặc tự đặt tên) và kéo thả quán sang đúng chặng để vote.
- **Gợi ý đa chặng OMP + Layered DP.** Khi có nhiều chặng còn phân vân / hoà phiếu, thẻ gợi ý tìm chuỗi tối ưu (giữ các chặng đã chốt làm neo) kèm bảng *"Vì sao?"* từng người.
- **Sổ ghi chú chung từng quán.** Ghi chú văn bản gọn nhẹ ngay trong trang chi tiết của mỗi quán (tối đa 400 ký tự), thân thiện với hạ tầng 0 đồng.
- **Realtime & Bản đồ quán.** Bản đồ vector MapLibre với ~70 000 quán (tìm kiếm không dấu, lọc theo 7 loại). Đồng bộ qua WebSocket.
- **Lịch chung & Xuất kế hoạch.** Chuyển sang tab **Lịch giờ** bất cứ lúc nào để kéo thả giờ, kiểm tra cảnh báo thời gian, ngân sách, và xuất PNG (`tripper-*.png`), text, `.ics` (`tripper-*.ics`) hoặc link.
- **Giao diện.** Song ngữ Việt/Anh, theme sáng/tối/theo máy. Desktop dùng 3 cột (`Kho quán | Chuỗi Hoạt động | Bản đồ / Lịch giờ`), mobile dùng 4 tab.

<table>
  <tr>
    <td width="33%"><img src="docs/phase5/screens/final/gather-500-light-vi.webp" alt="Tìm quán trên điện thoại"></td>
    <td width="33%"><img src="docs/phase5/screens/final/vote-500-dark-en.webp" alt="Bình chọn, theme tối, tiếng Anh"></td>
    <td width="33%"><img src="docs/phase6/screens/T-82/card-light-vi-8stops-1080x1350.webp" alt="Ảnh kế hoạch xuất ra"></td>
  </tr>
  <tr>
    <td align="center"><sub>Điện thoại · sáng · tiếng Việt</sub></td>
    <td align="center"><sub>Điện thoại · tối · tiếng Anh</sub></td>
    <td align="center"><sub>Ảnh kế hoạch gửi nhóm</sub></td>
  </tr>
</table>

## Bắt đầu nhanh

Cần Docker và Docker Compose.

```bash
git clone https://github.com/From-haven/Hangout-planner.git && cd Hangout-planner
SEED_DEMO=true docker compose up --build
```

Ứng dụng chạy ở http://localhost:5173, tài liệu API (Swagger) ở http://localhost:8000/docs. Backend tự chạy migration,
nạp bảng tìm quán và tạo phòng mẫu **`TRIP08`** (vẫn hỗ trợ bí danh `DIDAU8`).
Xem thêm [`how_to_run.md`](how_to_run.md) để chạy nhanh chế độ Mock (`VITE_ENABLE_MOCK=true`) không cần Docker.

Để dựng phòng có sẵn ca hoà phiếu như ví dụ ở trên:

```bash
cd backend && poetry install
poetry run python ../scripts/seed_demo_genz.py http://localhost:8000 --frontend http://localhost:5173
```

Script in ra mã phòng và cách vào phòng bằng từng thành viên. Số phút trong ví dụ chỉ khớp khi có Valhalla
([`VALHALLA.md`](docs/VALHALLA.md)); không có Valhalla thì app dùng ước lượng.

<details>
<summary><b>Biến môi trường</b></summary>
<br>

| Biến | Mặc định | Ý nghĩa |
| :--- | :--- | :--- |
| `DATABASE_URL` | `postgresql+asyncpg://postgres:postgres@localhost:5432/tripper` | Kết nối Postgres |
| `PLACES_PROVIDER` | `osm` | `osm` hoặc `google` (cần key, luôn có đường lùi về OSM) |
| `VALHALLA_URL`, `VALHALLA_KEY` | trống | Máy chủ định tuyến. Bỏ trống thì chỉ đọc cache và ước lượng |
| `SEED_DEMO` | `false` | Tạo phòng mẫu `TRIP08` khi khởi động |

Danh sách đầy đủ ở [`backend/.env.example`](backend/.env.example) và [`docs/DEPLOY.md`](docs/DEPLOY.md).

</details>

<details>
<summary><b>Kiểm thử</b></summary>
<br>

```bash
docker compose up -d db                                   # test tích hợp dùng Postgres thật
cd backend  && poetry run ruff check . && poetry run pytest
cd frontend && npm run lint && npm test && npm run build
```

Test không gọi mạng thật: backend mock `httpx`, frontend dùng MSW. Smoke test đầu-cuối trên backend đang chạy:

```bash
cd backend && poetry run python ../scripts/smoke_test.py http://localhost:8000 http://localhost:5173 osm
```

</details>

## Công nghệ

| | |
| :--- | :--- |
| **Frontend** | React 18 · TypeScript · Vite · Tailwind CSS · Zustand · MapLibre GL · Motion · i18next |
| **Backend** | Python 3.11+ · FastAPI · SQLAlchemy 2 (async) · Alembic · WebSocket |
| **Dữ liệu** | PostgreSQL 15 (`pg_trgm`) · Overture Maps · OpenStreetMap |
| **Định tuyến** | Valhalla tự host (xe máy), cache trong bảng `travel_legs` |
| **Kiểm thử** | pytest · Ruff · Vitest · MSW |
| **Triển khai** | Vercel (frontend) · Render (backend) · Docker Compose (local) |

```text
Trình duyệt (React + MapLibre)
   │  REST /api/v1  ·  WebSocket /ws/rooms/{room_id}
   ▼
FastAPI ── PostgreSQL (phòng, phiếu, lịch, pois, travel_legs)
   │
   └── Valhalla (km xe máy; không gọi được thì ước lượng)
```

Backend chia lớp theo hướng `api → services → domain → repositories`. Thuật toán phá hoà, cảnh báo lịch và phân loại quán
nằm ở `backend/app/domain/patterns/`. Chi tiết ở [`ARCHITECTURE.md`](docs/ARCHITECTURE.md).

<details>
<summary><b>Cấu trúc thư mục</b></summary>
<br>

```text
database/
  backend/alembic/     migration cơ sở dữ liệu
  backend/data/        snapshot quán (`places_*.json.gz`, `pois_*.json.gz`) và tâm quận
  frontend/data/       GeoJSON bản đồ tĩnh (`places_*.geojson`)
backend/
  app/api/v1/          REST và WebSocket
  app/domain/          model, enum, thuật toán (patterns/decision: OMP, cảnh báo lịch)
  app/services/        nghiệp vụ, định tuyến, phát sự kiện realtime
  app/repositories/    truy cập dữ liệu (SQLAlchemy async)
  tests/
frontend/
  src/assets/            logo Tripper trong suốt (PNG)
  src/components/places/ Kho quán (PoolPanel), chi tiết quán, Sổ ghi chú chung
  src/components/activities/ Chuỗi Hoạt động, bình chọn từng chặng, thẻ OMP + DP
  src/room/              logic thuần: hoạt động, DP đa chặng, lịch, "Vì sao?"
  src/stage/             trang chủ 3D và các khoảnh khắc chuyển động
  src/i18n/locales/      chuỗi giao diện tiếng Việt và tiếng Anh
  src/mocks/             MSW cho phát triển và kiểm thử (`TRIP08`)
scripts/               dựng dữ liệu quán, seed phòng demo, benchmark OMP, làm ấm cache đường
docs/                  kiến trúc, hợp đồng API, đặc tả thuật toán, hướng dẫn triển khai
```

</details>

## Tài liệu

| Tài liệu | Nội dung |
| :--- | :--- |
| [`docs/ALGORITHMS.md`](docs/ALGORITHMS.md) | Đặc tả OMP, bộ giải DP, nguồn km, số đo |
| [`docs/CONTRACTS.md`](docs/CONTRACTS.md) | Hợp đồng REST, schema, sự kiện WebSocket |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Kiến trúc phân lớp và thiết kế hệ thống |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | Triển khai Vercel + Render, chế độ Google |
| [`PRODUCT.md`](PRODUCT.md) | Người dùng, nguyên tắc sản phẩm, giới hạn |

## Đồ án

Đồ án môn **Tư duy tính toán** (Computational Thinking), Trường Đại học Khoa học Tự nhiên, ĐHQG-HCM.

- Giảng viên phụ trách: Thầy Lê Trung Hoàng
- Lớp:
- Học kỳ: 4

| Họ tên | MSSV |
| :--- | :--- |
| | |
| | |
| | |
| | |
| | |

## Giấy phép và ghi công

Mã nguồn phát hành theo giấy phép [MIT](LICENSE).

- Bản đồ: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, [OpenFreeMap](https://openfreemap.org),
  [OpenMapTiles](https://openmaptiles.org).
- Dữ liệu quán: [Overture Maps Foundation](https://overturemaps.org) và OpenStreetMap.
- Định tuyến: [Valhalla](https://github.com/valhalla/valhalla).
- Avatar: bộ [Thumbs](https://www.dicebear.com/styles/thumbs/) của DiceBear (CC0 1.0), sinh ngay trên máy từ seed.
