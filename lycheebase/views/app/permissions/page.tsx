// Permissions matrix: system permissions + per-role grants (PRD M5/M9).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, PageHeader } from "../../components/ui";
import { apiPost } from "../../lib/api";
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

  useEffect(() => {
    apiPost<{ permissions: Permission[] }>("/api/v1/permissions/list_all", {})
      .then((r) => setPerms(r.permissions))
      .catch((err: Error) => setError(err.message));
    apiPost<{ roles: Role[] }>("/api/v1/roles/list_detailed", {})
      .then((r) => setRoles(r.roles))
      .catch((err: Error) => setError(err.message));
  }, []);

  const matrix = perms.map((p) => ({
    permission: p,
    granted: roles.filter((r) => (r.permissions ?? []).includes(p.name)).length,
  }));

  return (
    <ConsoleShell active="/permissions">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <PageHeader title={t("Permissions")} subtitle={serverState.app_name} />
        <div className="flex-1 overflow-y-auto p-6">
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
          </Card>
        </div>
      </div>
    </ConsoleShell>
  );
}
