"""Xử lý ảnh thô quán tuyển chọn: curated-inbox/ -> frontend/public/curated/*.webp + manifest.

Chạy tay:  python3 scripts/curated_images.py [--dry-run] [--force] [--keep <id>=<k>,<k> ...]
Cần Pillow (Arch: sudo pacman -S python-pillow; HEIC thêm python-pillow-heif)

Hai nguồn ảnh:
  * `curated-inbox/<id>-<n>.<đuôi>`: ảnh bạn tự có quyền dùng → `source = "user"`.
  * `--keep id=1,3` (T-119): ứng viên Commons đã duyệt ở checklist (`curated-inbox/candidates/<id>/<k>.jpg` + `.json`,
    do `scripts/place_photos.py --curated-candidates` sinh) → điền vào ô còn trống, ô bìa trước, `source = "commons"` +
    `credit` (tác giả, license, link) để FE hiện ghi công. Ứng viên Mapillary (M2, `via = "mapillary"` trong `<k>.json`)
    đi cùng đường này nhưng `source = "mapillary"` và `credit.via = "mapillary"` (FE hiện "Ảnh đường phố"). Ảnh ngoài
    nguồn người dùng đặt vào ô `dish` đổi `kind` thành `view` (không phải ảnh món).
"""

import argparse
import difflib
import json
import sys
from pathlib import Path

try:
    from PIL import Image, ImageOps
except ImportError:  # pragma: no cover — vẫn import được để test hàm thuần (parse_keep, assign_slots); main() báo thiếu
    Image = ImageOps = None

sys.path.insert(0, str(Path(__file__).resolve().parent))
import curated_checklist as cl  # noqa: E402

try:  # HEIC tuỳ chọn
    import pillow_heif  # type: ignore

    pillow_heif.register_heif_opener()
except ImportError:
    pass

MANIFEST = cl.ROOT / "frontend" / "src" / "curated" / "photos.json"
MAX_SIDE, THUMB_SIDE, QUALITY = 1200, 320, 80


def crop_43(img: "Image.Image") -> "Image.Image":
    w, h = img.size
    if w * 3 > h * 4:  # quá ngang -> cắt giữa chiều rộng
        nw = h * 4 // 3
        x = (w - nw) // 2
        return img.crop((x, 0, x + nw, h))
    nh = w * 3 // 4
    y = (h - nh) // 2
    return img.crop((0, y, w, y + nh))


def process(src: Path, kind: str) -> tuple["Image.Image", "Image.Image"]:
    img = ImageOps.exif_transpose(Image.open(src)).convert("RGB")  # xoay EXIF; save lại không mang metadata
    if kind == "cover":
        img = crop_43(img)
    big = img.copy()
    big.thumbnail((MAX_SIDE, MAX_SIDE))
    thumb = img.copy()
    thumb.thumbnail((THUMB_SIDE, THUMB_SIDE))
    return big, thumb


def source_of(meta: dict) -> str:
    """`source` của ảnh tuyển chọn theo ứng viên: Mapillary (`via`) hoặc Commons (mọi nguồn khớp còn lại)."""
    return "mapillary" if meta.get("via") == "mapillary" else "commons"


def credit_of(meta: dict) -> dict:
    """Ghi công lưu vào hcm.json; ảnh Mapillary kèm `via` để FE đổi nhãn dải ghi công."""
    credit = {key: meta.get(key) for key in ("author", "license", "license_url", "source_url")}
    if source_of(meta) == "mapillary":
        credit["via"] = "mapillary"
    return credit


def parse_keep(specs: list[str]) -> dict[str, list[int]]:
    """["a=1,3", "b=2"] → {"a": [1, 3], "b": [2]} (giữ thứ tự, bỏ trùng); sai cú pháp → ValueError."""
    out: dict[str, list[int]] = {}
    for spec in specs:
        pid, _, ks = spec.partition("=")
        if not pid.strip() or not ks.strip():
            raise ValueError(f"--keep sai cú pháp: {spec!r} (đúng: <id>=<k>,<k>)")
        lst = out.setdefault(pid.strip(), [])
        for k in ks.split(","):
            k = int(k.strip())
            if k not in lst:
                lst.append(k)
    return out


def assign_slots(photos: list[dict], filled: set[str], ks: list[int]) -> list[tuple[int, int]]:
    """Ô trống (file chưa có), ô `cover` trước rồi theo thứ tự → [(chỉ số ô, k)] theo thứ tự tích; thừa ứng viên thì bỏ."""
    empty = [i for i, p in enumerate(photos) if p["file"] not in filled]
    empty.sort(key=lambda i: (photos[i]["kind"] != "cover", i))
    return list(zip(empty, ks))


