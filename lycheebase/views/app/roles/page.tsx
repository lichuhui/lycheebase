// @ts-nocheck
// Roles + Permissions matrix (PRD M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Role = { id: string; name: string; description: string | null; permissions: string[] };
type Permission = { key: string; name: string; description: string | null };

export default function RolesPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [error, setError] = useState("");
  const [newName, setNewName] = useState("");
  const [editPerms, setEditPerms] = useState<Record<string, Set<string>>>({});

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
    try {
      await apiPost("/api/v1/roles/create", { name: newName, permissions: [] });
      setNewName("");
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

  const deleteRole = async (roleId: string) => {
    try {
      await apiPost("/api/v1/roles/delete", { role_id: roleId });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/roles">
      <h1>{t("Roles & Permissions")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={t("Create role")}>
        <div className="form-row">
          <label htmlFor="role-name">{t("Name")}</label>
          <input
            id="role-name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t("e.g. editor")}
          />
          <button type="button" onClick={createRole}>
            Create
          </button>
        </div>
      </Card>

      {roles.map((role) => (
        <Card key={role.id} title={`${role.name} — permission matrix`}>
          <p className="muted">
            {role.description ?? ""}{" "}
            <button type="button" className="danger" onClick={() => deleteRole(role.id)}>
              Delete
            </button>
          </p>
          <table>
            <thead>
              <tr>
                <th>{t("Permission")}</th>
                <th>{t("Granted")}</th>
              </tr>
            </thead>
            <tbody>
              {permissions.map((permission) => (
                <tr key={permission.key}>
                  <td>
                    <code>{permission.key}</code> <span className="muted">{permission.name}</span>
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      checked={(editPerms[role.id] ?? new Set()).has(permission.key)}
                      onChange={() => togglePermission(role, permission.key)}
                    />
                  </td>
                </tr>
              ))}
              {permissions.length === 0 ? (
                <tr>
                  <td colSpan={2} className="muted">
                    No permissions registered in the registry.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      ))}
      {roles.length === 0 ? <p className="muted">{t("No roles yet.")}</p> : null}
    </ConsoleShell>
  );
}
