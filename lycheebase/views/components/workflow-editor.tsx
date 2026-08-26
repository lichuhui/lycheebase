// DAG 工作流编辑器 (ADR-0001..0007)。领域模型 ↔ ReactFlow 转换：
// domain node {id,action,args,join,run_on_skip} / edge {from,to,condition?}
import { useCallback, useEffect, useMemo, useState } from "react";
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
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { apiPost } from "../lib/api";
import { useI18n } from "../lib/i18n";

type ActionParam = { name: string; required: boolean; default: unknown };
type ActionSpec = { params: ActionParam[]; output_fields: string[] | null };
type WfNode = {
    id: string;
    action: string;
    args: Record<string, unknown>;
    join?: "all" | "any";
    run_on_skip?: boolean;
};
type WfEdge = { from: string; to: string; condition?: string };
type WfGraph = { nodes: WfNode[]; edges: WfEdge[] };
type ValidationError = { where: string; id?: string; message: string };

function toRF(graph: WfGraph): { rfNodes: RFNode[]; rfEdges: RFEdge[] } {
    // 无位置信息的节点按波次自动布点（简单分层）
    const parents: Record<string, Set<string>> = {};
    for (const e of graph.edges) {
        (parents[e.to] ??= new Set()).add(e.from);
    }
    const waves: string[][] = [];
    let placed = new Set<string>();
    let remaining = graph.nodes.map((n) => n.id);
    while (remaining.length) {
        const wave = remaining.filter(
            (id) => [...(parents[id] ?? [])].every((p) => placed.has(p)),
        );
        if (!wave.length) break;
        waves.push(wave);
        wave.forEach((id) => placed.add(id));
        remaining = remaining.filter((id) => !placed.has(id));
    }
    const pos: Record<string, { x: number; y: number }> = {};
    waves.forEach((wave, wi) => {
        wave.forEach((id, xi) => {
            pos[id] = { x: 80 + xi * 240, y: 60 + wi * 130 };
        });
    });
    return {
        rfNodes: graph.nodes.map((n) => ({
            id: n.id,
            position: pos[n.id] ?? { x: 80, y: 60 },
            data: { label: `${n.id}\n${n.action}` },
        })),
        rfEdges: graph.edges.map((e, i) => ({
            id: `e${i}_${e.from}_${e.to}`,
            source: e.from,
            target: e.to,
            animated: !!e.condition,
            label: e.condition || undefined,
        })),
    };
}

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
            const detail = await apiPost<{
                draft_graph: WfGraph | null;
                published_version: number;
                versions: { version: number }[];
            }>(`/api/v1/workflows/${name}/get`, {});
            setPublishedVersion(detail.published_version ?? 0);
            const g: WfGraph =
                detail.draft_graph ??
                (await apiPost<{ graph?: WfGraph }>(
                    `/api/v1/workflows/${name}/get`, {},
                )).graph ??
                { nodes: [], edges: [] };
            // 已发布图从版本接口拿不到时退化为空图——发布后草稿清空是正常态
            if (!detail.draft_graph) {
                const latest = await apiPost<{ versions: { version: number; graph?: WfGraph }[] }>(
                    `/api/v1/workflows/${name}/get`, {});
                void latest;
            }
            applyGraph(g);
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

    const onConnect = useCallback(
        (conn: Connection) => {
            setRfEdges((eds) => addEdge({ ...conn, animated: false }, eds));
            setTimeout(() => syncFromRF(rfNodes, rfEdges), 0);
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
        setRfNodes((ns) => ns.filter((n) => n.id !== id));
        setRfEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
    };

    const addAction = (action: string) => {
        const spec = actions[action];
        const base = action.split("_")[0];
        let id = base;
        let i = 2;
        while (graph.nodes.some((n) => n.id === id)) id = `${base}${i++}`;
        const args: Record<string, unknown> = {};
        for (const p of spec?.params ?? []) if (!p.required) continue;
        const nn: WfNode = { id, action, args, join: "all", run_on_skip: false };
        const { rfNodes: rn } = toRF({ nodes: [nn], edges: [] });
        setRfNodes((ns) => [
            ...ns,
            { ...rn[0], position: { x: 120 + Math.random() * 300, y: 120 + Math.random() * 200 } },
        ]);
        setGraph((g) => ({ ...g, nodes: [...g.nodes, nn] }));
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
                <button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={saveDraft}>
                    {t("Save Draft")}
                </button>
                <button type="button" className="btn btn-primary btn-sm rounded-xl" onClick={publish}>
                    {t("Publish")}
                </button>
                <button type="button" className="btn btn-ghost btn-sm btn-square" onClick={onClose}>
                    ✕
                </button>
            </div>
            <div className="flex flex-1 min-h-0">
                {/* 左侧：动作面板 */}
                <div className="w-48 border-e border-base-300 overflow-y-auto p-2 space-y-1">
                    <p className="text-xs opacity-50 px-1 pb-1">{t("Actions")}</p>
                    {Object.keys(actions).sort().map((a) => (
                        <button
                            key={a}
                            type="button"
                            className="btn btn-ghost btn-xs justify-start w-full rounded-lg font-mono"
                            onClick={() => addAction(a)}
                        >
                            + {a}
                        </button>
                    ))}
                </div>
                {/* 画布 */}
                <div className="flex-1 relative">
                    <ReactFlow
                        nodes={rfNodes}
                        edges={rfEdges}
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
                <div className="w-72 border-s border-base-300 overflow-y-auto p-3 space-y-3 text-sm">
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
                            <span className="text-xs font-mono">
                                {p.name}
                                {p.required ? <span className="text-error">*</span> : null}
                            </span>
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
                        <input
                            className="input input-bordered input-xs rounded-lg w-full font-mono"
                            value={
                                typeof val === "string" ? val : val === undefined ? "" : JSON.stringify(val)
                            }
                            onChange={(e) => {
                                const raw = e.target.value;
                                let parsed: unknown = raw;
                                try {
                                    parsed = JSON.parse(raw);
                                } catch { /* 保持字符串 */ }
                                onChange({ args: { ...node.args, [p.name]: parsed } });
                            }}
                        />
                    </div>
                );
            })}
            <label className="flex items-center gap-2 text-xs">
                join
                <select
                    className="select select-bordered select-xs rounded-lg"
                    value={node.join ?? "all"}
                    onChange={(e) => onChange({ join: e.target.value as "all" | "any" })}
                >
                    <option value="all">all</option>
                    <option value="any">any</option>
                </select>
            </label>
            <label className="flex items-center gap-2 text-xs">
                <input
                    type="checkbox"
                    className="checkbox checkbox-xs"
                    checked={!!node.run_on_skip}
                    onChange={(e) => onChange({ run_on_skip: e.target.checked })}
                />
                run_on_skip
            </label>
            {errors.map((e) => (
                <p key={e.message} className="text-xs text-error">{e.message}</p>
            ))}
            <button type="button" className="btn btn-error btn-outline btn-xs rounded-lg" onClick={onDelete}>
                {t("Delete node")}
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
