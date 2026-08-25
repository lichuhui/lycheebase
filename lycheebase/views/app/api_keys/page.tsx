// API Keys: issue (plaintext shown once), list, revoke (PRD M5/M10).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal, confirmDialog } from "../../components/ui";
import { RecordsTable } from "../../components/records-table";
import { FilterPanel, OP_LABELS, isNullOp, type FilterRow, type FilterField } from "../../components/filters";
import { apiPost } from "../../lib/api";
import { Pagination } from "../../components/pagination";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type ApiKey = {
  id: string;
  name: string;
  scopes: string[];
  is_revoked: boolean;
  created_at: string;
};

export default function ApiKeysPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  const [orderBy, setOrderBy] = useState("");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [colPanel, setColPanel] = useState(false);
  const [selIds, setSelIds] = useState<Set<string>>(new Set());
  const KEY_COLS = [
    { key: "name", label: t("Name"), type: "text" },
    { key: "scopes", label: t("Scopes"), type: "text" },
    { key: "created_at", label: t("Created"), type: "datetime" },
    { key: "is_revoked", label: t("Status"), type: "text" },
  ] as const;
  const loadCols = () => { let p: string[]=[]; let h: string[]=[]; try { p=JSON.parse(localStorage.getItem("lb_pin_keys") ?? "[]"); h=JSON.parse(localStorage.getItem("lb_hide_keys") ?? "[]"); } catch{} return KEY_COLS.map((d)=>({key:d.key,label:d.label,type:d.type,visible:!h.includes(d.key),pinned:p.includes(d.key)})); };
  const [cols,setColsState]=useState(loadCols);
  useEffect(()=>{ localStorage.setItem("lb_pin_keys",JSON.stringify(cols.filter(c=>c.pinned).map(c=>c.key))); localStorage.setItem("lb_hide_keys",JSON.stringify(cols.filter(c=>!c.visible).map(c=>c.key))); },[cols]);
  const togglePin=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,pinned:!c.pinned}:c));
  const toggleVisible=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,visible:!c.visible}:c));
  const displayCols=[...cols.filter(c=>c.pinned),...cols.filter(c=>!c.pinned)].filter(c=>c.visible);
  const filterableFields: FilterField[]=[{key:"name",label:t("Name"),type:"text"},{key:"is_revoked",label:t("Status"),type:"text"}];
  const filtered = keys.filter((key_) => {
    const q = search.trim().toLowerCase();
    if (q && !(key_.name ?? "").toLowerCase().includes(q)) return false;
    if (filters.length) {
      return filters.every((f) => {
        if (!f.field || !f.op) return false;
        const v = f.field === "name" ? (key_.name ?? "") : (key_.is_revoked ? t("revoked") : t("active"));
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
const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const start = (curPage - 1) * pageSize;
const slice = filtered.slice(start, start + pageSize);
  const onSort=(k:string)=>{ if(orderBy===k) setOrderDir(orderDir==="asc"?"desc":"asc"); else{ setOrderBy(k); setOrderDir("asc"); } setCurPage(1); };
  const pad2=(n:number)=>String(n).padStart(2,"0");
  const formatCell=(value:unknown,type:string,key?:string)=>{
    if(key==="name") return <span className="font-mono">{String(value??"")}</span>;
    if(key==="scopes") return <span className="text-sm text-base-content/50">{(value as string[]|undefined)?.length? (value as string[]).join(", "):"all"}</span>;
    if(key==="created_at") { const d=new Date(String(value??"")); return <span className="text-sm text-base-content/50">{Number.isNaN(d.getTime())?String(value??""):`${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`}</span>; }
    if(key==="is_revoked") return (value as boolean)? <Badge kind="warn">{t("revoked")}</Badge> : <Badge kind="ok">{t("active")}</Badge>;
    return <span className="text-sm">{String(value??"")}</span>;
  };
  const renderActions=(rec:any)=> !rec.is_revoked ? <button type="button" className="btn btn-ghost btn-xs btn-error" title={t("Revoke")} onClick={()=>revoke(rec)}><svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3" /></svg></button> : null;
  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 600);
  };
  const [error, setError] = useState("");
  const [issueOpen, setIssueOpen] = useState(false);
  const [name, setName] = useState("");
  const [issued, setIssued] = useState<string | null>(null);

  const load = () => {
    apiPost<{ api_keys: ApiKey[] }>("/api/v1/api_keys/list", {})
      .then((r) => setKeys(r.api_keys))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    if (!name.trim()) return;
    try {
      const response = await apiPost<{ key: string; id: string }>("/api/v1/api_keys/create", {
        name,
      });
      setIssued(response.key);
      setName("");
      setIssueOpen(false);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const revokeMany = async () => {
    const ids = [...selIds];
    if (!ids.length) return;
    if (!(await confirmDialog(t("Revoke {n} selected key(s)?", { n: ids.length })))) return;
    try {
      for (const id of ids) await apiPost("/api/v1/api_keys/revoke", { key_id: id });
      setSelIds(new Set()); setError(""); load();
    } catch (err) { setError((err as Error).message); }
  };

  const revoke = async (key: ApiKey) => {
    if (!(await confirmDialog(t('Revoke key "{name}"?', { name: key.name })))) return;
    try {
      await apiPost("/api/v1/api_keys/revoke", { key_id: key.id });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/api_keys">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
                

        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          {issued ? (
            <div className="rounded-2xl border border-warning/40 bg-warning/10 p-5">
              <h3 className="font-bold text-sm">{t("Key issued — copy it now (not shown again)")}</h3>
              <code className="mt-2 block rounded-xl bg-base-200 px-3 py-2 font-mono text-sm break-all">{issued}</code>
              <p className="mt-2 text-xs text-base-content/50">{t("Only the SHA-256 hash is stored. Prefix: lb_sk_")}</p>
            </div>
          ) : null}

          <Card title={`${keys.length} ${t("key(s)")}`} actions={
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
              <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
              <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={() => setIssueOpen(true)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {t("Issue new key")}
              </button>
            </>
          }>
              {filters.length ? (<div className="flex items-center gap-2 flex-wrap mt-3">{filters.map((f)=>{const meta=filterableFields.find(x=>x.key===f.field);const opLabel=OP_LABELS[f.op]??f.op;const val=isNullOp(f.op)?"":f.value;return (<span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{meta?.label??f.field} <span className="text-primary">{opLabel}</span> {val}</span>);})}<button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={()=>setFilters([])}>{t("Clear filters")}</button></div>):null}
              {selIds.size > 0 ? (<div className="flex items-center gap-3 mt-3 px-3 py-2 bg-error/5 border border-base-200 rounded-xl text-sm"><span className="text-base-content/70">{t("Selected {n} records", { n: selIds.size })}</span><button type="button" className="btn btn-error btn-xs rounded-lg" onClick={revokeMany}>{t("Revoke selected")}</button><button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={() => setSelIds(new Set())}>{t("Clear selection")}</button></div>):null}
              <div className="mt-3">
                <RecordsTable columns={displayCols} records={slice} total={filtered.length} formatCell={formatCell} orderBy={orderBy} orderDir={orderDir} onSort={onSort} onTogglePin={togglePin} renderActions={renderActions} renderActionsHeader={() => (<div className="flex items-center justify-end gap-1.5">{t("Actions")}<button type="button" className="btn btn-ghost btn-xs btn-square" title={t("Column display")} onClick={() => setColPanel(true)}><svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M3 4.5h18M3 19.5h18" /></svg></button></div>)} selectionMode="many" selectedIds={selIds} onToggleOne={(id)=>setSelIds(prev=>{const n=new Set(prev); if(n.has(id))n.delete(id); else n.add(id); return n;})} onToggleAll={()=>setSelIds(prev=>prev.size===slice.length?new Set():new Set(slice.map(r=>r.id)))} page={curPage} pageSize={pageSize} onPageChange={setCurPage} onPageSizeChange={setPageSize} />
              </div>
              <Modal open={colPanel} onClose={() => setColPanel(false)} title={t("Column display")} footer={null}>
                <div className="grid grid-cols-2 gap-x-4 max-h-[70vh] overflow-y-auto">{cols.map((c)=>(<div key={c.key} className="flex items-center gap-2 py-1 px-1 rounded-lg hover:bg-base-200/60"><input type="checkbox" className="checkbox checkbox-sm" aria-label={c.label} checked={c.visible} onChange={()=>toggleVisible(c.key)} /><span className="flex-1 text-sm truncate">{c.label}</span>{c.pinned?<span className="badge badge-xs badge-primary">{t("Pinned")}</span>:null}</div>))}</div>
              </Modal>


          </Card>
        </div>
      </div>

      <Modal
        open={issueOpen}
        onClose={() => setIssueOpen(false)}
        title={t("Issue new key")}
        subtitle={t("The plaintext key is shown exactly once after creation.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setIssueOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-primary rounded-xl" onClick={create}>
              {t("Issue")}
            </button>
          </>
        }
      >
        <div>
          <Label htmlFor="key-name">{t("Name")}</Label>
          <Input
            id="key-name"
            className="input-bordered rounded-xl font-mono"
            placeholder={t("e.g. ci-deploy")} aria-label={t("e.g. ci-deploy")}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
      </Modal>
    </ConsoleShell>
  );
}
