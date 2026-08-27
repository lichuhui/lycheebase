// Workflows: DAG list + invocation list (M9.5 console: search/status/paging,
// detail, JSON export, requeue).
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { Pagination } from "../../components/pagination";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";
const WorkflowEditor = lazy(() => import("../../components/workflow-editor").then((m) => ({ default: m.WorkflowEditor })));
const GraphView = lazy(() => import("../../components/workflow-graph").then((m) => ({ default: m.WorkflowGraphView })));

type Instance = {
  instance_id: string;
  workflow_name: string;
  inputs?: Record<string, unknown>;
  current_status: string;
  created_at: string;
  has_error: boolean;
  has_result: boolean;
};

const STATUS_KIND = (s: string): "ok" | "warn" | "info" =>
  s === "completed" || s === "success" ? "ok" : s === "failed" ? "warn" : "info";

export default function WorkflowsPage() {
  const { t } = useI18n();
    const [editorName, setEditorName] = useState<string | null>(null);
  const serverState = useServer();
  type WfItem = { id: string; name: string; description: string | null; has_draft: boolean; published_version: number; built_in?: boolean };
    const [workflows, setWorkflows] = useState<WfItem[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  const filtered = workflows.filter((wf) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return wf.name.toLowerCase().includes(q);
  });
const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const start = (curPage - 1) * pageSize;
const slice = filtered.slice(start, start + pageSize);
  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 600);
  };
  const [instances, setInstances] = useState<Instance[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [nName, setNName] = useState("");
  const [nDesc, setNDesc] = useState("");
  const [nSteps, setNSteps] = useState<{ action: string; args: string }[]>([
    { action: "log_event", args: '{"event": "event", "payload": {}}' },
  ]);
  const ACTIONS = ["log_event", "http_request", "db_query", "db_execute", "send_notification", "delay", "deliver_webhook", "record_delivery_result"];

  const createWorkflow = async () => {
    if (!nName.trim()) return;
    try {
      const steps = nSteps
        .filter((s) => s.action)
        .map((s) => {
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(s.args || "{}");
          } catch {
            args = {};
          }
          return { action: s.action, args };
        });
      await apiPost("/api/v1/workflows/create", { name: nName.trim(), description: nDesc.trim() || null, steps });
      setCreateOpen(false);
      setNName("");
      setNDesc("");
      load();
      loadInstances();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const [selected, setSelected] = useState<Instance | null>(null);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
const [runGraph, setRunGraph] = useState<{ nodes: unknown[]; edges: unknown[] } | null>(null);
  const [selNode, setSelNode] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadInstances = (cursor?: string) => {
    apiPost<{ instances: Instance[]; next_cursor: string | null }>(
      "/api/v1/workflows/instances/list",
      { status: statusFilter || undefined, cursor: cursor ?? undefined, limit: 25 },
    )
      .then((r) => {
        setInstances(cursor ? [...instances, ...r.instances] : r.instances);
        setNextCursor(r.next_cursor);
      })
      .catch((err: Error) => setError(err.message));
  };

  const load = () => {
    apiPost<{ workflows: WfItem[] }>("/api/v1/workflows/list", {})
      .then((r) => setWorkflows(r.workflows))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
    loadInstances();
    loadInstances();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // running → completed/failed 轮询（requeue 自执行异步路径，ADR-0007 M2）
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (pollTimer.current) clearInterval(pollTimer.current); }, []);
  const loadDetail = async (instance: Instance) => {
    const r = await apiPost<{ instance: Record<string, unknown> }>(
      "/api/v1/workflows/instances/detail",
      { instance_id: instance.instance_id },
    );
    setDetail(r.instance);
    if ((r.instance as { current_status?: string }).current_status === "running") {
      if (pollTimer.current) clearInterval(pollTimer.current);
      pollTimer.current = setInterval(() => {
        apiPost<{ instance: Record<string, unknown> }>(
          "/api/v1/workflows/instances/detail",
          { instance_id: instance.instance_id },
        ).then((rr) => {
          setDetail(rr.instance);
          const st = (rr.instance as { current_status?: string }).current_status;
          if (st !== "running") {
            if (pollTimer.current) clearInterval(pollTimer.current);
            pollTimer.current = null;
            loadInstances();
          }
        }).catch(() => {});
      }, 3000);
    }
  };
  const showDetail = async (instance: Instance) => {
    setSelected(instance);
    setDetail(null);
    try {
      await loadDetail(instance);
      const g = await apiPost<{ draft_graph: unknown; published_graph?: unknown }>(
        `/api/v1/workflows/${instance.workflow_name}/get`, {},
      ).catch(() => null);
      setRunGraph(((g?.draft_graph ?? g?.published_graph) as never) ?? null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const requeue = async (instance: Instance) => {
    try {
      const r = await apiPost<{ queued: boolean }>("/api/v1/workflows/instances/requeue", {
        instance_id: instance.instance_id,
      });
      setResult(`Requeued ${instance.workflow_name} (ad-hoc run scheduled)`);
      void r;
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const exportJson = async () => {
    try {
      const r = await apiPost<{ instances: Instance[]; count: number }>(
        "/api/v1/workflows/instances/export",
        { status: statusFilter || undefined },
      );
      const blob = new Blob([JSON.stringify(r.instances, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "workflow-instances.json";
      a.click();
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const run = async (name: string) => {
    setError("");
    setResult(null);
    try {
      const response = await apiPost<{ workflow: string; result: unknown }>(
        `/api/v1/workflows/${name}/run`,
        { inputs: {} },
      );
      setResult(`${response.workflow} → ${JSON.stringify(response.result)}`);
      setTimeout(loadInstances, 1500);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/workflows">
      <ErrorNote message={error} />
      {result ? (
        <div className="mb-4 rounded-box border border-success/40 bg-success/10 px-4 py-2 text-sm text-success break-all">
          {result}
        </div>
      ) : null}
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          <Card title={`${t("Workflows")} (${workflows.length})`} actions={
            <>
              <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
              <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {t("Create workflow")}
              </button>
            </>
          }>
            <div className="mb-4 flex items-center gap-2">
              <label className="input input-bordered rounded-xl flex-1 max-w-sm flex items-center gap-2.5">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/40" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                </svg>
                <input data-lb-search type="text" className="grow" placeholder={t("Search workflows...")} aria-label={t("Search workflows...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
              </label>
            </div>
                        <div className="space-y-2">
              {slice.map((wf) => (
                <div className="flex items-center justify-between rounded-xl border border-base-300 px-3 py-2" key={wf.name}>
                  <code className="font-mono text-sm">{wf.name}{wf.built_in ? <span className="badge badge-info badge-xs ml-2">built-in</span> : null}{wf.has_draft ? <span className="badge badge-warning badge-xs ml-2">draft</span> : null}{wf.published_version > 0 ? <span className="badge badge-ghost badge-xs ml-1">v{wf.published_version}</span> : null}</code>
                  <div className="flex items-center gap-1.5">{!wf.built_in ? <button type="button" className="btn btn-outline rounded-xl btn-xs" onClick={() => setEditorName(wf.name)}>{t("Edit DAG")}</button> : null}<button type="button" className="btn btn-outline rounded-xl btn-xs" onClick={() => run(wf.name)}>{t("Run once")}</button></div>
                </div>
              ))}
              {workflows.length === 0 ? (
                <p className="text-base-content/50">{t("No workflows registered.")}</p>
              ) : null}
            </div>
          </Card>

          <Card title={`${t("Invocations")} (${instances.length})`}>
            <div className="mb-4 flex items-center gap-2">
              <select aria-label={t("Invocations")}
                className="select select-bordered select-sm rounded-xl"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  loadInstances();
                }}
              >
                <option value="">{t("all statuses")}</option>
                {["queued", "running", "completed", "failed", "pending"].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={() => loadInstances()}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
                {t("Refresh")}
              </button>
              <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={exportJson}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" />
                </svg>
                {t("Export JSON")}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Workflow")}</th>
                    <th>{t("Status")}</th>
                    <th>{t("Created")}</th>
                    <th>{t("Inputs")}</th>
                    <th>{t("Error")}</th>
                    <th className="w-40"></th>
                  </tr>
                </thead>
                <tbody>
                  {instances.map((inst) => (
                    <tr key={inst.instance_id}>
                      <td>
                        <code className="font-mono text-sm">{inst.workflow_name}</code>
                      </td>
                      <td>
                        <Badge kind={STATUS_KIND(inst.current_status)}>{inst.current_status}</Badge>
                      </td>
                      <td className="font-mono text-sm text-base-content/50">{inst.created_at}</td>
                      <td>
                        <code className="font-mono text-xs break-all line-clamp-2 max-w-40 block">
                          {inst.inputs && Object.keys(inst.inputs).length
                            ? JSON.stringify(inst.inputs)
                            : <span className="opacity-50">—</span>}
                        </code>
                      </td>
                      <td>{inst.has_error ? <Badge kind="warn">{t("error")}</Badge> : "—"}</td>
                      <td>
                        <div className="flex items-center gap-1">
                          <button type="button" className="btn btn-outline rounded-xl btn-xs" onClick={() => showDetail(inst)}>
                            {t("Detail")}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline rounded-xl btn-xs"
                            onClick={() => requeue(inst)}
                            disabled={inst.current_status === "completed"}
                          >
                            {t("Requeue")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {instances.length === 0 ? (
                    <tr>
                      <td className="text-base-content/50" colSpan={5}>
                        {t("No invocations yet.")}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
                        {/* Pagination */}
<Pagination
  total={filtered.length}
  page={curPage}
  pageSize={pageSize}
  onPageChange={setCurPage}
  onPageSizeChange={setPageSize}
/>


            {nextCursor ? (
              <div className="mt-4">
                <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={() => loadInstances(nextCursor)}>
                  {t("Load more")}
                </button>
              </div>
            ) : null}
          </Card>
        </div>
      </div>

      <Modal
        open={!!selected && !!detail}
        onClose={() => setSelected(null)}
        title={selected ? `${t("Instance")} ${selected.instance_id.slice(0, 8)}…` : ""}
        subtitle={selected ? selected.workflow_name : undefined}
      >
        {detail && (detail.result || detail.error) && runGraph ? (
          <div className="mb-4">
            <Suspense fallback={<p className="text-sm opacity-60">{t("Loading graph")}…</p>}>
              <GraphView graph={runGraph as never} result={(detail.result as Record<string, unknown>) ?? undefined} error={(detail.error as string | null) ?? undefined} onNodeClick={setSelNode} />
            </Suspense>
            {selNode && detail ? (
              <div className="mt-2 rounded-xl border border-base-300 p-3 space-y-2">
                <p className="text-xs font-semibold font-mono mb-1">{selNode}</p>
                <div>
                  <p className="text-[10px] opacity-50 font-semibold">{t("Inputs")}</p>
                  <code className="font-mono text-xs break-all whitespace-pre-wrap">
                    {JSON.stringify((detail.inputs as Record<string, unknown> | null) ?? {}, null, 2)}
                  </code>
                </div>
                <div>
                  <p className="text-[10px] opacity-50 font-semibold">{t("Output")}</p>
                  <code className="font-mono text-xs break-all whitespace-pre-wrap">
                    {JSON.stringify(
                      (detail.result as Record<string, unknown> | null)?.[selNode] ??
                        (detail.error as string | null) ??
                        "-",
                      null, 2,
                    )}
                  </code>
                </div>
              </div>
            ) : null}
            <div className="mt-1 flex items-center gap-3 text-xs">
              {detail.error ? (
                <span className="badge badge-error badge-sm">failed</span>
              ) : (
                <>
                  <span className="badge badge-success badge-sm">succeeded</span>
                  <span className="badge badge-ghost badge-sm">skipped</span>
                </>
              )}
            </div>
          </div>
        ) : null}

        <div className="overflow-x-auto">
          <table className="table">
            <tbody>
              {detail
                ? Object.entries(detail).map(([key, value]) => (
                    <tr key={key}>
                      <td className="w-44 font-medium">{key}</td>
                      <td>
                        <code className="font-mono text-sm break-all">
                          {typeof value === "string" ? value : JSON.stringify(value)}
                        </code>
                      </td>
                    </tr>
                  ))
                : null}
            </tbody>
          </table>
        </div>
      </Modal>
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("Create workflow")}
        subtitle={t("Compose a workflow from built-in actions (Waymark DAG).")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-primary rounded-xl" onClick={createWorkflow} disabled={!nName.trim()}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="wf-name">{t("Workflow name")}</Label>
            <Input id="wf-name" className="input-bordered rounded-xl font-mono" placeholder="MyWorkflow" value={nName} onChange={(e) => setNName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="wf-desc">{t("Description")}</Label>
            <Input id="wf-desc" className="input-bordered rounded-xl" value={nDesc} onChange={(e) => setNDesc(e.target.value)} />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <Label>{t("Steps")}</Label>
              <button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={() => setNSteps([...nSteps, { action: "log_event", args: '{}' }])}>
                + {t("Add step")}
              </button>
            </div>
            <div className="space-y-2 mt-1">
              {nSteps.map((s, i) => (
                <div className="flex items-start gap-2" key={i}>
                  <select aria-label={t("Add step")} className="select select-bordered select-sm rounded-lg w-44 flex-none" value={s.action} onChange={(e) => setNSteps(nSteps.map((x, j) => (j === i ? { ...x, action: e.target.value } : x)))}>
                    {ACTIONS.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                  <Input className="input-bordered input-sm rounded-lg flex-1 font-mono text-xs" placeholder='{"event": "create", "payload": {}}' value={s.args} onChange={(e) => setNSteps(nSteps.map((x, j) => (j === i ? { ...x, args: e.target.value } : x)))} />
                  <button type="button" className="btn btn-ghost btn-square btn-sm" title={t("Remove")} onClick={() => setNSteps(nSteps.filter((_, j) => j !== i))}>
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>
    {editorName ? (
                <Suspense fallback={<div className="fixed inset-0 z-[90] bg-base-100 flex items-center justify-center text-sm opacity-60">{t("Loading editor")}…</div>}>
                    <WorkflowEditor name={editorName} onClose={() => { setEditorName(null); refresh(); }} />
                </Suspense>
            ) : null}
            </ConsoleShell>
  );
}
