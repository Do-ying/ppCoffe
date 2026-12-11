"""风味画像与 SCA 风味轮

对应前端 ``src/domain/flavor.ts``。

词库数据来自 ``app/seed/flavor_wheel.json``（由前端 ``src/domain/flavor.ts`` 导出，
避免两边维护两份词库导致漂移）。
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List

from .compat import js_round

__all__ = [
    "FLAVOR_AXIS_KEYS",
    "FLAVOR_AXIS_LABELS",
    "TEMP_STAGE_LABELS",
    "load_flavor_wheel",
    "axes_delta",
    "match_score",
    "neutral_flavor",
    "descriptors_for_categories",
    "descriptor_index",
]

#: 六轴风味画像（对齐 SCA 核心属性 + 消费级简化六轴）
FLAVOR_AXIS_KEYS: List[str] = [
    "acidity",
    "sweetness",
    "body",
    "flavor",
    "aftertaste",
    "balance",
]

FLAVOR_AXIS_LABELS: Dict[str, str] = {
    "acidity": "酸质",
    "sweetness": "甜感",
    "body": "醇厚",
    "flavor": "风味",
    "aftertaste": "余韵",
    "balance": "平衡",
}

TEMP_STAGE_LABELS: Dict[str, str] = {
    "hot": "热（约 80℃+）",
    "warm": "温（70-75℃ · 最佳表达）",
    "cool": "凉（室温）",
}

_SEED_DIR = Path(__file__).resolve().parent.parent / "seed"


@lru_cache(maxsize=1)
def load_flavor_wheel() -> Dict[str, Any]:
    """加载 SCA 风味轮词库（进程内缓存）。"""
    path = _SEED_DIR / "flavor_wheel.json"
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def axes_delta(actual: Dict[str, float], baseline: Dict[str, float]) -> Dict[str, float]:
    """计算两套六轴的平均差值（实测 - 基线）。"""
    return {k: actual.get(k, 0) - baseline.get(k, 0) for k in FLAVOR_AXIS_KEYS}


def match_score(actual: Dict[str, float], baseline: Dict[str, float]) -> int:
    """吻合度 0-100：基线与实测的接近程度。"""
    diff = sum(abs(actual.get(k, 0) - baseline.get(k, 0)) for k in FLAVOR_AXIS_KEYS)
    # 平均每轴差 0 分 = 100 分，每轴差 5 分 ≈ 0 分
    avg = diff / len(FLAVOR_AXIS_KEYS)
    return max(0, min(100, js_round(100 - avg * 20)))


def neutral_flavor() -> Dict[str, float]:
    """中性风味画像。"""
    return {k: 5 for k in FLAVOR_AXIS_KEYS}


@lru_cache(maxsize=1)
def descriptor_index() -> Dict[str, Dict[str, str]]:
    """风味词扁平索引：id -> { label, category }。"""
    index: Dict[str, Dict[str, str]] = {}
    for category in load_flavor_wheel()["categories"]:
        for sub in category.get("subcategories", []):
            for d in sub.get("descriptors", []):
                index[d["id"]] = {"label": d["label"], "category": category["id"]}
    return index


def descriptors_for_categories(categories: List[str]) -> List[Dict[str, str]]:
    """按方式推荐的类别过滤词库。"""
    allow = set(categories)
    out: List[Dict[str, str]] = []
    for category in load_flavor_wheel()["categories"]:
        if category["id"] not in allow:
            continue
        for sub in category.get("subcategories", []):
            for d in sub.get("descriptors", []):
                out.append(
                    {
                        "id": d["id"],
                        "label": d["label"],
                        "category": category["id"],
                        "categoryLabel": category["label"],
                    }
                )
    return out


def upgrade_flavor_colors(categories: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """仅升级旧默认色；固定颜色和用户的分类结构保持不变。"""
    palette = json.loads((_SEED_DIR / "flavor_palette.json").read_text(encoding="utf-8"))

    def recommend(node, parent):
        for name in (node.get("label", ""), node.get("labelEn", "")):
            key = " ".join(name.strip().lower().split())
            if key in palette["names"]:
                return palette["names"][key]
        for level in ("leaf", "group", "category"):
            if node["id"] in palette[level]:
                return palette[level][node["id"]]
        hashed = 0
        for char in node["id"]:
            hashed = (hashed * 31 + ord(char)) & 0xffffffff
        amount = .88 + (hashed % 7) / 100
        background = 255 if hashed % 2 else 0
        rgb = [int(parent[index:index + 2], 16) for index in (1, 3, 5)]
        return "#" + "".join(f"{js_round((background / 255 + (value / 255 - background / 255) * amount) * 255):02X}" for value in rgb)

    def fixed(node, parent=None):
        result = dict(node)
        if result.get("colorMode") == "inherit" and parent:
            result.pop("color", None)
        else:
            result["color"] = result.get("color") or recommend(result, parent or "#8B8390")
            result["colorMode"] = "fixed"
        return result

    result = []
    for category in categories:
        original = dict(category)
        legacy = palette["legacy"].get(category["id"], [])
        if not category.get("colorMode") and category.get("color", "").lower() in [color.lower() for color in legacy]:
            original["color"] = palette["category"][category["id"]]
        cat = fixed(original)
        groups = []
        for group in category["subcategories"]:
            sub = fixed(group, cat["color"])
            parent = sub.get("color") or cat["color"]
            sub["descriptors"] = [fixed(note, parent) for note in group["descriptors"]]
            groups.append(sub)
        cat["subcategories"] = groups
        result.append(cat)
    return result
