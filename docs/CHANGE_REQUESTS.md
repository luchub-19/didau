# YÊU CẦU THAY ĐỔI HỢP ĐỒNG (CHANGE REQUESTS)

Tài liệu ghi nhận các đề xuất điều chỉnh hoặc bổ sung cho `docs/CONTRACTS.md`.

---

## CR-01: Bổ sung tọa độ địa lý (latitude, longitude) và địa chỉ vào PlaceVoteSummary

- **Người đề xuất**: Session triển khai T-05 (ConflictRule Pattern)
- **Ngày tạo**: 2026-10-17
- **Trạng thái**: ACCEPTED (ĐÃ CHẤP NHẬN)
- **Ngày duyệt**: 2026-10-17
- **Quyết định**: CHẤP NHẬN. Bổ sung `latitude`, `longitude`, `address` là hợp lý và cần thiết để các luật tính khoảng cách Haversine (`TravelTimeConflictRule`) và phát hiện vị trí trùng lặp <50m (`DuplicatePlaceConflictRule`) hoạt động chuẩn xác từ `ConflictContext.places`. Các trường mang giá trị mặc định `None` nên hoàn toàn tương thích ngược. Đã cập nhật mục 5.1 trong `docs/CONTRACTS.md`.
- **Các task đã DONE bị ảnh hưởng**:
  1. **T-04** (TieBreakStrategy Pattern & Voting Logic): Interface `PlaceVoteSummary` trong `backend/app/domain/patterns/tie_break/strategy.py` cần đồng bộ để chứa 3 trường mới.
  2. **T-05** (ConflictRule Pattern & ConflictDetectionEngine): Có thể gỡ bỏ việc kế thừa subclass tạm thời trong `backend/app/domain/patterns/conflict_rule/rule.py`, dùng trực tiếp `PlaceVoteSummary` chuẩn.
  3. **T-11** (Schedule Application Service): Đã truyền `latitude`, `longitude`, `address` khi dựng `PlaceVoteSummary` trong `schedule_service.py`.
  4. **T-12** (Conflict Service & Evaluation REST API): Đã truyền `latitude`, `longitude`, `address` khi dựng `PlaceVoteSummary` trong `conflict_service.py`.

### 1. Vấn đề hiện tại
Trong `docs/CONTRACTS.md` mục 5.1 (Core Domain Value Objects & DTOs), lớp `PlaceVoteSummary` được định nghĩa như sau:
```python
class PlaceVoteSummary(BaseModel):
    place_id: UUID
    name: str
    category: PlaceCategory
    status: PlaceStatus
    submitted_by_id: UUID
    estimated_cost: int
    open_minute: Optional[int]
    close_minute: Optional[int]
    created_at: datetime
    upvotes: int
    downvotes: int
    score: int
```
Tuy nhiên, trong `docs/ARCHITECTURE.md` và `docs/TASKS.md` (T-05), các luật kiểm tra xung đột yêu cầu:
1. `TravelTimeConflictRule`: Tính toán thời gian di chuyển giữa 2 địa điểm liên tiếp dựa trên công thức khoảng cách Haversine.
2. `DuplicatePlaceConflictRule`: Phát hiện địa điểm trùng lặp khi khoảng cách tọa độ giữa 2 địa điểm < 50 mét.

Nếu `PlaceVoteSummary` không mang tọa độ, ConflictContext không thể tính toán khoảng cách địa lý trực tiếp từ các địa điểm trong danh sách `context.places` (trừ khi thông tin được nhúng thủ công vào từng dictionary trong `schedule_items`).

### 2. Đề xuất thay đổi
Bổ sung thêm 3 trường tùy chọn vào `PlaceVoteSummary` trong `docs/CONTRACTS.md`:
```python
class PlaceVoteSummary(BaseModel):
    place_id: UUID
    name: str
    category: PlaceCategory
    status: PlaceStatus
    submitted_by_id: UUID
    estimated_cost: int
    open_minute: Optional[int]
    close_minute: Optional[int]
    created_at: datetime
    upvotes: int
    downvotes: int
    score: int
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    address: Optional[str] = None
```

### 3. Giải pháp tương thích ngược hiện tại
Tại task T-05, trong `backend/app/domain/patterns/conflict_rule/rule.py`, lớp `PlaceVoteSummary` kế thừa và bổ sung `latitude: float | None = None`, `longitude: float | None = None`, `address: str | None = None`. Nếu dữ liệu đầu vào không cung cấp các trường này, giá trị mặc định là `None` và hệ thống sẽ bỏ qua bước đo khoảng cách tọa độ một cách an toàn mà không gây lỗi runtime.

---

## CR-02: Giai đoạn 2 — Bản đồ chọn quán, "Chọn hộ" và Tự lên lịch

- **Người đề xuất**: Session lập kế hoạch giai đoạn 2
- **Ngày tạo**: 2026-10-17
- **Trạng thái**: IMPLEMENTED (ĐÃ ÁP DỤNG TRONG T-23)
- **Ngày duyệt**: 2026-10-17
- **Ngày hoàn thành áp dụng**: 2026-10-17 (T-23: Đã cập nhật CONTRACTS.md, Models, Schemas, Migration 002)
- **Quyết định**: CHẤP NHẬN toàn bộ, kèm 1 điều chỉnh: khung giờ mặc định của phòng là **17:00–23:00** (`start_minute=1020`, `end_minute=1380`), vì nhóm chủ yếu đi chơi buổi tối. T-23 đã áp CR-02 vào `docs/CONTRACTS.md`.
- **Tài liệu thiết kế**: [PLAN_MAP_DECIDE_AUTOPLAN.md](PLAN_MAP_DECIDE_AUTOPLAN.md)
- **Task triển khai**: T-23 (áp vào `CONTRACTS.md` + migration), T-24 → T-37
- **Tương thích ngược**: Mọi cột mới đều nullable hoặc có default. Không đổi hay xoá endpoint/sự kiện cũ. Chỉ **thêm** giá trị enum.


### 1. Enums mới / bổ sung
```python
class PlaceSource(str, Enum):      MANUAL = "MANUAL"; OSM = "OSM"; GOOGLE = "GOOGLE"
class CityCode(str, Enum):         HCM = "HCM"; HN = "HN"
class DecisionMode(str, Enum):     SMART = "SMART"; WHEEL = "WHEEL"; SWIPE = "SWIPE"; LADDER = "LADDER"
class DecisionStatus(str, Enum):   OPEN = "OPEN"; RESOLVED = "RESOLVED"; CANCELLED = "CANCELLED"; EXPIRED = "EXPIRED"
class TriggerHint(str, Enum):      TIE_AT_TOP = "TIE_AT_TOP"; NEAR_TIE = "NEAR_TIE"; TOO_MANY = "TOO_MANY"; STALLED = "STALLED"; EMPTY = "EMPTY"
# Bổ sung vào TieBreakStrategyName:
GROUP_DECISION = "GROUP_DECISION"
```

