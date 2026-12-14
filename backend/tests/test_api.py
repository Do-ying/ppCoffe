"""API 集成测试。

用内存 SQLite 跑完整请求链路（MySQL 与 SQLite 共用同一套 ORM 模型与 SQL），
验证响应包络、错误码、游标分页、核心差异化端点。
"""

from __future__ import annotations

import base64
import json
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict

import pytest

from app import create_app
from app.extensions import db as _db


@pytest.fixture()
def app():
    application = create_app("testing")
    with application.app_context():
        _db.create_all()
        yield application
        _db.session.remove()
        _db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


def call(client, method, url, json_body=None, **kwargs):
    """发请求并返回 ``(status, body)``。"""
    response = client.open(url, method=method, json=json_body, **kwargs)
    payload = response.get_json(silent=True) or {}
    return response.status_code, payload


# --------------------------------------------------------------------- #
#  基础包络
# --------------------------------------------------------------------- #


def test_health(client):
    status, body = call(client, "GET", "/api/v1/health")
    assert status == 200
    assert body["ok"] is True
    assert body["data"]["status"] == "ok"
    assert body["meta"]["requestId"].startswith("req_")


def test_envelope_shape(client):
    status, body = call(client, "GET", "/api/v1/methods")
    assert status == 200
    assert set(body.keys()) == {"ok", "data", "meta"}
    assert body["ok"] is True
    assert "requestId" in body["meta"]


def test_unknown_route_returns_404_envelope(client):
    status, body = call(client, "GET", "/api/v1/not-exist")
    assert status == 404
    assert body["ok"] is False
    assert body["error"]["code"] == "NOT_FOUND"


def test_cors_headers_present_for_allowed_origin(client):
    response = client.get("/api/v1/methods", headers={"Origin": "http://localhost:10086"})
    assert response.status_code == 200
    assert response.headers.get("Access-Control-Allow-Origin") == "http://localhost:10086"
    assert "Authorization" in response.headers.get("Access-Control-Allow-Headers", "")


