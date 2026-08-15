// Roles + Permissions matrix (PRD M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useI18n } from "../../lib/i18n";

type Role = { id: string; name: string; description: string | null; permissions: string[] };
type Permission = { key: string; name: string; description: string | null };

export default function RolesPage() {
  const { t } = useI18n();
  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [editPerms, setEditPerms] = useState<Record<string, Set<string>>>({});
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  const filtered = roles.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return r.name.toLowerCase().includes(q) || (r.description ?? "").toLowerCase().includes(q);
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const start = (curPage - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);
  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 600);
  };

  const load = () => {
    apiPost<{ roles: Role[] }>("/api/v1/roles/list", {})
      .then((r) => {
        setRoles(r.roles);
        setEditPerms(
          Object.fromEntries(r.roles.map((role) => [role.id, new Set(role.permissions ?? [])])),
        );
      })
      .catch((err: Error) => setError(err.message));
    apiPost<{ permissions: Permission[] }>("/api/v1/permissions/list", {})
      .then((r) => setPermissions(r.permissions))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const createRole = async () => {
    if (!newName.trim()) return;
    try {
      await apiPost("/api/v1/roles/create", { name: newName, permissions: [] });
      setNewName("");
      setCreateOpen(false);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const togglePermission = async (role: Role, key: string) => {
    const next = new Set(editPerms[role.id] ?? []);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setEditPerms({ ...editPerms, [role.id]: next });
    try {
      await apiPost("/api/v1/roles/update", { role_id: role.id, permissions: [...next] });
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const deleteRole = async (role: Role) => {
    if (!window.confirm(t('Delete role "{name}"?', { name: role.name }))) return;
    try {
      await apiPost("/api/v1/roles/delete", { role_id: role.id });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/roles">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          {/* Roles card */}
          <div className="card bg-base-100 border border-base-300 rounded-2xl">
            <div className="card-body p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="card-title text-xl font-bold">{t("Roles & Permissions")}</h2>
                  <p className="text-base-content/50 mt-1">{t("Roles group permissions granted to account members.")}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                    <svg className={`w-5 h-5 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                    </svg>
                  </button>
                  <button type="button" className="btn btn-neutral rounded-xl" onClick={() => setCreateOpen(true)}>
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                    </svg>
                    {t("Create role")}
                  </button>
                </div>
              </div>
              {/* Search */}
              <div className="mt-4 flex items-center gap-2">
                <label className="input input-bordered rounded-xl flex-1 max-w-sm flex items-center gap-2.5">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/40" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                  </svg>
                  <input type="text" className="grow" placeholder={t("Search roles...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
                </label>
              </div>
          {filtered.length === 0 ? (
            <Card>
              <p className="text-base-content/50">{t("No roles yet.")}</p>
            </Card>
          ) : (
            slice.map((role) => (
              <Card
                key={role.id}
                title={
                  <span className="flex items-center gap-2">
                    <span className="font-mono">{role.name}</span>
                    <Badge kind="info">{role.permissions?.length ?? 0}</Badge>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs btn-error"
                      title={t("Delete")}
                      onClick={() => deleteRole(role)}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                      </svg>
                    </button>
                  </span>
                }
              >
                {role.description ? <p className="mb-3 text-sm text-base-content/60">{role.description}</p> : null}
                <div className="overflow-x-auto">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t("Permission")}</th>
                        <th className="w-24 text-center">{t("Granted")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {permissions.map((permission) => (
                        <tr key={permission.key}>
                          <td>
                            <code className="font-mono text-sm">{permission.key}</code>
                            <span className="ml-2 text-sm text-base-content/50">{permission.name}</span>
                          </td>
                          <td className="text-center">
                            <input
                              type="checkbox"
                              className="checkbox checkbox-sm checkbox-primary"
                              checked={(editPerms[role.id] ?? new Set()).has(permission.key)}
                              onChange={() => togglePermission(role, permission.key)}
                            />
                          </td>
                        </tr>
                      ))}
                      {permissions.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="text-base-content/50">
                            {t("No permissions registered in the registry.")}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </Card>
          )))}

            {/* Pagination */}
            <div className="flex flex-wrap items-center justify-between gap-4 mt-4">
              <div className="flex items-center gap-3">
                <span className="text-sm text-base-content/50">{t("Rows per page")}</span>
                <select className="select select-bordered select-sm rounded-lg" style={{ width: "4.5rem" }} value={pageSize} onChange={(e) => { setPageSize(parseInt(e.target.value, 10)); setCurPage(1); }}>
                  {[10, 25, 50, 100].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <span className="text-sm text-base-content/50 ml-2 whitespace-nowrap">
                  {roles.length
                    ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, filtered.length)} ${t("of")} ${filtered.length} ${t("entries")}`
                    : `${t("Showing")} 0 ${t("to")} 0 ${t("of")} 0 ${t("entries")}`}
                </span>
              </div>
              <div className="join">
                <button type="button" className="join-item btn btn-sm" disabled={curPage <= 1} onClick={() => setCurPage(curPage - 1)}>‹ {t("Previous")}</button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                  <button key={p} type="button" className={`join-item btn btn-sm ${p === curPage ? "btn-active btn-neutral" : ""}`} onClick={() => setCurPage(p)}>
                    {p}
                  </button>
                ))}
                <button type="button" className="join-item btn btn-sm" disabled={curPage >= totalPages} onClick={() => setCurPage(curPage + 1)}>{t("Next")} ›</button>
              </div>
            </div>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("Create role")}
        subtitle={t("Roles group permissions granted to account members.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={createRole}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div>
          <Label htmlFor="role-name">{t("Name")}</Label>
          <Input
            id="role-name"
            className="input-bordered rounded-xl font-mono"
            placeholder={t("e.g. editor")}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
        </div>
      </Modal>
    </ConsoleShell>
  );
}
