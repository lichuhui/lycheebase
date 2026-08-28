"""DAG 工作流：action 注册表、静态校验器、图编译器 (ADR-0001..0005).

图结构（graph JSONB）::

    {
      "nodes": [
        {"id": "fetch", "action": "db_query",
         "args": {"sql": "SELECT ..."},
         "join": "all", "run_on_skip": false}
      ],
      "edges": [
        {"from": "fetch", "to": "notify",
         "condition": "{{fetch.output.status}} == 200"}   # condition 可省
      ]
    }

编译语义（分层屏障执行）：
- 入口节点并发触发；拓扑分层，层内 asyncio.gather 并行，层间屏障
- join=all: 全部入边来源已运行且边条件满足才触发；join=any: 任一满足即触发
- 条件谓词求值失败/为假 → 边未满足 → 目标级联跳过（除非 run_on_skip）
- 模板 ``{{node.output.field}}`` 编译期解析为上游输出取值
"""
import inspect
import keyword
import logging
import re
from typing import Any, get_type_hints

logger = logging.getLogger(__name__)

# ── 谓词操作符白名单 (ADR-0003) ────────────────────────────────
_OP_PY = {"==": "==", "!=": "!=", ">": ">", "<": "<", ">=": ">=", "<=": "<="}

_REF_RE = re.compile(r"\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\.output\.([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}")
_NID_RE = r"[a-z][a-z0-9_]*"
_PRED_RE = re.compile(
    r"\s*\{\{\s*(\w+)\.output\.(\w+)\s*\}\}\s*"
    r"(==|!=|>=|<=|>|<|in|not_in|is_empty|is_true)\s*"
    r"(-?\d+(?:\.\d+)?|true|false|null|\"[^\"]*\"|'[^']*')\s*"
)


# ── Action 注册表 ──────────────────────────────────────────────
def _output_fields(annotation: Any) -> list[str] | None:
    """TypedDict → 字段名列表；动态类型（dict/list[dict]）返回 None。"""
    hints = getattr(annotation, "__annotations__", None)
    if isinstance(hints, dict) and hints:
        return list(hints.keys())
    return None  # dict / list[dict[str, Any]] / 缺失


async def action_registry(db: Any = None) -> dict[str, dict[str, Any]]:
    """@action 函数元数据：{name: {params, output_fields, label?, group?, ...}}。

    内置：扫描 lycheebase.workflows 的 @action 函数，合并函数对象上的
    __action_meta__（label/group/description）与 __param_meta__
    （label/description/placeholder/kind）——见「动作编码规范」。
    自定义：db 连接传入时合并 workflow_action 表行（kind=sql|http，受限
    模板执行，无用户代码）。
    """
    import lycheebase.workflows as wf_mod

    reg: dict[str, dict[str, Any]] = {}
    for name, fn in vars(wf_mod).items():
        target = inspect.unwrap(fn) if hasattr(fn, "__wrapped__") else fn
        if not (
            callable(fn)
            and getattr(target, "__module__", "") == "lycheebase.workflows"
            and inspect.iscoroutinefunction(target)
            and hasattr(fn, "__waymark_action_name__")  # 仅 @action 装饰的函数
        ):
            continue
        sig = inspect.signature(target)
        # meta 可挂 wrapper（本模块底部赋值）或原函数（unwrap 后）——两处都查
        pmeta = getattr(fn, "__param_meta__", None) or getattr(target, "__param_meta__", {}) or {}
        ameta = getattr(fn, "__action_meta__", None) or getattr(target, "__action_meta__", {}) or {}
        params = []
        for pname, p in sig.parameters.items():
            pm = pmeta.get(pname, {})
            params.append(
                {
                    "name": pname,
                    "required": p.default is inspect.Parameter.empty,
                    "default": None if p.default is inspect.Parameter.empty else p.default,
                    "label": pm.get("label"),
                    "description": pm.get("description"),
                    "placeholder": pm.get("placeholder"),
                    "kind": pm.get("kind", "string"),
                }
            )
        ret = get_type_hints(target).get("return")
        reg[name] = {
            "params": params,
            "output_fields": _output_fields(ret),
            "label": ameta.get("label"),
            "group": ameta.get("group", "其他"),
            "description": ameta.get("description"),
        }
    if db is not None:
        try:
            from lycheebase.services.custom_actions import merge_custom_actions

            await merge_custom_actions(db, reg)
        except Exception:  # 自定义动作表不可用时不阻塞内置注册表
            pass
    return reg


