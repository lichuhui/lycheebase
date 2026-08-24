// Groups: manage user groups and memberships (PRD M5).
import { useEffect, useMemo, useState } from "react";
import { Card, ConsoleShell, ErrorNote, Input, Label, Modal } from "../../components/ui";
import { RecordsTable } from "../../components/records-table";
import { FilterPanel, OP_LABELS, isNullOp, type FilterRow, type FilterField } from "../../components/filters";
import { apiPost } from "../../lib/api";
import { Pagination } from "../../components/pagination";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Group = { id: string; name: string; description: string | null; member_count: number; account_id: string; account_name: string };
type User = { id: string; email: string; role: string };
type Account = { id: string; name: string; is_default: boolean };
type Member = { id: string; email: string };

export default function GroupsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [groups, setGroups] = useState<Group[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState("");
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
  const GRP_COLS = [
    { key: "account_name", label: t("Account"), type: "text" },
    { key: "name", label: t("Name"), type: "text" },
    { key: "description", label: t("Description"), type: "text" },
    { key: "member_count", label: t("Members"), type: "text" },
  ] as const;
  const loadCols = () => {
    let pinned: string[] = []; let hidden: string[] = [];
    try { pinned = JSON.parse(localStorage.getItem("lb_pin_groups") ?? "[]"); hidden = JSON.parse(localStorage.getItem("lb_hide_groups") ?? "[]"); } catch {}
    return GRP_COLS.map((d) => ({ key: d.key, label: d.label, type: d.type, visible: !hidden.includes(d.key), pinned: pinned.includes(d.key) }));
  };
  const [cols, setColsState] = useState(loadCols);
  useEffect(() => { localStorage.setItem("lb_pin_groups", JSON.stringify(cols.filter((c) => c.pinned).map((c) => c.key))); localStorage.setItem("lb_hide_groups", JSON.stringify(cols.filter((c) => !c.visible).map((c) => c.key))); }, [cols]);
  const togglePin = (k: string) => setColsState((cs) => cs.map((c) => (c.key === k ? { ...c, pinned: !c.pinned } : c)));
  const toggleVisible = (k: string) => setColsState((cs) => cs.map((c) => (c.key === k ? { ...c, visible: !c.visible } : c)));
  const displayCols = [...cols.filter((c) => c.pinned), ...cols.filter((c) => !c.pinned)].filter((c) => c.visible);
  const filterableFields: FilterField[] = [{ key: "name", label: t("Name"), type: "text" }, { key: "account_name", label: t("Account"), type: "text" }];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups.filter((g) => {
      if (q && !(g.name ?? "").toLowerCase().includes(q)) return false;
      if (filters.length) return filters.every((f) => {
        if (!f.field || !f.op) return false;
        const v = f.field === "name" ? (g.name ?? "") : (g.account_name ?? "");
        switch (f.op) {
          case "eq": return String(v) === f.value;
          case "ne": return String(v) !== f.value;
          case "ilike": case "like": return String(v).toLowerCase().includes(String(f.value).toLowerCase());
          default: return true;
        }
      });
      return true;
    });
  }, [groups, search, filters]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const start = (curPage - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);
  const onSort = (k: string) => { if (orderBy === k) setOrderDir(orderDir === "asc" ? "desc" : "asc"); else { setOrderBy(k); setOrderDir("asc"); } setCurPage(1); };
  const sorted = useMemo(() => { if (!orderBy) return slice; return [...slice].sort((a, b) => { const av = String(a[orderBy as keyof Group] ?? ""); const bv = String(b[orderBy as keyof Group] ?? ""); const n = av.localeCompare(bv); return orderDir === "asc" ? n : -n; }); }, [slice, orderBy, orderDir]);

  const formatCell = (value: unknown, type: string, key?: string) => {
    if (key === "name") return <span className="font-mono text-sm">{String(value ?? "")}</span>;
    if (key === "account_name") return <span className="badge badge-outline rounded-full px-3 text-xs">{String(value ?? "")}</span>;
    if (key === "description") return <span className="text-sm text-base-content/50">{String(value ?? "") || "—"}</span>;
    if (key === "member_count") return <span className="text-sm">{String(value ?? 0)} {t("member(s)")}</span>;
    return <span className="text-sm">{String(value ?? "")}</span>;
  };

  const load = () => {
    apiPost<{ groups: Group[] }>("/api/v1/groups/list", {})
      .then((r) => setGroups(r.groups))
      .catch((err: Error) => setError(err.message));
    apiPost<{ users: User[] }>("/api/v1/users/list", {})
      .then((r) => setUsers(r.users))
      .catch(() => {});
    apiPost<{ accounts: Account[] }>("/api/v1/accounts/list", {})
      .then((r) => setAccounts(r.accounts))
      .catch(() => {});
  };

  useEffect(() => { load(); }, []);
  const refresh = () => { setSpinning(true); load(); setTimeout(() => setSpinning(false), 600); };

  // create / edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Group | null>(null);
  const [fName, setFName] = useState("");
  const [fDesc, setFDesc] = useState("");
  const [fAccount, setFAccount] = useState("");
  const openCreate = () => { setEditing(null); setFName(""); setFDesc(""); setFAccount(accounts.find((a) => a.is_default)?.id ?? accounts[0]?.id ?? ""); setFormOpen(true); };
  const openEdit = (g: Group) => {
    setEditing(g); setFName(g.name); setFDesc(g.description ?? ""); setFAccount(g.account_id); setMemberAdd(""); setFormOpen(true);
    apiPost<{ members: Member[] }>(`/api/v1/groups/${g.id}/members/list`, { account_id: g.account_id })
      .then((r) => setGrpMembers(r.members)).catch((err: Error) => setError(err.message));
  };
  const saveGroup = async () => {
    if (!fName.trim()) return;
    try {
      if (editing) await apiPost("/api/v1/groups/update", { group_id: editing.id, name: fName.trim(), description: fDesc.trim() || null, account_id: fAccount });
      else await apiPost("/api/v1/groups/create", { name: fName.trim(), description: fDesc.trim() || null, account_id: fAccount });
      setFormOpen(false); setError(""); load();
    } catch (err) { setError((err as Error).message); }
  };

  // member add (edit modal)
  const [memberAdd, setMemberAdd] = useState("");
  const [grpMembers, setGrpMembers] = useState<Member[]>([]);
  const addMember = async (groupId: string, accountId: string) => {
    if (!memberAdd) return;
    try {
      await apiPost(`/api/v1/groups/${groupId}/members/add`, { user_ids: [memberAdd], account_id: accountId });
      setMemberAdd(""); setError(""); load(); if (editing) loadMembers(groupId, accountId);
    } catch (err) { setError((err as Error).message); }
  };
  const loadMembers = (groupId: string, accountId: string) => {
    apiPost<{ members: Member[] }>(`/api/v1/groups/${groupId}/members/list`, { account_id: accountId })
      .then((r) => setGrpMembers(r.members)).catch((err: Error) => setError(err.message));
  };
  const removeMember = async (groupId: string, accountId: string, userId: string) => {
    try {
      await apiPost(`/api/v1/groups/${groupId}/members/remove`, { user_ids: [userId], account_id: accountId });
      setError(""); load(); loadMembers(groupId, accountId);
    } catch (err) { setError((err as Error).message); }
  };

  // delete confirm modal
  const [delOne, setDelOne] = useState<Group | null>(null);
  const [delCount, setDelCount] = useState<number | null>(null);
  const doDeleteOne = async () => {
    if (!delOne) return;
    try {
      await apiPost("/api/v1/groups/delete", { group_id: delOne.id, account_id: delOne.account_id });
      setDelOne(null); setError(""); load();
    } catch (err) { setError((err as Error).message); }
  };
  const doDeleteMany = async () => {
    if (!delCount) return;
    try {
      for (const id of selIds) {
        const g = groups.find((x) => x.id === id);
        if (g) await apiPost("/api/v1/groups/delete", { group_id: id, account_id: g.account_id });
      }
      setDelCount(null); setSelIds(new Set()); setError(""); load();
    } catch (err) { setError((err as Error).message); }
  };

  const renderActions = (rec: any) => (
    <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
      <button type="button" className="btn btn-ghost btn-xs btn-square" title={t("Edit group")} onClick={() => openEdit(rec)}>
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L6.832 19.82a4.5 4.5 0 0 1-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 0 1 1.13-1.897L16.862 4.487Zm0 0L19.5 7.125" /></svg>
      </button>
      <button type="button" className="btn btn-ghost btn-xs btn-square text-error" title={t("Delete")} onClick={() => setDelOne(rec)}>
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
      </button>
    </div>
  );

  return (
    <ConsoleShell active="/groups">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          <div className="card bg-base-100 border border-base-300 rounded-2xl">
            <div className="card-body p-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <span className="text-xl font-bold">{t("Groups")} ({groups.length})</span>
                  <p className="text-base-content/50 mt-1 text-sm">{t("Groups bundle account members for shared access.")}</p>
                </div>
                <div className="flex-1" />
                <label className="input input-bordered rounded-xl flex items-center gap-2.5 w-64 shrink-0">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
                  <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search groups...")} aria-label={t("Search groups...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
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
                <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={openCreate}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                  {t("Create group")}
                </button>
              </div>

              {selIds.size > 0 ? (<div className="flex items-center gap-3 mt-3 px-3 py-2 bg-error/5 border border-base-200 rounded-xl text-sm"><span className="text-base-content/70">{t("Selected {n} records", { n: selIds.size })}</span><button type="button" className="btn btn-error btn-xs rounded-lg" onClick={() => setDelCount(selIds.size)}>{t("Delete selected")}</button><button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={() => setSelIds(new Set())}>{t("Clear selection")}</button></div>):null}
              {filters.length ? (<div className="flex items-center gap-2 flex-wrap mt-3">{filters.map((f) => { const meta = filterableFields.find((x) => x.key === f.field); const opLabel = OP_LABELS[f.op] ?? f.op; const val = isNullOp(f.op) ? "" : f.value; return (<span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{meta?.label ?? f.field} <span className="text-primary">{opLabel}</span> {val}</span>); })}<button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={() => setFilters([])}>{t("Clear filters")}</button></div>):null}

              <div className="mt-3">
                <RecordsTable columns={displayCols} records={sorted} total={filtered.length} formatCell={formatCell} orderBy={orderBy} orderDir={orderDir} onSort={onSort} onTogglePin={togglePin} renderActions={renderActions} renderActionsHeader={() => (<div className="flex items-center justify-end gap-1.5">{t("Actions")}<button type="button" className="btn btn-ghost btn-xs btn-square" title={t("Column display")} onClick={() => setColPanel(true)}><svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M3 4.5h18M3 19.5h18" /></svg></button></div>)} selectionMode="many" selectedIds={selIds} onToggleOne={(id)=>setSelIds(prev=>{const n=new Set(prev); if(n.has(id))n.delete(id); else n.add(id); return n;})} onToggleAll={()=>setSelIds(prev=>prev.size===sorted.length?new Set():new Set(sorted.map(r=>r.id)))} page={curPage} pageSize={pageSize} onPageChange={setCurPage} onPageSizeChange={setPageSize} />
              </div>

              <Modal open={colPanel} onClose={() => setColPanel(false)} title={t("Column display")} footer={null}>
                <div className="grid grid-cols-2 gap-x-4 max-h-[70vh] overflow-y-auto">{cols.map((c) => (<div key={c.key} className="flex items-center gap-2 py-1 px-1 rounded-lg hover:bg-base-200/60"><input type="checkbox" className="checkbox checkbox-sm" aria-label={c.label} checked={c.visible} onChange={() => toggleVisible(c.key)} /><span className="flex-1 text-sm truncate">{c.label}</span>{c.pinned ? <span className="badge badge-xs badge-primary">{t("Pinned")}</span> : null}</div>))}</div>
              </Modal>
            </div>
          </div>
        </div>
      </div>

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? t("Edit group") : t("Create group")} subtitle={t("Groups bundle account members for shared access.")} footer={
        <>
          <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setFormOpen(false)}>{t("Cancel")}</button>
          <button type="button" className="btn btn-primary rounded-xl" onClick={saveGroup} disabled={!fName.trim()}>{editing ? t("Save changes") : t("Create")}</button>
        </>
      }>
        <div className="space-y-4">
          <div>
            <Label htmlFor="grp-account">{t("Account")} <span className="text-error">*</span></Label>
            <select id="grp-account" className="select select-bordered rounded-xl w-full mt-1" value={fAccount} onChange={(e) => setFAccount(e.target.value)}>
              {accounts.map((a) => (<option key={a.id} value={a.id}>{a.name} ({a.id.slice(0, 8)}…)</option>))}
            </select>
          </div>
          <div>
            <Label htmlFor="grp-name">{t("Name")} <span className="text-error">*</span></Label>
            <Input id="grp-name" className="input-bordered rounded-xl font-mono" placeholder={t("e.g. pii_access")} aria-label={t("e.g. pii_access")} value={fName} onChange={(e) => setFName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="grp-desc">{t("Description")}</Label>
            <Input id="grp-desc" className="input-bordered rounded-xl" value={fDesc} onChange={(e) => setFDesc(e.target.value)} />
          </div>
          {editing ? (
            <div>
              <label className="text-sm font-semibold">{t("Members")} ({editing.member_count})</label>
              {grpMembers.length ? (<div className="mt-1 max-h-40 overflow-y-auto rounded-xl border border-base-200 divide-y divide-base-100">{grpMembers.map((m) => (<div key={m.id} className="flex items-center justify-between px-3 py-1.5 text-sm"><span className="truncate">{m.email}</span><button type="button" className="btn btn-ghost btn-xs text-error rounded-lg" title={t("Remove")} onClick={() => removeMember(editing.id, editing.account_id, m.id)}><svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg></button></div>))}</div>) : (<p className="text-sm text-base-content/40 mt-1">{t("No members yet.")}</p>)}
              <div className="mt-2">
              <label className="text-sm font-semibold">{t("Add member")}</label>
              <div className="flex items-center gap-2 mt-1">
                <select aria-label={t("Add member")} className="select select-bordered rounded-xl select-sm flex-1" value={memberAdd} onChange={(e) => setMemberAdd(e.target.value)}>
                  <option value="">{t("— select user —")}</option>
                  {users.filter((u) => !editing || true).map((u) => (<option key={u.id} value={u.id}>{u.email} ({u.role})</option>))}
                </select>
                <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={() => addMember(editing.id, editing.account_id)}>{t("Add")}</button>
              </div>
            </div>
            </div>
          ) : null}
        </div>
      </Modal>

      <Modal open={delOne !== null} onClose={() => setDelOne(null)} title={t("Delete group")} footer={
        <>
          <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setDelOne(null)}>{t("Cancel")}</button>
          <button type="button" className="btn btn-error rounded-xl" onClick={doDeleteOne}>{t("Delete")}</button>
        </>
      }>
        <p>{t('Delete group "{name}"?', { name: delOne?.name ?? "" })}</p>
      </Modal>

      <Modal open={delCount !== null} onClose={() => setDelCount(null)} title={t("Delete selected")} footer={
        <>
          <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setDelCount(null)}>{t("Cancel")}</button>
          <button type="button" className="btn btn-error rounded-xl" onClick={doDeleteMany}>{t("Delete")}</button>
        </>
      }>
        <p>{t("Delete selected {n} group(s)?", { n: delCount ?? 0 })}</p>
      </Modal>
    </ConsoleShell>
  );
}
