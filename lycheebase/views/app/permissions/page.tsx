// Permissions matrix: system permissions + per-role grants (PRD M5/M9).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Permission = { id: string; name: string; description: string | null };
type Role = { id: string; name: string; permissions: string[] };

export default function PermissionsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [perms, setPerms] = useState<Permission[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const totalPages = Math.max(1, Math.ceil(perms.length / pageSize));
  const start = (curPage - 1) * pageSize;
  const slice = perms.slice(start, start + pageSize);
  const [roles, setRoles] = useState<Role[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    apiPost<{ permissions: Permission[] }>("/api/v1/permissions/list_all", {})
      .then((r) => setPerms(r.permissions))
      .catch((err: Error) => setError(err.message));
    apiPost<{ roles: Role[] }>("/api/v1/roles/list_detailed", {})
      .then((r) => setRoles(r.roles))
      .catch((err: Error) => setError(err.message));
  }, []);

  const matrix = slice.map((p) => ({
    permission: p,
    granted: roles.filter((r) => (r.permissions ?? []).includes(p.name)).length,
  }));

  return (
    <ConsoleShell active="/permissions">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card title={`${t("Permissions")} (${perms.length})`}>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Name")}</th>
                    <th>{t("Description")}</th>
                    <th>{t("Roles granting")}</th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.map(({ permission, granted }) => (
                    <tr key={permission.id}>
                      <td>
                        <code className="font-mono text-sm">{permission.name}</code>
                      </td>
                      <td className="text-sm text-base-content/50">{permission.description ?? "—"}</td>
                      <td>
                        <Badge kind={granted > 0 ? "ok" : "info"}>
                          {granted} {t("role(s)")}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                  {perms.length === 0 ? (
                    <tr>
                      <td className="text-base-content/50" colSpan={3}>
                        {t("Loading…")}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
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
                              {perms.length
                                ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, perms.length)} ${t("of")} ${perms.length} ${t("entries")}`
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

          </Card>
        </div>
      </div>
    </ConsoleShell>
  );
}
