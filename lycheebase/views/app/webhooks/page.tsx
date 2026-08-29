// Webhooks: outbound event delivery + delivery stats (PRD M4/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { FilterPanel, OP_LABELS, isNullOp, type FilterRow, type FilterField } from "../../components/filters";
import { RecordsTable } from "../../components/records-table";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Webhook = { id: string; url: string; events: string[]; is_active: boolean };
type Stats = { by_status: Record<string, number> };

export default function WebhooksPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);

  // 列设置 + 过滤器 + 排序（参照密钥页/工作流页）
  const WH_COLS = [
    { key: "url", label: t("URL"), type: "text" },
    { key: "events", label: t("Events"), type: "text" },
    { key: "is_active", label: t("Status"), type: "text" },
  ];
  const loadCols = () => { let p: string[]=[]; let h: string[]=[]; try { p=JSON.parse(localStorage.getItem("lb_pin_webhooks") ?? "[]"); h=JSON.parse(localStorage.getItem("lb_hide_webhooks") ?? "[]"); } catch{} return WH_COLS.map((d)=>({key:d.key,label:d.label,type:d.type,visible:!h.includes(d.key),pinned:p.includes(d.key)})); };
  const [cols,setColsState]=useState(loadCols);
  useEffect(()=>{ localStorage.setItem("lb_pin_webhooks",JSON.stringify(cols.filter(c=>c.pinned).map(c=>c.key))); localStorage.setItem("lb_hide_webhooks",JSON.stringify(cols.filter(c=>!c.visible).map(c=>c.key))); },[cols]);
  const togglePin=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,pinned:!c.pinned}:c));
  const toggleVisible=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,visible:!c.visible}:c));
  const displayCols=[...cols.filter(c=>c.pinned), ...cols.filter(c=>!c.pinned)].filter(c=>c.visible);
  const [colPanel, setColPanel] = useState(false);
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterableFields: FilterField[] = [
    { key: "url", label: t("URL"), type: "text" },
    { key: "is_active", label: t("Status"), type: "text" },
  ];
  const [orderBy, setOrderBy] = useState("");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const filterPass = (rec: Webhook, field: string | undefined) => { if (!field) return ""; const v = field === "is_active" ? (rec.is_active ? "active" : "paused") : field === "events" ? rec.events.join(", ") : rec.url; return String(v ?? ""); };
const filtered = webhooks.filter((webhook_) => {
  const q = search.trim().toLowerCase();
  if (q && !(webhook_.url ?? "").toLowerCase().includes(q)) return false;
  if (filters.length) {
    return filters.every((f) => {
      if (!f.field || !f.op) return false;
      return filterPass(webhook_, f.field);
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
  const [stats, setStats] = useState<Stats | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  const load = () => {
    apiPost<{ webhooks: Webhook[] }>("/api/v1/webhooks/list", {})
      .then((r) => setWebhooks(r.webhooks ?? []))
      .catch((err: Error) => setError(err.message));
    apiPost<Stats>("/api/v1/webhooks/stats", {})
      .then(setStats)
      .catch(() => {});
  };

  useEffect(load, []);

  const create = async () => {
    if (!url.trim()) return;
    try {
      await apiPost("/api/v1/webhooks/create", { url, events: [] });
      setUrl("");
      setCreateOpen(false);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/webhooks">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
                

        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          {stats ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {Object.entries(stats.by_status).map(([status, n]) => (
                <div key={status} className="rounded-2xl border border-base-300 bg-base-100 p-4">
                  <strong className="text-2xl font-bold">{n}</strong>
                  <p className="mt-1 text-xs text-base-content/50 font-mono">{status}</p>
                </div>
              ))}
            </div>
          ) : null}

          <Card title={`${t("Webhooks")} (${webhooks.length})`} actions={
            <>
<label className="input input-bordered rounded-xl flex items-center gap-2.5 w-64 shrink-0">
  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
  <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search...")} aria-label={t("Search...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
</label>
<div className="relative">
  <button type="button" className={`btn btn-outline rounded-xl ${filters.length ? "btn-neutral" : ""}`} title={t("Filters")} onClick={() => setFiltersOpen(!filtersOpen)}>
    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" /></svg>
    {t("Filters")}
    {filters.length ? <span className="badge badge-sm">{filters.length}</span> : null}
  </button>
  {filtersOpen ? (<FilterPanel fields={filterableFields} draft={draftFilters} onChange={setDraftFilters} onApply={(d) => { setFilters([...d]); setFiltersOpen(false); setCurPage(1); }} onCancel={() => setFiltersOpen(false)} />) : null}
</div>
  <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Column display")} onClick={() => setColPanel(true)}>
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M3 4.5h18M3 19.5h18" /></svg>
      </button>
              <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
              <button type="button" className="btn btn-neutral rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {t("New webhook")}
              </button>
            </>
          }>
{filters.length ? (<div className="flex items-center gap-2 flex-wrap mb-3">{filters.map((f)=>{const meta=filterableFields.find(x=>x.key===f.field);const opLabel=OP_LABELS[f.op]??f.op;const val=isNullOp(f.op)?"":f.value;return (<span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{meta?.label??f.field} <span className="text-primary">{opLabel}</span> {val}</span>);})}<button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={()=>setFilters([])}>{t("Clear filters")}</button></div>):null}
<div className="overflow-x-auto">
<RecordsTable
  columns={displayCols}
  records={slice}
  total={filtered.length}
  formatCell={(value: unknown, _type: string, key?: string) => {
    if (key === "url") return <code className="font-mono text-sm">{String(value ?? "")}</code>;
    if (key === "events") return <span className="text-sm">{(value as string[] | undefined)?.length ? (value as string[]).join(", ") : <span className="text-base-content/50">{t("all")}</span>}</span>;
    if (key === "is_active") return (value as boolean) ? <Badge kind="ok">{t("active")}</Badge> : <Badge kind="warn">{t("paused")}</Badge>;
    return <span className="text-sm">{String(value ?? "")}</span>;
  }}
  orderBy={orderBy}
  orderDir={orderDir}
  onSort={(k) => { if (orderBy === k) setOrderDir(orderDir === "asc" ? "desc" : "asc"); else { setOrderBy(k); setOrderDir("asc"); } setCurPage(1); }}
  onTogglePin={togglePin}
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
        title={t("New webhook")}
        subtitle={t("Deliver record events to an external endpoint.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-primary rounded-xl" onClick={create} disabled={!url}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div>
          <Label htmlFor="wh-url">{t("URL")}</Label>
          <Input
            id="wh-url"
            className="input-bordered rounded-xl font-mono"
            placeholder={t("https://example.com/hook")} aria-label={t("https://example.com/hook")}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>
      </Modal>
    </ConsoleShell>
  );
}