def apply_keep(data: dict, keep: dict[str, list[int]], dry_run: bool) -> tuple[int, int]:
    """Đưa ứng viên Commons đã duyệt vào ô trống của quán; trả (số ảnh, số cảnh báo)."""
    by_id = {e["id"]: e for e in data["places"]}
    done = warns = 0
    for pid, ks in keep.items():
        entry = by_id.get(pid)
        if entry is None:
            print(f"CẢNH BÁO: không có quán tuyển chọn id={pid}")
            warns += 1
            continue
        cands = dict(cl.candidates(entry))
        used = {(p.get("credit") or {}).get("source_url") for p in entry["photos"]} - {None}
        ks_ok = []
        for k in ks:
            meta = cands.get(k)
            if meta is None:
                print(f"CẢNH BÁO: {pid} không có ứng viên #{k}")
                warns += 1
            elif meta.get("source_url") in used:
                print(f"bỏ qua {pid} #{k}: ảnh này đã dùng")
            else:
                ks_ok.append(k)
        filled = {p["file"] for p in entry["photos"] if (cl.PUBLIC / p["file"]).exists()}
        pairs = assign_slots(entry["photos"], filled, ks_ok)
        if len(pairs) < len(ks_ok):
            print(f"CẢNH BÁO: {pid} chỉ còn {len(pairs)} ô trống, bỏ {len(ks_ok) - len(pairs)} ứng viên")
            warns += 1
        for slot, k in pairs:
            photo, meta = entry["photos"][slot], cands[k]
            if photo["kind"] == "dish":
                photo["kind"] = "view"
            print(f"{'[dry-run] ' if dry_run else ''}{pid} #{k} -> {photo['file']} ({photo['kind']}, {meta.get('license')})")
            if not dry_run:
                big, thumb = process(cl.CANDIDATES / pid / f"{k}.jpg", photo["kind"])
                big.save(cl.PUBLIC / photo["file"], "WEBP", quality=QUALITY)
                thumb.save(cl.PUBLIC / photo["file"].replace(".webp", ".thumb.webp"), "WEBP", quality=QUALITY)
                photo["source"] = source_of(meta)
                photo["credit"] = credit_of(meta)
            done += 1
    return done, warns


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true", help="chỉ in việc sẽ làm, không ghi file")
    ap.add_argument("--force", action="store_true", help="ghi đè ảnh đã có")
    ap.add_argument("--keep", action="append", default=[], metavar="ID=K,K",
                    help="ứng viên Commons đã duyệt (lệnh sinh sẵn ở cuối checklist)")
    args = ap.parse_args()
    if Image is None:
        print("Thiếu Pillow. Cài bằng:  sudo pacman -S python-pillow  (hoặc dùng venv rồi pip install Pillow)", file=sys.stderr)
        return 1
    try:
        keep = parse_keep(args.keep)
    except ValueError as exc:
        print(exc, file=sys.stderr)
        return 2

    data = json.loads(cl.DATA.read_text(encoding="utf-8"))
    by_stem = {Path(p["file"]).stem: (e, p) for e in data["places"] for p in e["photos"]}
    ids = [e["id"] for e in data["places"]]
    cl.PUBLIC.mkdir(parents=True, exist_ok=True)

    cl.PUBLIC.mkdir(parents=True, exist_ok=True)
    done, warns = apply_keep(data, keep, args.dry_run)
    for src in sorted(cl.INBOX.iterdir()) if cl.INBOX.is_dir() else []:
        if src.suffix.lower() not in cl.RAW_EXT:
            continue
        hit = by_stem.get(src.stem.lower())
        if not hit:
            guess = difflib.get_close_matches(src.stem.lower().rsplit("-", 1)[0], ids, n=1)
            hint = f" (gần nhất: {guess[0]}-<số>)" if guess else ""
            print(f"CẢNH BÁO: tên không khớp, bỏ qua: {src.name}{hint}")
            warns += 1
            continue
        entry, photo = hit
        out = cl.PUBLIC / photo["file"]
        thumb_out = cl.PUBLIC / photo["file"].replace(".webp", ".thumb.webp")
        if out.exists() and not args.force:
            print(f"bỏ qua (đã có, dùng --force để ghi đè): {photo['file']}")
            continue
        print(f"{'[dry-run] ' if args.dry_run else ''}{src.name} -> {photo['file']} ({photo['kind']})")
        if not args.dry_run:
            try:
                big, thumb = process(src, photo["kind"])
            except Exception as exc:  # ảnh hỏng / HEIC thiếu thư viện
                print(f"CẢNH BÁO: không đọc được {src.name}: {exc}")
                warns += 1
                continue
            big.save(out, "WEBP", quality=QUALITY)
            thumb.save(thumb_out, "WEBP", quality=QUALITY)
            if not photo.get("source"):
                photo["source"] = "user"
        done += 1

    if not args.dry_run:
        cl.DATA.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        files = sorted(
            p["file"] for e in data["places"] for p in e["photos"] if (cl.PUBLIC / p["file"]).exists()
        )
        MANIFEST.write_text(json.dumps({"files": files}, indent=1) + "\n", encoding="utf-8")
        cl.OUT.write_text(cl.render(data["places"]), encoding="utf-8")

    missing = cl.missing_wave1(data["places"])
    shown = ", ".join(missing[:6]) + ("…" if len(missing) > 6 else "") or "không"
    print(f"{'(dry-run) ' if args.dry_run else ''}xử lý {done} ảnh, {warns} cảnh báo, đợt 1 còn thiếu: {shown}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
