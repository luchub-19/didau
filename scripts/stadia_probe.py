"""Thử Stadia Maps thật (R1 của docs/ROUTING-PLAN.md) và so với Valhalla trên PC nhà.

Chạy tay, được gọi mạng (như `build_osm_pois.py`); chỉ ĐỌC, chạy lại bao nhiêu lần cũng được:

    cd backend && poetry run python ../scripts/stadia_probe.py [--no-pc] [--over-limit]

- Khoá Stadia lấy từ `backend/.env` (`STADIA_API_KEY`) hoặc biến môi trường; KHÔNG bao giờ in ra
  (mọi chuỗi in ra đều bị che khoá).
- Valhalla PC: gọi `localhost:8002` ngay trên PC qua `ssh` (không qua Funnel nên không cần `X-Route-Key`).
  Đặt `PC_SSH=user@host` nếu khác mặc định; `--no-pc` bỏ qua phần này.
- Credit tiêu (gói Free): 10 route × 20 + 10 matrix 1×1 × 10 = 300. `--over-limit` gửi thêm matrix 26×26
  (676 ô > 625) để xem mã lỗi — chỉ tốn credit nếu Stadia nhận (676 ô = 6 760), nên mặc định TẮT.
"""

import argparse
import json
import math
import os
import subprocess
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
STADIA = "https://api.stadiamaps.com"
PC_SSH = os.environ.get("PC_SSH", "luckng19@100.67.185.8")
COSTING = "motor_scooter"

# 10 cặp điểm TP.HCM (vĩ độ, kinh độ) — tên chỉ để đọc bảng.
PAIRS = [
    ("Bến Thành → Phú Mỹ Hưng", (10.7725, 106.6980), (10.7290, 106.7190)),
    ("Q1 (Nhà Thờ) → Thủ Đức", (10.7798, 106.6990), (10.8490, 106.7717)),
    ("Gò Vấp → Quận 7", (10.8387, 106.6650), (10.7340, 106.7220)),
    ("Tân Sơn Nhất → Chợ Lớn", (10.8185, 106.6588), (10.7510, 106.6620)),
    ("Bùi Viện → Landmark 81", (10.7670, 106.6935), (10.7951, 106.7219)),
    ("Quận 3 → Quận 10", (10.7840, 106.6840), (10.7727, 106.6680)),
    ("Bình Thạnh → Phú Nhuận", (10.8100, 106.7090), (10.7990, 106.6800)),
    ("Quận 4 → Quận 8", (10.7580, 106.7050), (10.7240, 106.6280)),
    ("Tân Bình → Quận 12", (10.8010, 106.6520), (10.8670, 106.6410)),
    ("Thảo Điền → Chợ Bến Thành", (10.8030, 106.7390), (10.7725, 106.6980)),
]


def load_key() -> str:
    key = os.environ.get("STADIA_API_KEY", "").strip()
    env = ROOT / "backend" / ".env"
    if not key and env.exists():
        for line in env.read_text().splitlines():
            if line.startswith("STADIA_API_KEY="):
                key = line.split("=", 1)[1].strip().strip("'\"")
    return key


KEY = load_key()


def mask(text: str) -> str:
    return text.replace(KEY, "<KEY>") if KEY else text


def loc(p: tuple[float, float]) -> dict[str, float]:
    return {"lat": p[0], "lon": p[1]}


def decode_polyline6(s: str) -> list[tuple[float, float]]:
    """Polyline độ chính xác 6 → [(lat, lon)]."""
    pts, i, lat, lon = [], 0, 0, 0
    while i < len(s):
        for axis in (0, 1):
            shift = result = 0
            while True:
                b = ord(s[i]) - 63
                i += 1
                result |= (b & 0x1F) << shift
                shift += 5
                if b < 0x20:
                    break
            delta = ~(result >> 1) if result & 1 else result >> 1
            if axis == 0:
                lat += delta
            else:
                lon += delta
        pts.append((lat / 1e6, lon / 1e6))
    return pts


def hav_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dl = math.radians(b[1] - a[1])
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(h))


def stadia_post(client: httpx.Client, path: str, body: dict) -> httpx.Response:
    return client.post(
        STADIA + path,
        json=body,
        headers={"Authorization": f"Stadia-Auth {KEY}"},
    )


def pc_post(path: str, body: dict) -> dict | None:
    cmd = [
        "ssh",
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=8",
        PC_SSH,
        (
            f"curl -s --max-time 20 -X POST http://localhost:8002{path} "
            "-H 'Content-Type: application/json' -d @-"
        ),
    ]
    try:
        out = subprocess.run(
            cmd, check=False, input=json.dumps(body), capture_output=True, text=True, timeout=40
        )
        return json.loads(out.stdout) if out.returncode == 0 and out.stdout else None
    except (subprocess.SubprocessError, json.JSONDecodeError):
        return None


def route_body(a: tuple[float, float], b: tuple[float, float]) -> dict:
    return {
        "locations": [loc(a), loc(b)],
        "costing": COSTING,
        "units": "kilometers",
        "directions_type": "none",
    }