def iter_refs(value: Any):
    """递归产出 args/谓词中的 (node_id, field) 模板引用。"""
    if isinstance(value, str):
        for m in _REF_RE.finditer(value):
            yield m.group(1), m.group(2)
    elif isinstance(value, dict):
        for v in value.values():
            yield from iter_refs(v)
    elif isinstance(value, list):
        for v in value:
            yield from iter_refs(v)


def parse_predicate(cond: str) -> tuple[str, str, str, str] | None:
    """'{{a.output.f}} >= 300' → (node, field, op, literal)；非法返回 None。"""
    m = _PRED_RE.fullmatch(cond or "")
    if not m:
        return None
    return m.group(1), m.group(2), m.group(3), m.group(4)


# ── 静态校验 (ADR-0001/0002/0003) ─────────────────────────────
def validate_graph(graph: dict, registry: dict[str, dict]) -> list[dict]:
    """返回 [{where, id?, message}]；空列表 = 通过。where ∈ graph|node|edge。"""
    errors: list[dict] = []
    nodes = graph.get("nodes") or []
    edges = graph.get("edges") or []
    if not nodes:
        return [{"where": "graph", "message": "图至少需要一个动作节点"}]

    by_id: dict[str, dict] = {}
    for n in nodes:
        nid = n.get("id")
        if not nid or not isinstance(nid, str):
            errors.append({"where": "node", "message": f"缺少合法 id: {nid!r}"})
            continue
        if keyword.iskeyword(nid) or not re.fullmatch(_NID_RE, nid):
            errors.append({"where": "node", "id": nid,
                           "message": f"node_id 须匹配 {_NID_RE}，得到 {nid!r}"})
            continue
        if nid in by_id:
            errors.append({"where": "node", "id": nid, "message": "node_id 重复"})
            continue
        by_id[nid] = n

        action_name = n.get("action")
        spec = registry.get(action_name)
        if spec is None:
            errors.append({"where": "node", "id": nid,
                           "message": f"未知 action: {action_name!r}"})
            continue
        required = {p["name"] for p in spec["params"] if p["required"]}
        given = set((n.get("args") or {}).keys())
        known = {p["name"] for p in spec["params"]}
        if missing := sorted(required - given):
            errors.append({"where": "node", "id": nid,
                           "message": f"缺少必填参数: {', '.join(missing)}"})
        if unknown_args := sorted(given - known):
            errors.append({"where": "node", "id": nid,
                           "message": f"未知参数: {', '.join(unknown_args)}"})
        if n.get("join", "all") not in ("all", "any"):
            errors.append({"where": "node", "id": nid,
                           "message": f"join 须为 all|any，得到 {n.get('join')!r}"})

    adj: dict[str, list[dict]] = {}
    for e in edges:
        src, dst = e.get("from"), e.get("to")
        if src not in by_id or dst not in by_id:
            errors.append({"where": "edge", "id": f"{src}->{dst}",
                           "message": "边端点不存在"})
            continue
        adj.setdefault(src, []).append({**e})
        cond = e.get("condition")
        if cond is not None:
            parsed = parse_predicate(cond) if isinstance(cond, str) else None
            if parsed is None:
                errors.append({"where": "edge", "id": f"{src}->{dst}",
                               "message": f"谓词格式非法: {cond!r}"})
                continue
            pn, pf, _op, _lit = parsed
            if pn not in by_id:
                errors.append({"where": "edge", "id": f"{src}->{dst}",
                               "message": f"谓词引用不存在的节点 {pn}"})

    order = _topo_order(list(by_id), adj, errors)

    reach = _reachable_sets(by_id, adj)
    out_fields = {nid: registry.get(n_.get("action"), {}).get("output_fields")
                  for nid, n_ in by_id.items()}
    for nid, n in by_id.items():
        for k, v in (n.get("args") or {}).items():
            if isinstance(v, str) and "{{" in v and not _REF_RE.fullmatch(v.strip()):
                errors.append({"where": "node", "id": nid,
                               "message": f"参数 {k!r}: 模板引用须为完整值（不支持字符串内嵌拼接）"})
        for rn, rf in iter_refs(n.get("args") or {}):
            if rn not in by_id:
                errors.append({"where": "node", "id": nid,
                               "message": f"引用不存在的节点 {{{{{rn}.output}}}}"})
            elif rn == nid or nid not in reach.get(rn, set()):
                errors.append({"where": "node", "id": nid,
                               "message": f"引用 {{{{{rn}.output.{rf}}}}} 不是可达上游"})
            else:
                fields = out_fields[rn]
                if fields is not None and rf not in fields:
                    errors.append({"where": "node", "id": nid,
                                   "message": f"{rn} 输出无字段 {rf!r}（可用: {', '.join(fields)}）"})

    if len(by_id) > 0 and order is not None:
        has_incoming = {e["to"] for e in edges if e["from"] in by_id and e["to"] in by_id}
        if not [n for n in by_id if n not in has_incoming]:
            errors.append({"where": "graph", "message": "无入口节点（所有节点都有入边）"})
    return errors