def test_cors_preflight_is_answered(client):
    response = client.options(
        "/api/v1/brews",
        headers={
            "Origin": "http://localhost:10086",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert response.status_code in (200, 204)
    assert response.headers.get("Access-Control-Allow-Origin") == "http://localhost:10086"
    assert "POST" in response.headers.get("Access-Control-Allow-Methods", "")


# --------------------------------------------------------------------- #
#  元数据
# --------------------------------------------------------------------- #


def test_methods_metadata(client):
    status, body = call(client, "GET", "/api/v1/methods")
    assert status == 200
    items = body["data"]["items"]
    assert len(items) == 11
    v60 = next(m for m in items if m["id"] == "pour_over_v60")
    assert v60["flavorBaseline"]["acidity"] == 7
    assert len(v60["defaultSteps"]) == 4
    assert "ratio" in v60["params"]


def test_flavor_wheel(client):
    status, body = call(client, "GET", "/api/v1/flavor-wheel")
    assert status == 200
    assert body["data"]["version"] == "SCA-2016-WCR"
    assert len(body["data"]["categories"]) == 9


def test_flavor_guidance_and_catalog_persist(client, app):
    from app.models import FlavorCategory
    from app.services.migrations import run_migrations

    with app.app_context():
        run_migrations()
        run_migrations()
        assert _db.session.query(FlavorCategory).count() == 9

    status, body = call(client, "POST", "/api/v1/beans", {
        "name": "风味测试", "origin": {"country": "埃塞俄比亚"},
        "process": "washed", "weightGrams": 200, "remainingGrams": 200,
        "kind": "purchased_roasted", "roastLevel": "light", "roastDate": "2026-11-10",
        "flavorGuidance": [{"id": "orange", "label": "甜橙", "category": "fruity"}],
    })
    assert status == 201
    bean_id = body["data"]["id"]
    status, body = call(client, "GET", f"/api/v1/beans/{bean_id}")
    assert status == 200
    assert body["data"]["flavorGuidance"][0]["id"] == "orange"


def test_roast_phases(client):
    status, body = call(client, "GET", "/api/v1/roast-phases")
    assert status == 200
    assert len(body["data"]["phases"]) == 3


# --------------------------------------------------------------------- #
#  豆子
# --------------------------------------------------------------------- #


def test_bean_crud(client):
    status, body = call(
        client,
        "POST",
        "/api/v1/beans",
        {
            "name": "耶加雪菲 G1",
            "roaster": "几何咖啡",
            "origin": {"country": "埃塞俄比亚", "region": "Sidama"},
            "process": "washed",
            "roastLevel": "light",
            "roastDate": "2026-11-10",
            "weightGrams": 200,
            "remainingGrams": 120,
            "tags": ["花果香"],
            "kind": "purchased_roasted",
            "purchaseCostCents": 6000,
        },
    )
    assert status == 201
    bean = body["data"]
    assert bean["id"].startswith("bn_")
    assert bean["origin"]["country"] == "埃塞俄比亚"

    status, body = call(client, "GET", f"/api/v1/beans/{bean['id']}")
    assert status == 200
    assert body["data"]["name"] == "耶加雪菲 G1"

    status, body = call(
        client, "PATCH", f"/api/v1/beans/{bean['id']}", {"remainingGrams": 80}
    )
    assert status == 200
    assert body["data"]["remainingGrams"] == 80

    status, body = call(client, "GET", "/api/v1/beans")
    assert status == 200
    assert len(body["data"]["items"]) == 1

    status, body = call(client, "DELETE", f"/api/v1/beans/{bean['id']}")
    assert status == 200
    assert body["data"]["ok"] is True

    status, body = call(client, "GET", f"/api/v1/beans/{bean['id']}")
    assert status == 404
    assert body["error"]["code"] == "NOT_FOUND"


def test_bean_cursor_pagination(client):
    for i in range(5):
        call(
            client,
            "POST",
            "/api/v1/beans",
            {
                "name": f"豆子-{i}",
                "roastDate": "2026-11-10",
                "kind": "purchased_roasted",
                "weightGrams": 200,
            },
        )

    status, body = call(client, "GET", "/api/v1/beans?limit=2")
    assert status == 200
    assert len(body["data"]["items"]) == 2
    assert body["meta"]["pagination"]["hasMore"] is True

    cursor = body["meta"]["pagination"]["nextCursor"]
    seen = {b["id"] for b in body["data"]["items"]}

    status, body = call(client, "GET", f"/api/v1/beans?limit=2&cursor={cursor}")
    assert status == 200
    page2 = {b["id"] for b in body["data"]["items"]}
    assert not (seen & page2)
    assert len(page2) == 2


def test_invalid_sort_field_rejected(client):
    status, body = call(client, "GET", "/api/v1/beans?sort=bogus")
    assert status == 400
    assert body["error"]["code"] == "INVALID_PARAM"


# --------------------------------------------------------------------- #
#  冲煮
# --------------------------------------------------------------------- #


@pytest.fixture()
def bean_id(client):
    _, body = call(
        client,
        "POST",
        "/api/v1/beans",
        {
            "name": "测试豆",
            "roastDate": "2026-11-10",
            "kind": "purchased_roasted",
            "weightGrams": 200,
        },
    )
    return body["data"]["id"]


def test_brew_stock_preserves_legacy_count_and_tracks_new_doses(client):
    status, _ = call(client, "POST", "/api/v1/import", {
        "beans": [{"id": "bn_stock", "name": "盘点过的豆子", "kind": "purchased_roasted",
                   "weightGrams": 200, "remainingGrams": 110}],
        "brews": [{"id": "br_legacy", "beanId": "bn_stock", "method": "pour_over_v60",
                   "params": {"doseGrams": 15}}],
    })
    assert status == 200
    _, bean = call(client, "GET", "/api/v1/beans/bn_stock")
    assert bean["data"]["remainingGrams"] == 110

    status, body = call(client, "POST", "/api/v1/brews", {
        "beanId": "bn_stock", "method": "pour_over_v60", "brewDate": "2026-11-15",
        "params": {"doseGrams": 15.5},
    })
    assert status == 201
    brew_url = f"/api/v1/brews/{body['data']['id']}"
    _, bean = call(client, "GET", "/api/v1/beans/bn_stock")
    assert bean["data"]["remainingGrams"] == 94.5

    _, bean = call(client, "PATCH", "/api/v1/beans/bn_stock", {"remainingGrams": 85})
    assert bean["data"]["remainingGrams"] == 85
    status, _ = call(client, "PATCH", brew_url, {"params": {"doseGrams": 16.5}})
    assert status == 200
    _, bean = call(client, "GET", "/api/v1/beans/bn_stock")
    assert bean["data"]["remainingGrams"] == 84

    status, _ = call(client, "DELETE", brew_url)
    assert status == 200
    _, beans = call(client, "GET", "/api/v1/beans")
    assert beans["data"]["items"][0]["remainingGrams"] == 100.5


def test_create_brew_auto_derives_curve(client, bean_id):
    status, body = call(
        client,
        "POST",
        "/api/v1/brews",
        {
            "beanId": bean_id,
            "method": "pour_over_v60",
            "params": {"doseGrams": 15, "waterGrams": 250, "brewSeconds": 165, "temperature": 93},
            "flavor": {
                "axes": {
                    "acidity": 8,
                    "sweetness": 4,
                    "body": 4,
                    "flavor": 7,
                    "aftertaste": 4,
                    "balance": 5,
                },
                "descriptors": [],
                "defects": [],
                "tempStage": "warm",
                "overall": 5.3,
                "note": "前段有明显柑橘酸",
            },
        },
    )
    assert status == 201
    brew = body["data"]
    assert brew["id"].startswith("br_")
    assert brew["params"]["ratio"] == pytest.approx(16.67)
    assert brew["curve"]["source"] == "plan"
    assert len(brew["curve"]["points"]) > 100
    assert brew["curve"]["points"][0]["t"] == 0


def test_create_brew_rejects_out_of_range_params(client, bean_id):
    status, body = call(
        client,
        "POST",
        "/api/v1/brews",
        {
            "beanId": bean_id,
            "method": "espresso",
            # 粉液比 10:1，远超意式的 1.5-3
            "params": {"doseGrams": 10, "waterGrams": 100, "brewSeconds": 28},
        },
    )
    assert status == 422
    assert body["error"]["code"] == "VALIDATION_FAILED"


def test_create_brew_rejects_unknown_method(client, bean_id):
    status, body = call(
        client, "POST", "/api/v1/brews", {"beanId": bean_id, "method": "not_a_method"}
    )
    assert status == 422
    assert body["error"]["field"] == "method"


def test_brew_diagnosis(client, bean_id):
    _, body = call(
        client,
        "POST",
        "/api/v1/brews",
        {
            "beanId": bean_id,
            "method": "pour_over_v60",
            "params": {"doseGrams": 15, "waterGrams": 250, "brewSeconds": 165},
            "flavor": {
                "axes": {
                    "acidity": 8,
                    "sweetness": 4,
                    "body": 4,
                    "flavor": 7,
                    "aftertaste": 4,
                    "balance": 5,
                },
                "descriptors": [],
                "defects": [],
                "tempStage": "warm",
                "overall": 5.3,
                "note": "",
            },
        },
    )
    brew_id = body["data"]["id"]

    status, body = call(client, "GET", f"/api/v1/brews/{brew_id}/diagnosis")
    assert status == 200
    data = body["data"]
    assert data["verdict"] == "under_extracted"
    assert data["matchScore"] > 0
    actions = [p["action"] for p in data["prescriptions"]]
    assert "grind_finer" in actions
    assert data["prescriptions"][0]["priority"] == 1


def test_derive_curve_matches_frontend_generator(client):
    status, body = call(
        client,
        "POST",
        "/api/v1/brews/derive-curve",
        {
            "method": "pour_over_v60",
            "mode": "plan",
            "params": {"doseGrams": 15, "waterGrams": 250, "brewSeconds": 165},
        },
    )
    assert status == 200
    data = body["data"]
    assert data["meta"]["generator"] == "monotone-cubic-v1"
    assert data["meta"]["pointCount"] == len(data["points"])
    # 与前端 TS 基准一致：166 个点，首点 t=0/w=0
    assert len(data["points"]) == 166
    assert data["points"][0]["t"] == 0
    assert data["points"][0]["w"] == 0
    assert data["stages"][0]["label"] == "闷蒸"


def test_derive_curve_keypoint_mode(client):
    status, body = call(
        client,
        "POST",
        "/api/v1/brews/derive-curve",
        {
            "method": "pour_over_v60",
            "mode": "keypoint",
            "keypoints": [{"t": 0, "w": 0}, {"t": 45, "w": 45}, {"t": 165, "w": 250}],
        },
    )
    assert status == 200
    assert len(body["data"]["points"]) > 0
    assert body["data"]["meta"]["source"] == "keypoint"


def test_brew_compare(client, bean_id):
    ids = []
    for axes in (
        {"acidity": 8, "sweetness": 4, "body": 4, "flavor": 7, "aftertaste": 4, "balance": 5},
        {"acidity": 6, "sweetness": 7, "body": 4, "flavor": 8, "aftertaste": 7, "balance": 7},
    ):
        _, body = call(
            client,
            "POST",
            "/api/v1/brews",
            {
                "beanId": bean_id,
                "method": "pour_over_v60",
                "params": {"doseGrams": 15, "waterGrams": 250, "brewSeconds": 165},
                "flavor": {
                    "axes": axes,
                    "descriptors": [],
                    "defects": [],
                    "tempStage": "warm",
                    "overall": 6,
                    "note": "",
                },
            },
        )
        ids.append(body["data"]["id"])

    status, body = call(client, "POST", "/api/v1/brews/compare", {"brewIds": ids})
    assert status == 200
    data = body["data"]
    assert len(data["brews"]) == 2
    assert len(data["curves"]) == 2
    flavor_diff = {item["axis"]: item for item in data["flavorDiff"]}
    assert flavor_diff["acidity"]["delta"] == -2


def test_delete_brew(client, bean_id):
    _, body = call(
        client,
        "POST",
        "/api/v1/brews",
        {"beanId": bean_id, "method": "pour_over_v60", "params": {"doseGrams": 15, "waterGrams": 250}},
    )
    brew_id = body["data"]["id"]
    status, _ = call(client, "DELETE", f"/api/v1/brews/{brew_id}")
    assert status == 200
    status, body = call(client, "GET", f"/api/v1/brews/{brew_id}")
    assert status == 404


# --------------------------------------------------------------------- #
#  烘豆
# --------------------------------------------------------------------- #


ALOG = """# Artisan Coffee Roaster 2.2.0
# time\tBean Temp\tEnv Temp\tRoR
0\t205.4\t180.2\t0
10\t168.3\t182.1\t14.2
40\t120.1\t187.9\t5.1
78\t108.2\t189.4\t2.9
150\t140.5\t200.1\t6.1
240\t158.3\t210.1\t3.2
300\t178.6\t218.4\t4.9
348\t201.2\t231.0\t4.4
430\t209.8\t238.6\t2.1
512\t216.4\t242.0\t1.8
# Charge\t0\t205
# First Crack\t348\t201
# Drop\t512\t216
"""


@pytest.fixture()
def green_bean_id(client):
    status, body = call(client, "POST", "/api/v1/beans", {
        "name": "测试生豆", "kind": "green", "weightGrams": 1200,
    })
    assert status == 201
    return body["data"]["id"]


def test_roast_import_alog(client, green_bean_id):
    payload = base64.b64encode(ALOG.encode("utf-8")).decode("ascii")
    status, body = call(
        client,
        "POST",
        "/api/v1/roasts/import",
        {
            "format": "artisan_alog",
            "beanId": green_bean_id,
            "payload": payload,
            "roaster": "Aillio Bullet R2",
            "greenGrams": 500,
            "outGrams": 425,
        },
    )
    assert status == 201
    data = body["data"]
    assert data["parsed"]["points"] == 10
    assert "firstCrack" in data["parsed"]["events"]

    roast = data["roast"]
    assert roast["dtrPercent"] == pytest.approx(32.0)
    assert roast["weightLossPercent"] == pytest.approx(15.0)
    # 缺 dryEnd 标记时按温度阈值自动推断
    assert roast["phaseRatio"]["drying"] == pytest.approx(46.9, abs=0.2)
    assert len(roast["curve"]["points"]) == 10
    assert "ror" in roast["curve"]["points"][0]


def test_roast_append_event_updates_metrics(client, green_bean_id):
    status, body = call(
        client,
        "POST",
        "/api/v1/roasts",
        {
            "beanId": green_bean_id,
            "batchNo": "2026-1110-A",
            "greenGrams": 500,
            "outGrams": 425,
            "totalSeconds": 512,
            "events": [
                {"type": "charge", "atSecond": 0, "temperature": 205},
                {"type": "firstCrack", "atSecond": 348, "temperature": 201},
                {"type": "drop", "atSecond": 512, "temperature": 216},
            ],
        },
    )
    assert status == 201
    roast_id = body["data"]["id"]
    assert body["data"]["dtrPercent"] == pytest.approx(32.0)

    status, body = call(
        client,
        "POST",
        f"/api/v1/roasts/{roast_id}/events",
        {"type": "dryEnd", "atSecond": 240, "temperature": 158},
    )
    assert status == 200
    assert body["data"]["phaseRatio"]["drying"] == pytest.approx(46.9, abs=0.2)


def test_roast_compare(client, green_bean_id):
    ids = []
    for no in ("A", "B"):
        _, body = call(
            client,
            "POST",
            "/api/v1/roasts",
            {
                "beanId": green_bean_id,
                "batchNo": f"2026-1110-{no}",
                "greenGrams": 500,
                "outGrams": 425,
                "totalSeconds": 512,
                "events": [
                    {"type": "charge", "atSecond": 0, "temperature": 205},
                    {"type": "dryEnd", "atSecond": 240, "temperature": 158},
                    {"type": "firstCrack", "atSecond": 348, "temperature": 201},
                    {"type": "drop", "atSecond": 512, "temperature": 216},
                ],
            },
        )
        ids.append(body["data"]["id"])

    status, body = call(client, "POST", "/api/v1/roasts/compare", {"roastIds": ids})
    assert status == 200
    assert len(body["data"]["roasts"]) == 2
    assert len(body["data"]["curves"]) == 2


# --------------------------------------------------------------------- #
#  器具 / 配方
# --------------------------------------------------------------------- #


def test_equipment_crud(client):
    status, body = call(
        client,
        "POST",
        "/api/v1/equipment",
        {"type": "grinder", "name": "EK43", "brand": "Fellow", "notes": "#22 约 0.8mm"},
    )
    assert status == 201
    equipment_id = body["data"]["id"]

    status, body = call(client, "GET", "/api/v1/equipment")
    assert status == 200
    assert body["data"]["groups"]["grinder"][0]["name"] == "EK43"

    status, body = call(
        client, "PATCH", f"/api/v1/equipment/{equipment_id}", {"name": "EK43 S"}
    )
    assert status == 200
    assert body["data"]["name"] == "EK43 S"

    status, _ = call(client, "DELETE", f"/api/v1/equipment/{equipment_id}")
    assert status == 200


def test_recipe_crud(client):
    status, body = call(
        client,
        "POST",
        "/api/v1/recipes",
        {
            "name": "耶加雪菲标准配方",
            "method": "pour_over_v60",
            "params": {"doseGrams": 15, "waterGrams": 250},
            "steps": [{"atSecond": 0, "toGrams": 30, "label": "闷蒸", "stage": "bloom"}],
        },
    )
    assert status == 201
    recipe_id = body["data"]["id"]

    status, body = call(client, "GET", "/api/v1/recipes")
    assert status == 200
    assert len(body["data"]["items"]) == 1

    status, _ = call(client, "DELETE", f"/api/v1/recipes/{recipe_id}")
    assert status == 200


def test_guided_recipe_preserves_actions_and_validates_totals(client):
    params = {"doseGrams": 15, "waterGrams": 240, "brewSeconds": 165}
    steps = [
        {"atSecond": 90, "toGrams": 240, "label": "绕圈注水", "stage": "extraction", "action": "circle", "instruction": "从中心向外"},
        {"atSecond": 165, "toGrams": 240, "label": "滴滤", "stage": "drawdown", "action": "drawdown"},
    ]
    status, body = call(client, "POST", "/api/v1/recipes", {
        "name": "分段示例", "method": "pour_over_v60", "params": params, "steps": steps,
    })
    assert status == 201
    recipe = body["data"]
    status, body = call(client, "PATCH", f"/api/v1/recipes/{recipe['id']}", {
        "params": {**params, "waterGrams": 225},
    })
    assert status == 422
    status, body = call(client, "GET", f"/api/v1/recipes/{recipe['id']}")
    assert status == 200
    assert body["data"]["steps"] == steps
    assert body["data"]["params"]["waterGrams"] == 240


def test_cold_brew_recipe_can_run_for_more_than_one_hour(client):
    status, body = call(client, "POST", "/api/v1/recipes", {
        "name": "隔夜冷萃", "method": "cold_brew",
        "params": {"doseGrams": 100, "waterGrams": 1000, "brewSeconds": 54000},
        "steps": [
            {"atSecond": 8, "toGrams": 1000, "action": "center"},
            {"atSecond": 54000, "toGrams": 1000, "action": "wait"},
        ],
    })
    assert status == 201
    status, _ = call(client, "PATCH", f"/api/v1/recipes/{body['data']['id']}", {"method": "pour_over_v60"})
    assert status == 422


# --------------------------------------------------------------------- #
#  统计 / 导入导出
# --------------------------------------------------------------------- #


def test_stats_summary(client, bean_id):
    call(
        client,
        "POST",
        "/api/v1/brews",
        {
            "beanId": bean_id,
            "method": "pour_over_v60",
            "params": {"doseGrams": 15, "waterGrams": 250},
            "flavor": {
                "axes": {
                    "acidity": 7,
                    "sweetness": 6,
                    "body": 4,
                    "flavor": 8,
                    "aftertaste": 6,
                    "balance": 6,
                },
                "descriptors": [],
                "defects": [],
                "tempStage": "warm",
                "overall": 6.2,
                "note": "",
            },
        },
    )
    status, body = call(client, "GET", "/api/v1/stats/summary")
    assert status == 200
    data = body["data"]
    assert data["week"]["brewCount"] == 1
    assert data["week"]["byMethod"]["pour_over_v60"] == 1
    assert len(data["restingBeans"]) == 1


def test_export_import_roundtrip(client, bean_id):
    call(
        client,
        "POST",
        "/api/v1/brews",
        {
            "beanId": bean_id,
            "method": "pour_over_v60",
            "params": {"doseGrams": 15, "waterGrams": 250},
        },
    )
    status, body = call(client, "GET", "/api/v1/export?format=json")
    assert status == 200
    data = body["data"]["data"]
    assert len(data["beans"]) == 1
    assert len(data["brews"]) == 1


def test_export_csv(client, bean_id):
    call(
        client,
        "POST",
        "/api/v1/brews",
        {
            "beanId": bean_id,
            "method": "pour_over_v60",
            "params": {"doseGrams": 15, "waterGrams": 250},
        },
    )
    response = client.get("/api/v1/export?format=csv&dataset=brews")
    assert response.status_code == 200
    assert "text/csv" in response.headers["Content-Type"]
    text = response.get_data(as_text=True)
    assert "ratio" in text.splitlines()[0]


# --------------------------------------------------------------------- #
#  上传
# --------------------------------------------------------------------- #


def test_presign_upload(client):
    status, body = call(
        client,
        "POST",
        "/api/v1/uploads/presign",
        {"filename": "brew/photo.jpg", "contentType": "image/jpeg", "sizeBytes": 1024},
    )
    assert status == 200
    data = body["data"]
    assert data["objectKey"].startswith("brew/")
    assert data["objectKey"].endswith(".jpg")
    assert data["headers"]["Content-Type"] == "image/jpeg"
    assert "signature=" in data["uploadUrl"]


def test_upload_data_uri(client):
    tiny = base64.b64encode(b"\xff\xd8\xff\xe0fakejpeg").decode("ascii")
    status, body = call(
        client,
        "POST",
        "/api/v1/uploads",
        {"filename": "brew/photo.jpg", "dataUri": f"data:image/jpeg;base64,{tiny}", "sizeBytes": 10},
    )
    assert status == 201
    assert body["data"]["objectKey"].startswith("brew/")
    assert body["data"]["url"]


def test_delete_upload(client):
    status, body = call(
        client,
        "POST",
        "/api/v1/uploads",
        {"filename": "brew/photo.jpg", "dataUri": "data:image/jpeg;base64,QUJD"},
    )
    object_key = body["data"]["objectKey"]
    status, _ = call(client, "DELETE", f"/api/v1/uploads?objectKey={object_key}")
    assert status == 200


def test_presign_upload_purpose_bean(client):
    """豆子封面走预签名直传：用途须放行 bean，且对象键以 bean/ 开头。"""
    status, body = call(
        client,
        "POST",
        "/api/v1/uploads/presign",
        {
            "filename": "bean/cover.jpg",
            "contentType": "image/jpeg",
            "sizeBytes": 2048,
            "purpose": "bean",
        },
    )
    assert status == 200
    data = body["data"]
    assert data["objectKey"].startswith("bean/")
    assert data["objectKey"].endswith(".jpg")
    assert data["headers"]["Content-Type"] == "image/jpeg"


def test_presign_upload_rejects_unknown_purpose(client):
    status, body = call(
        client,
        "POST",
        "/api/v1/uploads/presign",
        {"filename": "x.jpg", "purpose": "not-a-purpose"},
    )
    assert status == 422
    assert body["error"]["code"] == "VALIDATION_FAILED"


def test_presign_upload_registers_upload_record(client):
    """预签名直传不经过 POST /uploads，须自行登记上传记录，
    否则豆子封面键过不了 sourceFileKey 归属校验。"""
    status, body = call(
        client,
        "POST",
        "/api/v1/uploads/presign",
        {"filename": "bean/cover.jpg", "contentType": "image/jpeg", "purpose": "bean"},
    )
    assert status == 200
    object_key = body["data"]["objectKey"]

    status, body = call(
        client,
        "POST",
        "/api/v1/beans",
        {
            "name": "埃塞俄比亚 耶加雪菲",
            "kind": "purchased_roasted",
            "weightGrams": 200,
            "sourceFileKey": object_key,
        },
    )
    assert status == 201
    assert body["data"]["sourceFileKey"] == object_key
    assert body["data"]["imageUrl"]


def test_bean_rejects_unregistered_source_file_key(client):
    """未登记的对象键不能当封面用。"""
    status, body = call(
        client,
        "POST",
        "/api/v1/beans",
        {
            "name": "无主封面",
            "kind": "purchased_roasted",
            "weightGrams": 200,
            "sourceFileKey": "bean/local/not-registered.jpg",
        },
    )
    assert status == 422
    assert body["error"]["code"] == "VALIDATION_FAILED"


def test_upload_data_uri_purpose_bean(client):
    """直传兜底入口同样尊重 purpose。"""
    tiny = base64.b64encode(b"\xff\xd8\xff\xe0fakejpeg").decode("ascii")
    status, body = call(
        client,
        "POST",
        "/api/v1/uploads",
        {
            "filename": "bean/cover.jpg",
            "dataUri": f"data:image/jpeg;base64,{tiny}",
            "purpose": "bean",
        },
    )
    assert status == 201
    assert body["data"]["objectKey"].startswith("bean/")


# --------------------------------------------------------------------- #
#  认证
# --------------------------------------------------------------------- #


def test_dev_login_issue_and_refresh_token(app):
    application = app
    application.config["AUTH_MODE"] = "dev"
    client = application.test_client()

    status, body = call(client, "POST", "/api/v1/auth/wechat", {"code": "wx-code-1"})
    assert status == 200
    token = body["data"]["token"]
    refresh = body["data"]["refreshToken"]
    assert body["data"]["user"]["id"].startswith("us_")

    status, body = call(client, "GET", "/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert status == 200
    assert body["data"]["id"].startswith("us_")

    status, body = call(
        client, "POST", "/api/v1/auth/refresh", {"refreshToken": refresh}
    )
    assert status == 200
    assert body["data"]["token"]


def test_refresh_with_access_token_rejected(app):
    application = app
    application.config["AUTH_MODE"] = "dev"
    client = application.test_client()

    _, body = call(client, "POST", "/api/v1/auth/wechat", {"code": "wx-code-2"})
    access = body["data"]["token"]
    status, body = call(client, "POST", "/api/v1/auth/refresh", {"refreshToken": access})
    assert status == 401
    assert body["error"]["code"] == "UNAUTHORIZED"


# --------------------------------------------------------------------- #
#  用户隔离
# --------------------------------------------------------------------- #


def test_owner_scoped_records_visible_to_owner_only(app):
    """别人的记录不可见；自己的可见。"""
    application = app
    application.config["AUTH_MODE"] = "dev"
    client = application.test_client()

    with application.app_context():
        from app.models.bean import Bean

        db = _db
        db.session.add(
            Bean(id="bn_other_user", user_id="us_someone_else", name="别人的豆子")
        )
        db.session.commit()

    _, body = call(client, "POST", "/api/v1/auth/wechat", {"code": "wx-code-iso"})
    token = body["data"]["token"]
    headers = {"Authorization": f"Bearer {token}"}

    status, body = call(client, "GET", "/api/v1/beans", headers=headers)
    assert status == 200
    names = {b["name"] for b in body["data"]["items"]}
    assert "别人的豆子" not in names


def test_unowned_records_are_visible_to_everyone(app):
    """``user_id IS NULL`` 视为公共数据（演示数据 / 导入的初始数据）。

    历史上这里用严格等值过滤，导致单条可读（ensure_owner 放行 NULL）
    但列表查不到 —— 前后端表现不一致。现在两者统一。
    """
    application = app
    application.config["AUTH_MODE"] = "dev"
    client = application.test_client()

    with application.app_context():
        from app.models.bean import Bean

        db = _db
        db.session.add(Bean(id="bn_public", user_id=None, name="公共豆子"))
        db.session.commit()

    _, body = call(client, "POST", "/api/v1/auth/wechat", {"code": "wx-code-public"})
    token = body["data"]["token"]
    headers = {"Authorization": f"Bearer {token}"}

    status, body = call(client, "GET", "/api/v1/beans", headers=headers)
    assert status == 200
    names = {b["name"] for b in body["data"]["items"]}
    assert "公共豆子" in names

    # 单条读取与列表行为保持一致
    status, body = call(client, "GET", "/api/v1/beans/bn_public", headers=headers)
    assert status == 200
    assert body["data"]["name"] == "公共豆子"


def test_delete_bean_removes_it(app):
    """删除豆子后不再出现在列表中。"""
    application = app
    application.config["AUTH_MODE"] = "dev"
    client = application.test_client()

    _, body = call(client, "POST", "/api/v1/auth/wechat", {"code": "wx-code-del"})
    token = body["data"]["token"]
    headers = {"Authorization": f"Bearer {token}"}

    status, body = call(
        client,
        "POST",
        "/api/v1/beans",
        {
            "name": "待删除的豆子",
            "roastDate": "2026-11-10",
            "kind": "purchased_roasted",
            "weightGrams": 200,
        },
        headers=headers,
    )
    assert status == 201
    bean_id = body["data"]["id"]

    status, body = call(client, "DELETE", f"/api/v1/beans/{bean_id}", headers=headers)
    assert status == 200

    status, body = call(client, "GET", "/api/v1/beans", headers=headers)
    assert status == 200
    assert all(b["id"] != bean_id for b in body["data"]["items"])


# --------------------------------------------------------------------- #
#  豆子分类 · 采购成本 · 生豆库存 · 养豆事件
# --------------------------------------------------------------------- #


def _auth(client):
    """登录并返回带 token 的请求头。"""
    _, body = call(client, "POST", "/api/v1/auth/wechat", {"code": "wx-new"})
    return {"Authorization": f"Bearer {body['data']['token']}"}


def _make_bean(client, headers, **overrides):
    """建豆子（默认成品豆）。"""
    payload = {
        "name": "测试豆",
        "kind": "purchased_roasted",
        "weightGrams": 200,
        "roastDate": "2026-11-10",
    }
    payload.update(overrides)
    status, body = call(client, "POST", "/api/v1/beans", payload, headers=headers)
    assert status == 201, body
    return body["data"]


def _make_roast(client, headers, bean_id, green=300, out=255, level="light"):
    """建一炉烘焙（带完整事件，含下豆）。"""
    status, body = call(
        client,
        "POST",
        "/api/v1/roasts",
        {
            "beanId": bean_id,
            "batchNo": "20261125-A",
            "roaster": "R2",
            "greenGrams": green,
            "outGrams": out,
            "totalSeconds": 512,
            "roastLevel": level,
            "events": [
                {"type": "charge", "atSecond": 0, "temperature": 205},
                {"type": "turningPoint", "atSecond": 78, "temperature": 108},
                {"type": "dryEnd", "atSecond": 240, "temperature": 158},
                {"type": "firstCrack", "atSecond": 348, "temperature": 201},
                {"type": "drop", "atSecond": 512, "temperature": 216},
            ],
        },
        headers=headers,
    )
    assert status == 201, body
    return body["data"]


def test_bean_requires_kind(client):
    """新增豆子必须明确类型。"""
    headers = _auth(client)
    status, body = call(
        client, "POST", "/api/v1/beans", {"name": "没类型的豆", "weightGrams": 200},
        headers=headers,
    )
    assert status == 422
    assert body["error"]["code"] == "VALIDATION_FAILED"


def test_bean_cost_per_gram(client):
    """每克成本 = 实付豆款 ÷ 购入克数。"""
    headers = _auth(client)
    # 200 克 60 元 → ¥0.3000/克
    bean = _make_bean(client, headers, weightGrams=200, purchaseCostCents=6000)
    assert bean["costPerGram"] == 0.3

    # 1000 克 120 元 → ¥0.1200/克
    bean = _make_bean(client, headers, weightGrams=1000, purchaseCostCents=12000)
    assert bean["costPerGram"] == 0.12

    # 豆款留空 → null（页面显示「未填写采购价」）
    bean = _make_bean(client, headers, weightGrams=200)
    assert bean["costPerGram"] is None

    # 明确填 0 元 → 0.0
    bean = _make_bean(client, headers, weightGrams=200, purchaseCostCents=0)
    assert bean["costPerGram"] == 0.0


def test_green_bean_stock_summary(client):
    """生豆库存：已用/剩余按炉次汇总。"""
    headers = _auth(client)
    bean = _make_bean(
        client, headers, kind="green", weightGrams=1000, purchaseCostCents=12000
    )
    assert bean["usedGreenGrams"] == 0
    assert bean["remainingGrams"] == 1000

    _make_roast(client, headers, bean["id"], green=300, out=255, level="light")
    _make_roast(client, headers, bean["id"], green=250, out=205, level="medium")

    status, body = call(client, "GET", f"/api/v1/beans/{bean['id']}", headers=headers)
    assert status == 200
    data = body["data"]
    assert data["usedGreenGrams"] == 550
    assert data["remainingGrams"] == 450
    # 每克采购成本不随烘焙消耗改变
    assert data["costPerGram"] == 0.12


def test_roast_level_per_batch(client):
    """每炉烘焙度独立保存。"""
    headers = _auth(client)
    bean = _make_bean(client, headers, kind="green", weightGrams=1000)
    r1 = _make_roast(client, headers, bean["id"], green=300, level="light")
    r2 = _make_roast(client, headers, bean["id"], green=250, out=205, level="medium")
    assert r1["roastLevel"] == "light"
    assert r2["roastLevel"] == "medium"
    assert r1["completed"] is True


def test_roast_type_retry_and_summary(client, bean_id, green_bean_id):
    payload = {
        "beanId": bean_id, "batchNo": "retry", "submissionId": "same-request",
        "greenGrams": 300, "outGrams": 255, "roastLevel": "light",
        "events": [{"type": "drop", "atSecond": 512, "temperature": 216}],
    }
    assert call(client, "POST", "/api/v1/roasts", payload)[0] == 422
    assert call(client, "POST", "/api/v1/roasts/import", {
        "beanId": bean_id, "format": "artisan_alog", "payload": ALOG,
        "greenGrams": 300, "outGrams": 255,
    })[0] == 422

    payload["beanId"] = green_bean_id
    status, first = call(client, "POST", "/api/v1/roasts", payload)
    assert status == 201
    assert call(client, "POST", "/api/v1/roasts", payload)[1]["data"]["id"] == first["data"]["id"]
    status, bean = call(client, "GET", f"/api/v1/beans/{green_bean_id}")
    assert status == 200
    assert bean["data"]["remainingGrams"] == 900
    assert call(client, "PATCH", f"/api/v1/beans/{green_bean_id}", {"weightGrams": 299})[0] == 409
    status, summary = call(client, "GET", "/api/v1/stats/summary")
    assert status == 200
    assert any(row.get("roastBatchId") == first["data"]["id"] for row in summary["data"]["restingBeans"])


def test_concurrent_roasts_cannot_exceed_stock(tmp_path):
    app = create_app("testing", SQLALCHEMY_DATABASE_URI=f"sqlite:///{tmp_path / 'stock.sqlite'}")
    with app.app_context():
        _db.create_all()
    bean = _make_bean(app.test_client(), {}, kind="green", weightGrams=450)

    def save_roast(number):
        return call(app.test_client(), "POST", "/api/v1/roasts", {
            "beanId": bean["id"], "batchNo": str(number), "submissionId": str(number),
            "greenGrams": 300, "outGrams": 255,
            "events": [{"type": "drop", "atSecond": 512, "temperature": 216}],
        })[0]

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(save_roast, (1, 2))) == [201, 409]
    _, result = call(app.test_client(), "GET", f"/api/v1/beans/{bean['id']}")
    assert result["data"]["remainingGrams"] == 150


def test_restore_bean_and_roast_metadata(client, green_bean_id):
    assert call(client, "PATCH", f"/api/v1/beans/{green_bean_id}", {"purchaseCostCents": 12000})[0] == 200
    roast = _make_roast(client, {}, green_bean_id)
    assert call(client, "PATCH", f"/api/v1/roasts/{roast['id']}", {"peakWindow": {"startDay": 10, "endDay": 28}})[0] == 200
    status, event = call(client, "POST", f"/api/v1/beans/{green_bean_id}/rest-events", {
        "type": "opened", "roastBatchId": roast["id"],
    })
    assert status == 201
    status, exported = call(client, "GET", "/api/v1/export")
    assert status == 200

    restored_app = create_app("testing")
    with restored_app.app_context():
        _db.create_all()
        target = restored_app.test_client()
        status, result = call(target, "POST", "/api/v1/import", exported["data"])
        assert status == 200, result
        _, beans = call(target, "GET", f"/api/v1/beans/{green_bean_id}")
        assert beans["data"]["purchaseCostCents"] == 12000
        _, roasts = call(target, "GET", f"/api/v1/roasts/{roast['id']}")
        assert roasts["data"]["roastLevel"] == "light"
        assert roasts["data"]["peakWindow"] == {"startDay": 10, "endDay": 28}
        assert roasts["data"]["roastDate"] == roast["roastDate"]
        assert roasts["data"]["curve"]["points"] == roast["curve"]["points"]
        _, events = call(target, "GET", f"/api/v1/beans/{green_bean_id}/rest-events")
        assert events["data"]["items"][0]["id"] == event["data"]["id"]


def test_roast_peak_windows_are_independent(client, green_bean_id):
    roasts = [_make_roast(client, {}, green_bean_id) for _ in range(2)]
    windows = [{"startDay": 10, "endDay": 25}, {"startDay": 2, "endDay": 7}]
    for roast, window in zip(roasts, windows):
        status, result = call(client, "PATCH", f"/api/v1/roasts/{roast['id']}", {"peakWindow": window})
        assert status == 200, result
    _, result = call(client, "GET", f"/api/v1/beans/{green_bean_id}/roasts")
    saved = {roast["id"]: roast["peakWindow"] for roast in result["data"]["items"]}
    assert [saved[roast["id"]] for roast in roasts] == windows
    for invalid in [{"startDay": 8, "endDay": 2}, {"startDay": -1, "endDay": 21}, {"startDay": 2}, {"startDay": 2.5, "endDay": 21}]:
        assert call(client, "PATCH", f"/api/v1/roasts/{roasts[0]['id']}", {"peakWindow": invalid})[0] == 422
    assert call(client, "PATCH", f"/api/v1/roasts/{roasts[0]['id']}", {"peakWindow": None})[0] == 200
    _, result = call(client, "GET", f"/api/v1/roasts/{roasts[1]['id']}")
    assert result["data"]["peakWindow"] == windows[1]
    status, draft = call(client, "POST", "/api/v1/roasts", {"beanId": green_bean_id, "batchNo": "draft", "greenGrams": 100, "outGrams": 85})
    assert status == 201
    assert call(client, "PATCH", f"/api/v1/roasts/{draft['data']['id']}", {"peakWindow": windows[0]})[0] == 422


def test_migrate_roast_peak_window_keeps_existing_records(client, app, green_bean_id):
    from sqlalchemy import text
    from app.services.migrations import run_migrations

    roast = _make_roast(client, {}, green_bean_id)
    with app.app_context():
        _db.session.execute(text("ALTER TABLE roasts DROP COLUMN peak_window"))
        _db.session.commit()
        assert "roasts.peak_window" in run_migrations()["addedColumns"]
        assert "roasts.peak_window" in run_migrations()["skippedColumns"]
    status, result = call(client, "GET", f"/api/v1/roasts/{roast['id']}")
    assert status == 200
    assert result["data"]["peakWindow"] is None
    assert result["data"]["outGrams"] == roast["outGrams"]


def test_delete_roast_cascade_is_explicit_and_preserves_other_batches(client, green_bean_id):
    first, second = [_make_roast(client, {}, green_bean_id) for _ in range(2)]
    brew_ids = []
    for roast in (first, second):
        status, result = call(client, "POST", "/api/v1/brews", {
            "beanId": green_bean_id, "roastBatchId": roast["id"], "method": "pour_over_v60",
            "params": {"doseGrams": 15, "waterGrams": 250},
        })
        assert status == 201, result
        brew_ids.append(result["data"]["id"])
        assert call(client, "POST", f"/api/v1/beans/{green_bean_id}/rest-events", {
            "type": "opened", "roastBatchId": roast["id"],
        })[0] == 201
    url = f"/api/v1/roasts/{first['id']}"
    assert call(client, "DELETE", url)[0] == 409
    assert call(client, "GET", f"/api/v1/brews/{brew_ids[0]}")[0] == 200
    assert call(client, "DELETE", url + "?cascade=true")[0] == 200
    assert call(client, "GET", url)[0] == 404
    assert call(client, "GET", f"/api/v1/brews/{brew_ids[0]}")[0] == 404
    assert call(client, "GET", f"/api/v1/brews/{brew_ids[1]}")[0] == 200
    assert call(client, "GET", f"/api/v1/roasts/{second['id']}")[0] == 200
    _, events = call(client, "GET", f"/api/v1/beans/{green_bean_id}/rest-events")
    assert [item["roastBatchId"] for item in events["data"]["items"]] == [second["id"]]
    _, bean = call(client, "GET", f"/api/v1/beans/{green_bean_id}")
    assert bean["data"]["remainingGrams"] == 900


def test_roast_quantity_validation(client):
    """出豆克数须 ≤ 投豆克数且大于零。"""
    headers = _auth(client)
    bean = _make_bean(client, headers, kind="green", weightGrams=1000)

    # 出豆 > 投豆
    status, body = call(
        client,
        "POST",
        "/api/v1/roasts",
        {
            "beanId": bean["id"],
            "batchNo": "bad-1",
            "greenGrams": 100,
            "outGrams": 200,
            "events": [{"type": "drop", "atSecond": 100, "temperature": 200}],
        },
        headers=headers,
    )
    assert status == 422

    # 投豆为 0
    status, body = call(
        client,
        "POST",
        "/api/v1/roasts",
        {
            "beanId": bean["id"],
            "batchNo": "bad-2",
            "greenGrams": 0,
            "outGrams": 0,
            "events": [{"type": "drop", "atSecond": 100, "temperature": 200}],
        },
        headers=headers,
    )
    assert status == 422


def test_roast_exceeds_purchased_grams(client):
    """累计投豆不得超过购入克数。"""
    headers = _auth(client)
    bean = _make_bean(client, headers, kind="green", weightGrams=400)
    _make_roast(client, headers, bean["id"], green=300, out=255)

    status, body = call(
        client,
        "POST",
        "/api/v1/roasts",
        {
            "beanId": bean["id"],
            "batchNo": "over-1",
            "greenGrams": 300,
            "outGrams": 255,
            "events": [{"type": "drop", "atSecond": 100, "temperature": 200}],
        },
        headers=headers,
    )
    assert status == 409
    assert body["error"]["code"] == "CONFLICT"


def test_brew_requires_roast_batch_for_green_bean(client):
    """生豆冲煮必须选炉；漏选或选错豆子的炉次都要被拒。"""
    headers = _auth(client)
    bean = _make_bean(client, headers, kind="green", weightGrams=1000)
    roast = _make_roast(client, headers, bean["id"], green=300, out=255)

    # 漏选炉次
    status, body = call(
        client,
        "POST",
        "/api/v1/brews",
        {"beanId": bean["id"], "method": "pour_over_v60",
         "params": {"doseGrams": 15, "waterGrams": 250, "brewSeconds": 150}},
        headers=headers,
    )
    assert status == 422
    assert body["error"]["field"] == "roastBatchId"

    # 选了别的豆子的炉次
    other = _make_bean(client, headers, kind="green", weightGrams=1000)
    other_roast = _make_roast(client, headers, other["id"], green=300, out=255)
    status, body = call(
        client,
        "POST",
        "/api/v1/brews",
        {"beanId": bean["id"], "roastBatchId": other_roast["id"],
         "method": "pour_over_v60",
         "params": {"doseGrams": 15, "waterGrams": 250, "brewSeconds": 150}},
        headers=headers,
    )
    assert status == 422

    # 正确关联 → 通过
    status, body = call(
        client,
        "POST",
        "/api/v1/brews",
        {"beanId": bean["id"], "roastBatchId": roast["id"],
         "method": "pour_over_v60",
         "params": {"doseGrams": 15, "waterGrams": 250, "brewSeconds": 150}},
        headers=headers,
    )
    assert status == 201
    assert body["data"]["roastBatchId"] == roast["id"]
    _, current = call(client, "GET", f"/api/v1/beans/{bean['id']}", headers=headers)
    assert current["data"]["remainingGrams"] == 700


def test_bean_kind_locked_when_has_records(client):
    """已有业务记录时不能改类型。"""
    headers = _auth(client)
    bean = _make_bean(client, headers, kind="green", weightGrams=1000)
    _make_roast(client, headers, bean["id"], green=300, out=255)

    status, body = call(
        client, "PATCH", f"/api/v1/beans/{bean['id']}", {"kind": "purchased_roasted"},
        headers=headers,
    )
    assert status == 409


def test_rest_events_crud(client):
    """养豆事件：生豆挂炉次，成品豆挂购入批次。"""
    headers = _auth(client)

    # 成品豆：事件挂在购入批次上
    purchased = _make_bean(client, headers, kind="purchased_roasted", weightGrams=200)
    status, body = call(
        client,
        "POST",
        f"/api/v1/beans/{purchased['id']}/rest-events",
        {"type": "opened", "occurredAt": "2026-11-11T00:00:00Z", "note": "开袋"},
        headers=headers,
    )
    assert status == 201
    event_id = body["data"]["id"]
    assert body["data"]["type"] == "opened"
    assert body["data"]["roastBatchId"] is None

    status, body = call(
        client, "GET", f"/api/v1/beans/{purchased['id']}/rest-events", headers=headers
    )
    assert status == 200
    assert len(body["data"]["items"]) == 1

    # 更正
    status, body = call(
        client,
        "PATCH",
        f"/api/v1/beans/{purchased['id']}/rest-events/{event_id}",
        {"note": "开袋并密封"},
        headers=headers,
    )
    assert status == 200
    assert body["data"]["note"] == "开袋并密封"

    # 删除
    status, body = call(
        client, "DELETE", f"/api/v1/beans/{purchased['id']}/rest-events/{event_id}",
        headers=headers,
    )
    assert status == 200
    status, body = call(
        client, "GET", f"/api/v1/beans/{purchased['id']}/rest-events", headers=headers
    )
    assert len(body["data"]["items"]) == 0


def test_rest_event_for_green_requires_roast_batch(client):
    """生豆的养豆事件必须指定炉次。"""
    headers = _auth(client)
    bean = _make_bean(client, headers, kind="green", weightGrams=1000)

    # 漏选炉次 → 拒绝
    status, body = call(
        client,
        "POST",
        f"/api/v1/beans/{bean['id']}/rest-events",
        {"type": "sealed"},
        headers=headers,
    )
    assert status == 422

    # 指定已完成的炉次 → 通过
    roast = _make_roast(client, headers, bean["id"], green=300, out=255)
    status, body = call(
        client,
        "POST",
        f"/api/v1/beans/{bean['id']}/rest-events",
        {"type": "sealed", "roastBatchId": roast["id"]},
        headers=headers,
    )
    assert status == 201
    assert body["data"]["roastBatchId"] == roast["id"]


def test_rest_stage_in_bean_payload(client):
    """豆子响应里带养豆阶段（按自然日口径）。"""
    from datetime import date, timedelta

    headers = _auth(client)

    # 30 天前 → 风味衰减
    old_date = (date.today() - timedelta(days=30)).isoformat()
    bean = _make_bean(client, headers, roastDate=old_date)
    assert bean["restStage"]["stage"] == "fading"
    assert bean["restStage"]["label"] == "风味衰减"

    # 3 天前 → 养豆期
    recent = (date.today() - timedelta(days=3)).isoformat()
    bean = _make_bean(client, headers, roastDate=recent)
    assert bean["restStage"]["stage"] == "resting"

    # 14 天前 → 赏味期
    peak = (date.today() - timedelta(days=14)).isoformat()
    bean = _make_bean(client, headers, roastDate=peak)
    assert bean["restStage"]["stage"] == "peak"

    # 烘焙日期未知 → unknown
    bean = _make_bean(client, headers, roastDate=None)
    assert bean["restStage"]["stage"] == "unknown"
    assert bean["restStage"]["label"] == "烘焙日期未知"


def test_fractional_roast_stock_and_backup_preserve_grams(client):
    bean = _make_bean(client, {}, kind="green", weightGrams=200.3)
    roast = _make_roast(client, {}, bean["id"], green=100.1, out=82.3)
    assert roast["greenGrams"] == 100.1
    assert roast["outGrams"] == 82.3
    status, result = call(client, "PATCH", f"/api/v1/roasts/{roast['id']}", {"outGrams": 82.4})
    assert status == 200, result
    assert result["data"]["outGrams"] == 82.4
    _make_roast(client, {}, bean["id"], green=100.2, out=82.3)
    _, current = call(client, "GET", f"/api/v1/beans/{bean['id']}")
    assert current["data"]["remainingGrams"] == 0
    assert current["data"]["usedGreenGrams"] == 200.3
    status, exported = call(client, "GET", "/api/v1/export")
    assert status == 200
    restored = create_app("testing")
    with restored.app_context():
        _db.create_all()
        target = restored.test_client()
        status, result = call(target, "POST", "/api/v1/import", exported["data"])
        assert status == 200, result
        _, result = call(target, "GET", f"/api/v1/roasts/{roast['id']}")
        assert result["data"]["outGrams"] == 82.4
        assert result["data"]["greenGrams"] == 100.1
        _, result = call(target, "GET", f"/api/v1/beans/{bean['id']}")
        assert result["data"]["weightGrams"] == 200.3
        assert result["data"]["remainingGrams"] == 0


def test_fractional_brew_stock_reaches_exact_zero(client):
    bean = _make_bean(client, {}, kind="purchased_roasted", weightGrams=30.3, remainingGrams=30.3)
    for dose in (15.1, 15.2):
        status, result = call(client, "POST", "/api/v1/brews", {
            "beanId": bean["id"], "method": "pour_over_v60",
            "params": {"doseGrams": dose, "waterGrams": 250.5, "yieldGrams": 220.3},
        })
        assert status == 201, result
        assert result["data"]["params"]["doseGrams"] == dose
        assert result["data"]["params"]["waterGrams"] == 250.5
    _, result = call(client, "GET", f"/api/v1/beans/{bean['id']}")
    assert result["data"]["remainingGrams"] == 0


def test_optional_crack_events_and_independent_development(client, green_bean_id):
    events = [
        {"type": "charge", "atSecond": 0, "temperature": 205},
        {"type": "dryEnd", "atSecond": 240, "temperature": 158},
        {"type": "drop", "atSecond": 600, "temperature": 225},
    ]
    status, result = call(client, "POST", "/api/v1/roasts", {
        "beanId": green_bean_id, "batchNo": "manual", "greenGrams": 100.1, "outGrams": 82.3,
        "totalSeconds": 600, "developmentSeconds": 90, "events": events, "roastLevel": "dark",
        "curve": [{"t": 0, "bt": 205}, {"t": 600, "bt": 225}],
    })
    assert status == 201, result
    roast = result["data"]
    assert roast["developmentSeconds"] == 90
    assert roast["dtrPercent"] == 15
    assert roast["events"] == events  # 没有强制添加一爆或二爆
    assert roast["phaseRatio"] == {"drying": 40, "maillard": 45, "development": 15}
    url = f"/api/v1/roasts/{roast['id']}"
    assert call(client, "PATCH", url, {"developmentSeconds": 601})[0] == 422
    more = events[:-1] + [
        {"type": "firstCrack", "atSecond": 450, "temperature": 201},
        {"type": "firstCrackDense", "atSecond": 480, "temperature": 208},
        {"type": "secondCrack", "atSecond": 560, "temperature": 220},
    ] + events[-1:]
    status, result = call(client, "PATCH", url, {"events": more, "developmentSeconds": 80})
    assert status == 200, result
    assert result["data"]["developmentSeconds"] == 150
    assert result["data"]["dtrPercent"] == 25
    assert result["data"]["curve"]["points"] == roast["curve"]["points"]
    assert result["data"]["curve"]["events"] == more
    _, exported = call(client, "GET", "/api/v1/export")
    restored = create_app("testing")
    with restored.app_context():
        _db.create_all()
        target = restored.test_client()
        status, result = call(target, "POST", "/api/v1/import", exported["data"])
        assert status == 200, result
        _, result = call(target, "GET", url)
        assert result["data"]["events"] == more
        assert result["data"]["developmentSeconds"] == 150
    # 二爆可不记录一爆密集，但时间仍须晚于一爆。
    invalid = [event for event in more if event["type"] != "firstCrackDense"]
    invalid[-2] = {"type": "secondCrack", "atSecond": 400, "temperature": 220}
    assert call(client, "PATCH", url, {"events": invalid})[0] == 422


def test_migrate_adds_development_without_changing_legacy_events(client, app, green_bean_id):
    from sqlalchemy import text
    from app.services.migrations import run_migrations

    roast = _make_roast(client, {}, green_bean_id)
    with app.app_context():
        _db.session.execute(text("ALTER TABLE roasts DROP COLUMN development_seconds"))
        _db.session.commit()
        assert "roasts.development_seconds" in run_migrations()["addedColumns"]
        assert "roasts.development_seconds" in run_migrations()["skippedColumns"]
    _, result = call(client, "GET", f"/api/v1/roasts/{roast['id']}")
    assert result["data"]["events"] == roast["events"]
    assert result["data"]["developmentSeconds"] == 512 - 348


def test_editable_flavor_catalog_and_history_survive_removal(client):
    bean = _make_bean(client, {}, flavorGuidance=[{"id": "orange", "label": "甜橙", "category": "fruity"}])
    categories = [
        {"id": "nutty_cocoa", "label": "坚果与可可", "labelEn": "Nutty / Cocoa", "color": "#B39977", "subcategories": [
            {"id": "nutty", "label": "坚果", "descriptors": [{"id": "custom_nut", "label": "坚果", "description": "温暖的坚果香"}]},
            {"id": "wood", "label": "木屑", "labelEn": "Wood shavings", "description": "干燥清新的木质香", "descriptors": []},
        ]},
        {"id": "custom_simple", "label": "无细分大类", "color": "#123456", "subcategories": []},
    ]
    from app.domain.flavor import upgrade_flavor_colors
    categories = upgrade_flavor_colors(categories)
    status, result = call(client, "PATCH", "/api/v1/flavor-wheel", {"categories": categories})
    assert status == 200, result
    assert result["data"]["categories"] == categories
    _, result = call(client, "GET", "/api/v1/flavor-wheel")
    assert result["data"]["categories"] == categories
    _, history = call(client, "GET", f"/api/v1/beans/{bean['id']}")
    assert history["data"]["flavorGuidance"] == bean["flavorGuidance"]
    _, backup = call(client, "GET", "/api/v1/export")
    assert backup["data"]["data"]["flavorCategories"] == categories
    restored = create_app("testing")
    with restored.app_context():
        _db.create_all()
        target = restored.test_client()
        status, result = call(target, "POST", "/api/v1/import", backup["data"])
        assert status == 200, result
        _, result = call(target, "GET", "/api/v1/flavor-wheel")
        assert result["data"]["categories"] == categories
        _, result = call(target, "GET", f"/api/v1/beans/{bean['id']}")
        assert result["data"]["flavorGuidance"][0]["label"] == "甜橙"


def test_invalid_flavor_catalog_does_not_replace_saved_data(client):
    from copy import deepcopy
    _, current = call(client, "GET", "/api/v1/flavor-wheel")
    original = current["data"]["categories"]
    invalid = [[], [{"id": "bad", "label": " ", "color": "#123456", "subcategories": []}]]
    duplicate = deepcopy(original)
    duplicate[0]["subcategories"][0]["descriptors"].append(deepcopy(duplicate[0]["subcategories"][0]["descriptors"][0]))
    invalid.append(duplicate)
    for categories in invalid:
        status, result = call(client, "PATCH", "/api/v1/flavor-wheel", {"categories": categories})
        assert status == 422, result
        _, result = call(client, "GET", "/api/v1/flavor-wheel")
        assert result["data"]["categories"] == original


def test_flavor_colors_preserve_overrides_inheritance_and_history(client):
    categories = [{"id": "fruity", "label": "水果", "color": "#123456", "colorMode": "fixed", "subcategories": [
        {"id": "custom_group", "label": "跟随", "colorMode": "inherit", "descriptors": [
            {"id": "custom_follow", "label": "跟随风味", "colorMode": "inherit"},
            {"id": "custom_manual", "label": "手动风味", "color": "#ABCDEF", "colorMode": "fixed"},
        ]},
    ]}]
    status, result = call(client, "PATCH", "/api/v1/flavor-wheel", {"categories": categories})
    assert status == 200, result
    assert result["data"]["categories"] == categories
    bean = _make_bean(client, {}, flavorGuidance=[{"id": "custom_manual", "label": "手动风味", "category": "fruity", "subcategory": "custom_group", "color": "#ABCDEF"}])
    assert bean["flavorGuidance"][0]["color"] == "#ABCDEF"
    categories[0]["color"] = "#654321"
    categories[0]["subcategories"][0]["descriptors"][1]["label"] = "重命名"
    status, result = call(client, "PATCH", "/api/v1/flavor-wheel", {"categories": categories})
    assert status == 200, result
    group = result["data"]["categories"][0]["subcategories"][0]
    assert "color" not in group
    assert group["colorMode"] == "inherit"
    assert group["descriptors"][1]["color"] == "#ABCDEF"
    _, result = call(client, "GET", f"/api/v1/beans/{bean['id']}")
    assert result["data"]["flavorGuidance"][0]["color"] == "#ABCDEF"
    categories[0]["subcategories"][0]["descriptors"][1]["color"] = "red"
    assert call(client, "PATCH", "/api/v1/flavor-wheel", {"categories": categories})[0] == 422


def test_gem_color_migration_is_idempotent_and_keeps_custom_tree(client, app):
    from pathlib import Path
    from app.models import FlavorCategory
    from app.services.migrations import run_migrations
    from app.domain.flavor import upgrade_flavor_colors
    palette_path = Path(__file__).parents[1] / "app" / "seed" / "flavor_palette.json"
    assert json.loads(palette_path.read_text()) == json.loads((Path(__file__).parents[2] / "src/domain/flavor-palette.json").read_text())
    original = [{"id": "fruity", "label": "改过的大类", "color": "#DF8050", "subcategories": [
        {"id": "custom", "label": "自定义", "descriptors": [{"id": "custom_pom", "label": "石榴"}]},
    ]}]
    with app.app_context():
        _db.session.add(FlavorCategory(id="fruity", position=0, payload=original[0]))
        _db.session.commit()
        run_migrations()
        payload = _db.session.get(FlavorCategory, "fruity").payload
        assert payload["color"] == "#C14A5A"
        assert payload["label"] == "改过的大类"
        assert payload["subcategories"][0]["descriptors"][0]["color"] == "#B4475C"
        assert _db.session.query(FlavorCategory).count() == 1
        run_migrations()
        assert _db.session.get(FlavorCategory, "fruity").payload == payload
    assert upgrade_flavor_colors([{**original[0], "color": "#123456"}])[0]["color"] == "#123456"
    assert "colorMode" not in original[0]


def test_cursor_with_equal_times_and_nullable_dates(client):
    from datetime import datetime
    from app.models.misc import Equipment

    same_time = datetime(2026, 11, 1, 10, 20)
    _db.session.add_all([
        Equipment(id=f"eq{i:03}", name="同名", type="grinder", created_at=same_time)
        for i in range(101)
    ])
    _db.session.commit()

    def pages(path, sort, limit):
        cursor = None
        ids = []
        while True:
            status, body = call(client, "GET", "/api/v1/" + path,
                                query_string={"limit": limit, "sort": sort, "cursor": cursor})
            assert status == 200, body
            page = [row["id"] for row in body["data"]["items"]]
            assert page and not set(page).intersection(ids)
            ids.extend(page)
            cursor = body["meta"]["pagination"]["nextCursor"]
            if not cursor:
                return ids

    assert pages("equipment", "-createdAt", 100) == [f"eq{i:03}" for i in reversed(range(101))]
    green = [_make_bean(client, {}, kind="green", roastDate=None)["id"] for _ in range(3)]
    roasted = [_make_bean(client, {})["id"] for _ in range(3)]
    expected = sorted(green) + sorted(roasted)
    assert pages("beans", "roastDate", 2) == expected
    assert pages("beans", "-roastDate", 2) == expected[::-1]


def test_equipment_and_brew_photo_lifetime(client, app, bean_id, tmp_path, monkeypatch):
    from app.services import storage

    monkeypatch.setitem(app.config, "LOCAL_STORAGE_ROOT", str(tmp_path))
    monkeypatch.setattr(storage, "_storage", None)
    status, result = call(client, "POST", "/api/v1/uploads", {
        "purpose": "equipment", "filename": "cover.jpg", "dataUri": "data:image/jpeg;base64,QUJD",
    })
    assert status == 201, result
    photo = result["data"]
    key = photo["objectKey"]
    assert key.startswith("equipment/") and (tmp_path / key).read_bytes() == b"ABC"
    status, result = call(client, "POST", "/api/v1/equipment", {
        "type": "grinder", "name": "磨豆机", "imageKey": key, "imageUrl": photo["url"],
    })
    assert status == 201, result
    equipment_url = "/api/v1/equipment/" + result["data"]["id"]
    item = call(client, "GET", "/api/v1/equipment")[1]["data"]["items"][0]
    assert item["imageKey"] == key and item["imageUrl"] == photo["url"]
    status, result = call(client, "POST", "/api/v1/brews", {
        "beanId": bean_id, "method": "pour_over_v60", "images": [photo],
        "params": {"doseGrams": 15, "waterGrams": 250},
    })
    assert status == 201, result
    assert result["data"]["images"][0]["url"] == photo["url"]
    assert call(client, "PATCH", equipment_url, {"imageKey": None})[0] == 200
    assert call(client, "DELETE", "/api/v1/uploads", query_string={"objectKey": key})[0] == 200
    assert (tmp_path / key).exists()
    assert call(client, "DELETE", "/api/v1/beans/" + bean_id)[0] == 200
    assert not (tmp_path / key).exists()
    assert call(client, "PATCH", equipment_url, {"imageKey": key})[0] == 422


def test_migrate_equipment_preserves_records(client):
    from sqlalchemy import text
    from app.services.migrations import run_migrations

    status, result = call(client, "POST", "/api/v1/equipment", {"type": "grinder", "name": "EK43"})
    assert status == 201, result
    for column in ("image_key", "image_url"):
        _db.session.execute(text(f"ALTER TABLE equipment DROP COLUMN {column}"))
    _db.session.commit()
    columns = {"equipment.image_key", "equipment.image_url"}
    assert columns.issubset(run_migrations()["addedColumns"])
    assert columns.issubset(run_migrations()["skippedColumns"])
    assert call(client, "GET", "/api/v1/equipment")[1]["data"]["items"][0]["name"] == "EK43"