def route_summary(payload: dict | None) -> tuple[float | None, list[tuple[float, float]]]:
    """(km, các điểm shape) từ `trip`; (None, []) nếu thiếu."""
    try:
        trip = payload["trip"]  # type: ignore[index]
        km = float(trip["summary"]["length"])
        shape = decode_polyline6(trip["legs"][0]["shape"])
        return km, shape
    except (KeyError, IndexError, TypeError, ValueError):
        return None, []


def matrix_km(payload: dict | None) -> float | None:
    try:
        return float(payload["sources_to_targets"][0][0]["distance"])  # type: ignore[index]
    except (KeyError, IndexError, TypeError, ValueError):
        return None


def pct(a: float | None, b: float | None) -> str:
    return f"{(a - b) / b * 100:+.1f}%" if a is not None and b else "—"


def fmt(x: float | None) -> str:
    return f"{x:.2f}" if x is not None else "—"


def over_limit(client: httpx.Client) -> None:
    pts = [
        (10.70 + 0.004 * (k % 13), 106.60 + 0.006 * (k // 13) + 0.002 * (k % 13)) for k in range(26)
    ]
    body = {"sources": [loc(p) for p in pts], "targets": [loc(p) for p in pts], "costing": COSTING}
    r = stadia_post(client, "/matrix/v1", body)
    print(f"\nMatrix 26×26 = 676 ô (> 625): HTTP {r.status_code}")
    if r.status_code == 200:
        rows = r.json().get("sources_to_targets", [])
        cells = sum(len(row) for row in rows)
        nulls = sum(1 for row in rows for c in row if c.get("distance") is None)
        print(f"  nhận: {len(rows)} hàng, {cells} ô, {nulls} ô distance=null")
    else:
        print("  thân:", mask(r.text)[:400])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-pc", action="store_true", help="bỏ qua Valhalla PC")
    ap.add_argument(
        "--over-limit", action="store_true", help="gửi matrix 26×26 (có thể tốn 6 760 credit)"
    )
    args = ap.parse_args()
    if not KEY:
        print("Thiếu STADIA_API_KEY (backend/.env hoặc biến môi trường).", file=sys.stderr)
        return 2

    rows = []
    credits = 0
    first_payload: dict | None = None
    with httpx.Client(timeout=30) as client:
        for name, a, b in PAIRS:
            rr = stadia_post(client, "/route/v1", route_body(a, b))
            credits += 20
            if rr.status_code != 200:
                print(f"[{name}] route/v1 HTTP {rr.status_code}: {mask(rr.text)[:300]}")
                if rr.status_code in (401, 403, 429):
                    return 1
                continue
            rpay = rr.json()
            first_payload = first_payload or rpay
            s_km, shape = route_summary(rpay)

            mr = stadia_post(
                client,
                "/matrix/v1",
                {
                    "sources": [loc(a)],
                    "targets": [loc(b)],
                    "costing": COSTING,
                    "units": "kilometers",
                },
            )
            credits += 10
            m_km = matrix_km(mr.json()) if mr.status_code == 200 else None

            pc_route = pc_matrix = None
            if not args.no_pc:
                pc_route, _ = route_summary(pc_post("/route", route_body(a, b)))
                pc_matrix = matrix_km(
                    pc_post(
                        "/sources_to_targets",
                        {
                            "sources": [loc(a)],
                            "targets": [loc(b)],
                            "costing": COSTING,
                            "units": "kilometers",
                        },
                    )
                )

            # shape hợp lý: điểm đầu/cuối cách điểm yêu cầu < 300 m, mọi điểm nằm trong khung TP.HCM mở rộng
            snap = max(hav_km(shape[0], a), hav_km(shape[-1], b)) * 1000 if shape else None
            ok = (
                snap is not None
                and snap < 300
                and all(10.3 < p[0] < 11.3 and 106.3 < p[1] < 107.1 for p in shape)
            )
            rows.append((name, hav_km(a, b), s_km, m_km, pc_route, pc_matrix, len(shape), ok, snap))

        if args.over_limit:
            over_limit(client)

    if first_payload:
        trip = first_payload.get("trip", {})
        print(
            "Khoá phản hồi route/v1:",
            sorted(first_payload),
            "| trip:",
            sorted(trip),
            "| summary:",
            sorted(trip.get("summary", {})),
            "| leg:",
            sorted(trip.get("legs", [{}])[0]),
        )
    print(f"\ncosting = {COSTING}; credit đã tiêu (ước) = {credits}\n")
    head = f"{'tuyến':<28}{'thẳng':>7}{'S route':>9}{'S matrix':>10}{'PC route':>10}{'PC matrix':>11}{'S/PC':>8}{'pts':>6}  shape (lệch đầu/cuối so với điểm yêu cầu)"
    print(head)
    print("-" * len(head))
    for name, straight, s_km, m_km, p_route, p_mat, n, ok, snap in rows:
        print(
            f"{name:<28}{straight:>7.2f}{fmt(s_km):>9}{fmt(m_km):>10}{fmt(p_route):>10}{fmt(p_mat):>11}"
            f"{pct(s_km, p_route):>8}{n:>6}  {'OK' if ok else 'LẠ'} ({snap:.0f} m)"
        )
    diffs = [abs((r[2] - r[4]) / r[4]) * 100 for r in rows if r[2] and r[4]]
    if diffs:
        print(
            f"\nChênh Stadia route vs PC route: TB {sum(diffs) / len(diffs):.1f}%, tối đa {max(diffs):.1f}%"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
