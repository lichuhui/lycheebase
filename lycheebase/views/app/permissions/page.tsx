// Permissions matrix: system permissions + per-role grants (PRD M5/M9).
import { useEffect, useMemo, useState } from "react";
import { Badge, ConsoleShell, ErrorNote, Input, Label, Modal, confirmDialog } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { RecordsTable } from "../../components/records-table";
import { FilterPanel, type FilterField, type FilterRow, OP_LABELS, isNullOp } from "../../components/filters";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Permission = { id: string; name: string; description: string | null };
type Role = { id: string; name: string; permissions: string[] };

export default function PermissionsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [perms, setPerms] = useState<Permission[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [orderBy, setOrderBy] = useState("");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [colPanel, setColPanel] = useState(false);
  const [selIds, setSelIds] = useState<Set<string>>(new Set());
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);

  const PERM_COLS = [
    { key: "name", label: t("Name"), type: "text" },
    { key: "description", label: t("Description"), type: "text" },
    { key: "granted", label: t("Roles granting"), type: "text" },
  ] as const;
  const loadCols = () => {
    let pinned: string[] = []; let hidden: string[] = [];
    try { pinned = JSON.parse(localStorage.getItem("lb_pin_perms") ?? "[]"); hidden = JSON.parse(localStorage.getItem("lb_hide_perms") ?? "[]"); } catch {}
    return PERM_COLS.map((d) => ({ key: d.key, label: d.label, type: d.type, visible: !hidden.includes(d.key), pinned: pinned.includes(d.key) }));
  };
  const [cols, setColsState] = useState(loadCols);
  useEffect(() => {
    localStorage.setItem("lb_pin_perms", JSON.stringify(cols.filter((c) => c.pinned).map((c) => c.key)));
    localStorage.setItem("lb_hide_perms", JSON.stringify(cols.filter((c) => !c.visible).map((c) => c.key)));
  }, [cols]);
  const togglePin = (key: string) => setColsState((cs) => cs.map((c) => (c.key === key ? { ...c, pinned: !c.pinned } : c)));
  const toggleVisible = (key: string) => setColsState((cs) => cs.map((c) => (c.key === key ? { ...c, visible: !c.visible } : c)));
  const displayCols = [...cols.filter((c) => c.pinned), ...cols.filter((c) => !c.pinned)].filter((c) => c.visible);
  const filterableFields: FilterField[] = [{ key: "name", label: t("Name"), type: "text" }];

  const grantedCount = (pid: string) => roles.filter((r) => (r.permissions ?? []).includes(pid)).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let out = perms.filter((p) => !q || (p.name ?? "").toLowerCase().includes(q));
    if (filters.length) {
      out = out.filter((p) => filters.every((f) => {
        if (!f.field || !f.op) return false;
        const v = f.field === "name" ? (p.name ?? "") : "";
        switch (f.op) {
          case "eq": return String(v) === f.value;
          case "ne": return String(v) !== f.value;
          case "ilike": case "like": return String(v).toLowerCase().includes(String(f.value).toLowerCase());
          case "is_null": return v === null || v === ""; default: return true;
        }
      }));
    }
    if (orderBy === "granted") out = [...out].sort((a, b) => (grantedCount(a.id) - grantedCount(b.id)) * (orderDir === "asc" ? 1 : -1));
    else if (orderBy) out = [...out].sort((a, b) => { const av = String(a[orderBy as keyof Permission] ?? ""); const bv = String(b[orderBy as keyof Permission] ?? ""); return av.localeCompare(bv) * (orderDir === "asc" ? 1 : -1); });
    return out;
  }, [perms, roles, search, filters, orderBy, orderDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const curPageSafe = Math.min(curPage, totalPages);
  const start = (curPageSafe - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);
  const onSort = (k: string) => { if (orderBy === k) setOrderDir(orderDir === "asc" ? "desc" : "asc"); else { setOrderBy(k); setOrderDir("asc"); } setCurPage(1); };

  const load = () => {
    apiPost<{ permissions: Permission[] }>("/api/v1/permissions/list_all", {})
      .then((r) => setPerms(r.permissions))
      .catch((err: Error) => setError(err.message));
    apiPost<{ roles: Role[] }>("/api/v1/roles/list_detailed", {})
      .then((r) => setRoles(r.roles))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => { load(); }, []);

  const refresh = () => { setSpinning(true); load(); setTimeout(() => setSpinning(false), 600); };

  const createPermission = async () => {
    if (!newName.trim()) return;
    try {
      await apiPost("/api/v1/permissions/create", { name: newName.trim(), description: newDesc.trim() || null });
      setNewName(""); setNewDesc(""); setCreateOpen(false); setError(""); load();
    } catch (err) { setError((err as Error).message); }
  };

  const deleteMany = async () => {
    const ids = [...selIds];
    if (!ids.length) return;
    if (!(await confirmDialog(t("Delete {n} selected permission(s)?", { n: ids.length })))) return;
    try {
      for (const id of ids) await apiPost("/api/v1/permissions/delete", { id });
      setSelIds(new Set()); setError(""); load();
    } catch (err) { setError((err as Error).message); }
  };

  const formatCell = (value: unknown, type: string, key?: string) => {
    if (key === "name") return <code className="font-mono text-sm font-medium">{String(value ?? "")}</code>;
    if (key === "description") { const v = String(value ?? ""); return v ? <span className="text-sm text-base-content/70 truncate max-w-[28rem] inline-block align-bottom">{v}</span> : <span className="text-base-content/40">—</span>; }
    if (key === "granted") return <Badge kind={(value as number) > 0 ? "ok" : "info"}>{String(value ?? 0)} {t("role(s)")}</Badge>;
    return <span className="text-sm">{String(value ?? "")}</span>;
  };

  return (
    <ConsoleShell active="/permissions">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          <div className="card bg-base-100 border border-base-300 rounded-2xl">
            <div className="card-body p-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <span className="text-xl font-bold">{t("Permissions")} ({perms.length})</span>
                  <p className="text-base-content/50 mt-1 text-sm">{serverState.app_name}</p>
                </div>
                <div className="flex-1" />
                <label className="input input-bordered rounded-xl flex items-center gap-2.5 w-64 shrink-0">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
                  <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search permissions...")} aria-label={t("Search permissions...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
                </label>
                <div className="relative">
                  <button type="button" className={`btn btn-outline rounded-xl ${filters.length ? "btn-neutral" : ""}`} title={t("Filters")} onClick={() => setFiltersOpen(!filtersOpen)}>
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" /></svg>
                    {t("Filters")}
                    {filters.length ? <span className="badge badge-sm">{filters.length}</span> : null}
                  </button>
                  {filtersOpen ? (<FilterPanel fields={filterableFields} draft={draftFilters} onChange={setDraftFilters} onApply={(d) => { setFilters([...d]); setFiltersOpen(false); setCurPage(1); }} onCancel={() => setFiltersOpen(false)} />) : null}
                </div>
                <button type="button" className="btn btn-outline rounded-xl btn-square" title={t("Refresh")} onClick={refresh}>
                  <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                </button>
                <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                  {t("Create permission")}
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
                <RecordsTable columns={displayCols} records={slice.map((p) => ({ ...p, granted: grantedCount(p.id) }))} total={perms.length} formatCell={formatCell} orderBy={orderBy} orderDir={orderDir} onSort={onSort} onTogglePin={togglePin} renderActionsHeader={() => (<div className="flex items-center justify-end gap-1.5">{t("Actions")}<button type="button" className="btn btn-ghost btn-xs btn-square" title={t("Column display")} onClick={() => setColPanel(true)}><svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M3 4.5h18M3 19.5h18" /></svg></button></div>)} selectionMode="many" selectedIds={selIds} onToggleOne={(id)=>setSelIds(prev=>{const n=new Set(prev); if(n.has(id))n.delete(id); else n.add(id); return n;})} onToggleAll={()=>setSelIds(prev=>prev.size===slice.length?new Set():new Set(slice.map(r=>r.id)))} page={curPageSafe} pageSize={pageSize} onPageChange={setCurPage} onPageSizeChange={setPageSize} />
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

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t("Create permission")} footer={
        <>
          <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>{t("Cancel")}</button>
          <button type="button" className="btn btn-primary rounded-xl" onClick={createPermission}>{t("Create")}</button>
        </>
      }>
        <div className="space-y-4">
          <div>
            <Label htmlFor="perm-name">{t("Name")}</Label>
            <Input id="perm-name" className="input-bordered rounded-xl font-mono" placeholder={t("e.g. records:custom:run")} aria-label={t("e.g. records:custom:run")} value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="perm-desc">{t("Description")}</Label>
            <Input id="perm-desc" className="input-bordered rounded-xl" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
          </div>
        </div>
      </Modal>
    </ConsoleShell>
  );
}
