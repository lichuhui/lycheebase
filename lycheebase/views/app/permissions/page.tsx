// @ts-nocheck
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
      <h1>{t("Permissions")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={`Permissions (${perms.length})`}>
        <table>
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
                  <code>{permission.name}</code>
                </td>
                <td className="muted">{permission.description ?? "—"}</td>
                <td>
                  <Badge kind={granted > 0 ? "ok" : "info"}>
                    {granted} role{granted === 1 ? "" : "s"}
                  </Badge>
                </td>
              </tr>
            ))}
            {perms.length === 0 ? (
              <tr>
                <td className="muted" colSpan={3}>
                  Loading…
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
