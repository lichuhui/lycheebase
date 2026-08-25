// Accounts: membership + switch default (ui/accounts.html 设计语言复刻 — 卡片头 + 搜索 + 表格 + 分页).
import { useEffect, useMemo, useState } from "react";
import { Badge, ConsoleShell, ErrorNote, Input, Label, Modal, confirmDialog } from "../../components/ui";
import { RecordsTable } from "../../components/records-table";
import { FilterPanel, OP_LABELS, isNullOp, type FilterRow, type FilterField } from "../../components/filters";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Account = {
  id: string;
  code: string;
  name: string;
  is_single_tenant: boolean;
  role: string;
  is_default: boolean;
};

const PAGE_SIZES = [10, 25, 50, 100];

export default function AccountsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  const [orderBy, setOrderBy] = useState("");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [colPanel, setColPanel] = useState(false);
  const ACC_COLS = [
    { key: "code", label: t("Code"), type: "text" },
    { key: "name", label: t("Name"), type: "text" },
    { key: "role", label: t("Role"), type: "text" },
    { key: "mode", label: t("Mode"), type: "text" },
  ] as const;
  const loadCols = () => {
    let pinned: string[] = []; let hidden: string[] = [];
    try { pinned = JSON.parse(localStorage.getItem("lb_pin_accounts") ?? "[]"); hidden = JSON.parse(localStorage.getItem("lb_hide_accounts") ?? "[]"); } catch {}
    return ACC_COLS.map((d) => ({ key: d.key, label: d.label, type: d.type, visible: !hidden.includes(d.key), pinned: pinned.includes(d.key) }));
  };
  const [cols, setColsState] = useState(loadCols);
  useEffect(() => { localStorage.setItem("lb_pin_accounts", JSON.stringify(cols.filter((c)=>c.pinned).map((c)=>c.key))); localStorage.setItem("lb_hide_accounts", JSON.stringify(cols.filter((c)=>!c.visible).map((c)=>c.key))); }, [cols]);
  const togglePin = (key: string) => setColsState((cs) => cs.map((c) => (c.key === key ? { ...c, pinned: !c.pinned } : c)));
  const toggleVisible = (key: string) => setColsState((cs) => cs.map((c) => (c.key === key ? { ...c, visible: !c.visible } : c)));
  const displayCols = [...cols.filter((c) => c.pinned), ...cols.filter((c) => !c.pinned)].filter((c) => c.visible);
  const filterableFields: FilterField[] = [{ key: "code", label: t("Code"), type: "text" }, { key: "name", label: t("Name"), type: "text" }];
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [error, setError] = useState("");
  const [selIds, setSelIds] = useState<Set<string>>(new Set());
  const [createOpen, setCreateOpen] = useState(false);
  const [nName, setNName] = useState("");
  const [nCode, setNCode] = useState("");

  const createAccount = async () => {
    if (!nName.trim()) return;
    try {
      await apiPost("/api/v1/accounts/create", { name: nName.trim(), account_code: nCode.trim() || null });
      setCreateOpen(false);
      setNName("");
      setNCode("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const load = () => {
    apiPost<{ accounts: Account[] }>("/api/v1/accounts/list", {})
      .then((r) => setAccounts(r.accounts))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
  }, []);

  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 700);
  };

  const switchAccount = async (id: string) => {
    try {
      await apiPost("/api/v1/accounts/switch", { id });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const deleteMany = async () => {
    const ids = [...selIds];
    if (!ids.length) return;
    if (!(await confirmDialog(t("Delete {n} selected account(s)?", { n: ids.length })))) return;
    try {
      for (const id of ids) await apiPost("/api/v1/accounts/delete", { id });
      setSelIds(new Set()); setError(""); load();
    } catch (err) { setError((err as Error).message); }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let out = accounts.filter((a) => !q || a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q));
    if (filters.length) {
      out = out.filter((a) => filters.every((f) => {
        if (!f.field || !f.op) return false;
        const v = f.field === "code" ? (a.code ?? "") : (a.name ?? "");
        switch (f.op) {
          case "eq": return String(v) === f.value;
          case "ne": return String(v) !== f.value;
          case "ilike": case "like": return String(v).toLowerCase().includes(String(f.value).toLowerCase());
          case "is_null": return v === null || v === ""; default: return true;
        }
      }));
    }
    if (orderBy) out = [...out].sort((a, b) => { const av = String(a[orderBy as keyof Account] ?? ""); const bv = String(b[orderBy as keyof Account] ?? ""); const n = av.localeCompare(bv); return orderDir === "asc" ? n : -n; });
    return out;
  }, [accounts, search, filters, orderBy, orderDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const curPage = Math.min(page, totalPages);
  const start = (curPage - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);

  const onSort = (k: string) => { if (orderBy === k) setOrderDir(orderDir === "asc" ? "desc" : "asc"); else { setOrderBy(k); setOrderDir("asc"); } setPage(1); };
  const formatCell = (value: unknown, type: string, key?: string) => {
    if (key === "name") return <span className="font-medium">{String(value ?? "")}</span>;
    if (key === "role") return <Badge kind={String(value) === "admin" ? "info" : "ok"}>{String(value ?? "")}</Badge>;
    if (key === "mode") return <span className="text-sm text-base-content/50">{value ? "single-tenant" : "multi"}</span>;
    if (key === "code") return <code className="font-mono text-sm">{String(value ?? "")}</code>;
    return <span className="text-sm">{String(value ?? "")}</span>;
  };
  const renderActions = (rec: any) => (<div className="flex items-center gap-1.5">{rec.is_default ? <Badge kind="ok">{t("default")}</Badge> : <button type="button" className="btn btn-outline rounded-xl btn-xs" onClick={() => switchAccount(rec.id)}>{t("Make default")}</button>}<button type="button" className="btn btn-ghost btn-xs text-error rounded-lg" title={t("Delete")} onClick={async () => { if (!(await confirmDialog(t('Delete account "{name}"?', { name: rec.name })))) return; try { await apiPost("/api/v1/accounts/delete", { id: rec.id }); setError(""); load(); } catch (err) { setError((err as Error).message); } }}><svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg></button></div>);

  return (
    <ConsoleShell active="/accounts">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
        <div className="card bg-base-100 border border-base-300 rounded-2xl">
          <div className="card-body p-5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5">
                          <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" /></svg>
                          <span className="text-xl font-bold">{t("Account Management")}</span>
                        </div>
                        <p className="text-base-content/50 mt-1">{t("View your account memberships and switch the default account")} · {serverState.app_name}</p>
                      </div>
                      <div className="flex-1" />
                      <label className="input input-bordered rounded-xl flex items-center gap-2.5 w-64 shrink-0">
                        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
                        <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search by name or code...")} aria-label={t("Search by name or code...")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
                      </label>
                      <div className="relative">
                        <button type="button" className={`btn btn-outline rounded-xl ${filters.length ? "btn-neutral" : ""}`} title={t("Filters")} onClick={() => setFiltersOpen(!filtersOpen)}>
                          <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" /></svg>
                          {t("Filters")}
                          {filters.length ? <span className="badge badge-sm">{filters.length}</span> : null}
                        </button>
                        {filtersOpen ? (<FilterPanel fields={filterableFields} draft={draftFilters} onChange={setDraftFilters} onApply={(d) => { setFilters([...d]); setFiltersOpen(false); setPage(1); }} onCancel={() => setFiltersOpen(false)} />) : null}
                      </div>
                      <button type="button" className="btn btn-outline rounded-xl btn-square" title={t("Refresh")} onClick={refresh}>
                        <svg className={`w-5 h-5 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                      </button>
                      <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
                        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                        {t("Create account")}
                      </button>
                    </div>

                      
            {filters.length ? (
              <div className="flex items-center gap-2 flex-wrap mt-3">
                {filters.map((f) => { const meta = filterableFields.find((x) => x.key === f.field); const opLabel = OP_LABELS[f.op] ?? f.op; const val = isNullOp(f.op) ? "" : f.value; return (<span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{meta?.label ?? f.field} <span className="text-primary">{opLabel}</span> {val}</span>); })}
                <button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={() => setFilters([])}>{t("Clear filters")}</button>
              </div>
            ) : null}
            {selIds.size > 0 ? (<div className="flex items-center gap-3 mt-3 px-3 py-2 bg-error/5 border border-base-200 rounded-xl text-sm"><span className="text-base-content/70">{t("Selected {n} records", { n: selIds.size })}</span><button type="button" className="btn btn-error btn-xs rounded-lg" onClick={deleteMany}>{t("Delete selected")}</button><button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={() => setSelIds(new Set())}>{t("Clear selection")}</button></div>):null}
            <div className="mt-3">
              <RecordsTable columns={displayCols} records={slice} total={filtered.length} formatCell={formatCell} orderBy={orderBy} orderDir={orderDir} onSort={onSort} onTogglePin={togglePin} renderActions={renderActions} renderActionsHeader={() => (<div className="flex items-center justify-end gap-1.5">{t("Actions")}<button type="button" className="btn btn-ghost btn-xs btn-square" title={t("Column display")} onClick={() => setColPanel(true)}><svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M3 4.5h18M3 19.5h18" /></svg></button></div>)} selectionMode="many" selectedIds={selIds} onToggleOne={(id)=>setSelIds(prev=>{const n=new Set(prev); if(n.has(id))n.delete(id); else n.add(id); return n;})} onToggleAll={()=>setSelIds(prev=>prev.size===slice.length?new Set():new Set(slice.map(r=>r.id)))} page={curPage} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
            </div>
            <Modal open={colPanel} onClose={() => setColPanel(false)} title={t("Column display")} footer={null}>
              <div className="grid grid-cols-2 gap-x-4 max-h-[70vh] overflow-y-auto">
                {cols.map((c) => (<div key={c.key} className="flex items-center gap-2 py-1 px-1 rounded-lg hover:bg-base-200/60"><input type="checkbox" className="checkbox checkbox-sm" aria-label={c.label} checked={c.visible} onChange={() => toggleVisible(c.key)} /><span className="flex-1 text-sm truncate">{c.label}</span>{c.pinned ? <span className="badge badge-xs badge-primary">{t("Pinned")}</span> : null}</div>))}
              </div>
            </Modal>
            </div>
          </div>
        </div>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t("Create account")} footer={
        <>
          <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>{t("Cancel")}</button>
          <button type="button" className="btn btn-primary rounded-xl" onClick={createAccount} disabled={!nName.trim()}>{t("Create")}</button>
        </>
      }>
        <div className="space-y-4">
          <div>
            <Label htmlFor="acc-name">{t("Account name")}</Label>
            <Input id="acc-name" className="input-bordered rounded-xl" value={nName} onChange={(e) => setNName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="acc-code">{t("Account code")}</Label>
            <Input id="acc-code" className="input-bordered rounded-xl font-mono" placeholder="XX####" value={nCode} onChange={(e) => setNCode(e.target.value)} />
            <p className="text-xs text-base-content/50 mt-1">{t("Leave empty to auto-generate")}</p>
          </div>
        </div>
      </Modal>
    </ConsoleShell>
  );
}
