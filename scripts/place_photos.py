"""T-119 — ảnh thật của ĐÚNG quán từ nguồn mở (gđ10, PLAN §4.4, tầng 2). CHẠY TAY, không nằm trong test, gọi mạng thật.

    python3 scripts/place_photos.py [--regions hcm,hn] [--per-place 2] [--geosearch SIGHTSEEING] [--pace 6] [--dry-run]
        [--refresh] [--cache-dir DIR] [--sheet FILE]
    python3 scripts/place_photos.py --curated-candidates [--max-candidates 6]   # đề xuất ảnh cho 38 quán tuyển chọn

Tầng 2 (manifest `open.json`) chỉ Wikimedia Commons. Mapillary: ứng viên cho quán tuyển chọn (M1, `--curated-candidates`) và
ảnh tự chọn hàng loạt (M3, manifest riêng `open-mly.json`), xem cuối docstring.
Nguồn ứng viên cho mỗi quán trong snapshot `places_{hcm,hn}.json.gz`, xếp theo độ tin:
  1. `osm`: phần tử OSM khớp quán (cùng `osm:<type>/<id>` hoặc cùng tên ≤ 80 m) có thẻ `wikimedia_commons=File:…`, `image=`
     trỏ Commons, hoặc `wikidata=Q…` mà mục Wikidata có toạ độ ≤ 500 m (loại Q-id thương hiệu gắn nhầm vào cửa hàng).
  2. `wikidata`: mục Wikidata có toạ độ (P625) + ảnh (P18) trong khung snapshot, nhãn vi/en TRÙNG một đoạn tên quán (bỏ
     dấu, chữ thường; đoạn = phần tách bởi " - ", "|", "(") và cách ≤ 150 m (≤ 60 m với FOOD/DRINK). Khớp lỏng theo từ bị
     loại có chủ ý: quán trong mall sẽ nhận ảnh mall (đo 2026-11-28: 331 khớp lỏng, phần lớn sai).
  3. `geosearch` (TẮT mặc định): Commons `list=geosearch` ≤ 100 m quanh quán thuộc `--geosearch`, tên tệp chứa
     NGUYÊN cụm tên quán (≥ 2 từ, có ≥ 1 từ không chung chung như "công viên", "bảo tàng"). Commons chỉ cho ~6 lượt liền
     rồi trả 429 với client không phải trình duyệt (đo 2026-11-28) ⇒ mỗi quán một lượt, cách nhau `--pace` giây; 509 quán
     SIGHTSEEING ≈ 1 giờ cho vài % quán (PROBE: khớp tên lỏng 8,5 %) nên chỉ bật khi cần.
Mọi tệp qua cùng bộ lọc với ảnh thương hiệu (`brand_images.evaluate_file`): license CC0/PD/CC-BY/CC-BY-SA, JPEG/PNG/WebP,
rộng ≥ 800 px, tên không giống logo/bản đồ. Ghi `frontend/public/place-photos/<sha1(tệp)[:12]>.webp` (≤ 800 px) + `.thumb.webp`
(≤ 320 px) và manifest `frontend/src/curated/open.json` (`places[external_id] = [{file, thumb, author, license, license_url,
source_url, via}]`). Một tệp Commons dùng chung cho mọi quán trỏ tới nó. Contact sheet để mắt người soát ở `--sheet`
(mặc định trong cache-dir, không commit).

`--curated-candidates`: với mỗi quán tuyển chọn còn ô ảnh trống → ứng viên = ảnh tầng 2 của quán + mọi ảnh Commons tự do
≤ 100 m (khớp tên trước, rồi gần trước), tải 1200 px vào `curated-inbox/candidates/<id>/<k>.jpg` + `<k>.json` (ghi công).
Người duyệt một lượt ở `curated-inbox/checklist.html` (tích giữ → lệnh `curated_images.py --keep …`).

Mapillary (M1, cần `MAPILLARY_USER_TOKEN` — user access token; client token đọc `/images` ra rỗng, đo 2026-12-02): cùng lượt
`--curated-candidates`, mỗi quán thêm tối đa `--mapillary-max` (mặc định 3) ảnh Mapillary đánh số tiếp sau ảnh Commons.
`/images?bbox` quanh quán (±50 m) → bỏ ảnh 360°/thiếu hướng, giữ ảnh cách quán 5–50 m và nhìn về quán
(|compass_angle − bearing(ảnh→quán)| ≤ 45°, đúng bộ lọc đã đo ở T-116), chấm điểm (hướng 0,5 + khoảng cách gần 20 m 0,3
+ độ mới 0,2), mỗi chuỗi ảnh (sequence) chỉ lấy ảnh tốt nhất, tải thumb 1024 → `<k>.jpg` + `<k>.json` (tác giả, CC BY-SA 4.0,
`mapillary.com/app/?pKey=`). Không token → bỏ qua Mapillary (báo rõ); `--no-mapillary` để tắt; `--dry-run` vẫn gọi
`/images` (chỉ đọc) để đếm nhưng không tải ảnh. URL thumb có hạn nên KHÔNG cache phản hồi `/images`.

Mapillary tầng 2 (M3, cùng token): `--mapillary-tier2 FOOD,DRINK,… [--districts Q1,Q3,…] [--workers 8] [--sample N]` — mỗi quán thuộc
loại/quận đã nêu (snapshot `hcm`) chọn TỰ ĐỘNG ảnh tốt nhất (cùng bộ lọc/điểm với M1: ban ngày 8–17 giờ, quality_score ≥ 0,4, nhìn về quán; 1 ảnh/quán), tải thumb 1024 → webp ≤ 640 px q62
(~27 KB) + thumb 288 px (~7 KB), cắt 16 % đáy ảnh (capô) vào `public/place-photos/mly/<id>.webp` và ghi `frontend/src/curated/open-mly.json`
(`places[external_id] = [id ảnh, tác giả]`; tên tệp, license CC BY-SA 4.0, liên kết suy ra từ id ở FE `openPhotos`).
Ảnh Mapillary xếp SAU ảnh Commons; quán đã đủ `--per-place` ảnh Commons, đã có ảnh Mapillary hoặc đã bị loại tay thì bỏ qua.
Chạy song song `--workers` luồng (đo 2026-12-04: ~3,4 s/lượt `/images`, ~1,3 s/ảnh), nghỉ khi `x-app-usage` ≥ 80 %, lưu manifest mỗi
200 quán và chạy lại được (tiếp tục chỗ dở). Cuối lượt sinh `curated-inbox/mapillary-sheet.html` (không commit): tích ảnh xấu → trang in
sẵn lệnh `--mapillary-drop <external_id>…`, lệnh xoá ảnh khỏi manifest + `public/place-photos/mly` và ghi `scripts/mapillary_rejected.json`
để lượt sau không chọn lại quán đó. `--mapillary-tier2 … --sheet-only` chỉ dựng lại trang duyệt (không cần token).
`--refresh` (lượt Commons) không đụng `open-mly.json` (cần token mới dựng lại được).
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import html
import json
import math
import os
import random
import re
import shutil
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from brand_images import BAD_NAME, UA, Fetcher, crop_43, evaluate_file, strip_html  # noqa: E402

DATA_DIR = ROOT / "database" / "backend" / "data"
REGIONS = {"hcm": "VN-SG", "hn": "VN-HN"}
PUBLIC = ROOT / "frontend" / "public" / "place-photos"
MANIFEST = ROOT / "frontend" / "src" / "curated" / "open.json"
CURATED = ROOT / "frontend" / "src" / "curated" / "hcm.json"
CANDIDATES = ROOT / "curated-inbox" / "candidates"
DEFAULT_CACHE = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "didau-place-photos"

OVERPASS = "https://overpass-api.de/api/interpreter"
COMMONS = "https://commons.wikimedia.org/w/api.php"
SPARQL = "https://query.wikidata.org/sparql"

FETCH_WIDTH = 1200
MAX_SIDE, THUMB_SIDE, QUALITY = 800, 320, 70  # khung chi tiết 500×230 (≤ 1000 px ở DPR 2); 960/q76 ra tới 250 KB/ảnh
OSM_NAME_RADIUS_M = 80
OSM_WIKIDATA_RADIUS_M = 500
WIKIDATA_RADIUS_M = 150
WIKIDATA_RADIUS_EAT_M = 60  # FOOD/DRINK hay nằm cạnh/trong một địa danh cùng tên đường/phường
GEOSEARCH_RADIUS_M = 100
VIA_RANK = {"osm": 0, "wikidata": 1, "geosearch": 2, "mapillary": 3}
# Mapillary (M1): ngưỡng giống bộ lọc đã đo ở T-116 (`probe_place_photos.py`)
MLY_API = "https://graph.mapillary.com/images"
MLY_FIELDS = "id,captured_at,compass_angle,computed_compass_angle,quality_score,geometry,is_pano,sequence,creator,thumb_1024_url"
MLY_MIN_M, MLY_MAX_M, MLY_MAX_ANGLE = 5, 50, 45
MLY_IDEAL_M = 20  # ảnh chụp ở khoảng này thấy trọn mặt tiền; gần hơn bị cắt, xa hơn bị che
MLY_FRESH_YEARS = 8  # ảnh cũ hơn mức này không được điểm "mới"
MLY_LICENSE, MLY_LICENSE_URL = "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"
MLY_PACE_S = 0.3
# Chất lượng (đo 2026-12-04 trên 24 ảnh tự chọn đợt đầu: gần như toàn ảnh camera hành trình ban đêm/mưa/kính xe, quán không nhận ra):
# mọi ảnh chụp ngoài 8:00–17:00 giờ địa phương đều xấu; ban ngày + quality_score ≥ 0,4 mới tạm dùng được.
MLY_MIN_QUALITY = 0.4
MLY_DAY_HOURS = (8, 17)  # [8:00, 17:00) giờ Việt Nam (UTC+7)
MLY_TZ_HOURS = 7
MLY_CROP_BOTTOM = 0.16  # cắt đáy ảnh: capô/táp-lô của camera hành trình
# Ảnh đường phố ít chi tiết: 640 px/q62 + thumb 288 px ≈ 34 KB/quán (800 px/q70 ≈ 55 KB; 11 000 quán ≈ 370 MB thay vì 600 MB)
MLY_MAX_SIDE, MLY_THUMB_SIDE, MLY_QUALITY = 640, 288, 62
# Khu đông ảnh: 200 ảnh/bbox bị cắt cụt (đo 2026-12-04: 60 % quán TPHCM chạm 200, bbox thật có 214+); 2000 là trần của API
MLY_LIMIT = 2000
# Ngoài logo/biểu tượng (BAD_NAME): bản đồ, sơ đồ, vị trí, thực đơn — không phải ảnh quán; biểu tình/sự kiện — ảnh về sự
# kiện chứ không về nơi chốn
BAD_PLACE_NAME = re.compile(r"\bmap\b|\bmenu\b|thực đơn|biểu tình|protest|demonstration|bản đồ|ban do|sơ đồ|so do|location|locator|diagram|\bplan\b|flag|seal", re.I)
# Từ chung chung: một cụm chỉ gồm các từ này không đủ để coi là tên quán
GENERIC = set(
    "cong vien bao tang nha tho chua den mieu dinh cho quan ca phe cafe coffee tra sua com pho bun banh "
    "khu du lich thanh ho chi minh sai gon saigon tp hcm viet nam vietnam quan huyen phuong duong so "
    "park museum church pagoda temple market shop store mall center centre city district street the of and "
    "hotel restaurant bar cinema theatre theater school".split()
)


# ── Hàm thuần (có test ở backend/tests/unit/test_place_photos.py) ─────────────────────────────


def fold(text: str) -> str:
    """Bỏ dấu + chữ thường + gộp ký tự lạ thành khoảng trắng (giống `normalizeName` ở FE)."""
    text = unicodedata.normalize("NFD", (text or "").replace("đ", "d").replace("Đ", "D"))
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def name_segments(name: str) -> list[str]:
    """Tên đã fold + đoạn ĐẦU (trước " - ", "–", "|", "·", "("). Các đoạn sau thường là chi nhánh/vị trí ("Phê La - Hồ
    Con Rùa", "C.Tao - Crescent Mall") nên không dùng để khớp — khớp vào đó là nhận ảnh của địa danh bên cạnh."""
    first = re.split(r"\s+[-–—]\s+|[|·()\[\]]", name or "", maxsplit=1)[0]
    out: list[str] = []
    for p in (name, first):
        f = fold(p)
        if f and f not in out:
            out.append(f)
    return out


def distinctive(phrase: str) -> bool:
    """Cụm có ≥ 2 từ, ≥ 9 ký tự (loại tên phường/đường ngắn như "Tân Định") và ít nhất một từ không chung chung."""
    tokens = phrase.split()
    return len(tokens) >= 2 and len(phrase) >= 9 and any(t not in GENERIC for t in tokens)


def label_match(place_name: str, labels: list[str]) -> bool:
    """Nhãn Wikidata (vi/en) trùng nguyên một đoạn tên quán sau khi fold, và đoạn đó đủ riêng."""
    segs = set(name_segments(place_name))
    for label in labels:
        f = fold(label)
        if f in segs and distinctive(f):
            return True
    return False


def phrase_in(place_name: str, text: str) -> bool:
    """Tên tệp/mô tả Commons chứa NGUYÊN cụm tên quán (đoạn đủ riêng), theo ranh giới từ."""
    hay = f" {fold(text)} "
    return any(distinctive(s) and f" {s} " in hay for s in name_segments(place_name))


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def commons_file(value: str) -> str | None:
    """Thẻ OSM `wikimedia_commons`/`image` → tên tệp Commons (không tiền tố "File:"); Category/URL khác → None."""
    v = (value or "").strip()
    if not v:
        return None
    if v.lower().startswith("file:"):
        return v[5:].strip() or None
    m = re.match(r"https?://commons\.(?:m\.)?wikimedia\.org/wiki/(?:File|Tập_tin):(.+)$", v, re.I)
    if m:
        return urllib.parse.unquote(m.group(1)).replace("_", " ").strip() or None
    m = re.match(r"https?://upload\.wikimedia\.org/wikipedia/commons/(?:thumb/)?[0-9a-f]/[0-9a-f]{2}/([^/]+)", v, re.I)
    if m:
        return urllib.parse.unquote(m.group(1)).replace("_", " ").strip() or None
    return None


def file_ok(title: str) -> bool:
    return not (BAD_NAME.search(title) or BAD_PLACE_NAME.search(title))


def image_key(title: str) -> str:
    """Tên tệp đầu ra ổn định theo tên tệp Commons (một tệp dùng chung cho mọi quán)."""
    return hashlib.sha1(title.encode("utf-8")).hexdigest()[:12]


def rank_candidates(cands: list[dict], per_place: int) -> list[dict]:
    """Bỏ trùng tệp, xếp osm > wikidata > geosearch rồi gần trước, lấy tối đa `per_place`."""
    best: dict[str, dict] = {}
    for c in cands:
        cur = best.get(c["title"])
        key = (VIA_RANK[c["via"]], c.get("dist", 0))
        if cur is None or key < (VIA_RANK[cur["via"]], cur.get("dist", 0)):
            best[c["title"]] = c
    return sorted(best.values(), key=lambda c: (VIA_RANK[c["via"]], c.get("dist", 0)))[:per_place]


class Grid:
    """Chỉ mục ô ~1 km cho tìm quán gần một toạ độ."""

    def __init__(self, places: list[dict]):
        self.cells: dict[tuple[int, int], list[dict]] = defaultdict(list)
        for p in places:
            self.cells[self._cell(p["lat"], p["lng"])].append(p)

    @staticmethod
    def _cell(lat: float, lng: float) -> tuple[int, int]:
        return int(math.floor(lat * 100)), int(math.floor(lng * 100))

    def near(self, lat: float, lng: float, radius_m: float) -> list[tuple[float, dict]]:
        cy, cx = self._cell(lat, lng)
        out = []
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                for p in self.cells.get((cy + dy, cx + dx), []):
                    d = haversine_m(lat, lng, p["lat"], p["lng"])
                    if d <= radius_m:
                        out.append((d, p))
        return sorted(out, key=lambda x: x[0])


def wikidata_candidates(items: list[dict], grid: Grid) -> dict[str, list[dict]]:
    """Mục Wikidata (qid, lat, lng, labels, images) → external_id → ứng viên `wikidata`."""
    out: dict[str, list[dict]] = defaultdict(list)
    for it in items:
        for d, p in grid.near(it["lat"], it["lng"], WIKIDATA_RADIUS_M):
            limit = WIKIDATA_RADIUS_EAT_M if p["category"] in ("FOOD", "DRINK") else WIKIDATA_RADIUS_M
            if d <= limit and label_match(p["name"], it["labels"]):
                out[p["external_id"]] += [
                    {"title": t, "via": "wikidata", "dist": round(d), "qid": it["qid"]} for t in it["images"]
                ]
    return out


def osm_candidates(elements: list[dict], by_id: dict[str, dict], grid: Grid, items_by_qid: dict[str, dict]):
    """Phần tử Overpass có thẻ ảnh → external_id → ứng viên `osm`."""
    out: dict[str, list[dict]] = defaultdict(list)
    for el in elements:
        tags = el.get("tags") or {}
        lat = el.get("lat", (el.get("center") or {}).get("lat"))
        lng = el.get("lon", (el.get("center") or {}).get("lon"))
        place = by_id.get(f"osm:{el.get('type')}/{el.get('id')}")
        if place is None and lat is not None:
            name = fold(tags.get("name", ""))
            place = next((p for _, p in grid.near(lat, lng, OSM_NAME_RADIUS_M) if fold(p["name"]) == name), None)
        if place is None:
            continue
        titles = [t for t in (commons_file(tags.get("wikimedia_commons", "")), commons_file(tags.get("image", ""))) if t]
        item = items_by_qid.get((tags.get("wikidata") or "").strip())
        if item and haversine_m(item["lat"], item["lng"], place["lat"], place["lng"]) <= OSM_WIKIDATA_RADIUS_M:
            titles += item["images"]
        if titles:
            out[place["external_id"]] += [{"title": t, "via": "osm", "dist": 0} for t in titles]
    return out


def geosearch_pick(place: dict, hits: list[dict], named_only: bool = True) -> list[dict]:
    """Kết quả geosearch (title, dist, desc) → ứng viên `geosearch`; `named_only=False` (ứng viên tuyển chọn) giữ cả ảnh
    không khớp tên, khớp tên xếp trước."""
    out = []
    for h in hits:
        title = h["title"].removeprefix("File:")
        if not file_ok(title):
            continue
        named = phrase_in(place["name"], f"{title} {h.get('desc', '')}")
        if named or not named_only:
            out.append({"title": title, "via": "geosearch", "dist": round(h.get("dist", 0)), "named": named})
    return sorted(out, key=lambda c: (not c["named"], c["dist"]))


def parse_sparql(rows: list[dict]) -> list[dict]:
    """Dòng SPARQL (item, coord, image, vi?, en?) → mục gộp theo Q-id."""
    items: dict[str, dict] = {}
    for r in rows:
        qid = r["item"]["value"].rsplit("/", 1)[-1]
        m = re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", r.get("coord", {}).get("value", ""))
        if not m:
            continue
        it = items.setdefault(qid, {"qid": qid, "lng": float(m[1]), "lat": float(m[2]), "labels": [], "images": []})
        for k in ("vi", "en"):
            v = (r.get(k) or {}).get("value")
            if v and v not in it["labels"]:
                it["labels"].append(v)
        img = urllib.parse.unquote(r["image"]["value"].rsplit("/", 1)[-1]).replace("_", " ")
        if img not in it["images"]:
            it["images"].append(img)
    return list(items.values())


def bearing_deg(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Hướng la bàn (0–360°, 0 = Bắc) từ điểm 1 tới điểm 2."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lng2 - lng1)
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def angle_diff(a: float, b: float) -> float:
    """Góc lệch nhỏ nhất giữa hai hướng, 0–180°."""
    d = abs(a - b) % 360
    return 360 - d if d > 180 else d


def mly_bbox(lat: float, lng: float, radius_m: float = MLY_MAX_M) -> str:
    """`west,south,east,north` của hình vuông cạnh 2·radius_m quanh quán (tham số `bbox` của `/images`)."""
    dlat = radius_m / 111_320
    dlng = radius_m / (111_320 * math.cos(math.radians(lat)))
    return f"{lng - dlng:.6f},{lat - dlat:.6f},{lng + dlng:.6f},{lat + dlat:.6f}"


def mly_daytime(captured_at: int | None) -> bool:
    """Ảnh chụp ban ngày (giờ Việt Nam). Thiếu ngày chụp = không kiểm chứng được = loại."""
    if captured_at is None:
        return False
    hour = (captured_at // 1000 // 3600 + MLY_TZ_HOURS) % 24
    return MLY_DAY_HOURS[0] <= hour < MLY_DAY_HOURS[1]


def mly_score(dist: float, diff: float, captured_at: int | None, now_ms: int, quality: float = 1.0) -> float:
    """Điểm 0–1: nhìn thẳng vào quán (0,35) + chất lượng Mapillary (0,35) + cách ~20 m (0,2) + mới chụp (0,1)."""
    facing = 1 - diff / MLY_MAX_ANGLE
    near = max(0.0, 1 - abs(dist - MLY_IDEAL_M) / (MLY_MAX_M - MLY_IDEAL_M))
    age = max(0.0, (now_ms - captured_at) / (365.25 * 86400 * 1000)) if captured_at else MLY_FRESH_YEARS
    fresh = max(0.0, 1 - age / MLY_FRESH_YEARS)
    return round(0.35 * facing + 0.35 * max(0.0, min(1.0, quality)) + 0.2 * near + 0.1 * fresh, 4)


def mly_filter(place: dict, images: list[dict], now_ms: int) -> list[dict]:
    """Ảnh `/images` → ứng viên nhìn về quán: không 360°, thiếu hướng/toạ độ/thumb thì bỏ, cách 5–50 m, góc lệch ≤ 45°,
    chụp ban ngày và `quality_score` ≥ 0,4 (thiếu điểm = loại)."""
    out = []
    for im in images:
        coords = (im.get("geometry") or {}).get("coordinates") or []
        compass = im.get("computed_compass_angle")
        if compass is None:
            compass = im.get("compass_angle")
        quality = im.get("quality_score")
        if quality is None or quality < MLY_MIN_QUALITY or not mly_daytime(im.get("captured_at")):
            continue
        if im.get("is_pano") or compass is None or len(coords) < 2 or not im.get("id") or not im.get("thumb_1024_url"):
            continue
        lng, lat = coords[0], coords[1]
        dist = haversine_m(lat, lng, place["lat"], place["lng"])
        if not MLY_MIN_M <= dist <= MLY_MAX_M:
            continue
        diff = angle_diff(compass, bearing_deg(lat, lng, place["lat"], place["lng"]))
        if diff > MLY_MAX_ANGLE:
            continue
        captured = im.get("captured_at")
        out.append(
            {
                "id": str(im["id"]),
                "sequence": im.get("sequence"),
                "dist": dist,
                "diff": diff,
                "captured_at": captured,
                "author": ((im.get("creator") or {}).get("username") or "Mapillary contributor"),
                "thumb": im["thumb_1024_url"],
                "quality": quality,
                "score": mly_score(dist, diff, captured, now_ms, quality),
            }
        )
    return out


def mly_pick(place: dict, images: list[dict], n: int, now_ms: int) -> list[dict]:
    """Điểm cao trước (hoà → id nhỏ trước, để kết quả ổn định); mỗi chuỗi ảnh chỉ một ảnh vì ảnh liền kề gần như trùng nhau."""
    seen: set = set()
    out = []
    for c in sorted(mly_filter(place, images, now_ms), key=lambda c: (-c["score"], c["id"])):
        if c["sequence"] is not None and c["sequence"] in seen:
            continue
        seen.add(c["sequence"])
        out.append(c)
        if len(out) >= n:
            break
    return out


def mly_meta(c: dict) -> dict:
    """Ứng viên Mapillary → nội dung `<k>.json` (cùng khoá với ứng viên Commons để checklist/`--keep` dùng chung)."""
    return {
        "author": c["author"],
        "license": MLY_LICENSE,
        "license_url": MLY_LICENSE_URL,
        "source_url": f"https://www.mapillary.com/app/?pKey={c['id']}",
        "title": f"Mapillary {c['id']}",
        "via": "mapillary",
        "dist": round(c["dist"]),
        "named": False,
        "diff": round(c["diff"]),
        "quality": c["quality"],
        "captured_at": c["captured_at"],
        "score": c["score"],
    }


MLY_REJECTED = ROOT / "scripts" / "mapillary_rejected.json"
MLY_MANIFEST = ROOT / "frontend" / "src" / "curated" / "open-mly.json"
MLY_SHEET = ROOT / "curated-inbox" / "mapillary-sheet.html"
MLY_SAVE_EVERY = 200  # lưu manifest + in tiến độ sau mỗi chừng này quán
MLY_DIR = "mly"  # thư mục con của public/place-photos
MLY_USAGE_PAUSE = 80  # % `x-app-usage` (call_volume/cpu_time) từ đó tạm nghỉ để không bị khoá


def mly_row(c: dict) -> list[str]:
    """Ứng viên Mapillary → hàng của `open-mly.json`: `[id ảnh, tác giả]`. Tên tệp, license, liên kết suy ra từ id (FE
    `openPhotos`), nên mỗi quán chỉ ~60 byte thay vì ~400: 11 000 quán vẫn dưới 1 MB và nạp lười một lần."""
    return [c["id"], c["author"]]


def mly_files(image_id: str) -> tuple[str, str]:
    """Đường dẫn (tương đối `public/place-photos`) của ảnh + thumb theo id ảnh Mapillary."""
    return f"{MLY_DIR}/{image_id}.webp", f"{MLY_DIR}/{image_id}.thumb.webp"


def mly_wanted(commons: list[dict], has_mly: bool, per_place: int, rejected: set[str], ext: str) -> bool:
    """Quán còn chỗ cho ảnh Mapillary: chưa bị loại tay, chưa có ảnh Mapillary, ảnh Commons chưa đủ `per_place`."""
    return ext not in rejected and not has_mly and len(commons) < per_place


def mly_drop(rows: dict[str, list[str]], ids: list[str]) -> tuple[dict[str, list[str]], set[str]]:
    """Bỏ ảnh Mapillary của các quán `ids`; trả (manifest mới, id ảnh không còn quán nào trỏ tới). Không sửa bản gốc."""
    out = {ext: list(r) for ext, r in rows.items()}
    dropped = {out.pop(ext)[0] for ext in ids if ext in out}
    return out, dropped - {r[0] for r in out.values()}


def load_mly_rows() -> dict[str, list[str]]:
    return json.loads(MLY_MANIFEST.read_text(encoding="utf-8"))["places"] if MLY_MANIFEST.exists() else {}


def save_mly_rows(rows: dict[str, list[str]]) -> None:
    """Mỗi quán một dòng để diff git đọc được; tách khoá bằng dấu phẩy gọn."""
    body = ",\n".join(
        f"{json.dumps(k, ensure_ascii=False)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}" for k, v in sorted(rows.items())
    )
    MLY_MANIFEST.write_text('{"version":1,"places":{\n' + body + "\n}}\n", encoding="utf-8")


# ── Mạng ───────────────────────────────────────────────────────────────────────────────────────


def bbox(places: list[dict], margin: float = 0.02) -> tuple[float, float, float, float]:
    lats = [p["lat"] for p in places]
    lngs = [p["lng"] for p in places]
    return min(lats) - margin, min(lngs) - margin, max(lats) + margin, max(lngs) + margin


def sparql_items(f: Fetcher, box: tuple[float, float, float, float]) -> list[dict]:
    s, w, n, e = box
    q = (
        "SELECT ?item ?coord ?image (SAMPLE(?lv) AS ?vi) (SAMPLE(?le) AS ?en) WHERE { SERVICE wikibase:box { "
        f'?item wdt:P625 ?coord . bd:serviceParam wikibase:cornerSouthWest "Point({w:.3f} {s:.3f})"^^geo:wktLiteral . '
        f'bd:serviceParam wikibase:cornerNorthEast "Point({e:.3f} {n:.3f})"^^geo:wktLiteral . }} '
        "?item wdt:P18 ?image . "
        'OPTIONAL { ?item rdfs:label ?lv FILTER(LANG(?lv)="vi") } OPTIONAL { ?item rdfs:label ?le FILTER(LANG(?le)="en") } '
        "} GROUP BY ?item ?coord ?image"
    )
    data = f.json(f"{SPARQL}?{urllib.parse.urlencode({'query': q, 'format': 'json'})}")
    if data is None:
        print("  SPARQL lỗi — bỏ nguồn wikidata cho vùng này", file=sys.stderr)
        return []
    return parse_sparql(data["results"]["bindings"])


def overpass_elements(f: Fetcher, iso: str) -> list[dict]:
    q = (
        f'[out:json][timeout:240];area["ISO3166-2"="{iso}"]->.a;'
        '(nwr(area.a)["name"]["wikidata"];nwr(area.a)["name"]["wikimedia_commons"];nwr(area.a)["name"]["image"];);'
        "out tags center;"
    )
    data = f.json(OVERPASS, urllib.parse.urlencode({"data": q}).encode())
    if data is None:
        print(f"  Overpass lỗi cho {iso} — bỏ nguồn osm cho vùng này", file=sys.stderr)
        return []
    return data.get("elements", [])


PACE = {"s": 6.0, "last": 0.0}


def geosearch(f: Fetcher, lat: float, lng: float) -> list[dict] | None:
    """`list=geosearch` (nhẹ: chỉ tên tệp + khoảng cách). Bản `generator=geosearch` kèm `extmetadata` bị Commons trả 429 liên
    tục (~5 lượt/phút, đo 2026-11-28) nên khớp tên chỉ dựa vào tên tệp; `imageinfo` chỉ gọi cho tệp đã khớp."""
    q = urllib.parse.urlencode(
        {
            "action": "query",
            "format": "json",
            "list": "geosearch",
            "gscoord": f"{lat}|{lng}",
            "gsradius": GEOSEARCH_RADIUS_M,
            "gsnamespace": 6,
            "gslimit": 50,
        }
    )
    url = f"{COMMONS}?{q}"
    if not (f.dir / f"{hashlib.sha1(url.encode()).hexdigest()}.json").exists():  # chỉ giãn nhịp khi thật sự gọi mạng
        import time

        time.sleep(max(0.0, PACE["last"] + PACE["s"] - time.monotonic()))
        PACE["last"] = time.monotonic()
    data = f.json(url)
    if data is None:
        return None
    return [{"title": h["title"], "dist": h.get("dist", 0)} for h in (data.get("query") or {}).get("geosearch", [])]


def commons_infos(f: Fetcher, titles: list[str]) -> dict[str, dict]:
    """Tên tệp → trang Commons có `imageinfo` (gọi gộp 40 tệp/lượt)."""
    out: dict[str, dict] = {}
    for i in range(0, len(titles), 40):
        batch = titles[i : i + 40]
        q = urllib.parse.urlencode(
            {
                "action": "query",
                "format": "json",
                "prop": "imageinfo",
                "titles": "|".join(f"File:{t}" for t in batch),
                "iiprop": "url|size|mime|extmetadata",
                "iiurlwidth": FETCH_WIDTH,
                "iiextmetadatafilter": "LicenseShortName|LicenseUrl|Artist|NonFree",
            }
        )
        data = f.json(f"{COMMONS}?{q}") or {}
        query = data.get("query") or {}
        alias = {n["to"]: n["from"] for n in query.get("normalized", [])}
        for page in (query.get("pages") or {}).values():
            title = alias.get(page.get("title"), page.get("title", "")).removeprefix("File:")
            if "missing" not in page:
                out[title] = page
                out[page.get("title", "").removeprefix("File:")] = page
    return out


class Mapillary:
    """Gọi `/images?bbox` bằng user token. Không cache phản hồi (URL thumb hết hạn sau vài giờ). Chống 429: tôn trọng
    `Retry-After`, lùi mũ, tối đa 5 lần; 401/403/400 = token sai/thiếu quyền → `denied`, dừng hẳn."""

    def __init__(self, token: str, f: Fetcher):
        self.token, self.f = token, f
        self.denied = False
        self.empty_streak = 0
        self.usage = 0.0  # % hạn mức lớn nhất từ header `x-app-usage` của lượt gần nhất

    def note_usage(self, header: str | None) -> None:
        try:
            self.usage = max(float(v) for v in json.loads(header or "{}").values())
        except (ValueError, TypeError):
            pass

    def images(self, lat: float, lng: float) -> list[dict] | None:
        if self.denied:
            return None
        q = urllib.parse.urlencode({"bbox": mly_bbox(lat, lng), "fields": MLY_FIELDS, "limit": MLY_LIMIT})
        req = urllib.request.Request(
            f"{MLY_API}?{q}", headers={"User-Agent": UA, "Accept": "application/json", "Authorization": f"OAuth {self.token}"}
        )
        for attempt in range(5):
            try:
                with urllib.request.urlopen(req, timeout=60) as resp:
                    self.note_usage(resp.headers.get("x-app-usage"))
                    data = json.loads(resp.read().decode("utf-8")).get("data") or []
                time.sleep(MLY_PACE_S)
                self.empty_streak = 0 if data else self.empty_streak + 1
                if self.empty_streak == 10:
                    print("  ! 10 quán liền không có ảnh nào: kiểm tra token (client token trả /images rỗng, cần user token)", file=sys.stderr)
                return data
            except urllib.error.HTTPError as exc:
                if exc.code in (429, 500, 502, 503, 504):
                    retry = exc.headers.get("Retry-After", "") if exc.headers else ""
                    time.sleep(float(retry) if retry.isdigit() else 5 * 2**attempt)
                    continue
                self.f.errors[f"mapillary HTTP {exc.code}"] += 1
                self.denied = exc.code in (400, 401, 403)
                if self.denied:
                    print(f"  ! Mapillary từ chối (HTTP {exc.code}) — dừng nguồn này; kiểm tra MAPILLARY_USER_TOKEN", file=sys.stderr)
                return None
            except Exception as exc:  # mạng chập chờn
                self.f.errors[f"mapillary {type(exc).__name__}"] += 1
                time.sleep(2)
        self.f.errors["mapillary bỏ cuộc sau 5 lần"] += 1
        return None


# ── Ghi ảnh ─────────────────────────────────────────────────────────────────────────────────────


def write_images(raw: bytes, key: str, crop_bottom: float = 0.0, sides: tuple[int, int, int] = (MAX_SIDE, THUMB_SIDE, QUALITY)) -> None:
    import io

    from PIL import Image, ImageOps

    src = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    if crop_bottom:
        src = src.crop((0, 0, src.width, round(src.height * (1 - crop_bottom))))
    img = crop_43(src)
    max_side, thumb_side, quality = sides
    big = img.copy()
    big.thumbnail((max_side, max_side))
    thumb = img.copy()
    thumb.thumbnail((thumb_side, thumb_side))
    (PUBLIC / key).parent.mkdir(parents=True, exist_ok=True)
    big.save(PUBLIC / f"{key}.webp", "WEBP", quality=quality)
    thumb.save(PUBLIC / f"{key}.thumb.webp", "WEBP", quality=quality)


def load_places(regions: list[str]) -> dict[str, list[dict]]:
    out = {}
    for region in regions:
        path = DATA_DIR / f"places_{region}.json.gz"
        if path.exists():
            with gzip.open(path, "rt", encoding="utf-8") as fh:
                out[region] = json.load(fh)["pois"]
    return out


def contact_sheet(rows: list[tuple[dict, list[dict]]], path: Path) -> None:
    cards = []
    for place, photos in rows:
        imgs = "".join(
            f'<figure><img src="{html.escape(p["preview"])}" loading="lazy"><figcaption>{html.escape(p["via"])} · '
            f'{p.get("dist", 0)} m · {html.escape(p["license"])}<br>{html.escape(p["title"][:60])}</figcaption></figure>'
            for p in photos
        )
        cards.append(
            f'<section><h3>{html.escape(place["name"])} <small>{place["category"]} · '
            f'{html.escape(place.get("district") or "")}</small></h3><div class="row">{imgs}</div></section>'
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "<!doctype html><meta charset=utf-8><title>T-119 contact sheet</title><style>"
        "body{font:14px system-ui;margin:16px;background:#111;color:#eee}.row{display:flex;gap:8px;flex-wrap:wrap}"
        "figure{margin:0;width:240px}img{width:240px;height:180px;object-fit:cover}figcaption{font-size:11px;color:#aaa}"
        "h3{margin:16px 0 6px}small{color:#888;font-weight:normal}</style>"
        f"<h1>Ảnh tầng 2 ({len(rows)} quán)</h1>{''.join(cards)}",
        encoding="utf-8",
    )


# ── Chạy ────────────────────────────────────────────────────────────────────────────────────────


def gather(f: Fetcher, places: list[dict], iso: str, geo_cats: set[str], per_place: int) -> dict[str, list[dict]]:
    """Toàn bộ ứng viên đã xếp hạng cho một vùng (chưa kiểm license)."""
    by_id = {p["external_id"]: p for p in places}
    grid = Grid(places)
    items = sparql_items(f, bbox(places))
    print(f"  Wikidata: {len(items)} mục có toạ độ + ảnh trong khung")
    cands: dict[str, list[dict]] = defaultdict(list)
    for k, v in wikidata_candidates(items, grid).items():
        cands[k] += v
    elements = overpass_elements(f, iso)
    print(f"  OSM: {len(elements)} phần tử có thẻ wikidata/wikimedia_commons/image")
    for k, v in osm_candidates(elements, by_id, grid, {it["qid"]: it for it in items}).items():
        cands[k] += v
    targets = [p for p in places if p["category"] in geo_cats]
    print(f"  Commons geosearch: {len(targets)} quán ({', '.join(sorted(geo_cats)) or 'không'})")
    for i, p in enumerate(targets, 1):
        hits = geosearch(f, p["lat"], p["lng"])
        if hits:
            cands[p["external_id"]] += geosearch_pick(p, hits)
        if i % 100 == 0:
            print(f"    … {i}/{len(targets)}")
    return {k: rank_candidates(v, per_place * 3) for k, v in cands.items() if v}


def resolve(f: Fetcher, cands: dict[str, list[dict]], per_place: int, reasons: Counter) -> dict[str, list[dict]]:
    """Kiểm license/kích thước từng tệp; giữ tối đa `per_place` tệp đạt cho mỗi quán."""
    titles = sorted({c["title"] for v in cands.values() for c in v})
    infos = commons_infos(f, titles)
    verdict: dict[str, tuple[dict | None, str]] = {}
    for t in titles:
        page = infos.get(t)
        if not file_ok(t):
            verdict[t] = (None, "tên tệp giống logo/bản đồ")
        else:
            verdict[t] = evaluate_file(t, page) if page else (None, "không có trên Commons")
    out: dict[str, list[dict]] = {}
    for ext, v in cands.items():
        kept = []
        for c in v:
            entry, why = verdict[c["title"]]
            if entry is None:
                reasons[why.split(" ")[0] if why.startswith(("license", "định dạng", "rộng")) else why] += 1
                continue
            kept.append({**c, **entry})
            if len(kept) >= per_place:
                break
        if kept:
            out[ext] = kept
    return out


def run_tier2(args, f: Fetcher) -> int:
    regions = load_places(args.regions)
    manifest = {"version": 1, "places": {}}
    old = json.loads(MANIFEST.read_text(encoding="utf-8"))["places"] if MANIFEST.exists() else {}
    if old and not args.refresh:
        manifest = {"version": 1, "places": old}
    kept: dict[str, list[dict]] = manifest["places"]
    # ảnh Mapillary (M3) cần token mới dựng lại được → luôn giữ, kể cả `--refresh`; ảnh Commons mới đứng trước chúng
    mly_old = {ext: [e for e in v if e.get("via") == "mapillary"] for ext, v in old.items()}
    reasons: Counter = Counter()
    sheet_rows = []
    total = 0
    for region, places in regions.items():
        total += len(places)
        print(f"[{region}] {len(places)} quán")
        cands = gather(f, places, REGIONS[region], set(args.geosearch), args.per_place)
        found = resolve(f, cands, args.per_place, reasons)
        by_id = {p["external_id"]: p for p in places}
        print(f"  → {len(found)} quán có ảnh hợp lệ (ứng viên {len(cands)} quán)")
        for ext, photos in found.items():
            entries = []
            for ph in photos:
                key = image_key(ph["title"])
                if not args.dry_run and not (PUBLIC / f"{key}.webp").exists():
                    raw = f.blob(ph["download"])
                    if raw is None:
                        reasons["tải ảnh lỗi"] += 1
                        continue
                    write_images(raw, key)
                entries.append(
                    {
                        "file": f"{key}.webp",
                        "thumb": f"{key}.thumb.webp",
                        "author": ph["author"],
                        "license": ph["license"],
                        "license_url": ph["license_url"],
                        "source_url": ph["source_url"],
                        "via": ph["via"],
                    }
                )
            if entries:
                kept[ext] = entries + mly_old.get(ext, [])
                sheet_rows.append((by_id[ext], [{**ph, "preview": ph["download"]} for ph in photos]))

    for ext, v in mly_old.items():  # quán chỉ có ảnh Mapillary (kể cả khi `--refresh` đã làm trống manifest)
        if v and ext not in kept:
            kept[ext] = v
    if not args.dry_run:
        save_manifest(kept)
        used = {e[k] for v in kept.values() for e in v for k in ("file", "thumb")}
        for orphan in sorted(PUBLIC.glob("*.webp")) if PUBLIC.is_dir() else []:
            if orphan.name not in used:  # ảnh do chính script này sinh nhưng manifest không còn trỏ tới
                orphan.unlink()
                print(f"  xoá ảnh mồ côi {orphan.name}")
    sheet = args.sheet or (args.cache_dir / "contact-sheet.html")
    contact_sheet(sorted(sheet_rows, key=lambda r: r[0]["category"]), sheet)

    via = Counter(e[0]["via"] for e in kept.values())
    size = sum(p.stat().st_size for p in PUBLIC.glob("*.webp")) if PUBLIC.is_dir() else 0
    print(
        f"\n{'(dry-run) ' if args.dry_run else ''}manifest {len(kept)} quán / {total} ({len(kept) / max(1, total):.2%}); "
        f"ảnh đầu theo nguồn: {dict(via)}; public/place-photos {size / 1e6:.1f} MB; contact sheet: {sheet}"
    )
    if reasons:
        print("loại: " + "; ".join(f"{k} {v}" for k, v in reasons.most_common()))
    if f.errors:
        print("lỗi mạng: " + "; ".join(f"{k} {v}" for k, v in f.errors.items()), file=sys.stderr)
    return 0


def run_curated(args, f: Fetcher) -> int:
    """Ứng viên cho quán tuyển chọn còn ô trống → curated-inbox/candidates/<id>/."""
    from curated_checklist import PUBLIC as CURATED_PUBLIC
    from curated_checklist import OUT, load, render

    entries = load()
    token = os.environ.get("MAPILLARY_USER_TOKEN", "").strip()
    mly = Mapillary(token, f) if token and not args.no_mapillary else None
    if not token and not args.no_mapillary:
        print("! Không có MAPILLARY_USER_TOKEN — bỏ qua Mapillary (chỉ ứng viên Commons).", file=sys.stderr)
    now_ms = int(time.time() * 1000)
    mly_total = 0
    open_manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))["places"] if MANIFEST.exists() else {}
    reasons: Counter = Counter()
    total = 0
    for e in entries:
        if all((CURATED_PUBLIC / p["file"]).exists() for p in e["photos"]):
            continue
        used = {(p.get("credit") or {}).get("source_url") for p in e["photos"]}
        place = {"name": e["name"], "lat": e["lat"], "lng": e["lng"], "category": e["category"]}
        cands = []
        for o in open_manifest.get(e.get("external_id") or "", []):
            title = urllib.parse.unquote(o["source_url"].rsplit("File:", 1)[-1]).replace("_", " ")
            cands.append({"title": title, "via": o["via"], "dist": 0, "named": True})
        hits = geosearch(f, e["lat"], e["lng"]) or []
        cands += geosearch_pick(place, hits, named_only=False)
        seen, ordered = set(), []
        for c in cands:
            if c["title"] not in seen:
                seen.add(c["title"])
                ordered.append(c)
        infos = commons_infos(f, [c["title"] for c in ordered])
        out_dir = CANDIDATES / e["id"]
        if out_dir.exists():
            shutil.rmtree(out_dir)  # thư mục do chính script này sinh (gitignore), dựng lại cho khớp lượt mới
        k = named = 0
        for c in ordered:
            page = infos.get(c["title"])
            entry, why = evaluate_file(c["title"], page) if page else (None, "không có trên Commons")
            if entry is None or entry["source_url"] in used:
                reasons[(why or "đã dùng").split(" ")[0]] += 1
                continue
            raw = None if args.dry_run else f.blob(entry["download"])
            if not args.dry_run and raw is None:
                reasons["tải ảnh lỗi"] += 1
                continue
            k += 1
            named += c["named"]
            if not args.dry_run:
                out_dir.mkdir(parents=True, exist_ok=True)
                (out_dir / f"{k}.jpg").write_bytes(raw)
                meta = {key: entry[key] for key in ("author", "license", "license_url", "source_url")}
                meta.update({"title": c["title"], "via": c["via"], "dist": c["dist"], "named": c["named"]})
                (out_dir / f"{k}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
            if k >= args.max_candidates:
                break
        if mly is not None:
            images = mly.images(e["lat"], e["lng"])
            for c in mly_pick(place, images or [], args.mapillary_max, now_ms):
                meta = mly_meta(c)
                if meta["source_url"] in used:
                    continue
                raw = None if args.dry_run else f.blob(c["thumb"])
                if not args.dry_run and raw is None:
                    reasons["tải ảnh lỗi"] += 1
                    continue
                k += 1
                mly_total += 1
                if not args.dry_run:
                    out_dir.mkdir(parents=True, exist_ok=True)
                    (out_dir / f"{k}.jpg").write_bytes(raw)
                    (out_dir / f"{k}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
        total += k
        print(f"  {e['id']:32s} {k} ứng viên ({named} khớp tên)")
    if not args.dry_run:
        OUT.write_text(render(entries), encoding="utf-8")
    print(f"\n{'(dry-run) ' if args.dry_run else ''}{total} ứng viên (Mapillary {mly_total}) → {CANDIDATES.relative_to(ROOT)}; "
          f"duyệt ở {OUT.relative_to(ROOT)}")
    if reasons:
        print("loại: " + "; ".join(f"{k} {v}" for k, v in reasons.most_common()))
    return 0


def load_rejected() -> set[str]:
    return set(json.loads(MLY_REJECTED.read_text(encoding="utf-8"))["places"]) if MLY_REJECTED.exists() else set()


def save_manifest(places: dict[str, list[dict]]) -> None:
    MANIFEST.write_text(
        json.dumps({"version": 1, "places": dict(sorted(places.items()))}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )


def mapillary_sheet(rows: dict[str, list[str]], names: dict[str, dict], path: Path) -> int:
    """Contact sheet MỌI ảnh Mapillary đang trong manifest (kể cả lượt trước): tích ảnh xấu → in lệnh `--mapillary-drop`."""
    cards = []
    for ext, (image_id, author) in sorted(rows.items(), key=lambda kv: (names.get(kv[0], {}).get("district") or "", kv[0])):
        p = names.get(ext, {})
        src = os.path.relpath(PUBLIC / mly_files(image_id)[1], path.parent)
        cards.append(
            f'<label><input type="checkbox" data-ext="{html.escape(ext)}"><img src="{html.escape(src)}" loading="lazy">'
            f'<b>{html.escape(p.get("name", ext))}</b><small>{html.escape(p.get("district") or "")} · '
            f'<a href="https://www.mapillary.com/app/?pKey={html.escape(image_id)}" target="_blank" rel="noopener">{html.escape(author)}</a></small></label>'
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "<!doctype html><meta charset=utf-8><title>M3 Mapillary</title><style>"
        "body{font:14px system-ui;margin:16px 16px 140px;background:#111;color:#eee}.g{display:flex;flex-wrap:wrap;gap:10px}"
        "label{width:240px;cursor:pointer;position:relative}img{width:240px;height:180px;object-fit:cover;display:block}"
        "b{display:block;font-size:12px;margin-top:2px}small{color:#aaa;font-size:11px}a{color:#8cf}"
        "input{position:absolute;top:6px;left:6px;width:20px;height:20px}label:has(input:checked) img{outline:4px solid #e44;opacity:.4}"
        "#bar{position:fixed;left:0;right:0;bottom:0;background:#000;padding:10px 16px;border-top:1px solid #444}"
        "#cmd{white-space:pre-wrap;word-break:break-all;font:12px monospace;user-select:all;max-height:90px;overflow:auto}</style>"
        f"<h1>Ảnh Mapillary tầng 2 ({len(rows)} quán)</h1><p>Tích ảnh KHÔNG dùng (mờ, xe/cây che, sai toà nhà, thấy mặt người rõ). "
        "Không tích = giữ.</p>"
        f'<div class="g">{"".join(cards)}</div>'
        '<div id="bar"><b>Bỏ <span id="n">0</span> ảnh</b> — chạy lệnh này:<div id="cmd"></div></div>'
        "<script>const c=document.getElementById('cmd');function u(){const i=[...document.querySelectorAll('input:checked')]"
        ".map(x=>\"'\"+x.dataset.ext+\"'\");document.getElementById('n').textContent=i.length;"
        "c.textContent=i.length?'python3 scripts/place_photos.py --mapillary-drop '+i.join(' '):'(chưa tích ảnh nào)'}"
        "document.addEventListener('change',u);u()</script>",
        encoding="utf-8",
    )
    return len(rows)


def mly_download(url: str) -> bytes | None:
    """Tải thumb Mapillary, không cache đĩa (hàng chục nghìn ảnh gốc ~100 KB sẽ đầy ổ) và không nghỉ 0,5 s như `Fetcher.blob`."""
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60) as resp:
                return resp.read()
        except urllib.error.HTTPError as exc:
            if exc.code in (403, 404):  # URL hết hạn hoặc ảnh đã bị gỡ: thử lại vô ích
                return None
            time.sleep(2**attempt)
        except Exception:  # mạng chập chờn
            time.sleep(2**attempt)
    return None


def mly_resolve(mly: Mapillary, p: dict, now_ms: int, dry_run: bool) -> tuple[str, list[str] | None]:
    """Một quán: `/images` → ảnh tốt nhất → tải + ghi webp. Trả (trạng thái, hàng manifest). Chạy trong luồng con."""
    if mly.denied:
        return "token bị từ chối", None
    images = mly.images(p["lat"], p["lng"])
    if images is None:
        return "lỗi API", None
    pick = mly_pick(p, images, 1, now_ms)
    if not pick:
        return "không có ảnh đạt", None
    c = pick[0]
    big, _ = mly_files(c["id"])
    if not dry_run and not (PUBLIC / big).exists():
        raw = mly_download(c["thumb"])
        if raw is None:
            return "tải ảnh lỗi", None
        try:
            write_images(raw, big.removesuffix(".webp"), MLY_CROP_BOTTOM, (MLY_MAX_SIDE, MLY_THUMB_SIDE, MLY_QUALITY))
        except Exception:  # ảnh hỏng/không giải mã được
            return "ảnh hỏng", None
    return "ok", mly_row(c)


def run_mapillary_tier2(args, f: Fetcher) -> int:
    """M3: ảnh Mapillary tự chọn cho quán thuộc `--mapillary-tier2` (lọc `--districts`) → `open-mly.json` (xếp sau Commons)."""
    token = os.environ.get("MAPILLARY_USER_TOKEN", "").strip()
    regions = load_places(args.regions or ["hcm"])
    names = {p["external_id"]: p for ps in regions.values() for p in ps}
    rows = load_mly_rows()
    sheet = args.sheet or MLY_SHEET
    if args.sheet_only:
        print(f"{mapillary_sheet(rows, names, sheet)} ảnh Mapillary → {sheet}")
        return 0
    if not token:
        print("! Cần MAPILLARY_USER_TOKEN (user access token; client token trả /images rỗng).", file=sys.stderr)
        return 1
    commons = json.loads(MANIFEST.read_text(encoding="utf-8"))["places"] if MANIFEST.exists() else {}
    mly = Mapillary(token, f)
    rejected = load_rejected()
    now_ms = int(time.time() * 1000)
    cats, dists = set(args.mapillary_tier2), set(args.districts)
    targets = sorted(
        (p for ps in regions.values() for p in ps if p["category"] in cats and (not dists or p.get("district") in dists)),
        key=lambda p: p["external_id"],
    )
    if args.sample:
        targets = random.Random(7).sample(targets, min(args.sample, len(targets)))
    todo = [p for p in targets if mly_wanted(commons.get(p["external_id"], []), p["external_id"] in rows, args.per_place, rejected, p["external_id"])]
    stats: Counter = Counter()
    stats["bỏ qua (đủ ảnh/đã có/đã loại)"] = len(targets) - len(todo)
    print(f"{len(targets)} quán thuộc phạm vi, {len(todo)} cần xử lý, {args.workers} luồng")
    started, done = time.time(), 0
    try:
        with ThreadPoolExecutor(args.workers) as ex:
            for start in range(0, len(todo), MLY_SAVE_EVERY):
                if mly.usage >= MLY_USAGE_PAUSE and not mly.denied:
                    print(f"    x-app-usage {mly.usage:.0f} % ≥ {MLY_USAGE_PAUSE} % — nghỉ 120 giây", flush=True)
                    time.sleep(120)
                    mly.usage = 0.0  # mức mới chỉ biết được sau lượt gọi kế tiếp
                chunk = todo[start : start + MLY_SAVE_EVERY]
                for p, (status, row) in zip(chunk, ex.map(lambda p: mly_resolve(mly, p, now_ms, args.dry_run), chunk), strict=True):
                    stats[status] += 1
                    if row is not None and not args.dry_run:
                        rows[p["external_id"]] = row
                done += len(chunk)
                if not args.dry_run:
                    save_mly_rows(rows)
                rate = done / max(1e-9, time.time() - started)
                print(f"    … {done}/{len(todo)} · có ảnh {stats['ok']} · {rate:.1f} quán/s · còn ~{(len(todo) - done) / max(rate, 1e-9) / 60:.0f} phút · usage {mly.usage:.0f} %", flush=True)
                if mly.denied:
                    break
    finally:
        if not args.dry_run:
            save_mly_rows(rows)
    size = sum(q.stat().st_size for q in (PUBLIC / MLY_DIR).glob("*.webp")) if (PUBLIC / MLY_DIR).is_dir() else 0
    print(f"\n{'(dry-run) ' if args.dry_run else ''}{stats['ok']} ảnh Mapillary mới / {len(todo)} quán ({', '.join(sorted(cats))}); "
          f"tổng {len(rows)} quán trong open-mly.json; public/place-photos/{MLY_DIR} {size / 1e6:.1f} MB")
    if not args.dry_run:
        print(f"duyệt: {mapillary_sheet(rows, names, sheet)} ảnh → {sheet}")
    print("; ".join(f"{k} {v}" for k, v in stats.most_common()))
    if f.errors:
        print("lỗi mạng: " + "; ".join(f"{k} {v}" for k, v in f.errors.items()), file=sys.stderr)
    return 1 if mly.denied else 0


def run_mapillary_drop(args) -> int:
    """Áp lệnh in từ trang duyệt: xoá ảnh Mapillary của các quán đã tích + ghi vào danh sách loại để lượt sau không chọn lại."""
    rows, gone = mly_drop(load_mly_rows(), args.mapillary_drop)
    save_mly_rows(rows)
    for image_id in sorted(gone):
        for name in mly_files(image_id):
            (PUBLIC / name).unlink(missing_ok=True)
    rejected = sorted(load_rejected() | set(args.mapillary_drop))
    MLY_REJECTED.write_text(json.dumps({"version": 1, "places": rejected}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"đã bỏ ảnh Mapillary của {len(args.mapillary_drop)} quán, xoá {len(gone)} ảnh; danh sách loại: {len(rejected)} quán")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--regions", default=None, type=lambda s: [r for r in s.split(",") if r in REGIONS],
                    help="mặc định hcm,hn; riêng --mapillary-tier2 mặc định chỉ hcm")
    ap.add_argument("--per-place", type=int, default=2, help="số ảnh tối đa mỗi quán (trang chi tiết)")
    ap.add_argument("--geosearch", default="", type=lambda s: [c for c in s.split(",") if c],
                    help="loại quán chạy Commons geosearch (1 lượt/quán, chậm vì 429), vd SIGHTSEEING; rỗng = tắt")
    ap.add_argument("--pace", type=float, default=6.0, help="giây giữa hai lượt geosearch (Commons giới hạn rất chặt)")
    ap.add_argument("--curated-candidates", action="store_true", help="đề xuất ảnh cho quán tuyển chọn")
    ap.add_argument("--max-candidates", type=int, default=6, help="số ứng viên Commons tối đa mỗi quán")
    ap.add_argument("--mapillary-max", type=int, default=3, help="số ứng viên Mapillary tối đa mỗi quán (cần MAPILLARY_USER_TOKEN)")
    ap.add_argument("--mapillary-tier2", default="", type=lambda s: [c for c in s.split(",") if c],
                    help="M3: loại quán nhận ảnh Mapillary tự chọn vào open-mly.json, vd FOOD,DRINK (cần MAPILLARY_USER_TOKEN)")
    ap.add_argument("--districts", default=[], type=lambda s: [c for c in s.split(",") if c],
                    help="với --mapillary-tier2: chỉ quán thuộc các quận này (trường `district` của snapshot), vd Q1,Q3,Phú Nhuận")
    ap.add_argument("--workers", type=int, default=8, help="với --mapillary-tier2: số luồng gọi API/tải ảnh song song")
    ap.add_argument("--sample", type=int, default=0, help="với --mapillary-tier2: chỉ chạy N quán ngẫu nhiên (seed cố định) để thử")
    ap.add_argument("--mapillary-drop", nargs="+", metavar="EXTERNAL_ID", help="bỏ ảnh Mapillary của các quán này (lệnh in từ trang duyệt)")
    ap.add_argument("--sheet-only", action="store_true", help="với --mapillary-tier2: chỉ dựng lại trang duyệt, không gọi mạng")
    ap.add_argument("--no-mapillary", action="store_true", help="bỏ nguồn Mapillary ở --curated-candidates")
    ap.add_argument("--dry-run", action="store_true", help="không tải ảnh, không ghi manifest")
    ap.add_argument("--refresh", action="store_true", help="dựng lại manifest từ đầu (mặc định gộp vào bản cũ)")
    ap.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    ap.add_argument("--sheet", type=Path, help="đường dẫn contact sheet HTML")
    args = ap.parse_args()
    try:
        import PIL  # noqa: F401
    except ImportError:
        print("Thiếu Pillow: sudo pacman -S python-pillow (hoặc venv + pip install pillow)", file=sys.stderr)
        return 1
    PACE["s"] = args.pace
    f = Fetcher(args.cache_dir)
    if not args.regions and not args.mapillary_tier2:
        args.regions = ["hcm", "hn"]
    if args.mapillary_drop:
        return run_mapillary_drop(args)
    if args.mapillary_tier2:
        return run_mapillary_tier2(args, f)
    return run_curated(args, f) if args.curated_candidates else run_tier2(args, f)


if __name__ == "__main__":
    sys.exit(main())