def _topo_order(node_ids: list[str], adj: dict[str, list[dict]], errors: list[dict]) -> list[str] | None:
    indeg = {n: 0 for n in node_ids}
    for src, es in adj.items():
        for e in es:
            if e["to"] in indeg:
                indeg[e["to"]] += 1
    queue = [n for n, d in sorted(indeg.items()) if d == 0]
    order: list[str] = []
    while queue:
        n = queue.pop()
        order.append(n)
        for e in adj.get(n, []):
            if e["to"] in indeg:
                indeg[e["to"]] -= 1
                if indeg[e["to"]] == 0:
                    queue.append(e["to"])
    if len(order) != len(node_ids):
        cyc = sorted(set(node_ids) - set(order))
        errors.append({"where": "graph", "message": f"存在环，涉及节点: {', '.join(cyc)}"})
        return None
    return order


def _reachable_sets(by_id: dict, adj: dict[str, list[dict]]) -> dict[str, set[str]]:
    reach: dict[str, set[str]] = {}
    in_progress: set[str] = set()

    def dfs(n: str) -> set[str]:
        if n in reach or n in in_progress:  # 环上节点：部分结果即可（环本身已报错）
            return reach.get(n, set())
        in_progress.add(n)
        acc: set[str] = set()
        for e in adj.get(n, []):
            t = e["to"]
            acc.add(t)
            if t != n:
                acc |= dfs(t)
        in_progress.discard(n)
        reach[n] = acc
        return acc

    for n in by_id:
        dfs(n)
    return reach


# ── 图编译器 (ADR-0001/0004)：分层屏障 + 状态字典 ───────────────
def compile_graph(name: str, graph: dict, registry: dict[str, dict]) -> str:
    """graph → Workflow 子类源码。调用前必须 validate_graph 通过。

    发射策略（Waymark IR 仅支持 ``await self.run_action(action(...))``
    直连模式——协程变量/IfExp/嵌套函数均不支持）：

    - 运行时无条件节点（无入边、run_on_skip、或祖先链全无条件）：
      同波次内以 ``asyncio.gather`` 并行
    - 条件节点：顺序 ``if _ok / else 跳过``，语义不变
    """
    nodes = graph.get("nodes") or []
    edges = graph.get("edges") or []
    by_id = {n["id"]: n for n in nodes}
    incoming: dict[str, list[dict]] = {}
    for e in edges:
        incoming.setdefault(e["to"], []).append(e)

    def unconditional(nid: str) -> bool:
        """运行时必跑：run_on_skip，或入边链上不存在任何谓词。"""
        n = by_id[nid]
        if n.get("run_on_skip"):
            return True
        ins = incoming.get(nid, [])
        if any(e.get("condition") for e in ins):
            return False
        return all(unconditional(e["from"]) for e in ins)

    L: list[str] = []
    A = L.append
    A("import asyncio")
    A("")
    A("from waymark import RetryPolicy, Workflow")
    A("")
    A(f"class {name}(Workflow):")
    A(f'    name = "{name}"')
    A("")
    A("    async def run(self, **inputs):")
    A("        results = {}")
    A(f"        _ran = {_initial_ran(nodes)}")

    for wave in _waves(nodes, edges):
        # 安全取值块：本波次引用的上游字段 → try 下标取值，失败置 None
        seen_refs: set[tuple[str, str]] = set()
        for nid in wave:
            node = by_id[nid]
            for rn, rf in iter_refs(node.get("args") or {}):
                seen_refs.add((rn, rf))
            for e in incoming.get(nid, []):
                p = parse_predicate(e["condition"]) if e.get("condition") else None
                if p:
                    seen_refs.add((p[0], p[1]))
        for rn, rf in sorted(seen_refs):
            A("        try:")
            A(f"            _r_{rn}_{rf} = results[{rn!r}][{rf!r}]")
            A("        except Exception:")
            A(f"            _r_{rn}_{rf} = None")

        par = [nid for nid in wave if unconditional(nid)]
        seq = [nid for nid in wave if nid not in par]
        # 条件节点先顺序执行（if/else 直连 await）
        for nid in seq:
            node = by_id[nid]
            args = ", ".join(f"{k}={_value_expr(v)}" for k, v in (node.get("args") or {}).items())
            call = f"self.run_action({node['action']}({args}), retry=RetryPolicy(attempts=2, backoff_seconds=0.1))"
            A(f"        if {_ok_expr(nid, incoming.get(nid, []), by_id)}:")
            A(f"            results[{nid!r}] = await {call}")
            A(f"            _ran[{nid!r}] = True")
            A("        else:")
            A(f"            results[{nid!r}] = None")
            A(f"            _ran[{nid!r}] = False")
        # 无条件节点 gather 并行
        if par:
            coros = []
            for nid in par:
                node = by_id[nid]
                args = ", ".join(f"{k}={_value_expr(v)}" for k, v in (node.get("args") or {}).items())
                coros.append(
                    f"self.run_action({node['action']}({args}), retry=RetryPolicy(attempts=2, backoff_seconds=0.1))"
                )
            if len(coros) == 1:
                A(f"        results[{par[0]!r}] = await {coros[0]}")
                A(f"        _ran[{par[0]!r}] = True")
            else:
                packed = ", ".join(f"{nid!r}: _w[{_i}]" for _i, nid in enumerate(par))
                A(f"        _w = await asyncio.gather({', '.join(coros)}, return_exceptions=True)")
                for _i, nid in enumerate(par):
                    A(f"        results[{nid!r}] = _w[{_i}]")
                for nid in par:
                    A(f"        _ran[{nid!r}] = True")

    A("        return results")
    A("")
    return "\n".join(L)



