"""T-118 — ảnh đại diện thương hiệu cho quán chuỗi (gđ10, PLAN §4.3). CHẠY TAY, không nằm trong test, gọi mạng thật.

    python3 scripts/brand_images.py [--min-branches 3] [--only phuc-long,kfc] [--dry-run] [--refresh]
        [--cache-dir DIR] [--no-overpass]

Cần Pillow (Arch: `sudo pacman -S python-pillow`, hoặc venv + `pip install pillow`). Không cần thư viện nào khác.

Các bước (mỗi thương hiệu có ≥ N chi nhánh trong snapshot `places_{hcm,hn}.json.gz`, mặc định N = 3):
  0. Ghi đè ảnh tay: `brand_wikidata.json` mục `file` (brand_key → tên tệp Commons đã xem bằng mắt, thường là mặt tiền
     chi nhánh ở VN) thắng mọi bước dưới, không cần Q-id. Dùng cho chuỗi lớn mà Wikidata không có P18 hợp lệ.
  1. Q-id Wikidata: ghi đè tay `scripts/brand_wikidata.json` > thẻ OSM `brand:wikidata` (một truy vấn Overpass, bỏ phiếu theo
     `brand_key`; kết quả giữ ở cache-dir). Snapshot không mang Q-id nên KHÔNG phải dựng lại snapshot (lệch có chủ ý so với PLAN §4.3).
  2. P18 (hình ảnh) của Q-id — KHÔNG lấy P154 (logo). Mỗi giá trị P18 (ưu tiên rank "preferred") được thử lần lượt.
  3. Commons `imageinfo`: chỉ nhận license CC0 / Public domain / CC-BY / CC-BY-SA (loại NC, ND, GFDL, "non-free"), ảnh JPEG/PNG/WebP
     (không SVG), tên tệp không chứa logo/icon/symbol/wordmark, rộng ≥ 800 px; ghi tác giả + license + trang nguồn.
  4. Tải bản thu nhỏ 1200 px, cắt 4:3 giữa khung, ghi `frontend/public/brands/<brand_key>.webp` (≤ 960 px) + `.thumb.webp`
     (≤ 320 px), và manifest `frontend/src/brands/brands.json` (`brands[brand_key] = {file, thumb, name, qid, author, license,
     license_url, source_url}`). Chạy lại: thương hiệu đã có trong manifest được giữ (dùng `--refresh` để làm lại).
Mọi truy vấn JSON được cache ở cache-dir nên chạy lại không tốn thêm lượt gọi. Trả công: ảnh là của tác giả trên Commons —
FE bắt buộc hiện `author · license · link` ở trang chi tiết (CC-BY-SA).
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import html
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "scripts"))

DATA_DIR = ROOT / "database" / "backend" / "data"
REGIONS = {"hcm": "VN-SG", "hn": "VN-HN"}
OVERRIDES = ROOT / "scripts" / "brand_wikidata.json"
PUBLIC = ROOT / "frontend" / "public" / "brands"
MANIFEST = ROOT / "frontend" / "src" / "brands" / "brands.json"
DEFAULT_CACHE = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "didau-brand-images"

UA = "HangoutplannerBrandImages/1.0 (student project; manual run)"
OVERPASS = "https://overpass-api.de/api/interpreter"
COMMONS = "https://commons.wikimedia.org/w/api.php"
WIKIDATA = "https://www.wikidata.org/w/api.php"

FREE_LICENSE = re.compile(r"^(cc0|public domain|pd\b|cc[- ]by(?![- ]nc)(?![- ]nd)|cc[- ]by[- ]sa)", re.I)
BAD_NAME = re.compile(r"logo|icon|symbol|wordmark|emblem|biểu tượng|\.svg$", re.I)
GOOD_MIME = {"image/jpeg", "image/png", "image/webp"}
MIN_WIDTH = 800
FETCH_WIDTH = 1200
MAX_SIDE, THUMB_SIDE, QUALITY = 960, 320, 78
QID = re.compile(r"^Q[1-9]\d*$")


# ── Hàm thuần (có test ở backend/tests/unit/test_brand_images.py) ─────────────────────────────


def strip_html(text: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", text or "")).strip()


def license_ok(short_name: str, non_free: str = "") -> bool:
    """Chỉ nhận license tự do cho phép dùng lại + chuyển thể có ghi công; "non-free" của Commons luôn loại."""
    if str(non_free).strip().lower() in ("true", "1", "yes"):
        return False
    return bool(FREE_LICENSE.match(short_name.strip()))


def pick_p18(claims: list[dict]) -> list[str]:
    """Tên tệp từ các statement P18, rank "preferred" trước, bỏ "deprecated" và giá trị không phải chuỗi."""
    order = {"preferred": 0, "normal": 1}
    ranked = []
    for i, c in enumerate(claims or []):
        rank = c.get("rank", "normal")
        value = ((c.get("mainsnak") or {}).get("datavalue") or {}).get("value")
        if rank in order and isinstance(value, str) and value.strip():
            ranked.append((order[rank], i, value.strip()))
    return [v for _, _, v in sorted(ranked)]


def vote_qids(elements: list[dict], brand_key_fn) -> dict[str, str]:
    """Phần tử Overpass (`tags.brand`, `tags['brand:wikidata']`) → brand_key → Q-id nhiều phiếu nhất."""
    votes: dict[str, Counter] = {}
    for el in elements:
        tags = el.get("tags") or {}
        qid = (tags.get("brand:wikidata") or "").strip()
        key = brand_key_fn(tags.get("brand"))
        if key and QID.match(qid):
            votes.setdefault(key, Counter())[qid] += 1
    return {k: c.most_common(1)[0][0] for k, c in votes.items()}


def crop_43(img):
    w, h = img.size
    if w * 3 > h * 4:  # quá ngang → cắt giữa chiều rộng
        nw = h * 4 // 3
        x = (w - nw) // 2
        return img.crop((x, 0, x + nw, h))
    nh = w * 3 // 4  # quá cao → cắt, lệch lên trên một chút (mặt tiền thường ở nửa trên)
    y = (h - nh) // 3
    return img.crop((0, y, w, y + nh))


def evaluate_file(title: str, info: dict) -> tuple[dict | None, str]:
    """Một tệp Commons (đã có `imageinfo`) → (mục manifest | None, lý do loại)."""
    if BAD_NAME.search(title):
        return None, "tên tệp giống logo/biểu tượng"
    ii = (info.get("imageinfo") or [{}])[0]
    if ii.get("mime") not in GOOD_MIME:
        return None, f"định dạng {ii.get('mime')}"
    if (ii.get("width") or 0) < MIN_WIDTH:
        return None, f"rộng {ii.get('width')} < {MIN_WIDTH}"
    meta = ii.get("extmetadata") or {}
    lic = strip_html((meta.get("LicenseShortName") or {}).get("value", ""))
    if not license_ok(lic, (meta.get("NonFree") or {}).get("value", "")):
        return None, f"license {lic or 'không rõ'}"
    author = strip_html((meta.get("Artist") or {}).get("value", ""))[:120] or "Wikimedia Commons"
    return {
        "author": author,
        "license": lic,
        "license_url": strip_html((meta.get("LicenseUrl") or {}).get("value", "")) or None,
        "source_url": ii.get("descriptionurl"),
        "download": ii.get("thumburl") or ii.get("url"),
    }, ""


def brands_from_places(places: list[dict], min_branches: int) -> dict[str, dict]:
    """brand_key → {name, count}; tên = giá trị `brand` hay gặp nhất."""
    count: Counter = Counter()
    names: dict[str, Counter] = {}
    for p in places:
        key = p.get("brand_key")
        if not key:
            continue
        count[key] += 1
        names.setdefault(key, Counter())[p.get("brand") or key] += 1
    return {
        k: {"name": names[k].most_common(1)[0][0], "count": n}
        for k, n in count.most_common()
        if n >= min_branches
    }


# ── Mạng ───────────────────────────────────────────────────────────────────────────────────────


class Fetcher:
    def __init__(self, cache_dir: Path):
        self.dir = cache_dir / "http"
        self.dir.mkdir(parents=True, exist_ok=True)
        self.errors: Counter = Counter()

    def _request(self, req: urllib.request.Request, attempts: int = 4) -> bytes | None:
        for attempt in range(attempts):
            try:
                with urllib.request.urlopen(req, timeout=60) as resp:
                    return resp.read()
            except urllib.error.HTTPError as exc:
                if exc.code in (429, 500, 502, 503, 504):
                    time.sleep(8 * 2**attempt)
                    continue
                self.errors[f"HTTP {exc.code}"] += 1
                return None
            except Exception as exc:  # mạng chập chờn
                self.errors[type(exc).__name__] += 1
                time.sleep(2)
        self.errors["bỏ cuộc"] += 1
        return None

    def json(self, url: str, data: bytes | None = None) -> dict | None:
        key = hashlib.sha1(url.encode() + (data or b"")).hexdigest()
        path = self.dir / f"{key}.json"
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
        req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Accept": "application/json"})
        raw = self._request(req)
        if raw is None:
            return None
        out = json.loads(raw.decode("utf-8"))
        path.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
        time.sleep(0.5)  # nhịp lịch sự với Wikimedia
        return out

    def blob(self, url: str) -> bytes | None:
        key = hashlib.sha1(url.encode()).hexdigest()
        path = self.dir / f"{key}.bin"
        if path.exists():
            return path.read_bytes()
        raw = self._request(urllib.request.Request(url, headers={"User-Agent": UA}))
        if raw is not None:
            path.write_bytes(raw)
            time.sleep(0.5)
        return raw


def overpass_qids(f: Fetcher, brand_key_fn) -> dict[str, str]:
    result: dict[str, str] = {}
    for iso in REGIONS.values():
        q = (
            f'[out:json][timeout:240];area["ISO3166-2"="{iso}"]->.a;'
            'nwr(area.a)["brand:wikidata"]["name"];out tags;'
        )
        data = f.json(OVERPASS, urllib.parse.urlencode({"data": q}).encode())
        if data is None:
            print(f"  Overpass lỗi cho {iso} — bỏ qua (dùng ghi đè tay + cache)", file=sys.stderr)
            continue
        for key, qid in vote_qids(data.get("elements", []), brand_key_fn).items():
            result.setdefault(key, qid)
    return result


def wikidata_p18(f: Fetcher, qids: list[str]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for i in range(0, len(qids), 40):
        batch = qids[i : i + 40]
        q = urllib.parse.urlencode(
            {"action": "wbgetentities", "format": "json", "ids": "|".join(batch), "props": "claims"}
        )
        data = f.json(f"{WIKIDATA}?{q}")
        for qid, ent in ((data or {}).get("entities") or {}).items():
            out[qid] = pick_p18((ent.get("claims") or {}).get("P18", []))
    return out


def commons_info(f: Fetcher, filename: str) -> dict | None:
    q = urllib.parse.urlencode(
        {
            "action": "query",
            "format": "json",
            "prop": "imageinfo",
            "titles": f"File:{filename}",
            "iiprop": "url|size|mime|extmetadata",
            "iiurlwidth": FETCH_WIDTH,
            "iiextmetadatafilter": "LicenseShortName|LicenseUrl|Artist|NonFree",
        }
    )
    data = f.json(f"{COMMONS}?{q}")
    pages = ((data or {}).get("query") or {}).get("pages") or {}
    return next(iter(pages.values()), None)


# ── Xử lý ảnh + ghi ───────────────────────────────────────────────────────────────────────────


def write_images(raw: bytes, key: str) -> None:
    from PIL import Image, ImageOps

    img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    img = crop_43(img)
    big = img.copy()
    big.thumbnail((MAX_SIDE, MAX_SIDE))
    thumb = img.copy()
    thumb.thumbnail((THUMB_SIDE, THUMB_SIDE))
    PUBLIC.mkdir(parents=True, exist_ok=True)
    big.save(PUBLIC / f"{key}.webp", "WEBP", quality=QUALITY)
    thumb.save(PUBLIC / f"{key}.thumb.webp", "WEBP", quality=QUALITY)


def load_places() -> list[dict]:
    places: list[dict] = []
    for region in REGIONS:
        path = DATA_DIR / f"places_{region}.json.gz"
        if path.exists():
            with gzip.open(path, "rt", encoding="utf-8") as fh:
                data = json.load(fh)
            places += data["pois"]
    return places


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--min-branches", type=int, default=3)
    ap.add_argument("--only", help="danh sách brand_key, cách nhau dấu phẩy")
    ap.add_argument("--dry-run", action="store_true", help="không tải ảnh, không ghi file")
    ap.add_argument("--refresh", action="store_true", help="làm lại cả thương hiệu đã có trong manifest")
    ap.add_argument("--no-overpass", action="store_true", help="chỉ dùng ghi đè tay")
    ap.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    args = ap.parse_args()

    try:
        import PIL  # noqa: F401
    except ImportError:
        print("Thiếu Pillow: sudo pacman -S python-pillow (hoặc venv + pip install pillow)", file=sys.stderr)
        return 1
    from build_places import brand_key as brand_key_fn

    f = Fetcher(args.cache_dir)
    places = load_places()
    brands = brands_from_places(places, args.min_branches)
    if args.only:
        wanted = {k.strip() for k in args.only.split(",") if k.strip()}
        brands = {k: v for k, v in brands.items() if k in wanted}
    branded_total = sum(1 for p in places if p.get("brand_key"))
    print(f"{len(brands)} thương hiệu ≥ {args.min_branches} chi nhánh ({branded_total} quán có brand_key)")

    ov = json.loads(OVERRIDES.read_text(encoding="utf-8")) if OVERRIDES.exists() else {}
    qids = {} if args.no_overpass else overpass_qids(f, brand_key_fn)
    qids.update(ov.get("qid", {}))  # ghi đè tay thắng
    files_ov: dict[str, str] = {k: v.removeprefix("File:") for k, v in ov.get("file", {}).items()}
    skip = set(ov.get("skip", [])) - set(files_ov)  # có ảnh chọn tay thì không còn lý do bỏ

    manifest = {"version": 1, "brands": {}}
    if MANIFEST.exists():
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    kept = manifest["brands"]
    for key in skip:  # `skip` thắng cả mục đã có trong manifest
        kept.pop(key, None)

    def stale(k: str) -> bool:  # ảnh chọn tay đổi tệp → làm lại dù đã có trong manifest
        return k in files_ov and not str(kept.get(k, {}).get("source_url") or "").endswith(
            urllib.parse.quote(files_ov[k].replace(" ", "_"))
        )

    todo = {
        k: v
        for k, v in brands.items()
        if k not in skip and (qids.get(k) or k in files_ov) and (args.refresh or k not in kept or stale(k))
    }
    p18 = wikidata_p18(f, sorted({qids[k] for k in todo if k not in files_ov}))

    reasons: Counter = Counter()
    unresolved = [k for k in brands if k not in skip and not qids.get(k) and k not in files_ov]
    # nhiều brand_key (biến thể tên) có thể cùng một Q-id (hoặc cùng tệp chọn tay) → một ảnh, đặt tên theo brand_key đông chi nhánh nhất
    groups: dict[str, list[str]] = {}
    for key in todo:  # `brands` đã xếp theo số chi nhánh giảm dần
        groups.setdefault(f"file:{files_ov[key]}" if key in files_ov else qids[key], []).append(key)
    done: list[str] = []
    for group, keys in groups.items():
        canon = keys[0]
        manual = group.startswith("file:")
        qid = qids.get(canon) if manual else group
        files = [group.removeprefix("file:")] if manual else p18.get(qid, [])
        if not files:
            reasons["Wikidata không có P18"] += 1
            continue
        chosen = None
        for name in files:
            info = commons_info(f, name)
            if info and "missing" not in info:
                entry, why = evaluate_file(name, info)
            else:
                entry, why = None, "không có trên Commons"
            if entry:
                chosen = (name, entry)
                break
            reasons[why.split(" ")[0] if why.startswith("license") else why] += 1
        if not chosen:
            continue
        name, entry = chosen
        print(f"  {canon:28s} {qid or '(tay)':11s} {name} · {entry['license']} · {entry['author'][:40]}"
              + (f"  (+{len(keys) - 1} biến thể)" if len(keys) > 1 else ""))
        download = entry.pop("download")
        if not args.dry_run:
            raw = f.blob(download)
            if raw is None:
                reasons["tải ảnh lỗi"] += 1
                continue
            write_images(raw, canon)
        for key in keys:
            kept[key] = {
                "file": f"{canon}.webp",
                "thumb": f"{canon}.thumb.webp",
                "name": brands[key]["name"],
                "qid": qid,
                **entry,
            }
            done.append(key)

    if not args.dry_run:
        MANIFEST.parent.mkdir(parents=True, exist_ok=True)
        manifest["brands"] = dict(sorted(kept.items()))
        MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        used = {v[k] for v in kept.values() for k in ("file", "thumb")}
        for orphan in sorted(PUBLIC.glob("*.webp")) if PUBLIC.is_dir() else []:
            if orphan.name not in used:  # ảnh do chính script này sinh ra nhưng manifest không còn trỏ tới
                orphan.unlink()
                print(f"  xoá ảnh mồ côi {orphan.name}")

    covered = sum(1 for p in places if p.get("brand_key") in kept)
    print(
        f"\n{'(dry-run) ' if args.dry_run else ''}thêm {len(done)} ảnh; manifest có {len(kept)} thương hiệu, "
        f"phủ {covered}/{branded_total} quán chuỗi ({covered / max(1, branded_total):.1%}), "
        f"{covered / max(1, len(places)):.1%} mọi quán"
    )
    if unresolved:
        top = ", ".join(f"{k}({brands[k]['count']})" for k in unresolved[:15])
        print(f"chưa có Q-id ({len(unresolved)}): {top}{'…' if len(unresolved) > 15 else ''}")
    if reasons:
        print("loại: " + "; ".join(f"{k} {v}" for k, v in reasons.most_common()))
    if f.errors:
        print("lỗi mạng: " + "; ".join(f"{k} {v}" for k, v in f.errors.items()), file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
