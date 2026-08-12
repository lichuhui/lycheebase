// Users: account members + role management (PRD M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, PageHeader } from "../../components/ui";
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
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col -mx-6 -mt-2">
        <PageHeader title={t("Users")} subtitle={serverState.app_name} />
        <div className="flex-1 overflow-y-auto p-6">
          <Card title={`${users.length} ${t("account member(s)")}`}>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Email")}</th>
                    <th>{t("Role")}</th>
                    <th className="w-48">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="font-mono">{u.email}</td>
                      <td>
                        <Badge kind={u.role === "admin" ? "info" : "ok"}>{u.role}</Badge>
                      </td>
                      <td>
                        <select
                          className="select select-bordered select-sm rounded-xl"
                          value={u.role}
                          onChange={(e) => changeRole(u.id, e.target.value)}
                        >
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
                      <td colSpan={3} className="text-base-content/50">
                        {t("No members.")}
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