### 2. Thay đổi schema DB
```sql
ALTER TABLE places
  ADD COLUMN source            VARCHAR(20)  NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN external_id       VARCHAR(100),          -- "osm:node/123" | "google:<place_id>"
  ADD COLUMN google_place_id   VARCHAR(300),          -- được phép lưu vô thời hạn (Google ToS)
  ADD COLUMN cuisine           VARCHAR(100),
  ADD COLUMN opening_hours_raw VARCHAR(255),          -- chuỗi opening_hours của OSM
  ADD COLUMN coords_source     VARCHAR(20),           -- MANUAL | OSM | GOOGLE (GOOGLE: cache ≤30 ngày)
  ADD COLUMN coords_fetched_at TIMESTAMPTZ;
CREATE UNIQUE INDEX uq_places_room_external ON places(room_id, external_id) WHERE external_id IS NOT NULL;

ALTER TABLE rooms
  ADD COLUMN city         VARCHAR(10) NOT NULL DEFAULT 'HCM',
  ADD COLUMN origin_lat   DOUBLE PRECISION,
  ADD COLUMN origin_lng   DOUBLE PRECISION,
  ADD COLUMN start_minute INTEGER NOT NULL DEFAULT 1020 CHECK (start_minute BETWEEN 0 AND 1439),
  ADD COLUMN end_minute   INTEGER NOT NULL DEFAULT 1380 CHECK (end_minute BETWEEN 0 AND 1439);

CREATE TABLE external_place_links (
  osm_external_id  VARCHAR(100) PRIMARY KEY,
  google_place_id  VARCHAR(300),                     -- NULL = đã tra, không khớp
  matched_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  rejected_count   INTEGER NOT NULL DEFAULT 0          -- số lần người dùng bấm "Không đúng quán?"
);

CREATE TABLE place_reviews (
  id            UUID PRIMARY KEY,
  external_key  VARCHAR(320) NOT NULL,                -- osm:… | google:… | room_place:<uuid>
  room_id       UUID REFERENCES rooms(id) ON DELETE SET NULL,
  member_id     UUID REFERENCES members(id) ON DELETE SET NULL,
  nickname      VARCHAR(50) NOT NULL,
  rating        SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment       VARCHAR(280),
  tags          JSON NOT NULL DEFAULT '[]',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, external_key)
);
CREATE INDEX idx_reviews_external_key ON place_reviews(external_key);

CREATE TABLE decision_sessions (
  id                   UUID PRIMARY KEY,
  room_id              UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  mode                 VARCHAR(20) NOT NULL,
  status               VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  category             VARCHAR(50),
  candidate_place_ids  JSON NOT NULL,
  seed                 BIGINT NOT NULL,
  result_place_id      UUID REFERENCES places(id) ON DELETE SET NULL,
  result_payload       JSON,                          -- góc quay / cấu trúc thang / tally swipe
  created_by_id        UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  closes_at            TIMESTAMPTZ
);
CREATE UNIQUE INDEX uq_decision_open_per_room ON decision_sessions(room_id) WHERE status = 'OPEN';

CREATE TABLE decision_swipes (
  session_id  UUID NOT NULL REFERENCES decision_sessions(id) ON DELETE CASCADE,
  member_id   UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  place_id    UUID NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  liked       BOOLEAN NOT NULL,
  PRIMARY KEY (session_id, member_id, place_id)
);
```

### 3. REST API mới
| # | Method & Path | Quyền | Mô tả |
| :-- | :--- | :--- | :--- |
| 13 | `GET /api/v1/pois?bbox=&category=&limit=` | Công khai | POI OSM trong bbox (tối đa 0,2°×0,2°) |
| 14 | `GET /api/v1/pois/search?q=&lat=&lng=&limit=` | Công khai | Tìm không dấu trong snapshot |
| 15 | `GET /api/v1/pois/{external_id}` | Công khai | Chi tiết 1 POI |
| 16 | `POST /api/v1/pois/google-match` `{external_id, name, lat, lng}` | Member | → `{google_place_id: str \| null, reason: "OK"\|"NO_MATCH"\|"QUOTA"\|"DISABLED"}` |
| 17 | `DELETE /api/v1/pois/google-match/{external_id}` | Member | "Không đúng quán?" |
| 18 | `GET /api/v1/reviews?external_key=` | Công khai | `{avg, count, tags_top3, items[]}` |
| 19 | `PUT /api/v1/reviews` `{external_key, rating, comment?, tags[]}` | Member | Upsert |
| 20 | `GET /rooms/{id}/decisions/hints` | Member | `{hints: [{type, category, candidate_place_ids}], smart_picks: [{place_id, score, reasons[]}]}` |
| 21 | `POST /rooms/{id}/decisions` `{mode, category?, candidate_place_ids?, weighted?: bool}` | Host | Tạo phiên. Trả `{session, seed, result_place_id?, result_payload?}` |
| 22 | `POST /rooms/{id}/decisions/{sid}/swipes` `{place_id, liked}` | Member | Chỉ cho mode SWIPE |
| 23 | `POST /rooms/{id}/decisions/{sid}/accept` | Host | Áp kết quả → `ACCEPTED` + `VOTING_RESOLVED(strategy=GROUP_DECISION)` |
| 24 | `POST /rooms/{id}/decisions/{sid}/cancel` | Host | |
| 25 | `POST /rooms/{id}/schedule/auto-plan` `{day_offset?, duration_overrides?: {place_id: minutes}}` | Member | Xem trước, không ghi DB. → `{slots[], dropped[], total_travel_min, total_cost, used_fallback, plan_hash}` |
| 26 | `POST /rooms/{id}/schedule/auto-plan/apply` `{plan_hash, slots[]}` | Host | Thay lịch. 409 nếu `plan_hash` lệch |

`CreatePlaceRequest` nhận thêm các trường tuỳ chọn: `source`, `external_id`, `google_place_id`, `cuisine`, `opening_hours_raw`. `PATCH /rooms/{id}` nhận thêm `origin_lat`, `origin_lng`, `city`, `start_minute`, `end_minute`.

```python
class PlannedSlot(BaseModel):
    place_id: UUID
    day_offset: int
    start_minute: int
    end_minute: int
    travel_from_prev_min: int
    reasons: list[str]            # ví dụ ["Ăn trưa 11:30, quán mở từ 10:00", "Cách điểm trước 1,2 km (~8 phút)"]

class DroppedPlace(BaseModel):
    place_id: UUID
    reason: str                   # ví dụ "Quán đóng cửa lúc 14:00, không kịp sau các điểm trước"
```

### 4. WebSocket (Server → Client) mới
| Type | Payload mẫu |
| :--- | :--- |
| `DECISION_STARTED` | `{ "session_id": "...", "mode": "WHEEL", "candidate_place_ids": [...], "seed": 812734, "result_place_id": "...", "result_payload": {"stop_angle_deg": 1532.5}, "closes_at": null }` |
| `DECISION_PROGRESS` | `{ "session_id": "...", "done_member_ids": ["..."], "total_members": 5 }` |
| `DECISION_RESOLVED` | `{ "session_id": "...", "result_place_id": "...", "status": "RESOLVED" }` |

### 5. Interface Python mới / mở rộng
```python
class ITravelTimeEstimator(ABC):
    def minutes(self, a: tuple[float, float], b: tuple[float, float]) -> int: ...

class IRouteOptimizationService(ABC):          # giữ optimize_route, thêm:
    async def plan_day(self, places: list[PlaceVoteSummary], constraints: "PlanConstraints"
                       ) -> tuple[list[PlannedSlot], list[DroppedPlace]]: ...

class IPoiProvider(ABC):
    def in_bbox(self, bbox: tuple[float, float, float, float], category: PlaceCategory | None, limit: int) -> list["Poi"]: ...
    def search(self, q: str, near: tuple[float, float] | None, limit: int) -> list["Poi"]: ...
```

### 6. Các task đã DONE bị ảnh hưởng
1. **T-05**: `TravelTimeConflictRule` nhận `ITravelTimeEstimator` qua constructor. Mặc định giữ đúng hành vi cũ (Haversine, 30 km/h).
2. **T-10**: `voting_service.resolve` chấp nhận `GROUP_DECISION` cùng danh sách quán thắng chỉ định sẵn.
3. **T-11**: `schedule_service` thêm `replace_all()` (transaction).
4. **T-15/T-16**: types, MSW và API client mở rộng (T-24).

