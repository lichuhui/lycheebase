// API reference: endpoint inventory + system status (PRD M6).
import { useEffect, useState } from "react";
import { Modal, Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { FilterPanel, OP_LABELS, isNullOp, type FilterRow, type FilterField } from "../../components/filters";
import { RecordsTable } from "../../components/records-table";
import { useI18n } from "../../lib/i18n";

type Status = {
  api_version: string;
  active_collections: number;
  users: number;
  db_time: string;
};

const ENDPOINTS: Array<[string, string, string]> = [
  ["POST", "/api/v1/collections/create", "Create a collection"],
  ["POST", "/api/v1/collections/list", "List collections"],
  ["POST", "/api/v1/collections/{id}/records/create", "Create a record"],
  ["POST", "/api/v1/collections/{id}/records/list", "List records"],
  ["POST", "/api/v1/collections/{id}/records/get", "Get a record"],
  ["POST", "/api/v1/collections/{id}/records/update", "Update a record"],
  ["POST", "/api/v1/collections/{id}/records/delete", "Delete a record"],
  ["POST", "/api/v1/collections/{id}/records/aggregate", "Aggregate records"],
  ["POST", "/api/v1/collections/{id}/records/search", "Search records"],
  ["POST", "/api/v1/collections/{id}/records/upsert", "Upsert a record"],
  ["POST", "/api/v1/users/list", "List account users"],
  ["POST", "/api/v1/roles/list", "List roles"],
  ["POST", "/api/v1/audit/list", "List audit entries"],
  ["POST", "/api/v1/api_keys/create", "Create an API key"],
  ["POST", "/api/v1/webhooks/create", "Create a webhook"],
  ["POST", "/api/v1/schedules/create", "Create a schedule"],
  ["POST", "/api/v1/files/upload", "Upload a file"],
  ["POST", "/api/v1/stream", "Realtime event stream (SSE)"],
];

export default function ApiDocsPage() {
  const { t } = useI18n();
  // 静态端点数据 → 行对象
  const DOCS = ENDPOINTS.map(([method, path, purpose]) => ({ id: path, method, path, purpose }));
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [colPanel, setColPanel] = useState(false);
  const DOCS_COLS = [
    { key: "method", label: t("Method"), type: "text" },
    { key: "path", label: t("Path"), type: "text" },
    { key: "purpose", label: t("Purpose"), type: "text" },
  ];
  const [cols,setColsState]=useState(DOCS_COLS.map((d)=>({key:d.key,label:d.label,type:d.type,visible:true,pinned:false})));
  const togglePin=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,pinned:!c.pinned}:c));
  const toggleVisible=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,visible:!c.visible}:c));
  const displayCols=[...cols.filter(c=>c.pinned), ...cols.filter(c=>!c.pinned)].filter(c=>c.visible);
  const filterableFields: FilterField[] = [
    { key: "method", label: t("Method"), type: "text" },
    { key: "path", label: t("Path"), type: "text" },
  ];
  const [orderBy, setOrderBy] = useState("");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const filtered = DOCS.filter((doc) => {
    const q = search.trim().toLowerCase();
    if (q && !doc.path.toLowerCase().includes(q) && !doc.purpose.toLowerCase().includes(q) && !doc.method.toLowerCase().includes(q)) return false;
    if (filters.length) {
      return filters.every((f) => {
        if (!f.field || !f.op) return false;
        const sv = String(doc[f.field as "method" | "path" | "purpose"] ?? "");
        switch (f.op) {
          case "eq": return sv === f.value;
          case "ne": return sv !== f.value;
          case "ilike": case "like": return sv.toLowerCase().includes(String(f.value).toLowerCase());
          case "is_null": return sv === ""; default: return true;
        }
      });
    }
    return true;
  });
  const sorted = [...filtered].sort((a, b) => {
    if (!orderBy) return 0;
    const cmp = String(a[orderBy as "method" | "path" | "purpose"] ?? "").localeCompare(String(b[orderBy as "method" | "path" | "purpose"] ?? ""));
    return orderDir === "asc" ? cmp : -cmp;
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const slice = sorted.slice((curPage - 1) * pageSize, curPage * pageSize);
  const serverState = useServer();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiPost<Status>("/api/v1/system/status", {})
      .then(setStatus)
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <ConsoleShell active="/api_docs">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          {status ? (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
                <strong className="text-2xl font-bold">{status.active_collections}</strong>
                <p className="mt-1 text-xs text-base-content/50">{t("collections")}</p>
              </div>
              <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
                <strong className="text-2xl font-bold">{status.users}</strong>
                <p className="mt-1 text-xs text-base-content/50">{t("users")}</p>
              </div>
              <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
                <strong className="text-2xl font-bold">v{status.api_version}</strong>
                <p className="mt-1 text-xs text-base-content/50">{t("api version")}</p>
              </div>
            </div>
          ) : null}

          <Card title={`${t("Common endpoints")} (${filtered.length} ${t("shown")})`} actions={
        <>
          <label className="input input-bordered rounded-xl flex items-center gap-2.5 w-64 shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
            <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search...")} aria-label={t("Search...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
          </label>
          <div className="relative">
            <button type="button" className={`btn btn-outline rounded-xl ${filters.length ? "btn-neutral" : ""}`} title={t("Filters")} onClick={() => setFiltersOpen(!filtersOpen)}>
{filters.length ? (<div className="flex items-center gap-2 flex-wrap mb-3">{filters.map((f)=>{const meta=filterableFields.find(x=>x.key===f.field);const opLabel=OP_LABELS[f.op]??f.op;const val=isNullOp(f.op)?"":f.value;return (<span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{meta?.label??f.field} <span className="text-primary">{opLabel}</span> {val}</span>);})}<button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={()=>setFilters([])}>{t("Clear filters")}</button></div>):null}
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" /></svg>
              {t("Filters")}
              {filters.length ? <span className="badge badge-sm">{filters.length}</span> : null}
            </button>
            {filtersOpen ? (<FilterPanel fields={filterableFields} draft={draftFilters} onChange={setDraftFilters} onApply={(d) => { setFilters([...d]); setFiltersOpen(false); setCurPage(1); }} onCancel={() => setFiltersOpen(false)} />) : null}
          </div>
          <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Column display")} onClick={() => setColPanel(true)}>
            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M3 4.5h18M3 19.5h18" /></svg>
          </button>
        </>
      }>
            <div className="overflow-x-auto">
              <RecordsTable
            columns={displayCols}
            records={slice}
            total={filtered.length}
            formatCell={(value: unknown, _type: string, key?: string) => {
              if (key === "method") return <Badge kind="info">{String(value ?? "")}</Badge>;
              if (key === "path") return <code className="font-mono text-sm">{String(value ?? "")}</code>;
              if (key === "purpose") return <span className="text-sm text-base-content/50">{String(value ?? "")}</span>;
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
      </ConsoleShell>
  );
}
