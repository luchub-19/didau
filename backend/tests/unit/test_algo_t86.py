"""T-86: ALGO-01 tâm nhóm; T1.4: ALGO-02 OMP đa chặng + Layered DP — phần thuần (không DB, không mạng).

Chạy cùng `docs/phase6/algo-fixtures.json` với frontend. Tên test theo mã TC của tài liệu đồ án.
"""

import itertools
import json
from pathlib import Path

import pytest

from app.core import algo_config as cfg
from app.domain.algorithms import (
    compute_group_center,
    omp_weights,
    rank_candidates,
    solve_brute,
    solve_dp,
)
from app.domain.algorithms.group_center import area_label, load_districts, spherical_mean

FX = json.loads(
    (Path(__file__).resolve().parents[1] / "fixtures" / "algo-fixtures.json").read_text(
        encoding="utf-8"
    )
)
PTS = FX["points"]
TOL = FX["_meta"]["tolerance"]


def pt(name: str) -> tuple[float, float]:
    return PTS[name]["lat"], PTS[name]["lng"]


# ── ALGO-01 ───────────────────────────────────────────────────────────────────────────────────────
def test_tc01_three_positions_give_center():
    pts = [pt(n) for n in FX["group_center"]["members"]]
    result = compute_group_center(pts, "HCM")
    exp = FX["group_center"]["expect"]
    assert result.available and result.member_count == exp["member_count"]
    assert result.center[0] == pytest.approx(exp["lat"], abs=TOL["center_deg"])
    assert result.center[1] == pytest.approx(exp["lng"], abs=TOL["center_deg"])
    # làm tròn đúng 3 chữ số (riêng tư ~100 m)
    assert result.center == (round(result.center[0], 3), round(result.center[1], 3))
    assert result.area_label


def test_tc02_adding_member_moves_center():
    three = compute_group_center([pt(n) for n in ("bao", "nam", "linh")], "HCM")
    four = compute_group_center([pt(n) for n in ("bao", "nam", "linh", "ben_thanh")], "HCM")
    assert four.member_count == 4 and four.center != three.center
    # đổi đủ lớn hơn độ làm tròn 3 chữ số
    assert abs(four.center[1] - three.center[1]) >= 0.001 or abs(four.center[0] - three.center[0]) >= 0.001


@pytest.mark.parametrize("n", [0, 1])
def test_fewer_than_two_members_has_no_center(n):
    r = compute_group_center([pt("bao")][:n], "HCM")
    assert not r.available and r.center is None and r.area_label is None and r.member_count == n


def test_center_is_permutation_invariant_and_spherical_across_antimeridian():
    pts = [pt("bao"), pt("nam"), pt("linh")]
    base = compute_group_center(pts, "HCM")
    for perm in itertools.permutations(pts):
        assert compute_group_center(list(perm), "HCM") == base
    # hai điểm sát hai bên kinh tuyến 180° phải ra ~180°, không phải 0° (trung bình số học sai)
    mid = spherical_mean([(0.0, 179.0), (0.0, -179.0)])
    assert abs(abs(mid[1]) - 180.0) < 1e-6


def test_antipodal_points_have_no_center():
    assert spherical_mean([(10.0, 20.0), (-10.0, -160.0)]) is None


def test_area_label_single_and_two_districts():
    d = load_districts("HCM")
    q1 = next(x for x in d if x.short == "Q1")
    assert area_label((q1.lat, q1.lng), d) == "Q1"
    q3 = next(x for x in d if x.short == "Q3")
    # điểm nằm giữa Q1 và Q3 → nhãn gộp, gần nhất đứng trước
    mid = ((q1.lat + q3.lat) / 2, (q1.lng + q3.lng) / 2 - 0.002)
    label = area_label(mid, d)
    assert " – " in label and {"Q1", "Q3"} <= set(label.split(" – "))


def test_area_label_hn_and_far_city():
    assert load_districts("HN") and load_districts("HCM")
    r = compute_group_center([(21.03, 105.85), (21.02, 105.84)], "HCM")  # phòng ghi sai thành phố
    assert r.available and r.area_label  # lùi sang bảng HN
    far = compute_group_center([(48.85, 2.35), (48.86, 2.36)], "HCM")
    assert far.available and far.area_label is None


# ── ALGO-02: OMP đa chặng + Layered DP (T1.4) ─────────────────────────────────────────────────────
def test_omp_weights_sum_and_order():
    ws = omp_weights(3, 1.0)
    assert ws == [1.0, 1.5, 2.0]
    assert omp_weights(4, 0.0) == [1.0, 1.0, 1.0, 1.0]
    assert omp_weights(3, 2.0) == [1.0, 2.0, 3.0]


def test_solve_dp_matches_solve_brute_across_fairness_modes():
    """solve_dp phải cho đúng nghiệm toàn cục như solve_brute trên mọi chế độ công bằng."""
    members = ["m0", "m1", "m2"]
    stages = [("s0_a", "s0_b"), ("s1_a", "s1_b")]
    edges = {
        ("m0", "s0_a"): 2.0, ("m0", "s0_b"): 1.0,
        ("m1", "s0_a"): 4.0, ("m1", "s0_b"): 1.0,
        ("m2", "s0_a"): 8.0, ("m2", "s0_b"): 14.0,
        ("s0_a", "s1_a"): 3.0, ("s0_a", "s1_b"): 8.0,
        ("s0_b", "s1_a"): 6.0, ("s0_b", "s1_b"): 2.0,
        ("s1_a", "m0"): 3.0, ("s1_b", "m0"): 1.0,
        ("s1_a", "m1"): 3.0, ("s1_b", "m1"): 1.0,
        ("s1_a", "m2"): 6.0, ("s1_b", "m2"): 12.0,
    }
    for mode, (lam, k) in cfg.OMP_FAIRNESS_MODES.items():
        dp_ev = solve_dp(members, stages, lambda a, b: edges[(a, b)], lam=lam, k=k, tie_key=lambda x: (0, x))
        br_ev = solve_brute(members, stages, lambda a, b: edges[(a, b)], lam=lam, k=k, tie_key=lambda x: (0, x))
        assert dp_ev.combo == br_ev.combo, mode
        assert dp_ev.psi == pytest.approx(br_ev.psi, rel=1e-9), mode
        assert dp_ev.max_km == pytest.approx(br_ev.max_km, rel=1e-9), mode


def test_solve_dp_single_member_and_rank_candidates():
    """1 thành viên (n=1) vẫn chạy tối ưu tổng; rank_candidates sắp tăng dần theo psi."""
    edges = {
        ("m0", "p0"): 12.0, ("p0", "m0"): 12.0,
        ("m0", "p1"): 5.0, ("p1", "m0"): 5.0,
    }
    ev = solve_dp(["m0"], [["p0", "p1"]], lambda a, b: edges[(a, b)], lam=1.0, k=2.0, tie_key=lambda x: (0, x))
    assert ev.combo == ("p1",)
    assert ev.distances == (10.0,)
    assert ev.max_km == 10.0

    ranked = rank_candidates(["m0"], ["p0", "p1"], lambda a, b: edges[(a, b)], lam=1.0, k=2.0, tie_key=lambda x: (0, x))
    assert [r.combo[0] for r in ranked] == ["p1", "p0"]