---

## CR-03: Bổ sung `PATCH /rooms/{room_id}` và mã lỗi `PLACE_ALREADY_ADDED`

- **Người đề xuất**: Session review tích hợp (2026-10-17)
- **Ngày tạo**: 2026-10-17
- **Trạng thái**: ACCEPTED (ĐÃ CHẤP NHẬN, đã triển khai ở T-27)
- **Ngày duyệt**: 2026-10-17
- **Quyết định**: CHẤP NHẬN nguyên đề xuất. Đã cập nhật `CONTRACTS.md` (endpoint #27, sự kiện `ROOM_UPDATED`, mã lỗi `PLACE_ALREADY_ADDED`). Code triển khai giao cho T-27 (BE: route + `RoomService.update_room` + 409 trong `add_place`), kèm test.
- **Task đã DONE bị ảnh hưởng**: T-08 (thêm route + `RoomService.update_room`); T-23 (`UpdateRoomRequest` đã có sẵn nhưng chưa có route dùng).
- **Task TODO cần**: T-27 ("Host kéo ghim điểm hẹn để `PATCH room`"), T-28.

### 1. Vấn đề
1. CR-02 §3 viết "`PATCH /rooms/{id}` nhận thêm `origin_lat`, `origin_lng`, `city`, `start_minute`, `end_minute`" như thể endpoint đã tồn tại, nhưng CONTRACTS mục 3.3 chưa bao giờ có nó và T-08 không làm. Hiện `PATCH /api/v1/rooms/{id}` trả 405. Không task nào đang sở hữu việc này, trong khi T-27 và T-35 (đọc `room.start_minute`/`end_minute`/`origin_*`) phụ thuộc vào nó.
2. `POST /rooms/{id}/places` với `external_id` đã có trong phòng chạm `uq_places_room_external` và trả 500 (IntegrityError không được bắt). Bấm đúp "Thêm vào lựa chọn" ở T-28 sẽ gặp lỗi này.

### 2. Đề xuất
- `PATCH /api/v1/rooms/{room_id}` (Host only). Body = `UpdateRoomRequest` (mọi trường tuỳ chọn). Response 200 = `RoomResponse`. Phát WS `ROOM_UPDATED` `{ "room": {...} }` (sự kiện mới, cần thêm vào mục 4.2).
- Mã lỗi `PLACE_ALREADY_ADDED` (409, `details.place_id` = id quán đã có) cho `POST /places` khi trùng `(room_id, external_id)`.
- Tương thích ngược: chỉ thêm route, thêm sự kiện và thêm mã lỗi.


---

## CR-04: Ghi nhận phần mở rộng WebSocket đã có trong code (PING từ server, CHAT_MESSAGE)

- **Người đề xuất**: Session review tích hợp cuối GĐ2 (2026-10-17)
- **Ngày tạo**: 2026-10-17
- **Trạng thái**: ACCEPTED (ĐÃ CHẤP NHẬN)
- **Ngày duyệt**: 2026-10-17
- **Quyết định**: CHẤP NHẬN. Đã cập nhật `CONTRACTS.md` mục 4.1/4.2 (`CHAT_MESSAGE`, `PING` từ server, mã lỗi `MESSAGE_TOO_LONG`/`RATE_LIMIT_EXCEEDED`). Không sửa code; alias `CHAT`/`SEND_CHAT`/`SEND_MESSAGE` vẫn còn trong `websocket.py:275`, nên bỏ ở task dọn dẹp sau.
- **Task đã DONE bị ảnh hưởng**: T-13 (`api/v1/websocket.py`); T-17 (FE `wsClient`) nếu đổi hành vi. Nếu chấp nhận chỉ ghi tài liệu, không task nào phải sửa code.

### 1. Vấn đề
`CONTRACTS.md` mục 4 không liệt kê các thông điệp mà `backend/app/api/v1/websocket.py` đang dùng và smoke test phụ thuộc vào (bước 6):
- Client→Server `CHAT_MESSAGE` (code còn nhận alias `CHAT`, `SEND_CHAT`, `SEND_MESSAGE`); Server→Client `CHAT_MESSAGE` broadcast; lỗi `MESSAGE_TOO_LONG`.
- Server chủ động gửi `PING` mỗi 25 s (contract chỉ có chiều client gửi `PING`, 30 s).

### 2. Đề xuất
Thêm vào mục 4.1/4.2: `CHAT_MESSAGE` (payload theo code hiện tại) và `MESSAGE_TOO_LONG`, `PING` hai chiều. Nên bỏ các alias thừa (`CHAT`, `SEND_CHAT`, `SEND_MESSAGE`) ở task sau. Tương thích ngược hoàn toàn.


---

## CR-05: Ghi nhận các endpoint đã có trong code nhưng chưa có trong CONTRACTS §3.3

- **Người đề xuất**: Session review tích hợp (2026-10-17)
- **Ngày tạo**: 2026-10-17
- **Trạng thái**: ACCEPTED (người dùng duyệt 2026-10-18; đã ghi vào CONTRACTS §3.3 mục 28–32)
- **Task đã DONE bị ảnh hưởng**: T-08 (`api/v1/members.py`), T-09 (`api/v1/places.py`), T-11 (`api/v1/schedule.py`). Chỉ ghi tài liệu, không đổi code.

### 1. Vấn đề
`/openapi.json` có 5 route mà mục 3.3 (27 endpoint đánh số) không mô tả: `GET /api/v1/members/me`, `GET /rooms/{room_id}/places/{place_id}`, `PATCH /rooms/{room_id}/places/{place_id}`, `DELETE /rooms/{room_id}/places/{place_id}`, `DELETE /rooms/{room_id}/schedule/{item_id}`. FE (`placeApi`, `scheduleApi`, MSW) và `IPlaceService`/`IScheduleService` đã dùng chúng; phần interface đã được bổ sung vào CONTRACTS mục 5 trong đợt review này.

### 2. Đề xuất
Thêm 5 route trên vào mục 3.3 theo hành vi hiện tại (PATCH/DELETE place: Submitter hoặc Host; DELETE schedule item: mọi member). Tương thích ngược hoàn toàn.


---

## CR-06: Mã và tham số cho chữ do backend sinh ra (phục vụ song ngữ VI/EN)

- **Người đề xuất**: Session lập kế hoạch giai đoạn 3 (2026-10-18)
- **Ngày tạo**: 2026-10-18
- **Trạng thái**: IMPLEMENTED (T-42) (ĐÃ TRIỂN KHAI Ở T-42)
- **Ngày duyệt**: 2026-10-18
- **Quyết định**: CHẤP NHẬN. Đã cập nhật `CONTRACTS.md` (§1.13, §2, §3.3, §4.2) và triển khai đầy đủ trong T-42 (BE: conflict rules `params`, migration `003_reason_codes`, `ScoredPick.reason_codes`, `PlannedSlot.reason_codes`, `DroppedPlace.reason_code/params`, schemas, repo, service, event bus) kèm test.
- **Kế hoạch liên quan**: `docs/phase3/PLAN.md` §6; triển khai ở T-42 (BE), dùng ở T-43, T-46, T-48 (FE)
- **Task đã DONE bị ảnh hưởng**: T-05/T-12 (conflict rules, `ConflictService`), T-30 (`SmartPick`), T-34/T-35 (`HeuristicItineraryPlanner`, auto-plan), T-31 (`result_payload` của phiên SMART). Chỉ **thêm** trường, không đổi hay bỏ trường cũ.

### 1. Vấn đề
Giai đoạn 3 thêm tiếng Anh với yêu cầu "EN thì toàn bộ tiếng Anh, không trộn". Lỗi API đã có `error.code` nên frontend dịch được. Nhưng 4 chỗ backend trả **câu tiếng Việt tự do**, frontend không dịch được:
1. `ConflictAlert.message` (ví dụ "Trùng lặp thời gian: 'Cà Phê Trứng 3T' (09:00 - 10:30) bị đè khung giờ với ..."); có `rule_code` + `entity_ids` nhưng thiếu số liệu (phút di chuyển, ngân sách...).
2. `ScoredPick.reasons` (`smart_pick.py`: "Gần điểm hẹn nhất (1.2 km)", "Vừa ngân sách (45,000đ / 100,000đ)"...), cũng nằm trong `result_payload.reasons` của phiên SMART.
3. `PlannedSlot.reasons` (`planner.py:340-348`: "Rơi vào khung tối 18:00–20:00", "Di chuyển khoảng 12 phút từ ...").
4. `DroppedPlace.reason` (`planner.py:352-355`).

### 2. Đề xuất (tương thích ngược)
- **Conflict:** thêm `params: dict` vào `ConflictResult`, `ConflictResponse`, bảng `conflicts` (cột `params JSONB NOT NULL DEFAULT '{}'`, migration `003`) và payload WS `CONFLICT_DETECTED`. Tham số theo `rule_code`:
  | `rule_code` | `params` |
  | :--- | :--- |
  | `TIME_OVERLAP` | `item_ids[2]`, `place_names[2]`, `ranges[2]` (`{start_minute, end_minute, day_offset}`) |
  | `TRAVEL_TIME` | `from_item_id`, `to_item_id`, `place_names[2]`, `gap_min`, `travel_min`, `distance_km` |
  | `OPENING_HOURS` | `item_id`, `place_name`, `start_minute`, `end_minute`, `open_minute`, `close_minute` |
  | `DUPLICATE_PLACE` | `place_ids[2]`, `place_names[2]`, `similarity`, `distance_m` |
  | `BUDGET_THRESHOLD` | `total_cost`, `budget_limit` |
- **Lý do (chọn hộ, lên lịch):** thêm `reason_codes: list[{code: str, params: dict}]` cạnh `reasons` ở `ScoredPick`, `PlannedSlot` (và `result_payload` phiên SMART); thêm `reason_code` + `reason_params` cạnh `reason` ở `DroppedPlace`. Bảng mã:
  | Nhóm | `code` | `params` |
  | :--- | :--- | :--- |
  | SmartPick | `TOP_VOTED`, `SUPPORTED` | `score`, `upvotes` |
  | | `NEAREST`, `NEAR`, `DISTANCE` | `distance_km` |
  | | `OPEN_AT` | `minute` |
  | | `FREE`, `WITHIN_BUDGET`, `CHEAPEST`, `COST_ESTIMATE` | `cost`, `budget_limit` (nếu có) |
  | | `QUALITY_PICK` | `category`, `total_score` |
  | Planner slot | `MEAL_WINDOW` | `window` (`lunch`/`dinner`/...), `start_minute`, `end_minute` |
  | | `OFF_MEAL_WINDOW`, `AFTER_MEAL`, `DRINK` | – |
  | | `TRAVEL_FROM` | `travel_min`, `from_name` (hoặc `from_origin: true`) |
  | Planner dropped | `CLOSED_OR_NO_FIT`, `OUT_OF_TIME` | – |
- Danh sách mã ghi vào `CONTRACTS.md` (bảng mới ở mục 1 hoặc cạnh endpoint #20, #25) để FE và BE cùng một nguồn.
- Trường cũ (`message`, `reasons`, `reason`) giữ nguyên, vẫn tiếng Việt, đánh dấu "chỉ để tương thích/log".

### 3. Phương án nếu không duyệt
FE tự dựng câu xung đột từ `rule_code` + `entity_ids` + dữ liệu trong store (thiếu số phút di chuyển); ở chế độ EN ẩn phần lý do chi tiết của chọn hộ/lên lịch, chỉ hiện điểm số và thời gian. Không bao giờ hiện câu tiếng Việt của server ở chế độ EN.


---

## CR-07: TRAVEL_TIME bỏ qua cặp mục lịch đã chồng giờ

- **Người đề xuất**: Session kiểm tra trực quan (2026-10-18), lỗi V2 trong `docs/phase3/reviews/VISUAL-QA-2026-10-18.md`
- **Ngày tạo**: 2026-10-18
- **Trạng thái**: IMPLEMENTED (người dùng duyệt 2026-10-18; đã sửa `TravelTimeConflictRule`, ghi CONTRACTS §1.13 A)
- **Task đã DONE bị ảnh hưởng**: T-05/T-12 (`TravelTimeConflictRule` trong `conflict_rule/implementations.py`). Không đổi schema, API hay WS.

### 1. Vấn đề
Hai mục lịch liền nhau chồng giờ (ví dụ 18:00–19:30 và 19:00–20:30) sinh **hai** xung đột: `TIME_OVERLAP` (đúng) và
`TRAVEL_TIME` với `gap_minutes = -30`. Giao diện hiện câu "cần khoảng 10 phút di chuyển nhưng chỉ có -30 phút",
vô nghĩa với người dùng và đếm trùng (banner báo 2 vấn đề cho một lỗi).

### 2. Đề xuất
`TravelTimeConflictRule` chỉ xét cặp có `gap_minutes >= 0`; cặp chồng giờ để `TIME_OVERLAP` báo. Thêm test unit
cho trường hợp chồng giờ (chỉ còn 1 xung đột) và giữ test cũ cho gap dương nhỏ hơn thời gian di chuyển.
Ghi một dòng vào CONTRACTS §1.13 A (`TRAVEL_TIME` chỉ sinh khi `gap_min >= 0`).

### 3. Phương án nếu không duyệt
Frontend tự ẩn xung đột `TRAVEL_TIME` có `params.gap_min < 0` khi đã có `TIME_OVERLAP` cho cùng cặp; số đếm trên
banner vẫn lệch với server.


---

## CR-08: Hiện diện realtime (`PRESENCE_UPDATE`) và id người bỏ phiếu trong `VOTE_UPDATED`

- **Người đề xuất**: Session T-63 giai đoạn 4 (2026-10-28)
- **Ngày tạo**: 2026-10-28
- **Trạng thái**: ACCEPTED (người dùng duyệt 2026-10-28, cổng G2; áp vào CONTRACTS §4.1/§4.2 ở T-63)
- **Task đã DONE bị ảnh hưởng**: T-13 (`api/v1/websocket.py`), T-07 (`VoteCastEvent`); T-17 (FE `useWebSocket`). Chỉ **thêm** sự kiện/trường, không đổi hay bỏ cái cũ.

### 1. Vấn đề
`VOTE_UPDATED` không có id người bỏ phiếu, và WebSocket chỉ có `MEMBER_JOINED`/`MEMBER_LEFT` cho hiện diện.
Giao diện Stage (PLAN §3) cần biết "ai đang xem quán nào" và "ai vừa bỏ phiếu".

### 2. Đề xuất (tương thích ngược)
- Client → Server `PRESENCE_UPDATE { focus }`, `focus` là một trong:
  `{ "kind": "place", "place_id": "<uuid>" }`, `{ "kind": "map", "lng": <float>, "lat": <float> }`, hoặc `null` (bỏ tiêu điểm).
  Client giới hạn ≤ 5 lần/giây; server cũng giới hạn 5 lần/giây/member, vượt thì **bỏ im lặng** (không gửi ERROR).
  `focus` sai dạng cũng bỏ im lặng. Không ghi DB, server không giữ trạng thái hiện diện.
- Server → Client `PRESENCE_UPDATED { member_id, focus }` phát cho cả phòng **trừ người gửi**. Khi kết nối cuối
  của một member đóng, server phát `PRESENCE_UPDATED { member_id, focus: null }`.
- Hết hạn 15 s: client xoá tiêu điểm của người khác nếu 15 s không nhận cập nhật; client đang giữ tiêu điểm
  (không null) gửi lại mỗi 10 s khi tab hiện. Tab ẩn → gửi `null` một lần rồi ngừng gửi.
- `VOTE_UPDATED` thêm trường tuỳ chọn `voter_id` (id member vừa bỏ/đổi/huỷ phiếu). Client cũ bỏ qua được.

### 3. Phương án nếu không duyệt
Chỉ chấm nhịp từ `MEMBER_JOINED` và "+1" ẩn danh đã có ở T-60; không có avatar trên quán.

---

## CR-10: Ghi nhận `note` trong `PUT /schedule` (bulk update) — client phải gửi lại ghi chú

- **Người đề xuất**: Session T-76 (2026-11-04), lập kế hoạch giai đoạn 6 "Lịch chung"
- **Ngày tạo**: 2026-11-04
- **Trạng thái**: APPLIED 2026-11-04 (T-78 áp vào CONTRACTS §3.3 mục 11 + §6; duyệt ở cổng G1 gđ6)
- **Task đã DONE bị ảnh hưởng**: T-73 (nút "Sửa" giờ trong timeline), timeline kéo thứ tự gđ2–3. Không đổi schema DB, không đổi backend.

### 1. Vấn đề
Backend `ScheduleItemReorderItem` (`backend/app/schemas/schedule.py`) đã có `note: str | None = None`, và
`model_dump()` luôn có khoá `note`, nên `bulk_update` ghi `note = NULL` cho mọi mục gửi lên mà không kèm `note`.
CONTRACTS §3.3 mục 11 và kiểu TS `BulkUpdateScheduleItem` (§6) **không có** `note` → frontend làm đúng hợp đồng nhưng
mỗi lần sửa giờ/kéo thứ tự đều xoá ghi chú. Giai đoạn 6 cho sửa ghi chú trong popup lịch nên cần đường ghi `note` chính thức.

### 2. Đề xuất
- CONTRACTS §3.3 mục 11: thêm `"note": "..."` (tuỳ chọn) vào mỗi item; ghi rõ "thiếu `note` = đặt `NULL`; client gửi
  lại ghi chú hiện có cho mục không đổi ghi chú".
- CONTRACTS §6 `BulkUpdateScheduleItem`: thêm `note?: string | null`.
- Frontend (T-78): mọi payload bulk dựng qua `toBulkPayload()` luôn kèm `note`; MSW mô phỏng đúng hành vi backend.
- Không đổi backend (hành vi đã như trên). Tuỳ chọn để sau: đổi backend thành "thiếu `note` = giữ nguyên"
  (`model_dump(exclude_unset=True)`) — an toàn hơn cho client cũ, cần sửa test backend.

### 3. Phương án nếu không duyệt
Frontend vẫn phải gửi `note` (nếu không lỗi mất ghi chú còn), chỉ là lệch khỏi hợp đồng không ghi lại; hoặc sửa ghi chú
bằng xoá + tạo lại mục (`DELETE` + `POST`), đổi id mục và phát 2 sự kiện WS.

---

## CR-11: Vị trí xuất phát của từng thành viên (riêng tư) + tâm nhóm

- **Người đề xuất**: Session T-76 (2026-11-04), theo tài liệu đồ án ALGO-01/02 (`docs/proposal/`) và quyết định người dùng
- **Ngày tạo**: 2026-11-04
- **Trạng thái**: APPROVED 2026-11-04 (duyệt ở G1 gđ6) — ĐÃ ÁP phần vị trí/riêng tư/`MEMBER_UPDATED` ở T-85 (2026-11-08, CONTRACTS §2, §3.3 mục 28 + 33, §4); `GET /group-center` + `GROUP_CENTER_UPDATED` ĐÃ ÁP ở T-86 (2026-11-08, CONTRACTS §3.3 mục 34, §4.2)
- **Task đã DONE bị ảnh hưởng**: không. Thay BACKEND-NOTES gđ5 #5.

### 1. Vấn đề
Hoà phiếu theo thời gian di chuyển và tâm nhóm cần nơi xuất phát của **từng** người; hiện chỉ có `rooms.origin_*` (điểm hẹn host).

### 2. Đề xuất
- DB: `members.origin_lat`, `members.origin_lng` (DOUBLE PRECISION NULL, cùng ràng buộc như rooms).
- `PATCH /api/v1/rooms/{room_id}/members/me` body `{origin_lat, origin_lng}` (cả hai `null` = xoá; nửa cặp = 422). Trả `MemberResponse` của mình (có toạ độ).
- **Riêng tư:** toạ độ chỉ trả cho chính chủ (`GET /members/me`, phản hồi PATCH). Mọi chỗ trả thành viên khác (REST, `ROOM_STATE_SYNC`, `MEMBER_JOINED`) có `has_origin: bool`, không có toạ độ.
- WS `MEMBER_UPDATED {member_id, has_origin}`; `GROUP_CENTER_UPDATED {available, center?, area_label?, member_count}`.
- `GET /api/v1/rooms/{room_id}/group-center` → `{available, center: {lat, lng} (làm tròn 3 số)?, area_label?, member_count, nearby_pois[]}` (ALGORITHMS §3).

### 3. Phương án nếu không duyệt
Chỉ dùng điểm hẹn của host cho mọi người: ALGO-02 thành "quán gần điểm hẹn nhất", mất tiêu chí công bằng M (người đi xa nhất); không có ALGO-01.

---

## CR-12: Algorithm Engine — hoà phiếu `TRAVEL_TIME`, khả thi lịch, ưu tiên quán

- **Người đề xuất**: Session T-76 (2026-11-04), theo `docs/phase6/ALGORITHMS.md` §4–§6
- **Ngày tạo**: 2026-11-04
- **Trạng thái**: APPROVED 2026-11-04 (duyệt ở G1 gđ6) — PHẦN 1 ĐÃ ÁP ở T-86 (2026-11-08: `TRAVEL_TIME`, `tie-break/suggestion`, resolve; CONTRACTS §1.12, §3.3 mục 8 + 35); PHẦN 2 ĐÃ ÁP ở T-87 (2026-11-08: CONTRACTS §1.13 A, §3.3 mục 5 + 36, §4.2 `PRIORITY_UPDATED`, §6)
- **Task đã DONE bị ảnh hưởng**: T-05/T-12 + CR-07 (`TravelTimeConflictRule`: đổi params, giữ hành vi chồng giờ), T-73 (timeline hiện xung đột), CR-06 §1.13 A.

### 2. Đề xuất
**Phần 1 (T-86):**
- Enum `TieBreakStrategyName` thêm `TRAVEL_TIME`; mặc định cho phòng mới. `POST /voting/resolve {strategy: "TRAVEL_TIME"}` server tự tính lại và chốt quán đứng đầu.
- `GET /api/v1/rooms/{room_id}/tie-break/suggestion` → `TieSuggestion` (ALGORITHMS §4: candidates, members {member_id, nickname, origin_source}, matrix {minutes, distance_km, source}, ranking {place_id, S, M, D}, recommended_place_id, margin_vs_second_min, threshold_min, travel_mode, excluded_member_count, estimated, available, reason?). Không chứa toạ độ.

**Phần 2 (T-87):**
- `TRAVEL_TIME` conflict: điều kiện theo ALGORITHMS §5 (biên giờ cao điểm + gửi xe), `level = WARNING`, `params = {eta_min, margin_min, buffer_min, gap_min, slack_min, distance_km, risk: SAFE|SOFT_CONFLICT|HIGH_RISK, peak, source, estimated}` (thay params cũ ở §1.13 A). Cặp chồng giờ vẫn chỉ `TIME_OVERLAP` (CR-07).
- `GET /api/v1/rooms/{room_id}/schedule/feasibility` → `{window_min, required_total_min, buffer_total_min, is_feasible, legs[]}`.
- Place summary thêm `priority {rank, risk, slack_min, max_eta_min, labels[], estimated, hours_unknown, eta_unknown}`; `GET /places?sort=priority` trả theo `rank` (mặc định giữ thứ tự cũ). Cách phát cập nhật (kèm sự kiện cũ hay `PRIORITY_UPDATED`) do T-87 chọn và ghi lại tại đây trước khi áp.
  - **T-87 chọn: sự kiện mới `PRIORITY_UPDATED {items: [{place_id, …priority}]}`** (toàn bộ danh sách, rank 1 trước) thay vì nhét vào `PLACE_ADDED`/`VOTE_UPDATED`: một phiếu đổi hạng của *mọi* quán nên payload theo từng quán không đủ. Tính lại **trong cùng request** (cùng session, thấy thay đổi chưa commit) rồi phát ngay sau tin gây ra nó, +1 `state_version` — không dùng handler ngầm vì session riêng đọc dữ liệu cũ. Phát sau: phiếu, thêm/sửa (trạng thái/toạ độ/giờ)/xoá quán, chốt, đổi vị trí thành viên, thành viên mới (khi có điểm hẹn), đổi khung giờ/ngày/điểm hẹn.
  - Khả thi lịch trả ở `GET /schedule/feasibility` (không kèm `CONFLICTS_UPDATED`): client gọi lại khi nhận `SCHEDULE_UPDATED`/`CONFLICTS_UPDATED`/`ROOM_UPDATED`.
  - Giờ cao điểm là nửa mở `[16:30, 19:30)`.
- Google `computeRouteMatrix` chỉ khi `PLACES_PROVIDER=google` + key; lỗi/timeout lùi về ước lượng; mọi số mang `source`.

### 3. Phương án nếu không duyệt
Giữ 6 chiến lược hoà cũ; cảnh báo di chuyển như CR-07; danh sách xếp theo phiếu. Thuật toán chỉ có trong báo cáo.

---

## CR-13: `state_version` cho realtime

- **Người đề xuất**: Session T-76 (2026-11-04), theo OUTPUT.docx §3 ("stateVersion chống gói tin trễ"), giữ WebSocket hiện tại
- **Ngày tạo**: 2026-11-04
- **Trạng thái**: APPROVED 2026-11-04 (duyệt ở G1 gđ6) — BACKEND ĐÃ ÁP ở T-85 (2026-11-08, CONTRACTS §2, §3.1, §4); FE ở T-88
- **Task đã DONE bị ảnh hưởng**: không (trường thêm, client cũ bỏ qua được).

### 2. Đề xuất
`rooms.state_version BIGINT NOT NULL DEFAULT 0`, tăng 1 trong cùng transaction với mọi thay đổi có phát WS. Mọi tin WS server→client và `ROOM_STATE_SYNC` có `state_version`; REST trả header `X-State-Version`. Client bỏ tin có số nhỏ hơn số đã áp; nhảy cóc thì đồng bộ lại.

### 3. Phương án nếu không duyệt
Lịch kéo thả nhiều người sửa có thể bị tin trễ đè tạm thời (tự đúng lại ở tin sau).

---

## CR-14: Giới hạn số quán mỗi thành viên đề xuất

- **Người đề xuất**: Session T-76 (2026-11-04), theo INPUT.docx (0–2 quán/người) + quyết định người dùng "host đặt giới hạn"
- **Ngày tạo**: 2026-11-04
- **Trạng thái**: APPROVED 2026-11-04 (duyệt ở G1 gđ6) — BACKEND ĐÃ ÁP ở T-85 (2026-11-08, CONTRACTS §2, §3.3 mục 1, 27 + mã lỗi `PLACE_LIMIT_REACHED`); FE ở T-88
- **Task đã DONE bị ảnh hưởng**: không.

### 2. Đề xuất
`rooms.max_places_per_member INT NULL` (phòng mới mặc định 2; `NULL` = không giới hạn; 1–10). Tạo phòng và `PATCH /rooms/{id}` (host) nhận trường này. `POST /places` vượt → 409 `PLACE_LIMIT_REACHED`, `details {limit, used}`; quán đã xoá không tính.

### 3. Phương án nếu không duyệt
Chỉ chặn ở frontend (lách được bằng gọi API trực tiếp).

---

## CR-15: Hoà phiếu bằng Ordered Median (OMP) + nguồn km Valhalla + đường đi của mình

- **Người đề xuất**: Session T-93 (2026-11-14, efa7053a), theo `docs/phase7/ALGORITHMS.md` + quyết định `docs/phase7/PLAN.md` §1
- **Ngày tạo**: 2026-11-14
- **Trạng thái**: APPROVED (người dùng duyệt 2026-11-15, cùng 2 lệch MVP ở `docs/phase7/PLAN.md` §2) · **Phần A đã áp** vào
  `CONTRACTS.md` (§1 `TRAVEL_TIME`, mục 8 resolve, mục 35, kiểu TS) ở T-94 (2026-11-15). **Phần B đã áp** ở T-95
  (2026-11-15): §1.13 A `source`, mục 35/36 (nguồn km), mục 37 `routes/me`, mục 38 `schedule/routes` (mới), kiểu TS.
- **Task đã DONE bị ảnh hưởng**: T-86 (ALGO-02, `TieSuggestion`, resolve `TRAVEL_TIME`), T-89 (thẻ hoà phiếu + "Vì sao?"),
  T-84 (estimator), T-87/T-90 (ALGO-03/04 đổi nguồn km → số thay đổi), CR-12 phần 1.

### 2. Đề xuất
**Phần A — hoà phiếu (T-94):**
- Hoà = ≥ 2 quán cùng **điểm** (upvotes − downvotes) lớn nhất **trong cùng loại quán** (chưa có quán ACCEPTED trong loại);
  thay định nghĩa "số Muốn đi, cả phòng" của CR-12. `NEAR_TIE` không kích hoạt OMP.
- Thành viên không tự chia sẻ vị trí bị loại khỏi phép tính (bỏ lùi về điểm hẹn host cho hoà phiếu).
- `GET /rooms/{id}/tie-break/suggestion` → `{available, reason?, suggestions: [{category, candidates[], recommended_place_id,
  ranking[{place_id, rank, psi, max_km, total_km, max_min}], members[{member_id, nickname, km, minutes, rank, weight}],
  runner_up_psi, excluded_member_count, estimated, source, params {lambda, k}}]}`. Bỏ `matrix`, `threshold_min`,
  `margin_vs_second_min`. Không toạ độ, không hình học.
- `POST /voting/resolve {strategy: "TRAVEL_TIME"}` giữ tên; server tính lại Ψ theo loại. Luồng chốt cũ giữ nguyên ở MVP.

**Phần B — km và đường đi (T-95):**
- `Leg.source` thêm `VALHALLA`; cờ `ROUTING_PROVIDER=valhalla` + `VALHALLA_URL` + `VALHALLA_KEY` (mặc định trống = như cũ).
- Bảng mới `travel_legs` (cache km/phút/shape theo cặp toạ độ làm tròn 4 số), không API nào trả khoá cache.
- `GET /rooms/{id}/routes/me?place_id=` → `{to_place: {km, minutes, shape, source}, to_home: {…}}` chỉ của người gọi;
  404 `NO_ORIGIN` khi người gọi chưa chia sẻ vị trí.
- `GET /rooms/{id}/schedule/routes` → `{legs: [{from_item_id, to_item_id, km, minutes, shape, source}]}` (ngày đầu).

**Phần B — cách làm đã chọn ở T-95 (2026-11-15):**
- **Ai gọi Valhalla**: chỉ hai chỗ — (1) làm ấm nền, (2) `routes/me` + `schedule/routes` khi thiếu `shape` (timeout
  `VALHALLA_TIMEOUT_S`, lỗi → nghỉ `VALHALLA_COOLDOWN_S = 60` giây để PC tắt không làm mọi request chờ timeout). Tính hoà,
  resolve `TRAVEL_TIME`, ALGO-03/04 và luật `TRAVEL_TIME` chỉ đọc cache (RAM → DB) rồi ước lượng — không chờ mạng.
- **Làm ấm sau commit**: service gọi `warm_after_commit(repo, room_id)` sau khi thêm quán có toạ độ, sửa toạ độ quán, đặt
  vị trí thành viên. Hàm gắn listener `after_commit` / `after_soft_rollback` của SQLAlchemy vào session của request: chỉ
  khi transaction commit xong mới `create_task` (session RIÊNG, đọc dữ liệu đã commit — tránh bẫy T-87); rollback = huỷ.
  Chọn hook `after_commit` thay `BackgroundTasks` của FastAPI vì thứ tự "dependency teardown (commit) trước background
  task" đổi theo phiên bản FastAPI, còn hook thì gắn đúng vào commit.
- **Gom**: một task mỗi phòng (`RouteWarmer`); yêu cầu tới khi đang chạy → chạy lại đúng một lượt. Mỗi lượt: cặp còn thiếu
  trong {thành viên tự chia sẻ + điểm hẹn host} ↔ quán (hai chiều) ∪ quán ↔ quán → **một** `/sources_to_targets`
  (hình chữ nhật nhỏ nhất, ≤ 2 500 cặp), rồi `/route` lấy `shape` tối đa `ROUTE_WARM_SHAPE_LIMIT = 60` cặp (lịch trước,
  4 yêu cầu song song). `GET /tie-break/suggestion`, `routes/me`, `schedule/routes` thấy ô ước lượng → hẹn làm ấm (tự lành
  cho phòng có từ trước khi bật cờ, hoặc lúc PC tắt). Render ngủ → task mất, lần kích hoạt sau làm lại.
- **Cache**: phút không là nguồn sự thật — tính lại từ km mỗi lần đọc (đổi `MOTORBIKE_KMH` có hiệu lực ngay). `/route` của
  cặp đã có km chỉ ghi `shape`, giữ km của ma trận (hoà phiếu và đường vẽ cùng số). `VALHALLA_URL` trống mà
  `ROUTING_PROVIDER=valhalla` → chỉ đọc cache DB. Google giữ nguyên cache RAM 15′ cũ, không ghi DB.

### 3. Phương án nếu không duyệt
Giữ ALGO-02 (CR-12); thuật toán của Sơn chỉ nằm trong báo cáo + playground của Sơn.

## CR-16: Tham số OMP mặc định (λ = 1; k = 2) theo báo cáo so sánh của Bảo

- **Người đề xuất**: Bảo (báo cáo "So sánh các cặp λ và k của Ordered Median", 2026-11-15); session T-99 (c37faf68) đối chiếu
- **Ngày tạo**: 2026-11-15
- **Trạng thái**: APPROVED (người dùng: "đổi sang giống của Bảo", 2026-11-15) · **Đã áp** ở T-99: `CONTRACTS.md` mục 35
  (mặc định `params`, ví dụ JSON).
- **Task đã DONE bị ảnh hưởng**: T-94 (Ψ khoá, fixture `tie_break`), T-96 (câu "Vì sao?", mock), T-97 (số đo §9, DEMO.md);
  quyết định 3 ở `docs/phase7/PLAN.md` §1.

### 1. Vấn đề
Mặc định của Sơn (λ = 0,5; k = 1) cho kết quả gần như MinSum (khác 1/20 case); trường hợp tệ nhất người xa nhất đi xa hơn
MinMax 35,7%. Với k = 1 thì λ nào cũng không kéo được về MinMax.

### 2. Đề xuất
- `OMP_LAMBDA = 1.0`, `OMP_K = 2.0`; `params` trả `{lambda: 1.0, k: 2.0}`. Hình dạng phản hồi không đổi; `psi` lớn hơn (km²).
- "Vì sao?" nói "bình phương quãng đường" khi k = 2 (khoá i18n `algo.tie.whyRuleSquared`, `whyRulePow` cho k khác 1/2).
- Thanh trượt 3 mức (Tiết kiệm / Cân bằng / Bảo vệ người xa) Bảo đề xuất: **để sau MVP**, cần CR riêng (đổi API + UI).

### 3. Số liệu
`docs/phase7/ALGORITHMS.md` §9.5 (9 cặp khớp báo cáo của Bảo, lưới quét, độ nhạy theo trọng số, hạn chế).

## CR-17: Dữ liệu quán Overture + OSM, trường mới cho POI, tìm theo chuỗi cửa hàng

- **Người đề xuất**: session 2026-11-15 (fa552239), theo góp ý người dùng về ô tìm kiếm + bản đồ; thiết kế `docs/phase7/MAP-POI.md`
- **Ngày tạo**: 2026-11-15
- **Trạng thái**: **Phần A APPROVED** (người dùng duyệt 2026-11-15) · **Phần A đã áp** ở T-100 (`CONTRACTS.md` mục 13–15,
  §6 `Poi`); **Phần B APPROVED** (người dùng duyệt 2026-11-15, đầu session T-102) · **Phần B đã áp** ở T-102
  (`CONTRACTS.md` mục 14, 14a, 14b, §6 `PoiBrand`)
- **Task áp**: Phần A → T-100; Phần B → T-102. **Task đã DONE bị ảnh hưởng**: CR-02 (snapshot OSM, mục 13–15), T-86
  (`nearby_pois` lấy từ cùng PoiService — nay có cả mall/công viên), mock MSW `/pois*`.

### 1. Vấn đề
Snapshot chỉ 4 981 quán OSM 7 loại ăn uống, không có mall/siêu thị/giải trí, nửa số quán thiếu địa chỉ, không có brand →
kết quả tìm không phân biệt được chi nhánh; icon của bản đồ nền là dữ liệu khác, không bấm được (chi tiết `MAP-POI.md` §1).

### 2. Đề xuất
**Phần A (T-100):**
- Nguồn: Overture Maps Places (CDLA-Permissive-2.0, `confidence ≥ 0,7`) gộp OSM (ODbL). File mới `places_{hcm,hn}.json.gz`.
- `external_id`: `osm:{type}/{id}` khi khớp OSM (giữ tương thích), ngược lại `ovt:{gers_id}`.
- `PoiResponse` (mục 13–15, `nearby_pois` mục ALGO-01) **thêm** trường tuỳ chọn: `kind: string | null` (bảng `MAP-POI.md`
  §3.1), `district: string | null`, `brand: string | null`, `brand_key: string | null`, `score: number` (0–100),
  `minzoom: number` (12–17). Không đổi/xoá trường cũ. `category` nay có thể là `SHOPPING`, `ENTERTAINMENT`, `SIGHTSEEING`.
- Mục 13 `GET /pois?bbox`: kết quả xếp theo `score` giảm dần (trước: theo tên) để `limit` giữ quán nổi bật.
- Mục 14 `GET /pois/search`: xếp độ khớp tên → `score` → khoảng cách.
- Ghi công bản đồ: thêm "Overture Maps Foundation".

**Phần B (T-102):**
- `GET /api/v1/pois/brands?q=&lat=&lng=&limit=5` (công khai) → `[{brand_key, name, count, nearest_km}]` — chuỗi có
  ≥ 3 chi nhánh khớp `q`.
- `GET /api/v1/pois/brands/{brand_key}?lat=&lng=&limit=300` (công khai) → `Poi[]` gần → xa.
- Tìm kiếm chuyển sang Postgres (`pg_trgm` + `unaccent`); hình dạng phản hồi không đổi.

### 3. Người dùng đã trả lời (2026-11-15)
- Mall / siêu thị / rạp / công viên được thêm vào phòng và bình chọn như quán ăn: **có**.
- Ngưỡng `confidence`: **≥ 0,7** (≈ 39k điểm HCM trước khi gộp OSM).


## CR-18: Tìm quán theo thành phố của phòng + bắt buộc chia sẻ nơi xuất phát

- **Người đề xuất**: session 2026-11-15 (T-105), theo lỗi người dùng báo: phòng mới gõ "phê la" ra quán Hà Nội cách ~1 400 km
- **Ngày tạo**: 2026-11-15
- **Trạng thái**: **APPROVED** (người dùng chọn phương án 2026-11-15) · **Đã áp** ở T-105 (`CONTRACTS.md` mục 14, 14a, 14b)
- **Task áp**: T-105. **Task đã DONE bị ảnh hưởng**: T-102 (`PoiRepository.search/brands`), T-88 (`searchCenter`,
  `OriginSetting`), mock MSW `/pois/search`.

### 1. Vấn đề
`/pois/search` không biết phòng ở thành phố nào và không có bán kính tối đa; xếp độ khớp tên → dải 3 km quanh `lat,lng` →
`score`. Frontend gửi **tâm bản đồ**, nên khi tâm lệch (bản đồ tự lia vừa đường đi xa, xem nơi khác) hoặc thiếu toạ độ,
"Phê La" Hà Nội (score 78) đứng trên Phê La TP.HCM (77). Đã tái hiện trên Render: không `lat,lng` → kết quả đầu ở 21,03°N.

### 2. Đã áp
- Backend: tham số tuỳ chọn `city` (`HCM` | `HN`) cho mục 14, 14a, 14b; lọc theo khung thành phố `CITY_BBOX`
  (`poi_service.py`, trùng `REGIONS` của `build_places.py`) ở cả Postgres lẫn RAM. Không gửi `city` = như cũ.
- Frontend: mọi ô tìm gửi `city` của phòng; tâm tìm = nơi xuất phát của **mình** → điểm hẹn → tâm bản đồ → tâm thành phố
  (`searchCenter(room, me, mapCenter)`). Toạ độ của mình chỉ đi kèm truy vấn, không hiển thị (CR-11 giữ nguyên).
- Vào phòng mà chưa chia sẻ nơi xuất phát → Sheet "Chia sẻ nơi bạn xuất phát" **bắt buộc với mọi thành viên** (không X/Esc/
  bấm nền/kéo xuống), chia sẻ bằng GPS hoặc tìm một địa điểm; lưu xong mới dùng phòng. Không đổi API.

## CR-19: Người xa nhất của từng quán trong gợi ý hoà (`ranking[].farthest_member_id`)

- **Người đề xuất**: session plan gđ8, 2026-11-19 (người dùng chọn "gọi tên người xa nhất, sửa backend")
- **Ngày tạo**: 2026-11-19
- **Trạng thái**: **APPLIED** (duyệt ở G1 2026-11-19; áp ở T-107, 2026-11-19)
- **Task áp**: T-107. **Task dùng**: T-108 (câu đối chiếu trong "Vì sao?").

### 1. Vấn đề
"Vì sao?" mới (gđ8 PLAN §5) cần câu "Nếu chỉ cộng tổng km, máy sẽ chọn Y: **Xuka** phải đi 62′, thêm 14′". `ranking[]`
(CONTRACTS mục 35) chỉ có `max_km`/`max_min`, không cho biết **ai** là người xa nhất ở quán Y; `members[]` chỉ có cho quán đề xuất.

### 2. Đề xuất
- Thêm `farthest_member_id: string` vào mỗi dòng `ranking[]` = thành viên được tính có km khứ hồi lớn nhất ở quán đó;
  bằng km → `member_id` nhỏ hơn. Trường cũ giữ nguyên, Ψ và thứ tự không đổi.
- Frontend tra nickname từ danh sách thành viên phòng; thiếu trường → câu không tên.

### 3. Riêng tư (CR-11)
Chỉ thêm id thành viên, không toạ độ hay hình học. Lộ thêm: mọi người trong phòng biết ai đi xa nhất **tới từng quán
đang hoà** (hiện đã biết phút từng người tới quán đề xuất qua `members[]`). Không suy ra được vị trí.

## CR-20: `brand_key` trong `Place` để chọn ảnh đại diện thương hiệu

- **Người đề xuất**: session T-118 (gđ10), theo `docs/phase10/PLAN.md` §4.3 + câu G1 số 5
- **Ngày tạo**: 2026-11-28
- **Trạng thái**: **APPLIED** (người dùng duyệt "theo đề xuất" ở đầu session T-118, 2026-11-28; áp ở T-118: `CONTRACTS.md` endpoint `POST /rooms/{id}/places`, §6 `Place`/`CreatePlaceRequest`, DDL `places`)
- **Task áp**: T-118. **Task đã DONE bị ảnh hưởng**: T-117 (`placeThumb`), mock MSW `POST /places`.

### 1. Vấn đề
Ảnh thương hiệu (gđ10 §4.3) khoá theo `brand_key`, nhưng `Place` của phòng không mang nó (chỉ `Poi` có, CR-17 A) — thẻ quán
trong phòng không biết thuộc chuỗi nào.

### 2. Đã áp
- Cột `places.brand_key VARCHAR(120) NULL` (migration `007_place_brand_key`), không chỉ mục (không lọc theo cột này).
- `CreatePlaceRequest.brand_key` (tuỳ chọn, `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤120) và `PlaceResponse.brand_key`. **Frontend gửi** giá trị
  `Poi.brand_key` khi thêm quán từ POI (cùng đường với `cuisine`); backend không tra snapshot. Khoá nghiêm ngặt vì nó thành
  tên tệp `/brands/<khoá>.webp` — frontend còn chỉ tra khoá có trong manifest.
- `PATCH` không đổi `brand_key`. Quán đã có trong phòng trước CR giữ NULL (không điền ngược) → vẫn rơi xuống bản đồ thu nhỏ.

### 3. Riêng tư (CR-11)
Chỉ thêm tên-khoá thương hiệu công khai, không toạ độ hay dữ liệu thành viên.
