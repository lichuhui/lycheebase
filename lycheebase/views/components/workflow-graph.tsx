// 只读 DAG 运行图（状态色用 DESIGN.md 令牌 success-mint/error-coral + alpha 底，暗色友好） (ADR-0007 里程碑 2)：toRF 布局 + 节点结果着色。
// 同步 run 的 result 为 {节点id: 输出} dict → 命中=succeeded、未命中=skipped。
import { useMemo, type CSSProperties } from "react";
import { ReactFlow, Background, Controls, Handle, Position, MarkerType, type Edge as RFEdge, type NodeProps as RFNodeProps, type Node as RFNode } from "@xyflow/react";
import { WF_ICONS } from "./wf-icons";
import { useI18n } from "../lib/i18n";
import "@xyflow/react/dist/style.css";

export type WfNode = { id: string; action: string; args: Record<string, unknown>; join?: "all" | "any"; run_on_skip?: boolean };
export type WfEdge = { from: string; to: string; condition?: string };
export type WfGraph = { nodes: WfNode[]; edges: WfEdge[] };

// 动作类型 → 图标（关键词粗匹配，未命中用 Activity）
export function actionIcon(action: string) {
  const a = action.toLowerCase();
  if (a.includes("delay") || a.includes("wait") || a.includes("sleep")) return WF_ICONS.clock;
  if (a.includes("db") || a.includes("query") || a.includes("sql")) return WF_ICONS.db;
  if (a.includes("mail") || a.includes("email") || a.includes("notify")) return WF_ICONS.mail;
  if (a.includes("http") || a.includes("webhook") || a.includes("fetch")) return WF_ICONS.globe;
  if (a.includes("branch") || a.includes("condition") || a.includes("if")) return WF_ICONS.branch;
  if (a.includes("transform") || a.includes("map")) return WF_ICONS.repeat;
  if (a.includes("summar") || a.includes("ai") || a.includes("llm") || a.includes("gpt")) return WF_ICONS.sparkles;
  return WF_ICONS.activity;
}

// DAG 节点卡：输入锚点=左侧(蓝)、输出锚点=右侧(紫)，带标签；状态着色经 data.style
export function WfNodeCard({ data, selected }: RFNodeProps) {
  const { t } = useI18n();
  const [id, action] = String((data as { label?: string }).label ?? "").split("\n");
  return (
    <div
      className={`relative rounded-lg border bg-base-100 shadow-sm px-3 py-2 min-w-[150px] ${
        selected ? "border-primary ring-2 ring-primary/30" : "border-base-300"
      }`}
      style={(data as { style?: CSSProperties }).style}
    >
      <Handle
        type="target"
        position={Position.Left}
        id="in" aria-label={`${t("Input")} handle`}
        className="h-9! w-4! flex items-center justify-center rounded! bg-primary! border-base-100!"
      >
        <span className="pointer-events-none text-[9px] font-medium leading-none text-white" style={{ writingMode: "vertical-rl" }}>
          {t("Input")}
        </span>
      </Handle>
      <Handle
        type="source"
        position={Position.Right}
        id="out" aria-label={`${t("Output")} handle`}
        className="h-9! w-4! flex items-center justify-center rounded! bg-secondary! border-base-100!"
      >
        <span className="pointer-events-none text-[9px] font-medium leading-none text-white" style={{ writingMode: "vertical-rl" }}>
          {t("Output")}
        </span>
      </Handle>
            <div className="mt-1 flex items-center gap-1 text-[10px] font-mono text-base-content/70 leading-tight">
        {(() => { const Ic = actionIcon(action ?? ""); return <Ic size={12} className="text-primary shrink-0" />; })()}
        <span>{action}</span>
      </div>
      <div className="mt-0.5 text-center text-xs font-semibold leading-tight">{id}</div>

    </div>
  );
}
export const wfNodeTypes = { wf: WfNodeCard };

// 无位置信息的节点按波次自动布点（简单分层）——与编辑器共用同一布局
export function toRF(graph: WfGraph): { rfNodes: RFNode[]; rfEdges: RFEdge[] } {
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
      type: "wf",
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
      markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: "#a1a1aa" },
    })),
  };
}

export function WorkflowGraphView({
  graph,
  result,
  error,
  height = "h-80",
  onNodeClick,
}: {
  graph: WfGraph;
  result?: Record<string, unknown> | null;
  error?: string | null;
  height?: string;
  onNodeClick?: (id: string) => void;
}) {
  const { rfNodes, rfEdges } = useMemo(() => {
    const { rfNodes: rn, rfEdges: re } = toRF(graph);
    const hasResult = !!result && !error;
    const res = (result ?? {}) as Record<string, unknown>;
    // 条件边判定：起点执行→目标执行=passed(绿)，起点执行→目标跳过=not_passed(红虚)，
    // 起点未执行=unknown(灰)；无条件边同判（正常恒 passed）
    const statusedEdges: RFEdge[] = re.map((e) => {
      const cond = !!e.label;
      const fromRan = hasResult && res[e.source] != null;
      const toRan = hasResult && res[e.target] != null;
      const st = error
        ? "error"
        : !fromRan
          ? "unknown"
          : toRan
            ? "passed"
            : "not_passed";
      const base: RFEdge = { ...e };
      if (st === "passed" && cond) {
        base.style = { stroke: "#36d399", strokeWidth: 2 };
        base.markerEnd = { type: MarkerType.ArrowClosed, width: 14, height: 14, color: "#36d399" };
        base.label = `${e.label} ✓`;
      } else if (st === "not_passed") {
        base.style = { stroke: "#f87272", strokeWidth: 1.5, strokeDasharray: "5 4" };
        base.markerEnd = { type: MarkerType.ArrowClosed, width: 14, height: 14, color: "#f87272" };
        base.label = `${e.label ?? String(e.source) + "→" + String(e.target)} ✗`;
      } else if (st === "unknown") {
        base.style = { stroke: "#a1a1aa", opacity: 0.4 };
      }
      return base;
    });
    return {
      rfEdges: statusedEdges,
      rfNodes: rn.map((n) => {
        const succeeded = hasResult && (result as Record<string, unknown>)[n.id] != null;
        // 命中 result = succeeded(绿)；图中存在但未命中 = skipped(灰)；有 error = failed(红)
        const style = error
          ? { border: "1.5px solid #f87272", background: "rgba(248, 114, 114, 0.15)" }
          : succeeded
            ? { border: "1.5px solid #36d399", background: "rgba(54, 211, 153, 0.15)" }
            : hasResult
              ? { border: "1.5px solid #a1a1aa", background: "rgba(148, 163, 184, 0.15)", opacity: 0.7 }
              : {};
        return {...n, data: {...n.data, style } };
      }),
    };
  }, [graph, result, error]);

  return (
    <div className={`${height} w-full rounded-xl border border-base-300`}>
      <ReactFlow nodeTypes={wfNodeTypes} nodes={rfNodes} edges={rfEdges} fitView nodesConnectable={false} nodesDraggable={false} elementsSelectable={!!onNodeClick} onNodeClick={onNodeClick ? (_, n) => onNodeClick(n.id) : undefined} proOptions={{ hideAttribution: true }}>
        <Background gap={16} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}