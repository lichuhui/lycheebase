"""DAG 校验器与编译器单元测试 (ADR-0001..0005)。"""
from lycheebase.services.workflow_dag import (
    action_registry,
    compile_graph,
    validate_graph,
)


def reg() -> dict:
    import asyncio
    return asyncio.run(action_registry())


def _g(nodes, edges):
    return {"nodes": nodes, "edges": edges}


N = {"id": "a", "action": "delay", "args": {"seconds": 1}}


def test_registry_has_actions_with_output_fields():
    r = reg()
    assert "db_query" in r
    assert "send_notification" in r
    # TypedDict 标注 → 字段级
    assert r["send_notification"]["output_fields"] == ["delivered", "user_email"]
    # 动态输出 → None
    assert r["db_query"]["output_fields"] is None
    # 参数元数据
    params = {p["name"]: p for p in r["delay"]["params"]}
    assert params["seconds"]["required"] is True


def test_valid_linear_graph_passes():
    g = _g(
        [
            {"id": "fetch", "action": "log_event",
             "args": {"event": "e", "payload": {}}},
            {"id": "notify", "action": "send_notification",
             "args": {"user_email": "{{fetch.output.logged}}",
                      "title": "t", "message": "m"}},
        ],
        [{"from": "fetch", "to": "notify"}],
    )
    assert validate_graph(g, reg()) == []
    src = compile_graph("WfTest", g, reg())
    assert "asyncio.gather" not in src  # 单链无并行
    assert "results['notify']" in src


def test_cycle_detected():
    g = _g(
        [
            {"id": "a", "action": "delay", "args": {"seconds": 1}},
            {"id": "b", "action": "delay", "args": {"seconds": 1}},
        ],
        [{"from": "a", "to": "b"}, {"from": "b", "to": "a"}],
    )
    errs = validate_graph(g, reg())
    assert any("环" in e["message"] for e in errs)


def test_reference_must_be_reachable_upstream():
    g = _g(
        [
            {"id": "a", "action": "delay", "args": {"seconds": "{{b.output.delayed}}"}},
            {"id": "b", "action": "delay", "args": {"seconds": 1}},
        ],
        [{"from": "a", "to": "b"}],  # b 是 a 的下游——a 引用 b 非法
    )
    errs = validate_graph(g, reg())
    assert any("不是可达上游" in e["message"] for e in errs)


def test_field_validated_against_typeddict():
    g = _g(
        [
            {"id": "n", "action": "send_notification",
             "args": {"user_email": "x@y.z", "title": "{{a.output.nope}}", "message": "m"}},
            {"id": "a", "action": "delay", "args": {"seconds": 1}},
        ],
        [{"from": "a", "to": "n"}],
    )
    errs = validate_graph(g, reg())
    assert any("nope" in e["message"] and "字段" in e["message"] for e in errs)


def test_predicate_format_enforced():
    g = _g(
        [N.copy(), dict(N, id="b")],
        [{"from": "a", "to": "b", "condition": "{{a.output.delayed}} ~~ 3"}],
    )
    errs = validate_graph(g, reg())
    assert any("谓词格式非法" in e["message"] for e in errs)


def test_join_any_and_run_on_skip_compile():
    g = _g(
        [
            {"id": "a", "action": "delay", "args": {"seconds": 0.01}},
            {"id": "b", "action": "delay", "args": {"seconds": 0.01}},
            {"id": "c", "action": "log_event", "join": "any",
             "args": {"event": "any-done", "payload": {}}},
        ],
        [
            {"from": "a", "to": "c"},
            {"from": "b", "to": "c", "condition": "{{b.output.delayed}} > 100"},
        ],
    )
    assert validate_graph(g, reg()) == []
    src = compile_graph("WfAnyJoin", g, reg())
    assert "results['c'] = None" in src  # 条件边不满足 → 跳过置空
    compile(src, "<gen>", "exec")  # 生成源码语法合法


def test_parallel_branches_use_gather():
    g = _g(
        [
            {"id": "root", "action": "log_event", "args": {"event": "r", "payload": {}}},
            {"id": "l", "action": "delay", "args": {"seconds": 0.01}},
            {"id": "r", "action": "delay", "args": {"seconds": 0.01}},
        ],
        [{"from": "root", "to": "l"}, {"from": "root", "to": "r"}],
    )
    assert validate_graph(g, reg()) == []
    src = compile_graph("WfPar", g, reg())
    assert "asyncio.gather(" in src and "_w[0]" in src


def test_generated_source_compiles_through_waymark_ir():
    """生成源经 waymark 真实 IR 编译（确定性 VM 的前置门槛）。"""
    from waymark import build_workflow_ir

    g = _g(
        [
            {"id": "root", "action": "log_event", "args": {"event": "r", "payload": {}}},
            {"id": "l", "action": "delay", "args": {"seconds": 0.01}},
            {"id": "r2", "action": "delay", "args": {"seconds": 0.01}},
            {"id": "end", "action": "log_event", "join": "any", "run_on_skip": True,
             "args": {"event": "{{root.output.logged}}", "payload": {}}},
        ],
        [
            {"from": "root", "to": "l"},
            {"from": "root", "to": "r2"},
            {"from": "l", "to": "end"},
            {"from": "r2", "to": "end"},
        ],
    )
    src = compile_graph("WfIrTest", g, reg())
    # 与生产 loader 一致：exec 进 lycheebase.workflows 命名空间
    # （waymark ir_builder 只认 workflow 所属模块 dir() 内的 @action）
    import linecache

    import lycheebase.workflows as wf_mod

    fname = "<userwf:test>"
    exec(compile(src, fname, "exec"), wf_mod.__dict__)
    linecache.cache[fname] = (len(src), None, src.splitlines(keepends=True), fname)
    try:
        build_workflow_ir(wf_mod.WfIrTest)  # 不抛 UnsupportedPatternError 即通过
    finally:
        del wf_mod.WfIrTest
