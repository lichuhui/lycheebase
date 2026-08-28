// DAG 工作流编辑器 (ADR-0001..0007)。领域模型 ↔ ReactFlow 转换：
// domain node {id,action,args,join,run_on_skip} / edge {from,to,condition?}
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ReactFlow,
    Background,
    Controls,
    MiniMap,
    addEdge,
    useNodesState,
    useEdgesState,
    type Connection,
    type Edge as RFEdge,
    type Node as RFNode,
    type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { apiPost } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { toRF, wfNodeTypes, type WfGraph, type WfNode, type WfEdge } from "./workflow-graph";
import { actionIcon } from "./workflow-graph";
import { Undo2, Redo2, LayoutGrid, Save, Upload, X, Trash2 } from "lucide-react";

type ActionParam = {
    name: string;
    required: boolean;
    default: unknown;
    label?: string | null;
    description?: string | null;
    placeholder?: string | null;
    kind?: string | null;
};
type ActionSpec = {
    params: ActionParam[];
    output_fields: string[] | null;
    label?: string | null;
    group?: string | null;
    description?: string | null;
    custom?: boolean;
};
type ValidationError = { where: string; id?: string; message: string };

export function WorkflowEditor({ name, onClose }: { name: string; onClose: () => void }) {
    const { t } = useI18n();
    const [graph, setGraph] = useState<WfGraph>({ nodes: [], edges: [] });
    const [actions, setActions] = useState<Record<string, ActionSpec>>({});
    const [selected, setSelected] = useState<{ kind: "node" | "edge"; key: string } | null>(null);
    const [errors, setErrors] = useState<ValidationError[]>([]);
    const [status, setStatus] = useState("");
    const [publishedVersion, setPublishedVersion] = useState(0);

    // 领域模型为唯一真源；RF 状态仅承载位置/选择
    const [rfNodes, setRfNodes, onNodesChange] = useNodesState<RFNode>([]);
    const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState<RFEdge>([]);

    useEffect(() => {
        (async () => {
            try {
                const detail = await apiPost<{
                    draft_graph: WfGraph | null;
                    published_graph?: WfGraph | null;
                    published_version: number;
                }>(`/api/v1/workflows/${name}/get`, {});
                setPublishedVersion(detail.published_version ?? 0);
                const g: WfGraph =
                    detail.draft_graph ??
                    detail.published_graph ?? { nodes: [], edges: [] };
                applyGraph(g);
            } catch {
                setStatus(`{t("Workflow not found — 无 DAG 可编辑")}`);
            }
        })();
        (async () => {
            const list = await apiPost<{ actions: Record<string, ActionSpec> }>(
                "/api/v1/workflows/list", {});
            setActions(list.actions ?? {});
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [name]);

    const applyGraph = (g: WfGraph) => {
        setGraph(g);
        const { rfNodes: rn, rfEdges: re } = toRF(g);
        setRfNodes(rn);
        setRfEdges(re);
histRef.current = [];
      hIdxRef.current = -1;
      commit(rn, re);
    };

    const syncFromRF = useCallback(
        (nodes: RFNode[], edges: RFEdge[]) => {
            // RF → 领域：保序保留 args/join 等（以 graph 现值为准，只同步拓扑）
            setGraph((g) => {
                const byId = new Map(g.nodes.map((n) => [n.id, n]));
                const newNodes: WfNode[] = nodes
                    .map((n) => byId.get(n.id))
                    .filter((n): n is WfNode => !!n);
                const newEdges: WfEdge[] = edges.map((e) => ({
                    from: e.source,
                    to: e.target,
                    ...(e.label ? { condition: String(e.label) } : {}),
                }));
                return { nodes: newNodes, edges: newEdges };
            });
        },
        [],
    );

    // 面板动作拖入画布：pointer 拖放（HTML5 DnD 在画布上不可靠）
  const justDragged = useRef(false);
  const startActionDrag = (action: string, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    const ghost = document.createElement("div");
    ghost.textContent = action;
    ghost.style.cssText = "position:fixed;z-index:99;pointer-events:none;padding:2px 8px;border-radius:8px;background:var(--fallback-b2,#e5e6e6);color:var(--fallback-bc,#1f2937);font:11px ui-monospace,monospace;transform:translate(-50%,-130%);box-shadow:0 2px 8px rgba(0,0,0,.2);";
    document.body.appendChild(ghost);
    let moved = false;
    const move = (ev: PointerEvent) => {
      ghost.style.left = `${ev.clientX}px`;
      ghost.style.top = `${ev.clientY}px`;
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) moved = true;
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      ghost.remove();
      if (!moved) return;
      justDragged.current = true;
      setTimeout(() => { justDragged.current = false; }, 250);
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      if (el?.closest(".react-flow")) {
        const pos = rfInstanceRef.current?.screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
        if (pos) addAction(action, pos);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

    // 右侧面板选中 ↔ 画布节点选中态同步（ring 高亮）
  useEffect(() => {
    setRfNodes((ns) =>
      ns.map((n) => ({ ...n, selected: selected?.kind === "node" && n.id === selected.key })),
    );
  }, [selected]);

    // Escape 关闭编辑器（全屏覆盖需键盘逃生）
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

    // 撤销/重做：rf 快照历史（结构+位置；ref 存栈避免闭包陷阱）
  const histRef = useRef<{ n: RFNode[]; e: RFEdge[] }[]>([{ n: [], e: [] }]);
  const hIdxRef = useRef(0);
  const [, bumpHist] = useState(0);
  const commit = (n: RFNode[], e: RFEdge[]) => {
    histRef.current = [...histRef.current.slice(0, hIdxRef.current + 1), { n, e }];
    if (histRef.current.length > 50) histRef.current.shift();
    hIdxRef.current = histRef.current.length - 1;
    bumpHist((x) => x + 1);
  };
  const applySnap = (snap: { n: RFNode[]; e: RFEdge[] }) => {
    setRfNodes(snap.n);
    setRfEdges(snap.e);
    setTimeout(() => syncFromRF(snap.n, snap.e), 0);
  };
  const undo = () => {
    if (hIdxRef.current <= 0) return;
    hIdxRef.current -= 1;
    applySnap(histRef.current[hIdxRef.current]);
    bumpHist((x) => x + 1);
  };
  const redo = () => {
    if (hIdxRef.current >= histRef.current.length - 1) return;
    hIdxRef.current += 1;
    applySnap(histRef.current[hIdxRef.current]);
    bumpHist((x) => x + 1);
  };
    const onConnect = useCallback(
        (conn: Connection) => {
            const next = addEdge({ ...conn, animated: false }, rfEdges);
    setRfEdges(next);
    syncFromRF(rfNodes, next);
    commit(rfNodes, next);
        },
        [rfNodes, rfEdges, setRfEdges, syncFromRF],
    );

    // 拓扑变化即时回写领域模型
    useEffect(() => {
        const h = () => syncFromRF(rfNodes, rfEdges);
        // onNodesChange/onEdgesChange 触发后调用；简化：监听引用变化
        h();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rfNodes.length, rfEdges.length]);

    const selNode = selected?.kind === "node"
        ? graph.nodes.find((n) => n.id === selected.key)
        : undefined;
    const selEdgeIdx = selected?.kind === "edge"
        ? graph.edges.findIndex((e) => `${e.from}->${e.to}` === selected.key)
        : -1;
    const selEdge = selEdgeIdx >= 0 ? graph.edges[selEdgeIdx] : undefined;

    const updateNode = (id: string, patch: Partial<WfNode>) => {
        setGraph((g) => ({
            ...g,
            nodes: g.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
        }));
    };
    const deleteNode = (id: string) => {
        setGraph((g) => ({
            nodes: g.nodes.filter((n) => n.id !== id),
            edges: g.edges.filter((e) => e.from !== id && e.to !== id),
        }));
        setSelected(null);
        const nn = rfNodes.filter((n) => n.id !== id);
    const ne = rfEdges.filter((e) => e.source !== id && e.target !== id);
    setRfNodes(nn);
    setRfEdges(ne);
    commit(nn, ne);
    };

    const addAction = (action: string, at?: { x: number; y: number }) => {
        const spec = actions[action];
        const base = action.split("_")[0];
        let id = base;
        let i = 2;
        while (graph.nodes.some((n) => n.id === id)) id = `${base}${i++}`;
        const args: Record<string, unknown> = {};
        for (const p of spec?.params ?? []) if (!p.required) continue;
        const nn: WfNode = { id, action, args, join: "all", run_on_skip: false };
        const { rfNodes: rn } = toRF({ nodes: [nn], edges: [] });
        const rfNext = [...rfNodes, {
      ...rn[0],
      position: at ?? { x: 120 + Math.random() * 300, y: 120 + Math.random() * 200 },
    }  ];
    setRfNodes(rfNext);
    commit(rfNext, rfEdges);
        setGraph((g) => ({ ...g, nodes: [...g.nodes, nn] }));
  setSelected({ kind: "node", key: id }); // 新节点自动打开右侧属性面板
    };

    // 面板动作拖放到画布（坐标经 screenToFlowPosition 换算）
    const rfInstanceRef = useRef<ReactFlowInstance | null>(null);
    const rfInstance = {
        screenToFlowPosition: ((p: { x: number; y: number }) =>
            rfInstanceRef.current?.screenToFlowPosition(p) ?? p) as (p: { x: number; y: number }) => { x: number; y: number },
    };
    const onCanvasDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
    };
    const onCanvasDrop = (e: React.DragEvent) => {
        e.preventDefault();
        const action = e.dataTransfer.getData("application/lycheebase-action");
        if (!action) return;
        addAction(action, rfInstance.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
    };

    // 自动排版：按 DAG 波次分层重布（与 toRF 布局一致）
  const autoLayout = () => {
    const { rfNodes: rn } = toRF(graph);
    const nn = rfNodes.map((n) => ({ ...n, position: rn.find((r) => r.id === n.id)?.position ?? n.position }));
    setRfNodes(nn);
    commit(nn, rfEdges);
  };

  const saveDraft = async () => {
        try {
            await apiPost(`/api/v1/workflows/${name}/draft`, { graph });
            setStatus("草稿已保存");
            setErrors([]);
        } catch (err) {
            setStatus(`保存失败：${(err as Error).message}`);
        }
    };
    const publish = async () => {
        try {
            const r = await apiPost<{ version: number }>(
                `/api/v1/workflows/${name}/publish`, { graph });
            setPublishedVersion(r.version);
            setErrors([]);
            setStatus(`已发布 v${r.version}`);
        } catch (err) {
            const detail = (err as Error & { body?: { errors?: ValidationError[] } }).body
                ?.errors;
            if (Array.isArray(detail)) {
                setErrors(detail);
                setStatus("校验失败（见红框标注）");
            } else {
                setStatus(`发布失败：${(err as Error).message}`);
            }
        }
    };

    const errFor = (where: string, id?: string) =>
        errors.find((e) => e.where === where && (!id || e.id === id));

    const upstreamOptions = useMemo(() => {
        if (!selNode) return [];
        // 可达上游：简化为全部其他节点（校验器兜底可达性检查）
        return graph.nodes
            .filter((n) => n.id !== selNode.id)
            .flatMap((n) => {
                const fields = actions[n.action]?.output_fields;
                if (!fields) return [{ node: n.id, field: "" }];
                return fields.map((f) => ({ node: n.id, field: f }));
            });
    }, [graph.nodes, selNode, actions]);

    const insertRef = (argKey: string, node: string, field: string) => {
        if (!selNode) return;
        const ref = field ? `{{${node}.output.${field}}}` : `{{${node}.output}}`;
        updateNode(selNode.id, {
            args: { ...selNode.args, [argKey]: ref },
        });
    };

    return (
        <div className="fixed inset-0 z-[90] bg-base-100 flex flex-col">
            <div className="flex items-center gap-3 px-4 h-12 border-b border-base-300">
                <span className="font-semibold text-sm">
                    {t("Workflow Editor")} · {name}
                </span>
                <span className="text-xs opacity-50">v{publishedVersion}</span>
                <div className="flex-1" />
                {status && <span className="text-xs text-error">{status}</span>}
                <button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={autoLayout}>
            <LayoutGrid size={14} className="mr-1" />{t("Auto layout")}
          </button>
          <button type="button" className="btn btn-ghost btn-sm rounded-xl" disabled={hIdxRef.current <= 0} onClick={undo}>
            <Undo2 size={14} className="mr-1" />{t("Undo")}
          </button>
          <button type="button" className="btn btn-ghost btn-sm rounded-xl" disabled={hIdxRef.current >= histRef.current.length - 1} onClick={redo}>
            <Redo2 size={14} className="mr-1" />{t("Redo")}
          </button>
          <button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={saveDraft}>
                    <Save size={14} className="mr-1" />{t("Save Draft")}
                </button>
                <button type="button" className="btn btn-primary btn-sm rounded-xl" onClick={publish}>
                    <Upload size={14} className="mr-1" />{t("Publish")}
                </button>
                <button type="button" className="btn btn-ghost btn-sm btn-square" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
            </div>
            <div className="flex flex-1 min-h-0">
                {/* 左侧：动作面板 */}
                <div className="w-48 border-e border-base-300 overflow-y-auto p-2 space-y-1 hidden lg:block">
                    <p className="text-xs opacity-50 px-1 pb-1">{t("Actions")}</p>
        <div>
          {(() => {
            const groups = new Map<string, string[]>();
            Object.keys(actions).sort().forEach((a) => {
              const g = actions[a]?.group || "其他";
              if (!groups.has(g)) groups.set(g, []);
              groups.get(g)!.push(a);
            });
            return [...groups.entries()].map(([g, names]) => (
              <div key={g} className="mb-2">
                <p className="text-[10px] uppercase tracking-wider opacity-50 px-1 pb-1">{g}</p>
                <div className="grid grid-cols-2 gap-1.5 px-0.5">
                  {names.map((a) => {
                    const Ic = actionIcon(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        title={actions[a]?.description || a}
                        className="flex flex-col items-center gap-1 rounded-lg border border-base-300 bg-base-100 p-2 cursor-grab hover:bg-base-200 active:scale-95 transition"
                        onPointerDown={(e) => startActionDrag(a, e)}
                        onClick={() => { if (!justDragged.current) addAction(a); }}
                      >
                        <Ic size={20} className="text-primary shrink-0" />
                        <span className="text-[10px] font-medium text-base-content/80 truncate w-full text-center leading-tight">{actions[a]?.label || a}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ));
          })()}
        </div></div>
                {/* 画布 */}
                <div className="flex-1 relative">
                    <ReactFlow
                            nodeTypes={wfNodeTypes}
                        nodes={rfNodes}
                        edges={rfEdges}
                        onInit={(i) => { rfInstanceRef.current = i; }}
                        onNodeDragStop={() => commit(rfNodes, rfEdges)}
                        onNodesChange={(c) => { onNodesChange(c); }}
                        onEdgesChange={(c) => { onEdgesChange(c); }}
                        onNodeClick={(_, n) => setSelected({ kind: "node", key: n.id })}
                        onEdgeClick={(_, e) =>
                            setSelected({ kind: "edge", key: `${e.source}->${e.target}` })}
                        onConnect={onConnect}
                        fitView
                    >
                        <Background />
                        <Controls />
                        <MiniMap />
                    </ReactFlow>
                </div>
                {/* 右侧：属性面板 */}
                <div className="w-72 border-s border-base-300 overflow-y-auto p-3 space-y-3 text-sm hidden md:block">
                    {!selNode && !selEdge && (
                        <p className="opacity-50 text-xs">{t("Select a node or edge")}</p>
                    )}
                    {selNode && (
                        <NodePanel
                            node={selNode}
                            actions={actions}
                            upstream={upstreamOptions}
                            errors={errors.filter(
                                (e) => e.where === "node" && e.id === selNode.id)}
                            onChange={(patch) => updateNode(selNode.id, patch)}
                            onDelete={() => deleteNode(selNode.id)}
                            onInsertRef={insertRef}
                        />
                    )}
                    {selEdge && (
                        <EdgePanel
                            edge={selEdge}
                            error={errFor("edge", `${selEdge.from}->${selEdge.to}`)}
                            onChange={(condition) => {
                                setGraph((g) => ({
                                    ...g,
                                    edges: g.edges.map((e, idx) =>
                                        idx === selEdgeIdx
                                            ? { ...e, ...(condition ? { condition } : { condition: undefined }) }
                                            : e,
                                    ),
                                }));
                            }}
                        />
                    )}
                </div>
            </div>
        </div>

    );
}

function NodePanel({
    node, actions, upstream, errors, onChange, onDelete, onInsertRef,
}: {
    node: WfNode;
    actions: Record<string, ActionSpec>;
    upstream: { node: string; field: string }[];
    errors: ValidationError[];
    onChange: (patch: Partial<WfNode>) => void;
    onDelete: () => void;
    onInsertRef: (argKey: string, node: string, field: string) => void;
}) {
    const { t } = useI18n();
    const spec = actions[node.action];
    return (
        <>
            <label className="block text-xs opacity-50">{t("node_id")}</label>
            <input
                className="input input-bordered input-sm rounded-lg w-full font-mono"
                value={node.id}
                onChange={(e) => onChange({ id: e.target.value })}
            />
            <p className="text-xs font-mono opacity-70">{node.action}</p>
            {(spec?.params ?? []).map((p) => {
                const val = node.args[p.name];
                return (
                    <div key={p.name} className="space-y-0.5">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium">
                                {p.label || p.name}
                                {p.required ? <span className="text-error">*</span> : null}
                                {p.label ? <span className="ml-1 font-mono text-[9px] opacity-50">{p.name}</span> : null}
                            </span>
                        {p.description ? <p className="text-[9px] opacity-50 leading-tight">{p.description}</p> : null}
                            <details className="dropdown dropdown-end">
                                <summary className="btn btn-ghost btn-xs">{"{x}"}</summary>
                                <ul className="dropdown-content menu bg-base-200 rounded-box w-56 max-h-52 overflow-y-auto text-xs z-10">
                                    {upstream.length === 0 ? (
                                        <li className="disabled"><a>{t("No upstream")}</a></li>
                                    ) : upstream.map((u) => (
                                        <li key={`${u.node}.${u.field}`}>
                                            <a onClick={() => onInsertRef(p.name, u.node, u.field)}>
                                                {`{{${u.node}.output${u.field ? "." + u.field : ""}}}`}
                                            </a>
                                        </li>
                                    ))}
                                </ul>
                            </details>
                        </div>
                        {p.kind === "boolean" ? (
                            <input
                                type="checkbox"
                                className="checkbox checkbox-sm"
                                checked={!!val}
                                onChange={(e) => onChange({ args: {...node.args, [p.name]: e.target.checked } })}
                            />
                        ) : p.kind === "number" ? (
                            <input
                                type="number"
                                className="input input-bordered input-sm rounded-lg w-full font-mono"
                                placeholder={p.placeholder || undefined}
                                value={typeof val === "number" ? val : ""}
                                onChange={(e) => onChange({ args: {...node.args, [p.name]: e.target.value === "" ? undefined : Number(e.target.value) } })}
                            />
                        ) : p.kind === "json" || p.kind === "text" ? (
                            <textarea
                                className="textarea textarea-bordered rounded-lg w-full font-mono text-xs"
                                rows={p.kind === "json" ? 3 : 2}
                                placeholder={p.placeholder || undefined}
                                value={typeof val === "string" ? val : val === undefined || val === null ? "" : JSON.stringify(val)}
                                onChange={(e) => {
                                    const raw = e.target.value;
                                    if (p.kind === "json") {
                                        let parsed: unknown = raw;
                                        try { parsed = JSON.parse(raw); } catch { /* 保持字符串 */ }
                                        onChange({ args: {...node.args, [p.name]: parsed } });
                                    } else {
                                        onChange({ args: {...node.args, [p.name]: raw } });
                                    }
                                }}
                            />
                        ) : (
                            <input
                                className="input input-bordered input-sm rounded-lg w-full font-mono"
                                placeholder={p.placeholder || undefined}
                                value={typeof val === "string" ? val : val === undefined || val === null ? "" : JSON.stringify(val)}
                                onChange={(e) => {
                                    const raw = e.target.value;
                                    let parsed: unknown = raw;
                                    try { const j = JSON.parse(raw); if (typeof j !== "string") parsed = j; } catch { /* 保持字符串 */ }
                                    onChange({ args: {...node.args, [p.name]: parsed } });
                                }}
                            />
                        )}
                    </div>
                );
            })}
            <label className="flex items-center gap-2 text-xs">
            {t("Join")}:
                <select
                    className="select select-bordered select-xs rounded-lg"
                    value={node.join ?? "all"}
                    onChange={(e) => onChange({ join: e.target.value as "all" | "any" })}
                >
                    <option value="all">{t("all")}</option>
                    <option value="any">{t("any")}</option>
                </select>
            </label>
            <label className="flex items-center gap-2 text-xs">
                <input
                    type="checkbox"
                    className="checkbox checkbox-xs"
                    checked={!!node.run_on_skip}
                    onChange={(e) => onChange({ run_on_skip: e.target.checked })}
                />
                {t("run_on_skip")}
            </label>
            {errors.map((e) => (
                <p key={e.message} className="text-xs text-error">{e.message}</p>
            ))}
            <button type="button" className="btn btn-error btn-outline btn-xs rounded-lg" onClick={onDelete}>
                <Trash2 size={12} className="mr-1" />{t("Delete node")}
            </button>
        </>
    );
}

function EdgePanel({
    edge, error, onChange,
}: {
    edge: WfEdge;
    error?: ValidationError;
    onChange: (condition: string | undefined) => void;
}) {
    const { t } = useI18n();
    const p = edge.condition ? parseCond(edge.condition) : null;
    const set = (n?: string, f?: string, op?: string, lit?: string) => {
        if (!n || !f || !op) {
            onChange(undefined);
            return;
        }
        onChange(`{{${n}.output.${f}}} ${op} ${lit}`);
    };
    return (
        <>
            <p className="text-xs font-mono">{edge.from + " \u2192 " + edge.to}</p>
            <p className="text-xs opacity-50">{t("Condition (empty = always)")}</p>
            <div className="grid grid-cols-1 gap-1">
                <input
                    className="input input-bordered input-xs rounded-lg font-mono"
                    placeholder="node"
                    defaultValue={p?.[0] ?? ""}
                    onBlur={(e) => set(e.target.value, p?.[1], p?.[2], p?.[3])}
                />
                <select
                    className="select select-bordered select-xs rounded-lg"
                    value={p?.[2] ?? ""}
                    onChange={(e) => set(p?.[0], p?.[1], e.target.value, p?.[3] ?? "true")}
                >
                    <option value="">(无条件)</option>
                    {["==", "!=", ">", "<", ">=", "<=", "in", "not_in", "is_empty", "is_true"].map((o) => (
                        <option key={o}>{o}</option>
                    ))}
                </select>
                <input
                    className="input input-bordered input-xs rounded-lg font-mono"
                    placeholder={'300 | true | "x"'}
                    defaultValue={p?.[3] ?? ""}
                    onBlur={(e) => set(p?.[0], p?.[1], p?.[2], e.target.value)}
                />
            </div>
            {error && <p className="text-xs text-error">{error.message}</p>}
        </>
    );
}

function parseCond(c: string): [string, string, string, string] | null {
    const m = c.match(/^\s*\{\{\s*(\w+)\.output\.(\w+)\s*\}\}\s*(==|!=|>=|<=|>|<|in|not_in|is_empty|is_true)\s*(.+?)\s*$/);
    return m ? [m[1], m[2], m[3], m[4]] : null;
}