def _ok_expr(nid: str, incoming: list[dict], by_id: dict) -> str:
    """节点触发条件表达式（屏障后求值；ADR-0004 join/run_on_skip 语义）。"""
    node = by_id[nid]
    if not incoming or bool(node.get("run_on_skip")):
        return "True"
    terms = []
    for e in incoming:
        c = _edge_cond_expr(e)
        terms.append(f"_ran.get({e['from']!r})" + (f" and ({c})" if c else ""))
    op = " or " if node.get("join", "all") == "any" else " and "
    return "(" + op.join(terms) + ")"


def _initial_ran(nodes: list[dict]) -> str:
    parts = ", ".join(f"{n['id']!r}: False" for n in nodes)
    return "{" + parts + "}"


def _waves(nodes: list[dict], edges: list[dict]) -> list[list[str]]:
    ids = [n["id"] for n in nodes]
    parents: dict[str, set[str]] = {i: set() for i in ids}
    for e in edges:
        if e["from"] in parents and e["to"] in parents:
            parents[e["to"]].add(e["from"])
    placed: set[str] = set()
    waves: list[list[str]] = []
    remaining = set(ids)
    while remaining:
        wave = sorted(n for n in remaining if parents[n] <= placed)
        if not wave:  # 环兜底（校验器已拦截）
            break
        waves.append(wave)
        placed |= set(wave)
        remaining -= set(wave)
    return waves


def _local_name(pn: str, pf: str | None) -> str:
    """引用的安全局部变量名（try 块中赋值）。"""
    return f"_r_{pn}" + (f"_{pf}" if pf else "")


def _ref_expr(pn: str, pf: str | None) -> str:
    """上游输出经 try 块预取的局部变量（Subscript 是唯一受支持取值方式）。"""
    return _local_name(pn, pf)


def _edge_cond_expr(edge: dict) -> str | None:
    """谓词 → Python 布尔表达式片段（引用上游输出变量）。None=无条件。"""
    cond = edge.get("condition")
    if not cond:
        return None
    pn, pf, op, lit = parse_predicate(cond)
    ref = _ref_expr(pn, pf)
    if op == "is_empty":
        return f"(not {ref})"
    if op == "is_true":
        return f"({ref} is True)"
    rhs = {"true": "True", "false": "False", "null": "None"}.get(lit, lit)
    if op == "in":
        return f"({ref} in {rhs})"
    if op == "not_in":
        return f"({ref} not in {rhs})"
    return f"({ref} {_OP_PY[op]} {rhs})"


def _value_expr(v: Any) -> str:
    """args 值 → Python 字面量；模板引用 → 上游取值表达式。"""
    if isinstance(v, str):
        m = _REF_RE.fullmatch(v.strip())
        if m:
            return _ref_expr(m.group(1), m.group(2))
        if "{{" in v:  # 校验器已拦截；防御性兜底
            raise ValueError(f"embedded template reference unsupported: {v!r}")
        return repr(v)
    if v is True:
        return "True"
    if v is False:
        return "False"
    if v is None:
        return "None"
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, dict):
        return "{" + ", ".join(f"{k!r}: {_value_expr(x)}" for k, x in v.items()) + "}"
    if isinstance(v, list):
        return "[" + ", ".join(_value_expr(x) for x in v) + "]"
    return repr(v)


