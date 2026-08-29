// Audit Logs viewer (PRD M5, GxP entries with checksums).
import { useEffect, useState } from "react";
import { Modal, Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { FilterPanel, OP_LABELS, isNullOp, type FilterRow, type FilterField } from "../../components/filters";
import { RecordsTable } from "../../components/records-table";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type AuditEntry = {
  id: string;
  user_id: string;
  action: string;
  collection_name: string;
  record_id: string | null;
  checksum: string;
  created_at: string;
};

export default function AuditPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  // 列设置 + 过滤器 + 排序（参照密钥页/工作流页）
  const AUDIT_COLS = [
    { key: "action", label: t("Action"), type: "text" },
    { key: "collection_name", label: t("Collection"), type: "text" },
    { key: "record_id", label: t("Record"), type: "text" },
    { key: "created_at", label: t("Time"), type: "datetime" },
    { key: "checksum", label: t("Checksum"), type: "text" },
  ];
  const loadCols = () => { let p: string[]=[]; let h: string[]=[]; try { p=JSON.parse(localStorage.getItem("lb_pin_audit") ?? "[]"); h=JSON.parse(localStorage.getItem("lb_hide_audit") ?? "[]"); } catch{} return AUDIT_COLS.map((d)=>({key:d.key,label:d.label,type:d.type,visible:!h.includes(d.key),pinned:p.includes(d.key)})); };
  const [cols,setColsState]=useState(loadCols);
  useEffect(()=>{ localStorage.setItem("lb_pin_audit",JSON.stringify(cols.filter(c=>c.pinned).map(c=>c.key))); localStorage.setItem("lb_hide_audit",JSON.stringify(cols.filter(c=>!c.visible).map(c=>c.key))); },[cols]);
  const togglePin=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,pinned:!c.pinned}:c));
  const toggleVisible=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,visible:!c.visible}:c));
  const displayCols=[...cols.filter(c=>c.pinned), ...cols.filter(c=>!c.pinned)].filter(c=>c.visible);
  const [colPanel, setColPanel] = useState(false);
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterableFields: FilterField[] = [
    { key: "action", label: t("Action"), type: "text" },
    { key: "collection_name", label: t("Collection"), type: "text" },
  ];
  const [orderBy, setOrderBy] = useState("");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const fmtDT = (s: string) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? s : `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; };
  const [spinning, setSpinning] = useState(false);
  const filtered = entries.filter((entrie_) => {
  const q = search.trim().toLowerCase();
  if (q && !(entrie_.collection_name ?? "").toLowerCase().includes(q) && !(entrie_.action ?? "").toLowerCase().includes(q)) return false;
  if (filters.length) {
    return filters.every((f) => {
      if (!f.field || !f.op) return false;
      const v = f.field === "action" ? entrie_.action : entrie_.collection_name;
      const sv = String(v ?? "");
      switch (f.op) {
        case "eq": return sv === f.value;
        case "ne": return sv !== f.value;
        case "ilike": case "like": return sv.toLowerCase().includes(String(f.value).toLowerCase());
        case "is_null": return v === null || v === ""; default: return true;
      }
    });
  }
  return true;
});
const sorted = [...filtered].sort((a, b) => {
  if (!orderBy) return 0;
  const va = (a as never as Record<string, unknown>)[orderBy] ?? "";
  const vb = (b as never as Record<string, unknown>)[orderBy] ?? "";
  const cmp = String(va).localeCompare(String(vb));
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
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    apiPost<{ entries: AuditEntry[] }>("/api/v1/audit/list", {
      limit: 100,
    })
      .then((r) => setEntries(r.entries))
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <ConsoleShell active="/audit">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card title={`${t("Audit trail")} (${entries.length} ${t("entries")})`} actions={
            <>
              <label className="input input-bordered rounded-xl flex items-center gap-2.5 w-64 shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
                <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search audit...")} aria-label={t("Search audit...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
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
          </>
        }>
            {filters.length ? (<div className="flex items-center gap-2 flex-wrap mb-3">{filters.map((f)=>{const meta=filterableFields.find(x=>x.key===f.field);const opLabel=OP_LABELS[f.op]??f.op;const val=isNullOp(f.op)?"":f.value;return (<span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{meta?.label??f.field} <span className="text-primary">{opLabel}</span> {val}</span>);})}<button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={()=>setFilters([])}>{t("Clear filters")}</button></div>):null}
            <div className="mb-4 flex items-center gap-2">
              <label className="input input-bordered rounded-xl flex-1 max-w-sm flex items-center gap-2.5">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/40" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                </svg>
                <input data-lb-search type="text" className="grow" placeholder={t("Search audit...")} aria-label={t("Search audit...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
              </label>
            </div>
            {entries.length > 0 ? (
            <div className="overflow-x-auto">
                <RecordsTable
                columns={displayCols}
                records={slice}
                total={filtered.length}
                formatCell={(value: unknown, _type: string, key?: string) => {
                  if (key === "action") return <Badge kind={String(value ?? "") === "delete" ? "warn" : "info"}>{String(value ?? "")}</Badge>;
                  if (key === "collection_name") return <span className="text-sm">{String(value ?? "") || "—"}</span>;
                  if (key === "record_id") return <span className="text-sm text-base-content/50">{value ? String(value).slice(0, 8) : "—"}</span>;
                  if (key === "created_at") return <span className="font-mono text-sm text-base-content/50 whitespace-nowrap">{fmtDT(String(value ?? ""))}</span>;
                  if (key === "checksum") return <span className="font-mono text-sm text-base-content/50" title={String(value ?? "")}>{String(value ?? "").slice(0, 12)}…</span>;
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
            ) : null}
            
</Card>
        </div>
      </div>
    <Modal open={colPanel} onClose={() => setColPanel(false)} title={t("Column display")} footer={null}>
        <div className="grid grid-cols-2 gap-x-4 max-h-[70vh] overflow-y-auto">{cols.map((c)=>(<div key={c.key} className="flex items-center gap-2 py-1 px-1 rounded-lg hover:bg-base-200/60"><input type="checkbox" className="checkbox checkbox-sm" aria-label={c.label} checked={c.visible} onChange={()=>toggleVisible(c.key)} /><span className="flex-1 text-sm truncate">{c.label}</span>{c.pinned?<span className="badge badge-xs badge-primary">{t("Pinned")}</span>:null}</div>))}</div>
      </Modal>
      </ConsoleShell>
  );
}
