"""Ảnh minh hoạ theo món / loại quán (tầng 3b, docs/PHOTOS.md). CHẠY TAY, không nằm trong test, gọi mạng thật.

    python3 scripts/dish_images.py [--only pho,ca-phe] [--dry-run] [--refresh] [--cache-dir DIR]

Cần Pillow (Arch: `sudo pacman -S python-pillow`). Dùng lại hàm kiểm license / cắt 4:3 / cache HTTP của `brand_images.py`.

Nguồn: `scripts/dish_images.json` — khoá món → danh sách tệp Commons ĐÃ DUYỆT BẰNG MẮT (đúng món, không mặt người rõ,
không chữ/watermark). Khoá phải trùng `DISH_KEYS` trong `frontend/src/dishes/dishes.ts` (luật đoán món nằm ở đó).
Mỗi tệp: Commons `imageinfo` → chỉ nhận CC0 / PD / CC-BY / CC-BY-SA, rộng ≥ 800 px → tải bản 1280 px, cắt 4:3,
ghi `frontend/public/dishes/<khoá>-<i>.webp` (≤ 960 px) + `.thumb.webp` (≤ 320 px) và manifest
`frontend/src/dishes/dishes.json` (`photos[khoá] = [{file, thumb, author, license, license_url, source_url}]`).
Ảnh là ảnh MINH HOẠ, không phải ảnh quán: FE luôn ghi "Minh hoạ" và ghi công tác giả · license · link.
Chạy lại: khoá đã có trong manifest với đúng danh sách tệp được giữ (dùng `--refresh` để làm lại).
"""

from __future__ import annotations

import argparse
import io
import json
import os
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import brand_images as bi  # cùng thư mục scripts/

SOURCE = ROOT / "scripts" / "dish_images.json"
PUBLIC = ROOT / "frontend" / "public" / "dishes"
MANIFEST = ROOT / "frontend" / "src" / "dishes" / "dishes.json"
DEFAULT_CACHE = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "didau-dish-images"
FETCH_WIDTH = 1280  # bậc thumbnail chuẩn của Wikimedia (cỡ lạ dễ bị 429)


def write_images(raw: bytes, stem: str) -> None:
    from PIL import Image, ImageOps

    img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    img = bi.crop_43(img)
    big = img.copy()
    big.thumbnail((bi.MAX_SIDE, bi.MAX_SIDE))
    thumb = img.copy()
    thumb.thumbnail((bi.THUMB_SIDE, bi.THUMB_SIDE))
    PUBLIC.mkdir(parents=True, exist_ok=True)
    big.save(PUBLIC / f"{stem}.webp", "WEBP", quality=bi.QUALITY)
    thumb.save(PUBLIC / f"{stem}.thumb.webp", "WEBP", quality=bi.QUALITY)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--only", help="danh sách khoá món, cách nhau dấu phẩy")
    ap.add_argument("--dry-run", action="store_true", help="không tải ảnh, không ghi file")
    ap.add_argument("--refresh", action="store_true", help="làm lại cả khoá đã có trong manifest")
    ap.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    args = ap.parse_args()

    try:
        import PIL  # noqa: F401
    except ImportError:
        print("Thiếu Pillow: sudo pacman -S python-pillow (hoặc venv + pip install pillow)", file=sys.stderr)
        return 1

    bi.FETCH_WIDTH = FETCH_WIDTH
    source: dict[str, list[str]] = json.loads(SOURCE.read_text(encoding="utf-8"))["photos"]
    if args.only:
        wanted = {k.strip() for k in args.only.split(",") if k.strip()}
        source = {k: v for k, v in source.items() if k in wanted}

    manifest = {"version": 1, "photos": {}}
    if MANIFEST.exists():
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    kept: dict[str, list[dict]] = manifest["photos"]
    full = json.loads(SOURCE.read_text(encoding="utf-8"))["photos"]
    for key in list(kept):  # khoá đã bỏ khỏi nguồn → bỏ khỏi manifest
        if key not in full:
            kept.pop(key)

    f = bi.Fetcher(args.cache_dir)
    reasons: Counter = Counter()
    done = 0
    for key, files in source.items():
        same = [e.get("title") for e in kept.get(key, [])] == files
        if same and not args.refresh:
            continue
        entries: list[dict] = []
        for i, name in enumerate(files):
            name = name.removeprefix("File:")
            info = bi.commons_info(f, name)
            if not info or "missing" in info:
                reasons["không có trên Commons"] += 1
                print(f"  {key}: thiếu {name}", file=sys.stderr)
                continue
            entry, why = bi.evaluate_file(name, info)
            if not entry:
                reasons[why] += 1
                print(f"  {key}: loại {name} ({why})", file=sys.stderr)
                continue
            stem = f"{key}-{i}"
            download = entry.pop("download")
            if not args.dry_run:
                raw = f.blob(download)
                if raw is None:
                    reasons["tải ảnh lỗi"] += 1
                    continue
                write_images(raw, stem)
            entries.append({"file": f"{stem}.webp", "thumb": f"{stem}.thumb.webp", "title": name, **entry})
            print(f"  {key:22s} {name[:60]} · {entry['license']} · {entry['author'][:40]}")
        if entries:
            kept[key] = entries
            done += 1

    if not args.dry_run:
        MANIFEST.parent.mkdir(parents=True, exist_ok=True)
        manifest["photos"] = dict(sorted(kept.items()))
        MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        used = {e[k] for v in kept.values() for e in v for k in ("file", "thumb")}
        for orphan in sorted(PUBLIC.glob("*.webp")) if PUBLIC.is_dir() else []:
            if orphan.name not in used:  # ảnh do chính script này sinh nhưng manifest không còn trỏ tới
                orphan.unlink()
                print(f"  xoá ảnh mồ côi {orphan.name}")

    size = sum(p.stat().st_size for p in PUBLIC.glob("*.webp")) / 1e6 if PUBLIC.is_dir() else 0
    print(f"\n{'(dry-run) ' if args.dry_run else ''}làm {done} khoá; manifest có {len(kept)} khoá, "
          f"{sum(len(v) for v in kept.values())} ảnh; public/dishes {size:.1f} MB")
    if reasons:
        print("loại: " + "; ".join(f"{k} {v}" for k, v in reasons.most_common()))
    if f.errors:
        print("lỗi mạng: " + "; ".join(f"{k} {v}" for k, v in f.errors.items()), file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
