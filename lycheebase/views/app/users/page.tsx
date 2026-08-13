// Users: user management (ui/users.html 复刻) — list + filters + create/edit + reset password + deactivate.
import { useEffect, useMemo, useState } from "react";
import { ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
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
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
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
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // create/edit modal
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

  // reset password modal
  const [resetUser, setResetUser] = useState<User | null>(null);
  const [resetPw, setResetPw] = useState("");
  const [resetShow, setResetShow] = useState(false);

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

  useEffect(() => {
    load();
  }, []);

  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? id;
  const defaultAccount = accounts.find((a) => a.is_default) ?? accounts[0];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter(
      (u) =>
        (!q || u.email.toLowerCase().includes(q)) &&
        (!fRole || u.role === fRole) &&
        (!fStatus || (fStatus === "active") === u.is_active),
    );
  }, [users, search, fRole, fStatus]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const curPage = Math.min(page, totalPages);
  const start = (curPage - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);

  const gotoPage = (p: number) => setPage(Math.max(1, Math.min(p, totalPages)));

  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 700);
    setTimeout(() => toast(t("Users refreshed"), "info"), 500);
  };

  const openCreate = () => {
    setEditing(null);
    setUEmail("");
    setUPassword("");
    setUConfirm("");
    setUAccount(defaultAccount?.id ?? "");
    setURole("user");
    setUActive(true);
    setMErrors({});
    setModalOpen(true);
  };

  const openEdit = (u: User) => {
    setEditing(u);
    setUEmail(u.email);
    setUPassword("");
    setUConfirm("");
    setUAccount("");
    setURole(u.role);
    setUActive(u.is_active);
    setMErrors({});
    setModalOpen(true);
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
    if (Object.keys(errs).length) {
      setMErrors(errs);
      return;
    }
    try {
      if (editing) {
        await apiPost("/api/v1/users/update", {
          user_id: editing.id,
          email,
          role: uRole,
          is_active: uActive,
        });
        toast(`${email} ${t("updated")}`);
      } else {
        await apiPost("/api/v1/users/create", {
          email,
          password: uPassword,
          role: uRole,
          is_active: uActive,
        });
        toast(`${email} ${t("created")}`);
      }
      setModalOpen(false);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleActive = async (u: User) => {
    if (u.is_active && !window.confirm(`${t("Deactivate")} ${u.email}? ${t("They will no longer be able to log in.")}`)) return;
    try {
      await apiPost("/api/v1/users/update", { user_id: u.id, is_active: !u.is_active });
      toast(`${u.email} ${!u.is_active ? t("reactivated") : t("deactivated")}`, "info");
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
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
      setResetUser(null);
      setResetPw("");
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const errOf = (k: string) => (mErrors[k] ? <p className="text-error text-xs mt-1.5">{mErrors[k]}</p> : null);

  return (
    <ConsoleShell active="/users">
      <ErrorNote message={error} />
      <div className="px-8 py-8">
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-4xl font-bold tracking-tight">{t("Users")}</h1>
            <p className="text-base-content/50 mt-1.5">{t("Manage users across all accounts")}</p>
          </div>
          <div className="flex items-center gap-3 mt-1">
            <button type="button" className="btn btn-neutral rounded-xl" onClick={openCreate}>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2.5" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              {t("Create User")}
            </button>
          </div>
        </div>

        {/* User Management card */}
        <div className="card bg-base-100 border border-base-300 rounded-2xl mt-8">
          <div className="card-body p-7">
            <h2 className="card-title text-xl font-bold">
              <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
              </svg>
              {t("User Management")}
            </h2>
            <p className="text-base-content/50 -mt-1">{t("View and manage users, reset passwords, and deactivate accounts")}</p>

            {/* Filters */}
            <div className="grid grid-cols-12 gap-5 mt-5 items-end">
              <div className="col-span-12 md:col-span-4">
                <label className="text-sm font-semibold">{t("Search")}</label>
                <label className="input input-bordered rounded-xl w-full mt-2 flex items-center gap-2.5">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/40" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                  </svg>
                  <input type="text" className="grow" placeholder={t("Search by email...")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
                </label>
              </div>
              <div className="col-span-12 md:col-span-3">
                <label className="text-sm font-semibold">{t("Account")}</label>
                <select className="select select-bordered rounded-xl w-full mt-2" disabled>
                  <option>{defaultAccount ? `${defaultAccount.name} (${defaultAccount.id.slice(0, 8)}…)` : t("All accounts")}</option>
                </select>
              </div>
              <div className="col-span-12 md:col-span-2">
                <label className="text-sm font-semibold">{t("Role")}</label>
                <select className="select select-bordered rounded-xl w-full mt-2" value={fRole} onChange={(e) => { setFRole(e.target.value); setPage(1); }}>
                  <option value="">{t("All roles")}</option>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div className="col-span-12 md:col-span-2">
                <label className="text-sm font-semibold">{t("Status")}</label>
                <select className="select select-bordered rounded-xl w-full mt-2" value={fStatus} onChange={(e) => { setFStatus(e.target.value); setPage(1); }}>
                  <option value="">{t("All")}</option>
                  <option value="active">{t("Active")}</option>
                  <option value="inactive">{t("Inactive")}</option>
                </select>
              </div>
              <div className="col-span-12 md:col-span-1 flex md:justify-end">
                <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                  <svg className={`w-4.5 h-4.5 w-5 h-5 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto border border-base-300 rounded-xl mt-5 min-h-64">
              <table className="table">
                <thead>
                  <tr className="border-base-300">
                    <th className="text-base-content font-semibold">{t("Email")}</th>
                    <th className="text-base-content font-semibold">{t("Account")}</th>
                    <th className="text-base-content font-semibold">{t("Role")}</th>
                    <th className="text-base-content font-semibold">{t("Status")}</th>
                    <th className="text-base-content font-semibold">{t("Verified")}</th>
                    <th className="text-base-content font-semibold">{t("Created")}</th>
                    <th className="text-base-content font-semibold text-right">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {slice.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center text-base-content/60 py-20">{t("No users found.")}</td>
                    </tr>
                  ) : (
                    slice.map((u) => (
                      <tr key={u.id} className="border-base-200">
                        <td className="font-medium">{u.email}</td>
                        <td>
                          <div className="font-medium">{defaultAccount?.name ?? accountName("")}</div>
                          <div className="text-xs text-base-content/40">{defaultAccount?.id ?? ""}</div>
                        </td>
                        <td><span className="badge badge-outline rounded-full px-3">{u.role}</span></td>
                        <td>
                          {u.is_active ? (
                            <span className="badge badge-neutral rounded-full px-3">{t("Active")}</span>
                          ) : (
                            <span className="badge rounded-full px-3 bg-base-200 text-base-content/60 border-0">{t("Inactive")}</span>
                          )}
                        </td>
                        <td>
                          {u.is_verified ? (
                            <span className="badge badge-success badge-outline rounded-full px-3 gap-1">
                              <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3" fill="none" viewBox="0 0 24 24" strokeWidth="2.5" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                              </svg>
                              {t("Verified")}
                            </span>
                          ) : (
                            <span className="badge badge-ghost rounded-full px-3 text-base-content/50">{t("Unverified")}</span>
                          )}
                        </td>
                        <td className="text-sm text-base-content/70">{fmtDate(u.created_at)}</td>
                        <td className="text-right whitespace-nowrap">
                          <button type="button" className="btn btn-ghost btn-sm btn-square" title={t("Edit user")} onClick={() => openEdit(u)}>
                            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" />
                            </svg>
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm btn-square" title={t("Reset password")} onClick={() => { setResetUser(u); setResetPw(""); setMErrors({}); }}>
                            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 0 1 3 3m3 0a6 6 0 0 1-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1 1 21.75 8.25Z" />
                            </svg>
                          </button>
                          {u.is_active ? (
                            <button type="button" className="btn btn-ghost btn-sm btn-square text-error" title={t("Deactivate user")} onClick={() => toggleActive(u)}>
                              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M22 10.5h-6m-2.25-4.125a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0ZM4 19.235v-.11a6.375 6.375 0 0 1 12.75 0v.109A12.318 12.318 0 0 1 10.374 21c-2.331 0-4.512-.645-6.374-1.766Z" />
                              </svg>
                            </button>
                          ) : (
                            <button type="button" className="btn btn-ghost btn-sm btn-square text-success" title={t("Reactivate user")} onClick={() => toggleActive(u)}>
                              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M18 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0ZM3 19.235v-.11a6.375 6.375 0 0 1 12.75 0v.109A12.318 12.318 0 0 1 9.374 21c-2.331 0-4.512-.645-6.374-1.766Z" />
                              </svg>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="flex flex-wrap items-center justify-between gap-4 mt-5">
              <div className="flex items-center gap-3">
                <span className="text-sm text-base-content/50">{t("Rows per page")}</span>
                <select className="select select-bordered select-sm rounded-lg" style={{ width: "4.5rem" }} value={pageSize} onChange={(e) => { setPageSize(parseInt(e.target.value, 10)); setPage(1); }}>
                  {PAGE_SIZES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <span className="text-sm text-base-content/50 ml-2 whitespace-nowrap">
                  {filtered.length
                    ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, filtered.length)} ${t("of")} ${filtered.length} ${t("entries")}`
                    : `${t("Showing")} 0 ${t("to")} 0 ${t("of")} 0 ${t("entries")}`}
                </span>
              </div>
              <div className="join">
                <button type="button" className="join-item btn btn-sm" disabled={curPage <= 1} onClick={() => gotoPage(curPage - 1)}>‹ {t("Previous")}</button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                  <button key={p} type="button" className={`join-item btn btn-sm ${p === curPage ? "btn-active btn-neutral" : ""}`} onClick={() => gotoPage(p)}>
                    {p}
                  </button>
                ))}
                <button type="button" className="join-item btn btn-sm" disabled={curPage >= totalPages} onClick={() => gotoPage(curPage + 1)}>{t("Next")} ›</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Create / Edit User modal (ui/users.html 复刻) */}
      <dialog className="modal" open={modalOpen}>
        <div className="modal-box max-w-xl p-8 rounded-2xl">
          <button type="button" className="btn btn-sm btn-circle btn-ghost absolute right-4 top-4" onClick={() => setModalOpen(false)} title="Close">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
          <h3 className="text-2xl font-bold">{editing ? t("Edit User") : t("Create User")}</h3>
          <p className="text-base-content/50 mt-1.5">
            {editing ? `${t("Update")} ${editing.email}. ${t("Leave password unchanged.")}` : t("Create a new user in any account. The user will be able to log in immediately.")}
          </p>

          <div className="mt-6 space-y-5">
            <div>
              <label className="text-sm font-semibold">{t("Email")} <span className="text-error">*</span></label>
              <input
                type="email"
                placeholder="user@example.com"
                className={`input input-bordered rounded-xl w-full mt-2 ${mErrors.email ? "input-error" : ""}`}
                value={uEmail}
                onChange={(e) => { setUEmail(e.target.value); setMErrors((m) => ({ ...m, email: "" })); }}
              />
              {errOf("email")}
            </div>

            {!editing ? (
              <div className="space-y-5">
                <div>
                  <label className="text-sm font-semibold">{t("Password")} <span className="text-error">*</span></label>
                  <div className="relative mt-2">
                    <input
                      type={showPw ? "text" : "password"}
                      className={`input input-bordered rounded-xl w-full pr-11 ${mErrors.password ? "input-error" : ""}`}
                      value={uPassword}
                      onChange={(e) => { setUPassword(e.target.value); setMErrors((m) => ({ ...m, password: "" })); }}
                    />
                    <button type="button" className="btn btn-ghost btn-xs btn-square absolute right-1 top-1/2 -translate-y-1/2" onClick={() => setShowPw((s) => !s)}>
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                        {showPw ? (
                          <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 0 0 1.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.451 10.451 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.522 10.522 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243m4.242 4.242L9.88 9.88" />
                        ) : (
                          <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
                        )}
                      </svg>
                    </button>
                  </div>
                  {errOf("password")}
                </div>
                <div>
                  <label className="text-sm font-semibold">{t("Confirm Password")} <span className="text-error">*</span></label>
                  <div className="relative mt-2">
                    <input
                      type={showPw ? "text" : "password"}
                      className={`input input-bordered rounded-xl w-full pr-11 ${mErrors.confirm ? "input-error" : ""}`}
                      value={uConfirm}
                      onChange={(e) => { setUConfirm(e.target.value); setMErrors((m) => ({ ...m, confirm: "" })); }}
                    />
                    <button type="button" className="btn btn-ghost btn-xs btn-square absolute right-1 top-1/2 -translate-y-1/2" onClick={() => setShowPw((s) => !s)}>
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                        {showPw ? (
                          <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 0 0 1.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.451 10.451 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.522 10.522 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243m4.242 4.242L9.88 9.88" />
                        ) : (
                          <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
                        )}
                      </svg>
                    </button>
                  </div>
                  {errOf("confirm")}
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-5">
              <div>
                <label className="text-sm font-semibold">{t("Account")} <span className="text-error">*</span></label>
                <select className={`select select-bordered rounded-xl w-full mt-2 ${mErrors.account ? "select-error" : ""}`} value={uAccount} onChange={(e) => { setUAccount(e.target.value); setMErrors((m) => ({ ...m, account: "" })); }} disabled={!!editing}>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
                {errOf("account")}
              </div>
              <div>
                <label className="text-sm font-semibold">{t("Role")} <span className="text-error">*</span></label>
                <select className={`select select-bordered rounded-xl w-full mt-2 ${mErrors.role ? "select-error" : ""}`} value={uRole} onChange={(e) => { setURole(e.target.value); setMErrors((m) => ({ ...m, role: "" })); }}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
                {errOf("role")}
              </div>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input type="checkbox" className="checkbox checkbox-sm" checked={uActive} onChange={(e) => setUActive(e.target.checked)} />
              <span className="text-sm font-medium">{t("Active (can log in)")}</span>
            </label>
          </div>

          <div className="modal-action mt-8 -mb-2 -mx-2 px-2 pt-5 border-t border-base-200">
            <button type="button" className="btn btn-outline rounded-xl" onClick={() => setModalOpen(false)}>{t("Cancel")}</button>
            <button type="button" className="btn btn-neutral rounded-xl px-6" onClick={save}>{editing ? t("Save Changes") : t("Create User")}</button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button onClick={() => setModalOpen(false)}>close</button>
        </form>
      </dialog>

      {/* Reset password modal */}
      <dialog className="modal" open={!!resetUser}>
        <div className="modal-box max-w-md p-8 rounded-2xl">
          <button type="button" className="btn btn-sm btn-circle btn-ghost absolute right-4 top-4" onClick={() => setResetUser(null)} title="Close">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
          <h3 className="text-2xl font-bold">{t("Reset Password")}</h3>
          <p className="text-base-content/50 mt-1.5">{resetUser ? `${t("Set a new password for")} ${resetUser.email}` : ""}</p>
          <div className="mt-6">
            <label className="text-sm font-semibold">{t("New Password")} <span className="text-error">*</span></label>
            <div className="relative mt-2">
              <input
                type={resetShow ? "text" : "password"}
                className={`input input-bordered rounded-xl w-full pr-11 ${mErrors.reset ? "input-error" : ""}`}
                value={resetPw}
                onChange={(e) => { setResetPw(e.target.value); setMErrors((m) => ({ ...m, reset: "" })); }}
              />
              <button type="button" className="btn btn-ghost btn-xs btn-square absolute right-1 top-1/2 -translate-y-1/2" onClick={() => setResetShow((s) => !s)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
                </svg>
              </button>
            </div>
            {errOf("reset")}
          </div>
          <div className="modal-action mt-8 -mb-2 -mx-2 px-2 pt-5 border-t border-base-200">
            <button type="button" className="btn btn-outline rounded-xl" onClick={() => setResetUser(null)}>{t("Cancel")}</button>
            <button type="button" className="btn btn-neutral rounded-xl px-6" onClick={submitReset}>{t("Reset Password")}</button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button onClick={() => setResetUser(null)}>close</button>
        </form>
      </dialog>

      {/* Toasts */}
      <div className="toast toast-top toast-end z-50">
        {toasts.map((x) => (
          <div key={x.id} className={`alert alert-${x.kind} rounded-xl shadow-lg text-sm py-3`}>{x.msg}</div>
        ))}
      </div>
    </ConsoleShell>
  );
}
