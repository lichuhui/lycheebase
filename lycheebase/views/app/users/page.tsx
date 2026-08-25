// Users: user management (ui/users.html 复刻) — list + filters + create/edit + reset password + deactivate.
import { useEffect, useMemo, useState } from "react";
import { Badge, ConsoleShell, ErrorNote, Modal, confirmDialog } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { RecordsTable } from "../../components/records-table";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type User = {
  id: string;
  email: string;
  role: string;
  is_verified: boolean;
  is_active: boolean;
  created_at: string;
};
type Account = { id: string; name: string; is_default: boolean };
type Toast = { id: number; msg: string; kind: string };

const ROLES = ["admin", "user", "member"];
const PAGE_SIZES = [10, 25, 50, 100];
const fmtDate = (ts: string) => {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}:${String(d.getUTCSeconds()).padStart(2, "0")}`;
};
const validPassword = (pw: string) =>
  pw.length >= 12 && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw);

export default function UsersPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [users, setUsers] = useState<User[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [fRole, setFRole] = useState("");
  const [fStatus, setFStatus] = useState("");
  const [spinning, setSpinning] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [orderBy, setOrderBy] = useState("");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const [colPanel, setColPanel] = useState(false);
  const [selIds, setSelIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const USER_COLS = [
    { key: "email", label: t("Email"), type: "text" },
    { key: "role", label: t("Role"), type: "text" },
    { key: "status", label: t("Status"), type: "text" },
    { key: "verified", label: t("Verified"), type: "text" },
    { key: "api_key_count", label: t("API keys"), type: "text" },
    { key: "last_login", label: t("Last login"), type: "datetime" },
    { key: "created_at", label: t("Created"), type: "datetime" },
  ] as const;
  const loadCols = () => {
    let pinned: string[] = []; let hidden: string[] = [];
    try { pinned = JSON.parse(localStorage.getItem("lb_pin_users") ?? "[]"); hidden = JSON.parse(localStorage.getItem("lb_hide_users") ?? "[]"); } catch {}
    return USER_COLS.map((d) => ({ key: d.key, label: d.label, type: d.type, visible: !hidden.includes(d.key), pinned: pinned.includes(d.key) }));
  };
  const [cols, setColsState] = useState(loadCols);
  useEffect(() => {
    localStorage.setItem("lb_pin_users", JSON.stringify(cols.filter((c) => c.pinned).map((c) => c.key)));
    localStorage.setItem("lb_hide_users", JSON.stringify(cols.filter((c) => !c.visible).map((c) => c.key)));
  }, [cols]);
  const togglePin = (key: string) => setColsState((cs) => cs.map((c) => (c.key === key ? { ...c, pinned: !c.pinned } : c)));
  const toggleVisible = (key: string) => setColsState((cs) => cs.map((c) => (c.key === key ? { ...c, visible: !c.visible } : c)));
  const displayCols = [...cols.filter((c) => c.pinned), ...cols.filter((c) => !c.pinned)].filter((c) => c.visible);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [uEmail, setUEmail] = useState("");
  const [uPassword, setUPassword] = useState("");
  const [uConfirm, setUConfirm] = useState("");
  const [uAccount, setUAccount] = useState("");
  const [uRole, setURole] = useState("");
  const [uActive, setUActive] = useState(true);
  const [showPw, setShowPw] = useState(false);
  const [mErrors, setMErrors] = useState<Record<string, string>>({});

  const [resetUser, setResetUser] = useState<User | null>(null);
  const [resetPw, setResetPw] = useState("");
  const [resetShow, setResetShow] = useState(false);
  const [doneMsg, setDoneMsg] = useState("");

  const toast = (msg: string, kind = "success") => {
    const id = Date.now() + Math.random();
    setToasts((xs) => [...xs, { id, msg, kind }]);
    setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), 3200);
  };

  const load = () => {
    apiPost<{ users: User[] }>("/api/v1/users/list", {})
      .then((r) => setUsers(r.users))
      .catch((err: Error) => setError(err.message));
    apiPost<{ accounts: Account[] }>("/api/v1/accounts/list", {})
      .then((r) => {
        setAccounts(r.accounts);
        if (!uAccount) setUAccount(r.accounts.find((a) => a.is_default)?.id ?? r.accounts[0]?.id ?? "");
      })
      .catch(() => {});
  };

  useEffect(() => { load(); }, []);

  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? id;
  const defaultAccount = accounts.find((a) => a.is_default) ?? accounts[0];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let out = users.filter(
      (u) =>
        (!q || u.email.toLowerCase().includes(q)) &&
        (!fRole || u.role === fRole) &&
        (!fStatus || (fStatus === "active") === u.is_active),
    );
    if (orderBy) {
      out = [...out].sort((a, b) => {
        let av: unknown = a[orderBy as keyof User]; let bv: unknown = b[orderBy as keyof User];
        if (orderBy === "status") { av = a.is_active ? "active" : "inactive"; bv = b.is_active ? "active" : "inactive"; }
        if (orderBy === "verified") { av = a.is_verified ? 1 : 0; bv = b.is_verified ? 1 : 0; }
        if (typeof av === "number") return (av - (bv as number)) * (orderDir === "asc" ? 1 : -1);
        return String(av).localeCompare(String(bv)) * (orderDir === "asc" ? 1 : -1);
      });
    }
    return out;
  }, [users, search, fRole, fStatus, orderBy, orderDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const curPage = Math.min(page, totalPages);
  const start = (curPage - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);
  const gotoPage = (p: number) => setPage(Math.max(1, Math.min(p, totalPages)));
  const onSort = (k: string) => { if (orderBy === k) setOrderDir(orderDir === "asc" ? "desc" : "asc"); else { setOrderBy(k); setOrderDir("asc"); } setPage(1); };

  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 700);
    setTimeout(() => toast(t("Users refreshed"), "info"), 500);
  };

  const openCreate = () => {
    setEditing(null); setUEmail(""); setUPassword(""); setUConfirm("");
    setUAccount(defaultAccount?.id ?? ""); setURole("user"); setUActive(true); setMErrors({}); setModalOpen(true);
  };

  const openEdit = (u: User) => {
    setEditing(u); setUEmail(u.email); setUPassword(""); setUConfirm("");
    setUAccount(""); setURole(u.role); setUActive(u.is_active); setMErrors({}); setModalOpen(true);
  };

  const save = async () => {
    const errs: Record<string, string> = {};
    const email = uEmail.trim();
    if (!email) errs.email = t("Email is required");
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = t("Enter a valid email address");
    else if (users.some((u) => u.email.toLowerCase() === email.toLowerCase() && u.id !== editing?.id))
      errs.email = t("A user with this email already exists");
    if (!editing && !uAccount) errs.account = t("Select an account");
    if (!uRole) errs.role = t("Select a role");
    if (!editing) {
      if (!validPassword(uPassword)) errs.password = t("Password must be 12+ chars and include uppercase, lowercase, digit and special char");
      else if (uPassword !== uConfirm) errs.confirm = t("Passwords do not match");
    }
    if (Object.keys(errs).length) { setMErrors(errs); return; }
    try {
      if (editing) {
        await apiPost("/api/v1/users/update", { user_id: editing.id, email, role: uRole, is_active: uActive });
        toast(`${email} ${t("updated")}`);
      } else {
        await apiPost("/api/v1/users/create", { email, password: uPassword, role: uRole, is_active: uActive });
        toast(`${email} ${t("created")}`);
      }
      setModalOpen(false); setError(""); load();
    } catch (err) { setError((err as Error).message); }
  };

  const toggleActive = async (u: User) => {
    if (u.is_active && !(await confirmDialog(`${t("Deactivate")} ${u.email}? ${t("They will no longer be able to log in.")}`))) return;
    try {
      await apiPost("/api/v1/users/update", { user_id: u.id, is_active: !u.is_active });
      toast(`${u.email} ${!u.is_active ? t("reactivated") : t("deactivated")}`, "info");
      setError(""); load();
    } catch (err) { setError((err as Error).message); }
  };

  const deleteMany = async () => {
    const ids = [...selIds];
    if (!ids.length) return;
    const names = ids.map((id) => users.find((u) => u.id === id)?.email ?? id);
    const shown = names.slice(0, 5).join("\n") + (names.length > 5 ? `\n…+${names.length - 5}` : "");
    if (!(await confirmDialog(`${t("Delete selected {n} user(s)?", { n: ids.length })}\n${shown}`))) return;
    try {
      for (const id of ids) {
        try { await apiPost("/api/v1/users/delete", { user_id: id }); } catch (e) { setError((e as Error).message); }
      }
      setSelIds(new Set()); setError(""); load();
      setDoneMsg(t("Deleted {n} user(s)", { n: ids.length }));
    } catch (err) { setError((err as Error).message); }
  };

  const submitReset = async () => {
    if (!resetUser) return;
    if (!validPassword(resetPw)) {
      setMErrors({ reset: t("Password must be 12+ chars and include uppercase, lowercase, digit and special char") });
      return;
    }
    try {
      await apiPost("/api/v1/users/reset_password", { user_id: resetUser.id, password: resetPw });
      toast(`${resetUser.email} ${t("password reset")}`, "info");
      setResetUser(null); setResetPw(""); setError("");
    } catch (err) { setError((err as Error).message); }
  };

  const errOf = (k: string) => (mErrors[k] ? <p className="text-error text-xs mt-1.5">{mErrors[k]}</p> : null);

  const formatCell = (value: unknown, type: string, key?: string) => {
    if (key === "email") return <span className="font-medium">{String(value ?? "")}</span>;
    if (key === "role") return <span className="badge badge-outline rounded-full px-3">{String(value ?? "")}</span>;
    if (key === "status") return value === "active"
      ? <span className="badge badge-neutral rounded-full px-3">{t("Active")}</span>
      : <span className="badge rounded-full px-3 bg-base-200 text-base-content/60 border-0">{t("Inactive")}</span>;
    if (key === "verified") return value ? <span className="badge badge-success badge-outline rounded-full px-3 gap-1">{t("Verified")}</span> : <span className="badge badge-ghost rounded-full px-3 text-base-content/50">{t("Unverified")}</span>;
    if (key === "last_login") return <span className="text-sm text-base-content/70">{value ? fmtDate(String(value)) : <span className="text-base-content/40">—</span>}</span>;
    if (key === "api_key_count") return <span className="text-sm text-base-content/70">{String(value ?? 0)}</span>;
    if (key === "created_at") return <span className="text-sm text-base-content/70">{fmtDate(String(value ?? ""))}</span>;
    return <span className="text-sm">{String(value ?? "")}</span>;
  };

  const renderActions = (rec: any) => (<div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
    <button type="button" className="btn btn-ghost btn-sm btn-square" title={t("Edit user")} onClick={() => openEdit(rec)}>
      <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" /></svg>
    </button>
    <button type="button" className="btn btn-ghost btn-sm btn-square" title={t("Reset password")} onClick={() => { setResetUser(rec); setResetPw(""); setMErrors({}); }}>
      <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 0 1 3 3m3 0a6 6 0 0 1-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1 1 21.75 8.25Z" /></svg>
    </button>
    {rec.is_active
      ? <button type="button" className="btn btn-ghost btn-xs text-error rounded-lg whitespace-nowrap" title={t("Deactivate user")} onClick={() => toggleActive(rec)}>{t("Deactivate")}</button>
      : <button type="button" className="btn btn-ghost btn-xs text-success rounded-lg whitespace-nowrap" title={t("Reactivate user")} onClick={() => toggleActive(rec)}>{t("Reactivate")}</button>}
  </div>);

  return (
    <ConsoleShell active="/users">
      <ErrorNote message={error} />
      {doneMsg ? (<div className="flex items-center justify-between gap-3 mb-4 px-4 py-3 bg-success/10 border border-success/30 rounded-xl text-sm"><span>✓ {doneMsg}</span><button type="button" className="btn btn-ghost btn-xs" onClick={() => setDoneMsg("")}>{t("Close")}</button></div>):null}
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          <div className="card bg-base-100 border border-base-300 rounded-2xl">
            <div className="card-body p-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <span className="text-xl font-bold">{t("User Management")}</span>
                  <p className="text-base-content/50 mt-1 text-sm">{defaultAccount ? `${defaultAccount.name} (${defaultAccount.id.slice(0, 8)}…)` : t("All accounts")}</p>
                </div>
                <div className="flex-1" />
                <label className="input input-bordered rounded-xl flex items-center gap-2.5 w-full sm:w-64 shrink-0">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
                  <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search by email...")} aria-label={t("Search by email...")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
                </label>
                <select aria-label={t("Role")} className="select select-bordered rounded-xl select-sm" value={fRole} onChange={(e) => { setFRole(e.target.value); setPage(1); }} title={t("Role")}>
                  <option value="">{t("All roles")}</option>
                  {ROLES.map((r) => (<option key={r} value={r}>{r}</option>))}
                </select>
                <select aria-label={t("Status")} className="select select-bordered rounded-xl select-sm" value={fStatus} onChange={(e) => { setFStatus(e.target.value); setPage(1); }} title={t("Status")}>
                  <option value="">{t("All")}</option>
                  <option value="active">{t("Active")}</option>
                  <option value="inactive">{t("Inactive")}</option>
                </select>
                <button type="button" className="btn btn-outline rounded-xl btn-square" title={t("Refresh")} onClick={refresh}>
                  <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                </button>
                <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={openCreate}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                  {t("Create User")}
                </button>
              </div>

              {(fRole || fStatus) ? (<div className="flex items-center gap-2 flex-wrap mt-3">{fRole ? (<span className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{t("Role")} <span className="text-primary">=</span> {fRole}<button type="button" className="btn btn-ghost btn-xs rounded-lg ml-1" onClick={() => { setFRole(""); setPage(1); }}>✕</button></span>) : null}{fStatus ? (<span className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{t("Status")} <span className="text-primary">=</span> {fStatus === "active" ? t("Active") : t("Inactive")}<button type="button" className="btn btn-ghost btn-xs rounded-lg ml-1" onClick={() => { setFStatus(""); setPage(1); }}>✕</button></span>) : null}<button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={() => { setFRole(""); setFStatus(""); setPage(1); }}>{t("Clear filters")}</button></div>):null}
              {selIds.size > 0 ? (<div className="flex items-center gap-3 mt-4 px-3 py-2 bg-error/10 anim-fade-in border border-base-200 rounded-xl text-sm"><span className="text-base-content/70">{t("Selected {n} records", { n: selIds.size })}</span><button type="button" className="btn btn-error btn-xs rounded-lg" onClick={deleteMany}>{t("Delete selected")}</button><button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={() => setSelIds(new Set())}>{t("Clear selection")}</button></div>):null}

              {users.length === 0 && !search && !fRole && !fStatus ? (
                <div className="mt-3 flex flex-col items-center gap-3 py-14 border border-dashed border-base-300 rounded-xl">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-12 h-12 text-base-content/20" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M18 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0ZM3 19.235v-.11a6.375 6.375 0 0 1 12.75 0v.109A12.318 12.318 0 0 1 9.374 21c-2.331 0-4.512-.645-6.374-1.766Z" /></svg>
                  <p className="text-base-content/60 text-sm max-w-xs text-center">{t("No users yet. Create the first account so teammates can sign in and start building.")}</p>
                  <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={openCreate}>{t("Create User")}</button>
                </div>
              ) : (
              <div className="mt-4">
                <RecordsTable columns={displayCols} records={slice.map((u) => ({ ...u, status: u.is_active ? "active" : "inactive", verified: u.is_verified ? "verified" : "unverified" }))} total={filtered.length} formatCell={formatCell} orderBy={orderBy} orderDir={orderDir} onSort={onSort} onTogglePin={togglePin} renderActions={renderActions} renderActionsHeader={() => (<div className="flex items-center justify-end gap-1.5">{t("Actions")}<button type="button" className="btn btn-ghost btn-xs btn-square" title={t("Column display")} onClick={() => setColPanel(true)}><svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M3 4.5h18M3 19.5h18" /></svg></button></div>)} selectionMode="many" selectedIds={selIds} onToggleOne={(id)=>setSelIds(prev=>{const n=new Set(prev); if(n.has(id))n.delete(id); else n.add(id); return n;})} onToggleAll={()=>setSelIds(prev=>prev.size===slice.length?new Set():new Set(slice.map(r=>r.id)))} page={curPage} pageSize={pageSize} onPageChange={gotoPage} onPageSizeChange={setPageSize} />
              </div>
              )}

              <Modal open={colPanel} onClose={() => setColPanel(false)} title={t("Column display")} footer={null}>
                <div className="grid grid-cols-2 gap-x-4 max-h-[70vh] overflow-y-auto">
                  {cols.map((c) => (<div key={c.key} className="flex items-center gap-2 py-1 px-1 rounded-lg hover:bg-base-200/60"><input type="checkbox" className="checkbox checkbox-sm" aria-label={c.label} checked={c.visible} onChange={() => toggleVisible(c.key)} /><span className="flex-1 text-sm truncate">{c.label}</span>{c.pinned ? <span className="badge badge-xs badge-primary">{t("Pinned")}</span> : null}</div>))}
                </div>
              </Modal>
            </div>
          </div>
        </div>
      </div>

      {/* Create / Edit User modal (ui/users.html 复刻) */}
      <dialog className="modal" open={modalOpen} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); save(); } }}>
        <div className="modal-box max-w-xl p-8 rounded-2xl">
          <button type="button" className="btn btn-sm btn-circle btn-ghost absolute right-4 top-4" onClick={() => setModalOpen(false)} title="Close">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
          </button>
          <h3 className="text-2xl font-bold">{editing ? t("Edit User") : t("Create User")}</h3>
          <p className="text-base-content/50 mt-1.5">
            {editing ? `${t("Update")} ${editing.email}. ${t("Leave password unchanged.")}` : t("Create a new user in any account. The user will be able to log in immediately.")}
          </p>

          <div className="mt-6 space-y-5">
            <div>
              <label className="text-sm font-semibold">{t("Email")} <span className="text-error">*</span></label>
              <input type="email" aria-label={t("Email")} placeholder="user@example.com" className={`input input-bordered rounded-xl w-full mt-2 ${mErrors.email ? "input-error" : ""}`} value={uEmail} onChange={(e) => { setUEmail(e.target.value); setMErrors((m) => ({ ...m, email: "" })); }} />
              {errOf("email")}
            </div>

            {!editing ? (
              <div className="space-y-5">
                <div>
                  <label className="text-sm font-semibold">{t("Password")} <span className="text-error">*</span></label>
                  <div className="relative mt-2">
                    <input type={showPw ? "text" : "password"} aria-label={t("Password")} className={`input input-bordered rounded-xl w-full pr-11 ${mErrors.password ? "input-error" : ""}`} value={uPassword} onChange={(e) => { setUPassword(e.target.value); setMErrors((m) => ({ ...m, password: "" })); }} />
                    <button type="button" className="btn btn-ghost btn-xs btn-square absolute right-1 top-1/2 -translate-y-1/2" onClick={() => setShowPw((s) => !s)}>
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" /></svg>
                    </button>
                  </div>
                  {errOf("password")}
                </div>
                <div>
                  <label className="text-sm font-semibold">{t("Confirm password")} <span className="text-error">*</span></label>
                  <input type={showPw ? "text" : "password"} aria-label={t("Confirm Password")} className={`input input-bordered rounded-xl w-full mt-2 ${mErrors.confirm ? "input-error" : ""}`} value={uConfirm} onChange={(e) => { setUConfirm(e.target.value); setMErrors((m) => ({ ...m, confirm: "" })); }} />
                  {errOf("confirm")}
                </div>
              </div>
            ) : null}

            <div>
              <label className="text-sm font-semibold">{t("Account")} {!editing ? <span className="text-error">*</span> : null}</label>
              <select aria-label={t("Account")} className={`select select-bordered rounded-xl w-full mt-2 ${mErrors.account ? "select-error" : ""}`} value={uAccount} onChange={(e) => { setUAccount(e.target.value); setMErrors((m) => ({ ...m, account: "" })); }} disabled={!!editing}>
                {accounts.map((a) => (<option key={a.id} value={a.id}>{a.name} ({a.id.slice(0, 8)}…)</option>))}
              </select>
              {errOf("account")}
            </div>
            <div>
              <label className="text-sm font-semibold">{t("Role")} <span className="text-error">*</span></label>
              <select aria-label={t("Role")} className={`select select-bordered rounded-xl w-full mt-2 ${mErrors.role ? "select-error" : ""}`} value={uRole} onChange={(e) => { setURole(e.target.value); setMErrors((m) => ({ ...m, role: "" })); }}>
                {ROLES.map((r) => (<option key={r} value={r}>{r}</option>))}
              </select>
              {errOf("role")}
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input type="checkbox" className="checkbox checkbox-sm" aria-label={t("Active (can log in)")} checked={uActive} onChange={(e) => setUActive(e.target.checked)} />
              <span className="text-sm font-medium">{t("Active (can log in)")}</span>
            </label>
          </div>

          <div className="modal-action mt-8 -mb-2 -mx-2 px-2 pt-5 border-t border-base-200">
            <button type="button" className="btn btn-outline rounded-xl" onClick={() => setModalOpen(false)}>{t("Cancel")}</button>
            <button type="button" className="btn btn-primary rounded-xl px-6" onClick={save}>{editing ? t("Save Changes") : t("Create User")}</button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button onClick={() => setModalOpen(false)}>close</button>
        </form>
      </dialog>

      {/* Reset password modal */}
      <dialog className="modal" open={!!resetUser} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); submitReset(); } }}>
        <div className="modal-box max-w-md p-8 rounded-2xl">
          <button type="button" className="btn btn-sm btn-circle btn-ghost absolute right-4 top-4" onClick={() => setResetUser(null)} title="Close">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
          </button>
          <h3 className="text-2xl font-bold">{t("Reset Password")}</h3>
          <p className="text-base-content/50 mt-1.5">{resetUser ? `${t("Set a new password for")} ${resetUser.email}` : ""}</p>
          <p className="text-error text-sm mt-2 font-medium">⚠ {t("This will sign out the user everywhere. All their active sessions will be terminated.")}</p>
          <div className="mt-6">
            <label className="text-sm font-semibold">{t("New Password")} <span className="text-error">*</span></label>
            <div className="relative mt-2">
              <input type={resetShow ? "text" : "password"} aria-label={t("New Password")} className={`input input-bordered rounded-xl w-full pr-11 ${mErrors.reset ? "input-error" : ""}`} value={resetPw} onChange={(e) => { setResetPw(e.target.value); setMErrors((m) => ({ ...m, reset: "" })); }} />
              <button type="button" className="btn btn-ghost btn-xs btn-square absolute right-1 top-1/2 -translate-y-1/2" onClick={() => setResetShow((s) => !s)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" /></svg>
              </button>
            </div>
            {errOf("reset")}
          </div>
          <div className="modal-action mt-8 -mb-2 -mx-2 px-2 pt-5 border-t border-base-200">
            <button type="button" className="btn btn-outline rounded-xl" onClick={() => setResetUser(null)}>{t("Cancel")}</button>
            <button type="button" className="btn btn-primary rounded-xl px-6" onClick={submitReset}>{t("Reset and send")}</button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button onClick={() => setResetUser(null)}>close</button>
        </form>
      </dialog>

      {/* Toasts */}
      <div className="toast toast-top toast-end z-50">
        {toasts.map((x) => (
          <div key={x.id} className={`alert alert-${x.kind} rounded-xl shadow-lg text-sm py-3 anim-fade-in`}>{x.msg}</div>
        ))}
      </div>
    </ConsoleShell>
  );
}
