// Workflows: DAG list + invocation list (M9.5 console: search/status/paging,
// detail, JSON export, requeue).
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { FilterPanel, OP_LABELS, isNullOp, type FilterRow, type FilterField } from "../../components/filters";
import { RecordsTable } from "../../components/records-table";
import { Pagination } from "../../components/pagination";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";
import { Plus, PenLine, Play, Eye, RotateCcw } from "lucide-react";
import { WF_ICONS, wfIcon } from "../../components/wf-icons";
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
  type WfItem = { id: string; name: string; description: string | null; has_draft: boolean; published_version: number; built_in?: boolean; icon?: string | null };
    const [workflows, setWorkflows] = useState<WfItem[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
const [filters, setFilters] = useState<FilterRow[]>([]);
const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
const [filtersOpen, setFiltersOpen] = useState(false);
const wfFilterFields: FilterField[] = [
  { key: "name", label: t("Workflow name"), type: "text" },
  { key: "description", label: t("Description"), type: "text" },
];
const filtered = workflows.filter((wf) => {
  const q = search.trim().toLowerCase();
  if (q && !wf.name.toLowerCase().includes(q) && !(wf.description ?? "").toLowerCase().includes(q)) return false;
  if (filters.length) {
    return filters.every((f) => {
      if (!f.field || !f.op) return false;
      const v = f.field === "name" ? wf.name : (wf.description ?? "");
      switch (f.op) {
        case "eq": return String(v) === f.value;
        case "ne": return String(v) !== f.value;
        case "ilike": case "like": return String(v).toLowerCase().includes(String(f.value).toLowerCase());
        case "is_null": return v === null || v === ""; default: return true;
      }
    });
  }
  return true;
});
  const start = (curPage - 1) * pageSize;
const slice = filtered.slice(start, start + pageSize);
  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 600);
  };
  const [instances, setInstances] = useState<Instance[]>([]);
  const [instPage, setInstPage] = useState(1);
const [instTotal, setInstTotal] = useState(0);
const [instPageSize, setInstPageSize] = useState(20);
const instSizeRef = useRef(20);
const [instSearch, setInstSearch] = useState("");
const [instFilters, setInstFilters] = useState<FilterRow[]>([]);
const [instDraft, setInstDraft] = useState<FilterRow[]>([]);
const [instFiltersOpen, setInstFiltersOpen] = useState(false);
const instFilterFields: FilterField[] = [
  { key: "workflow_name", label: t("Workflow"), type: "text" },
  { key: "current_status", label: t("Status"), type: "text" },
];
const [instOrderBy, setInstOrderBy] = useState("");
const [instOrderDir, setInstOrderDir] = useState<"asc" | "desc">("desc");

