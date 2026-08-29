// Scheduled tasks: Waymark cron schedules (PRD M4/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal, confirmDialog } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { FilterPanel, OP_LABELS, isNullOp, type FilterRow, type FilterField } from "../../components/filters";
import { RecordsTable } from "../../components/records-table";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Schedule = {
  id: string;
  workflow_name: string;
  schedule_name: string;
  cron_expression: string;
  is_enabled: boolean;
  status?: string;
  next_run_at?: string | null;
  last_run_at?: string | null;
};

export default function ScheduledTasksPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);

  // 列设置 + 过滤器 + 排序（参照密钥页/工作流页）
  const SCH_COLS = [
    { key: "workflow_name", label: t("Workflow"), type: "text" },
    { key: "schedule_name", label: t("Schedule"), type: "text" },
    { key: "cron_expression", label: t("Cron"), type: "text" },
    { key: "status", label: t("Status"), type: "text" },
    { key: "next_run_at", label: t("Next run"), type: "datetime" },
  ];
  const loadCols = () => { let p: string[]=[]; let h: string[]=[]; try { p=JSON.parse(localStorage.getItem("lb_pin_scheds") ?? "[]"); h=JSON.parse(localStorage.getItem("lb_hide_scheds") ?? "[]"); } catch{} return SCH_COLS.map((d)=>({key:d.key,label:d.label,type:d.type,visible:!h.includes(d.key),pinned:p.includes(d.key)})); };
  const [cols,setColsState]=useState(loadCols);
  useEffect(()=>{ localStorage.setItem("lb_pin_scheds",JSON.stringify(cols.filter(c=>c.pinned).map(c=>c.key))); localStorage.setItem("lb_hide_scheds",JSON.stringify(cols.filter(c=>!c.visible).map(c=>c.key))); },[cols]);
  const togglePin=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,pinned:!c.pinned}:c));
  const toggleVisible=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,visible:!c.visible}:c));
  const displayCols=[...cols.filter(c=>c.pinned), ...cols.filter(c=>!c.pinned)].filter(c=>c.visible);
  const [colPanel, setColPanel] = useState(false);
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterableFields: FilterField[] = [
    { key: "schedule_name", label: t("Schedule"), type: "text" },
    { key: "workflow_name", label: t("Workflow"), type: "text" },
    { key: "cron_expression", label: t("Cron"), type: "text" },
    { key: "status", label: t("Status"), type: "text" },
  ];
  const [orderBy, setOrderBy] = useState("");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const fmtDT = (s: string) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? s : `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; };
  const filterPass = (rec: Schedule, field: string | undefined) => { if (!field) return ""; const v = field === "status" ? (rec.status ?? (rec.is_enabled ? "active" : "paused")) : (rec as never as Record<string, unknown>)[field]; return String(v ?? ""); };
const filtered = schedules.filter((schedule_) => {
  const q = search.trim().toLowerCase();
  if (q && !(schedule_.schedule_name ?? "").toLowerCase().includes(q) && !(schedule_.workflow_name ?? "").toLowerCase().includes(q)) return false;
  if (filters.length) {
    return filters.every((f) => {
      if (!f.field || !f.op) return false;
      return filterPass(schedule_, f.field);
    });
  }
  return true;
});
const sorted = [...filtered].sort((a, b) => {
  if (!orderBy) return 0;
  const cmp = filterPass(a, orderBy).localeCompare(filterPass(b, orderBy));
  return orderDir === "asc" ? cmp : -cmp;
});
const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const start = (curPage - 1) * pageSize;
const slice = sorted.slice(start, start + pageSize);
  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 600);
  };
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [workflowNames, setWorkflowNames] = useState<string[]>([]);
  const [nWorkflow, setNWorkflow] = useState("");
  const [nName, setNName] = useState("");
  const [nCron, setNCron] = useState("0 * * * *");

  const createSchedule = async () => {
    if (!nWorkflow || !nName.trim()) return;
    try {
      await apiPost("/api/v1/schedules/create", { workflow: nWorkflow, schedule_name: nName.trim(), schedule: nCron });
      setCreateOpen(false);
      setNName("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    apiPost<{ workflows: { name: string; built_in?: boolean }[] }>("/api/v1/workflows/list", {})
      .then((r) => setWorkflowNames((r.workflows ?? []).filter((w) => !w.built_in).map((w) => w.name)))
      .catch(() => {});
  }, []);

  const load = () => {
    apiPost<{ schedules: Schedule[] }>("/api/v1/schedules/list", {})
      .then((r) => setSchedules(r.schedules ?? []))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(load, []);

  const pause = async (s: Schedule) => {
    try {
      await apiPost("/api/v1/schedules/pause", {
        workflow: s.workflow_name,
        schedule_name: s.schedule_name,
      });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const resume = async (s: Schedule) => {
    try {
      await apiPost("/api/v1/schedules/resume", {
        workflow: s.workflow_name,
        schedule_name: s.schedule_name,
      });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const runNow = async (s: Schedule) => {
    try {
      await apiPost("/api/v1/schedules/run", {
        workflow: s.workflow_name,
        schedule_name: s.schedule_name,
      });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const remove = async (s: Schedule) => {
    if (!(await confirmDialog(t('Delete schedule "{name}"?', { name: s.schedule_name })))) return;
    try {
      await apiPost("/api/v1/schedules/delete", {
        workflow: s.workflow_name,
        schedule_name: s.schedule_name,
      });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/scheduled_tasks">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card title={`${t("Cron schedules")} (${schedules.length})`} actions={
            <>
<label className="input input-bordered rounded-xl flex items-center gap-2.5 w-64 shrink-0">
  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
  <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search schedules...")} aria-label={t("Search schedules...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
</label>
<div className="relative">
  <button type="button" className={`btn btn-outline rounded-xl ${filters.length ? "btn-neutral" : ""}`} title={t("Filters")} onClick={() => setFiltersOpen(!filtersOpen)}>
    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" /></svg>
    {t("Filters")}
    {filters.length ? <span className="badge badge-sm">{filters.length}</span> : null}
  </button>
  {filtersOpen ? (<FilterPanel fields={filterableFields} draft={draftFilters} onChange={setDraftFilters} onApply={(d) => { setFilters([...d]); setFiltersOpen(false); setCurPage(1); }} onCancel={() => setFiltersOpen(false)} />) : null}
</div>
              <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
              <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {t("Create schedule")}
              </button>
            </>
          }>
{filters.length ? (<div className="flex items-center gap-2 flex-wrap mb-3">{filters.map((f)=>{const meta=filterableFields.find(x=>x.key===f.field);const opLabel=OP_LABELS[f.op]??f.op;const val=isNullOp(f.op)?"":f.value;return (<span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{meta?.label??f.field} <span className="text-primary">{opLabel}</span> {val}</span>);})}<button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={()=>setFilters([])}>{t("Clear filters")}</button></div>):null}
<div className="overflow-x-auto">
<RecordsTable
  columns={displayCols}
  records={slice}
  total={filtered.length}
  formatCell={(value: unknown, _type: string, key?: string, rec?: any) => {
    if (key === "workflow_name") return <code className="font-mono text-sm">{String(value ?? "")}</code>;
    if (key === "schedule_name") return <span className="text-sm">{String(value ?? "")}</span>;
    if (key === "cron_expression") return <code className="font-mono text-sm">{String(value ?? "")}</code>;
    if (key === "status") return String(value ?? "") === "active" ? <Badge kind="ok">{t("enabled")}</Badge> : <Badge kind="warn">{t("paused")}</Badge>;
    if (key === "next_run_at") return (
      <span className="text-xs whitespace-nowrap">
        {value ? fmtDT(String(value)) : <span className="opacity-50">—</span>}
        {rec?.last_run_at ? <div className="opacity-50">{t("Last")}: {fmtDT(String(rec.last_run_at))}</div> : null}
      </span>
    );
    return <span className="text-sm">{String(value ?? "")}</span>;
  }}
  orderBy={orderBy}
  orderDir={orderDir}
  onSort={(k) => { if (orderBy === k) setOrderDir(orderDir === "asc" ? "desc" : "asc"); else { setOrderBy(k); setOrderDir("asc"); } setCurPage(1); }}
  onTogglePin={togglePin}
  renderActions={(rec: any) => (
    <div className="flex items-center gap-1">
      <button type="button" className="btn btn-outline rounded-xl btn-xs" onClick={() => (rec.is_enabled ? pause(rec) : resume(rec))}>{rec.is_enabled ? t("Pause") : t("Resume")}</button>
      <button type="button" className="btn btn-outline rounded-xl btn-xs" onClick={() => runNow(rec)}>{t("Run now")}</button>
      <button type="button" className="btn btn-ghost btn-xs btn-square btn-error" title={t("Delete")} onClick={() => remove(rec)}>
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12.562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
      </button>
    </div>
  )}
  renderActionsHeader={() => (
    <div className="flex items-center justify-end gap-1.5">{t("Actions")}
      <button type="button" className="btn btn-ghost btn-xs btn-square" title={t("Column display")} onClick={() => setColPanel(true)}>
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M3 4.5h18M3 19.5h18" /></svg>
      </button>
    </div>
  )}
  page={curPage}
  pageSize={pageSize}
  onPageChange={setCurPage}
  onPageSizeChange={setPageSize}
/>
</div>


          </Card>
        </div>
      </div>
<Modal open={colPanel} onClose={() => setColPanel(false)} title={t("Column display")} footer={null}>
  <div className="grid grid-cols-2 gap-x-4 max-h-[70vh] overflow-y-auto">{cols.map((c)=>(<div key={c.key} className="flex items-center gap-2 py-1 px-1 rounded-lg hover:bg-base-200/60"><input type="checkbox" className="checkbox checkbox-sm" aria-label={c.label} checked={c.visible} onChange={()=>toggleVisible(c.key)} /><span className="flex-1 text-sm truncate">{c.label}</span>{c.pinned?<span className="badge badge-xs badge-primary">{t("Pinned")}</span>:null}</div>))}</div>
</Modal>
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("Create schedule")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-primary rounded-xl" onClick={createSchedule} disabled={!nWorkflow || !nName.trim()}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="sch-workflow">{t("Workflow")}</Label>
            <select id="sch-workflow" className="select select-bordered rounded-xl w-full mt-1" value={nWorkflow} onChange={(e) => setNWorkflow(e.target.value)}>
              <option value="">{t("Select workflow...")}</option>
              {workflowNames.map((w) => (
                <option key={w} value={w}>{w}</option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="sch-name">{t("Schedule name")}</Label>
            <Input id="sch-name" className="input-bordered rounded-xl" value={nName} onChange={(e) => setNName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="sch-cron">{t("Cron expression")}</Label>
            <Input id="sch-cron" className="input-bordered rounded-xl font-mono" placeholder="0 * * * *" value={nCron} onChange={(e) => setNCron(e.target.value)} />
          </div>
        </div>
      </Modal>
    </ConsoleShell>
  );
}
