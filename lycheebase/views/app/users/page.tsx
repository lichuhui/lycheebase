// @ts-nocheck
// Users: account members + role management (PRD M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type User = { id: string; email: string; role: string };

const ROLES = ["admin", "user", "member"];

export default function UsersPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState("");

  const load = () => {
    apiPost<{ users: User[] }>("/api/v1/users/list", {})
      .then((r) => setUsers(r.users))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
  }, []);

  const changeRole = async (userId: string, role: string) => {
    try {
      await apiPost("/api/v1/users/update_role", { user_id: userId, role });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/users">
      <h1>{t("Users")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={`${users.length} account member(s)`}>
        <table>
          <thead>
            <tr>
              <th>{t("Email")}</th>
              <th>{t("Role")}</th>
              <th>{t("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.email}</td>
                <td>
                  <Badge kind={u.role === "admin" ? "info" : "ok"}>{u.role}</Badge>
                </td>
                <td>
                  <select value={u.role} onChange={(e) => changeRole(u.id, e.target.value)}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
            {users.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">
                  No members.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
