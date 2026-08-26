#!/usr/bin/env python3
"""Seed meaningful demo data for every LycheeBase feature (idempotent).

Scenario: 「荔枝果园电商」 — products/orders collections with realistic rows,
teams, roles, automation, and integrations so no admin page is empty.

Usage: .venv/bin/python scripts/seed_demo.py [base_url]   # default :5013
"""
import json
import sys
import urllib.request

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5013"
EMAIL, PASSWORD = "admin@lycheebase.dev", "LycheeBase@2024"


import http.cookiejar
import http.cookiejar  # noqa: E402

cj = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))


def post(path, payload=None):
    if not path.startswith('/api/'):
        path = '/api/v1' + path if not path.startswith('/internal') else path
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(payload or {}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with opener.open(req) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{path} -> {e.code}: {e.read().decode()[:200]}")


def seeded(path, key, name, name_field="name"):
    """True if an item with `name` already exists in list response."""
    try:
        items = post(path).get(key, [])
    except Exception:
        return False
    return any((i if isinstance(i, str) else i.get(name_field)) == name for i in items)


created = []


def once(path, key, name, create_path, payload, nf="name"):
    if not seeded(path, key, name, nf):
        try:
            post(create_path, payload)
            created.append(name)
        except RuntimeError as e:
            if "exist" in str(e) or "409" in str(e):
                print(f"  exists {name}")
            else:
                raise
    else:
        print(f"  skip {name}")


# ── 1. accounts（工作空间）───────────────────────────────────────
# ── 0. 登录拿会话 ────────────────────────────────────────────────
post("/internal/api/login_controller/login", {"username": EMAIL, "password": PASSWORD})
print("logged in")

print("accounts…")
once("/accounts/list", "accounts", "果园总部", "/accounts/create", {"name": "果园总部", "account_code": "HQ0001"})
once("/accounts/list", "accounts", "线上商城", "/accounts/create", {"name": "线上商城", "account_code": "SH0002"})

# ── 2. roles & permissions ──────────────────────────────────────
print("roles/permissions…")
once("/roles/list", "roles", "editor", "/roles/create", {"name": "editor", "permissions": ["records.write", "records.read"]})
once("/roles/list", "roles", "viewer", "/roles/create", {"name": "viewer", "permissions": ["records.read"]})
existing_perms = {p.get("key") for p in post("/permissions/list", {}).get("permissions", [])}
for k, d in [("records.export", "导出集合数据"), ("collections.manage", "管理集合结构")]:
    if k not in existing_perms:
        try:
            post("/permissions/create", {"name": k, "description": d})
        except Exception as e:
            print("  perm skip:", str(e)[:50])

# ── 3. users（团队）──────────────────────────────────────────────
print("users…")
for email, role in [
    ("mei@orchard.dev", "user"),
    ("qiang@orchard.dev", "user"),
    ("ling@shop.dev", "member"),
]:
    if not seeded("/users/list", "users", email, "email"):
        post("/users/create", {"email": email, "password": "Orchard@2024!", "role": role, "is_active": True})

# ── 4. groups + members ─────────────────────────────────────────
print("groups…")
if not seeded("/groups/list", "groups", "planting"):
    g = post("/groups/create", {"name": "planting", "description": "种植组：负责果园生产数据", "account_id": None})
    users = post("/users/list", {}).get("users", [])
    mei = next((u for u in users if u["email"] == "mei@orchard.dev"), None)
    if g.get("id") and mei:
        try:
            post(f"/groups/{g['id']}/users/add", {"user_id": mei["id"]})
        except Exception as e:
            print("  member skip:", str(e)[:50])
if not seeded("/groups/list", "groups", "operations"):
    post("/groups/create", {"name": "operations", "description": "运营组：商城运营与订单", "account_id": None})

# ── 5. collections（业务核心）─────────────────────────────────────
print("collections…")
PRODUCTS = {
    "name": "products", "category": "catalog", "display_name": "产品",
    "data_source": "main", "is_public": False,
    "fields": [
        {"name": "title", "type": "varchar", "label": "品名", "required": True, "unique": True,
         "options": {"max_length": 80}},
        {"name": "price", "type": "number", "label": "单价", "required": True, "options": {}},
        {"name": "stock", "type": "number", "label": "库存", "default": "0", "options": {}},
        {"name": "origin", "type": "varchar", "label": "产地", "options": {"max_length": 40}},
        {"name": "on_sale", "type": "boolean", "label": "上架", "default": "true", "options": {}},
    ],
}
ORDERS = {
    "name": "orders", "category": "sales", "display_name": "订单",
    "data_source": "main", "is_public": False,
    "fields": [
        {"name": "ref", "type": "varchar", "label": "单号", "required": True, "unique": True,
         "options": {"max_length": 24}},
        {"name": "customer", "type": "varchar", "label": "客户", "required": True, "options": {"max_length": 60}},
        {"name": "status", "type": "varchar", "label": "状态", "default": "pending", "options": {"max_length": 16}},
        {"name": "total", "type": "number", "label": "金额", "required": True, "options": {}},
        {"name": "qty", "type": "number", "label": "件数", "default": "1", "options": {}},
    ],
}
cols = {c["name"]: c for c in post("/collections/list", {}).get("collections", [])}
if "products" not in cols:
    post("/collections/create", PRODUCTS)
if "orders" not in cols:
    post("/collections/create", ORDERS)
cols = {c["name"]: c for c in post("/collections/list", {}).get("collections", [])}

# ── 6. records ──────────────────────────────────────────────────
print("records…")
def rec_count(col_id):
    return post(f"/collections/{col_id}/records/count", {}).get("count", 0)

pid, oid = cols["products"]["id"], cols["orders"]["id"]
if rec_count(pid) == 0:
    post(f"/collections/{pid}/records/create_many", {"records": [
        {"title": "妃子笑荔枝 5kg", "price": "128.00", "stock": 340, "origin": "广东增城", "on_sale": True},
        {"title": "桂味荔枝 5kg", "price": "156.00", "stock": 210, "origin": "广东从化", "on_sale": True},
        {"title": "糯米糍荔枝 5kg", "price": "189.00", "stock": 90, "origin": "广东深圳", "on_sale": True},
        {"title": "挂绿荔枝 礼盒", "price": "399.00", "stock": 25, "origin": "广东增城", "on_sale": False},
        {"title": "荔枝干 500g", "price": "68.00", "stock": 500, "origin": "广西灵山", "on_sale": True},
        {"title": "荔枝蜜 1kg", "price": "98.00", "stock": 150, "origin": "广东茂名", "on_sale": True},
    ]})
if rec_count(oid) == 0:
    post(f"/collections/{oid}/records/create_many", {"records": [
        {"ref": f"LY-2024-{1000+i}", "customer": c, "status": s, "total": t, "qty": q}
        for i, (c, s, t, q) in enumerate([
            ("陈女士", "paid", "256.00", 2), ("刘先生", "pending", "156.00", 1),
            ("王同学", "shipped", "378.00", 2), ("赵经理", "paid", "189.00", 1),
            ("孙老师", "cancelled", "68.00", 1), ("周小姐", "delivered", "512.00", 4),
            ("吴先生", "pending", "98.00", 1), ("郑女士", "shipped", "256.00", 2),
            ("冯先生", "paid", "399.00", 1), ("褚姑娘", "delivered", "196.00", 2),
        ])
    ]})

# ── 7. collection rule（自动化规则）───────────────────────────────
print("rules…")
try:
    rules = post(f"/collections/{oid}/rules/get", {})
    if not rules.get("rules"):
        post(f"/collections/{oid}/rules/update", {"rules": [
            {"field": "total", "operator": "gt", "value": "300", "action": "flag_review",
             "description": "大额订单标记审核"}
        ]})
except Exception as e:
    print("  rules skip:", str(e)[:60])

# ── 8. api keys ─────────────────────────────────────────────────
print("api_keys…")
once("/api_keys/list_detailed", "api_keys", "CI 部署密钥", "/api_keys/create", {"name": "CI 部署密钥"})
once("/api_keys/list_detailed", "api_keys", "小程序后端", "/api_keys/create", {"name": "小程序后端"})

# ── 9. webhooks / hooks / custom endpoints ──────────────────────
print("webhooks/hooks/endpoints…")
once("/webhooks/list", "webhooks", "https://hooks.example.com/slack/orders",
     "/webhooks/create", {"url": "https://hooks.example.com/slack/orders", "events": ["record.created"]}, nf="url")

# ── 10. workflows + schedule ────────────────────────────────────
print("workflows/schedules…")
_G = {
    "nodes": [
        {"id": "fetch_orders", "action": "db_query",
         "args": {"sql": "SELECT ref, customer, total FROM orders WHERE status=\'pending\' LIMIT 5"}},
        {"id": "check_big", "action": "log_event",
         "args": {"event": "orders.checked", "payload": {"origin": "seed"}}},
        {"id": "notify_ops", "action": "send_notification",
         "args": {"user_email": "admin@lycheebase.dev", "title": "\u5f85\u5904\u7406\u8ba2\u5355",
                  "message": "{{check_big.output.logged}}"}},
        {"id": "ping", "action": "delay", "join": "any", "run_on_skip": True,
         "args": {"seconds": 0.1}},
    ],
    "edges": [
        {"from": "fetch_orders", "to": "check_big"},
        {"from": "fetch_orders", "to": "ping"},
        {"from": "check_big", "to": "notify_ops"},
    ],
}
once("/workflows/list", "workflows", "order_fulfillment", "/workflows/create",
     {"name": "order_fulfillment", "description": "\u8ba2\u5355\u5c65\u7ea6 DAG\uff1a\u67e5\u8be2\u2192\u5206\u652f\u2192\u5e76\u884c\u901a\u77e5",
      "graph": _G})
once("/workflows/list", "workflows", "daily_report", "/workflows/create",
     {"name": "daily_report", "description": "\u6bcf\u65e5 8 \u70b9\u6c47\u603b\u6628\u65e5\u8ba2\u5355",
      "graph": {"nodes": [{"id": "summarize", "action": "db_query",
                           "args": {"sql": "SELECT status,count(*) FROM orders GROUP BY status"}}],
                "edges": []}})
try:
    schedules = post("/schedules/list", {}).get("schedules", [])
    names = [x if isinstance(x, str) else x.get("schedule_name") for x in schedules]
    if "daily_report" not in names:
        post("/schedules/create", {
            "workflow": "daily_report", "schedule_name": "daily_report",
            "schedule": "0 8 * * *", "inputs": None})
except Exception as e:
    print("  schedule skip:", str(e)[:50])
once("/custom_endpoints/list", "custom_endpoints", "order-stats",
     "/custom_endpoints/create",
     {"slug": "order-stats", "workflow": "CustomEndpointWorkflow", "description": "订单统计"})
# hooks 挂到 orders 的 record.created
hooks = post("/hooks/list", {}).get("hooks", [])
if not hooks:
    post("/hooks/create", {"collection_id": oid, "event": "create", "workflow": "RecordHookWorkflow"})

# ── 11. email templates ─────────────────────────────────────────
print("email_templates…")
once("/email_templates/list", "templates", "welcome",
     "/email_templates/create",
     {"name": "welcome", "subject": "欢迎加入荔枝云 🍒",
      "body": "<p>你好 {{email}}，你的账号已就绪。</p>"})
once("/email_templates/list", "templates", "reset_password",
     "/email_templates/create",
     {"name": "reset_password", "subject": "重置密码",
      "body": "<p>点击链接重置密码：{{link}}</p>"})

# ── 12. macros ──────────────────────────────────────────────────
print("macros…")
once("/macros/list_detailed", "macros", "@pending_orders", "/macros/create",
     {"name": "@pending_orders",
      "body": "SELECT ref, customer, total FROM orders WHERE status='pending' ORDER BY created_at DESC LIMIT 20",
      "description": "最近 20 笔待支付订单"})
once("/macros/list_detailed", "macros", "@low_stock", "/macros/create",
     {"name": "@low_stock",
      "body": "SELECT title, stock FROM products WHERE stock < 50 AND on_sale ORDER BY stock ASC",
      "description": "低库存在售商品"})

print("\n✅ 新建:", len(created), "项")
for x in created:
    print("  +", x)