// 调用记录列设置（pin/hide 持久化，参照 api_keys）
const INST_COLS = [
  { key: "workflow_name", label: t("Workflow"), type: "text" },
  { key: "current_status", label: t("Status"), type: "text" },
  { key: "created_at", label: t("Created"), type: "datetime" },
  { key: "inputs", label: t("Inputs"), type: "text" },
  { key: "has_error", label: t("Error"), type: "text" },
];
const loadInstCols = () => { let p: string[]=[]; let h: string[]=[]; try { p=JSON.parse(localStorage.getItem("lb_pin_wfinst") ?? "[]"); h=JSON.parse(localStorage.getItem("lb_hide_wfinst") ?? "[]"); } catch{} return INST_COLS.map((d)=>({key:d.key,label:d.label,type:d.type,visible:!h.includes(d.key),pinned:p.includes(d.key)})); };
const [instCols,setInstColsState]=useState(loadInstCols);
useEffect(()=>{ localStorage.setItem("lb_pin_wfinst",JSON.stringify(instCols.filter(c=>c.pinned).map(c=>c.key))); localStorage.setItem("lb_hide_wfinst",JSON.stringify(instCols.filter(c=>!c.visible).map(c=>c.key))); },[instCols]);
const toggleInstPin=(k:string)=>setInstColsState(cs=>cs.map(c=>c.key===k?{...c,pinned:!c.pinned}:c));
const toggleInstVisible=(k:string)=>setInstColsState(cs=>cs.map(c=>c.key===k?{...c,visible:!c.visible}:c));
const instDisplayCols=[...instCols.filter(c=>c.pinned), ...instCols.filter(c=>!c.pinned)].filter(c=>c.visible);
const [instSel, setInstSel] = useState<Set<string>>(new Set());
const [instColPanel, setInstColPanel] = useState(false);
const instRecords: any[] = instances.map((i)=>({...i, id: i.instance_id }));
const instFiltered = instRecords.filter((inst) => {
  const q = instSearch.trim().toLowerCase();
  if (q && !inst.workflow_name.toLowerCase().includes(q)) return false;
  if (instFilters.length) {
    return instFilters.every((f) => {
      if (!f.field || !f.op) return false;
      const v = f.field === "workflow_name" ? inst.workflow_name : String(inst.current_status ?? "");
      switch (f.op) {
        case "eq": return String(v) === f.value;
        case "ne": return String(v) !== f.value;
        case "ilike": case "like": return String(v).toLowerCase().includes(String(f.value).toLowerCase());
        case "is_null": return v === null || v === ""; default: return true;
      }
    });
  }
  return true;
});
const instSorted = [...instFiltered].sort((a, b) => {
  if (!instOrderBy) return 0;
  const va = a[instOrderBy] ?? ""; const vb = b[instOrderBy] ?? "";
  const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
  return instOrderDir === "asc" ? cmp : -cmp;
});
const instTotalPages = Math.max(1, Math.ceil(instFiltered.length / instPageSize));
const instSlice = instSorted.slice((instPage - 1) * instPageSize, instPage * instPageSize);
const onInstSort = (k: string) => { if (instOrderBy === k) setInstOrderDir(instOrderDir === "asc" ? "desc" : "asc"); else { setInstOrderBy(k); setInstOrderDir("asc"); } setInstPage(1); };
const pad2=(n:number)=>String(n).padStart(2,"0");
const fmtDT=(s:string)=>{const d=new Date(s); return Number.isNaN(d.getTime())?s:`${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;};
const formatInstCell=(value:unknown,_type:string,key?:string)=>{
  if(key==="workflow_name"){ const Ic=wfIcon(iconMap[String(value??"")]); return <span className="inline-flex items-center gap-1.5 font-mono text-sm"><Ic size={13} className="text-primary shrink-0" />{String(value??"")}</span>; }
  if(key==="current_status") return <Badge kind={STATUS_KIND(String(value??""))}>{String(value??"")}</Badge>;
  if(key==="created_at") return <span className="font-mono text-sm text-base-content/50 whitespace-nowrap">{fmtDT(String(value??""))}</span>;
  if(key==="inputs") return <code className="font-mono text-xs break-all line-clamp-2 max-w-32 block">{value && Object.keys(value as object).length ? JSON.stringify(value) : <span className="opacity-50">—</span>}</code>;
  if(key==="has_error") return (value as boolean) ? <Badge kind="warn">{t("error")}</Badge> : <span className="opacity-40">—</span>;
  return <span className="text-sm">{String(value??"")}</span>;
};
  const [createOpen, setCreateOpen] = useState(false);
  const [nName, setNName] = useState("");
  const [nDesc, setNDesc] = useState("");

  // 自定义动作管理（DB 注册，受限模板 sql|http）
  type CustomAction = {
    id: string; name: string; label: string | null; description: string | null;
    icon: string | null; group_name: string; kind: string;
    definition: { sql?: string; url?: string; write?: boolean; params?: { name: string; label?: string; kind?: string; required?: boolean }[] };
    enabled: boolean;
  };
  const [caOpen, setCaOpen] = useState(false);
  const [caList, setCaList] = useState<CustomAction[]>([]);
  const [caName, setCaName] = useState("");
  const [caLabel, setCaLabel] = useState("");
  const [caKind, setCaKind] = useState("sql");
  const [caSql, setCaSql] = useState("");
  const [caUrl, setCaUrl] = useState("");
  const [caParams, setCaParams] = useState("");
  const [caBusy, setCaBusy] = useState(false);
  const loadCustomActions = () => {
    apiPost<{ actions: CustomAction[] }>("/api/v1/workflow-actions/list", {})
      .then((r) => setCaList(r.actions ?? []))
      .catch((err: Error) => setError(err.message));
  };
  const openCaManager = () => { setCaOpen(true); loadCustomActions(); };
  const createCustomAction = async () => {
    if (!caName.trim()) return;
    setCaBusy(true);
    try {
      let params: CustomAction["definition"]["params"] = [];
      if (caParams.trim()) params = JSON.parse(caParams);
      const definition = caKind === "sql"
        ? { sql: caSql, write: false, params }
        : { url: caUrl, method: "GET", send_body: false, params };
      await apiPost("/api/v1/workflow-actions/create", {
        name: caName.trim(), label: caLabel.trim() || null, group_name: "自定义",
        kind: caKind, definition,
      });
      setCaName(""); setCaLabel(""); setCaSql(""); setCaUrl(""); setCaParams("");
      loadCustomActions(); load();
    } catch (err) { setError((err as Error).message); } finally { setCaBusy(false); }
  };
  const removeCustomAction = async (id: string) => {
    try {
      await apiPost("/api/v1/workflow-actions/delete", { action_id: id });
      loadCustomActions(); load();
    } catch (err) { setError((err as Error).message); }
  };
  const toggleCustomAction = async (id: string) => {
    try {
      await apiPost("/api/v1/workflow-actions/toggle", { action_id: id });
      loadCustomActions(); load();
    } catch (err) { setError((err as Error).message); }
  };
const [nIcon, setNIcon] = useState("activity");

  const createWorkflow = async () => {
    if (!nName.trim()) return;
    try {
      // 领域模型已从线性 steps 迁移到 DAG graph (ADR-0005)：空图创建，
      // 紧随其后打开编辑器编排画布
      await apiPost("/api/v1/workflows/create", {
        name: nName.trim(),
        description: nDesc.trim() || null, icon: nIcon,
      });
      const createdName = nName.trim();
      setCreateOpen(false);
      setNName("");
      setNDesc("");
setNIcon("activity");
      setEditorName(createdName);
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

const loadInstances = () => {
  // 全量拉取（管理台数据量小）→ 搜索/过滤/排序在客户端做，交互与密钥页一致
  apiPost<{ instances: Instance[]; total: number }>(
    "/api/v1/workflows/instances/list",
    { page: 1, limit: 5000 },
  )
    .then((r) => {
      setInstances(r.instances);
      setInstTotal(r.total);
      setInstPage(1);
    })
    .catch((err: Error) => setError(err.message));
};

  const iconMap = useMemo(() => Object.fromEntries(workflows.map((w) => [w.name, w.icon ?? null])), [workflows]);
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
        {},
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
<label className="input input-bordered rounded-xl flex items-center gap-2.5 w-64 shrink-0">
  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
  <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search workflows...")} aria-label={t("Search workflows...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
</label>
<div className="relative">
  <button type="button" className={`btn btn-outline rounded-xl ${filters.length ? "btn-neutral" : ""}`} title={t("Filters")} onClick={() => setFiltersOpen(!filtersOpen)}>
    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" /></svg>
    {t("Filters")}
    {filters.length ? <span className="badge badge-sm">{filters.length}</span> : null}
  </button>
  {filtersOpen ? (<FilterPanel fields={wfFilterFields} draft={draftFilters} onChange={setDraftFilters} onApply={(d) => { setFilters([...d]); setFiltersOpen(false); setCurPage(1); }} onCancel={() => setFiltersOpen(false)} />) : null}
</div>
              <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
              <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={openCaManager}>
          {t("Custom actions")}
        </button>
        <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {t("Create workflow")}
              </button>
            </>
          }>
{filters.length ? (<div className="flex items-center gap-2 flex-wrap mb-3">{filters.map((f)=>{const meta=wfFilterFields.find(x=>x.key===f.field);const opLabel=OP_LABELS[f.op]??f.op;const val=isNullOp(f.op)?"":f.value;return (<span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{meta?.label??f.field} <span className="text-primary">{opLabel}</span> {val}</span>);})}<button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={()=>setFilters([])}>{t("Clear filters")}</button></div>):null}
                        <div className="space-y-2">
              {slice.map((wf) => (
                <div className="flex items-center justify-between rounded-xl border border-base-300 px-3 py-2" key={wf.name}>
                 <div className="flex items-center min-w-0 flex-1">
                    {(() => { const Ic = wfIcon(wf.icon); return <Ic size={14} className="text-primary mr-2 shrink-0" />; })()}
                    <div className="text-left min-w-0">
                      <code className="font-mono text-sm">{wf.name}{wf.built_in ? <span className="badge badge-info badge-xs ml-2">built-in</span> : null}{wf.has_draft ? <span className="badge badge-warning badge-xs ml-2">draft</span> : null}{wf.published_version > 0 ? <span className="badge badge-ghost badge-xs ml-1">v{wf.published_version}</span> : null}</code>
                      <p className="text-xs text-base-content/50 truncate text-left">
                        {wf.description || <span className="opacity-40">—</span>}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">{!wf.built_in ? <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={() => setEditorName(wf.name)}><PenLine size={12} className="mr-1" />{t("Edit DAG")}</button> : null}<button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={() => run(wf.name)}><Play size={12} className="mr-1" />{t("Run once")}</button></div>
 </div>
 ))}
              {workflows.length === 0 ? (
                <p className="text-base-content/50">{t("No workflows registered.")}</p>
              ) : null}
            
{/* 工作流列表分页（客户端） */}
            <Pagination
              total={filtered.length}
              page={curPage}
              pageSize={pageSize}
              onPageChange={setCurPage}
              onPageSizeChange={setPageSize}
            /></div>
          </Card>

<Card title={`${t("Invocations")} (${instTotal})`}
  actions={
    <>
      <label className="input input-bordered rounded-xl flex items-center gap-2.5 w-64 shrink-0">
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
        <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search...")} aria-label={t("Search...")} value={instSearch} onChange={(e) => { setInstSearch(e.target.value); setInstPage(1); }} />
      </label>
      <div className="relative">
        <button type="button" className={`btn btn-outline rounded-xl ${instFilters.length ? "btn-neutral" : ""}`} title={t("Filters")} onClick={() => setInstFiltersOpen(!instFiltersOpen)}>
  {instFilters.length ? (<div className="flex items-center gap-2 flex-wrap mb-3">{instFilters.map((f)=>{const meta=instFilterFields.find(x=>x.key===f.field);const opLabel=OP_LABELS[f.op]??f.op;const val=isNullOp(f.op)?"":f.value;return (<span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{meta?.label??f.field} <span className="text-primary">{opLabel}</span> {val}</span>);})}<button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={()=>setInstFilters([])}>{t("Clear filters")}</button></div>):null}
          <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" /></svg>
          {t("Filters")}
          {instFilters.length ? <span className="badge badge-sm">{instFilters.length}</span> : null}
        </button>
        {instFiltersOpen ? (<FilterPanel fields={instFilterFields} draft={instDraft} onChange={setInstDraft} onApply={(d) => { setInstFilters([...d]); setInstFiltersOpen(false); setInstPage(1); }} onCancel={() => setInstFiltersOpen(false)} />) : null}
      </div>
      <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={() => loadInstances()}>
        <svg className={`w-4 h-4`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
        </svg>
      </button>
      <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={exportJson}>
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" />
        </svg>
        {t("Export JSON")}
      </button>
    </>
  }
>
<div className="overflow-x-auto">
<RecordsTable
  columns={instDisplayCols}
  records={instSlice}
  total={instFiltered.length}
  formatCell={formatInstCell}
  orderBy={instOrderBy}
  orderDir={instOrderDir}
  onSort={onInstSort}
  onTogglePin={toggleInstPin}
  selectionMode="many"
  showSelectAll={false}
  selectedIds={instSel}
  onToggleOne={(id)=>setInstSel(prev=>{const n=new Set(prev); if(n.has(id))n.delete(id); else n.add(id); return n;})}
  onToggleAll={()=>setInstSel(prev=>prev.size===instRecords.length?new Set():new Set(instRecords.map(r=>r.id)))}
  renderActions={(rec:any)=>(
    <div className="flex items-center gap-1">
      <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={() => showDetail(rec)}>
        <Eye size={12} className="mr-1" />{t("Detail")}
      </button>
      <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={() => requeue(rec)} disabled={rec.current_status === "completed"}>
        <RotateCcw size={12} className="mr-1" />{t("Requeue")}
      </button>
    </div>
  )}
  renderActionsHeader={() => (
    <div className="flex items-center justify-end gap-1.5">{t("Actions")}
      <button type="button" className="btn btn-ghost btn-xs btn-square" title={t("Column display")} onClick={() => setInstColPanel(true)}>
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M3 4.5h18M3 19.5h18" /></svg>
      </button>
    </div>
  )}
  page={instPage}
  pageSize={instPageSize}
  onPageChange={setInstPage}
  onPageSizeChange={(n) => { setInstPageSize(n); setInstPage(1); }}
/>
</div>
{instSel.size > 0 ? (<div className="flex items-center gap-3 mt-3 px-3 py-2 bg-base-200/40 border border-base-200 rounded-xl text-sm"><span className="text-base-content/70">{t("Selected {n} records", { n: instSel.size })}</span><button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={() => setInstSel(new Set())}>{t("Clear selection")}</button></div>):null}
                        {/* 调用记录真分页（offset + total） */}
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
<Modal open={instColPanel} onClose={() => setInstColPanel(false)} title={t("Column display")} footer={null}>
  <div className="grid grid-cols-2 gap-x-4 max-h-[70vh] overflow-y-auto">{instCols.map((c)=>(<div key={c.key} className="flex items-center gap-2 py-1 px-1 rounded-lg hover:bg-base-200/60"><input type="checkbox" className="checkbox checkbox-sm" aria-label={c.label} checked={c.visible} onChange={()=>toggleInstVisible(c.key)} /><span className="flex-1 text-sm truncate">{c.label}</span>{c.pinned?<span className="badge badge-xs badge-primary">{t("Pinned")}</span>:null}</div>))}</div>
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
  <Label>{t("Icon")}</Label>
  <div className="flex gap-1.5 flex-wrap">
    {Object.entries(WF_ICONS).map(([key, Ic]) => (
      <button
        key={key}
        type="button"
        aria-label={key}
        className={`btn btn-sm btn-square rounded-lg ${nIcon === key ? "btn-primary" : "btn-ghost border border-base-300"}`}
        onClick={() => setNIcon(key)}
      >
        <Ic size={16} />
      </button>
    ))}
  </div>
</div>
          <p className="text-xs opacity-60">{t("Create the workflow, then arrange its DAG in the editor.")}</p>
        </div>
      </Modal>
    
<Modal open={caOpen} onClose={() => setCaOpen(false)} title={t("Custom actions")} maxW="max-w-3xl">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="ca-name">{t("Action name")}</Label>
              <Input id="ca-name" className="input-bordered rounded-xl font-mono" placeholder="daily_digest" value={caName} onChange={(e) => setCaName(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="ca-label">{t("Label")}</Label>
              <Input id="ca-label" className="input-bordered rounded-xl" placeholder={t("Display label")} value={caLabel} onChange={(e) => setCaLabel(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>{t("Kind")}</Label>
            <select className="select select-bordered rounded-xl w-full" value={caKind} onChange={(e) => setCaKind(e.target.value)}>
              <option value="sql">SQL</option>
              <option value="http">HTTP</option>
            </select>
          </div>
          {caKind === "sql" ? (
            <div>
              <Label htmlFor="ca-sql">{t("SQL (read-only, :params not supported — use args)")}</Label>
              <textarea id="ca-sql" className="textarea textarea-bordered rounded-xl w-full font-mono text-xs" rows={4} value={caSql} onChange={(e) => setCaSql(e.target.value)} />
            </div>
          ) : (
            <div>
              <Label htmlFor="ca-url">{t("URL template")}（{"https://host/path/{param}"}）</Label>
              <Input id="ca-url" className="input-bordered rounded-xl font-mono" value={caUrl} onChange={(e) => setCaUrl(e.target.value)} />
            </div>
          )}
          <div>
            <Label htmlFor="ca-params">{t("Params (JSON array)")}</Label>
            <textarea id="ca-params" className="textarea textarea-bordered rounded-xl w-full font-mono text-xs" rows={3}
              placeholder='[{"name":"limit","label":"条数","kind":"number","default":10}]'
              value={caParams} onChange={(e) => setCaParams(e.target.value)} />
            <p className="text-[10px] opacity-50 mt-1">{t("kind: string | text | number | json | boolean")}</p>
          </div>
          <button type="button" className="btn btn-primary btn-sm rounded-xl" disabled={caBusy} onClick={createCustomAction}>
            {t("Create action")}
          </button>
          <div className="space-y-2">
            {caList.map((ca) => (
              <div key={ca.id} className="flex items-center justify-between rounded-xl border border-base-300 px-3 py-2 text-left">
                <div className="min-w-0">
                  <code className="font-mono text-sm">{ca.name}</code>
                  {ca.label ? <span className="ml-2 text-xs opacity-60">{ca.label}</span> : null}
                  <span className="badge badge-ghost badge-xs ml-2">{ca.kind}</span>
                  {!ca.enabled ? <span className="badge badge-warning badge-xs ml-1">{t("disabled")}</span> : null}
                  <p className="text-[10px] opacity-50 truncate">{ca.description || ""}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggleCustomAction(ca.id)}>{ca.enabled ? t("Disable") : t("Enable")}</button>
                  <button type="button" className="btn btn-ghost btn-sm text-error" onClick={() => removeCustomAction(ca.id)}>{t("Delete")}</button>
                </div>
              </div>
            ))}
            {caList.length === 0 ? <p className="text-sm opacity-50">{t("No custom actions yet.")}</p> : null}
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
