// 只读 DAG 运行图 (ADR-0007 里程碑 2)：toRF 布局 + 节点结果着色。
// 同步 run 的 result 为 {节点id: 输出} dict → 命中=succeeded、未命中=skipped。
import { useMemo } from "react";
import { ReactFlow, Background, Controls, type Edge as RFEdge, type Node as RFNode } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

export type WfNode = { id: string; action: string; args: Record<string, unknown>; join?: "all" | "any"; run_on_skip?: boolean };
export type WfEdge = { from: string; to: string; condition?: string };
export type WfGraph = { nodes: WfNode[]; edges: WfEdge[] };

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
    return {
      rfEdges: re,
      rfNodes: rn.map((n) => {
        const succeeded = hasResult && n.id in (result as Record<string, unknown>);
        // 命中 result = succeeded(绿)；图中存在但未命中 = skipped(灰)；有 error = failed(红)
        const style = error
          ? { border: "1.5px solid #ef4444", background: "#fef2f2" }
          : succeeded
            ? { border: "1.5px solid #16a34a", background: "#dcfce7" }
            : hasResult
              ? { border: "1.5px solid #a1a1aa", background: "#f4f4f5", opacity: 0.7 }
              : {};
        return { ...n, style };
      }),
    };
  }, [graph, result, error]);

  return (
    <div className={`${height} w-full rounded-xl border border-base-300`}>
      <ReactFlow nodes={rfNodes} edges={rfEdges} fitView nodesConnectable={false} nodesDraggable={false} elementsSelectable={!!onNodeClick} onNodeClick={onNodeClick ? (_, n) => onNodeClick(n.id) : undefined} proOptions={{ hideAttribution: true }}>
        <Background gap={16} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}