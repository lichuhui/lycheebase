// @ts-nocheck
// Groups: manage user groups and memberships (PRD M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Group = { id: string; name: string; description: string | null; member_count: number };
type User = { id: string; email: string; role: string };

export default function GroupsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [groups, setGroups] = useState<Group[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState("");
  const [newName, setNewName] = useState("");
  const [memberAdds, setMemberAdds] = useState<Record<string, string>>({});

  const load = () => {
    apiPost<{ groups: Group[] }>("/api/v1/groups/list", {})
      .then((r) => setGroups(r.groups))
      .catch((err: Error) => setError(err.message));
    apiPost<{ users: User[] }>("/api/v1/users/list", {})
      .then((r) => setUsers(r.users))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const createGroup = async () => {
    try {
      await apiPost("/api/v1/groups/create", { name: newName });
      setNewName("");
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const addMember = async (groupId: string, userId: string) => {
    try {
      await apiPost(`/api/v1/groups/${groupId}/members/add`, { user_ids: [userId] });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const deleteGroup = async (groupId: string) => {
    try {
      await apiPost("/api/v1/groups/delete", { group_id: groupId });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/groups">
      <h1>{t("Groups")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={t("Create group")}>
        <div className="form-row">
          <label htmlFor="group-name">{t("Name")}</label>
          <input
            id="group-name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t("e.g. pii_access")}
          />
          <button type="button" onClick={createGroup}>
            Create
          </button>
        </div>
      </Card>

      <Card title={`${groups.length} group(s)`}>
        {groups.map((group) => (
          <div key={group.id} style={{ marginBottom: 14 }}>
            <strong>{group.name}</strong>{" "}
            <span className="muted">
              {group.description ?? ""} · {group.member_count} member(s)
            </span>{" "}
            <button type="button" className="danger" onClick={() => deleteGroup(group.id)}>
              Delete
            </button>
            <div className="form-row">
              <label htmlFor={`gm-${group.id}`}>{t("Add member")}</label>
              <select
                id={`gm-${group.id}`}
                value={memberAdds[group.id] ?? ""}
                onChange={(e) => setMemberAdds({ ...memberAdds, [group.id]: e.target.value })}
              >
                <option value="">{t("\u2014 select user \u2014")}</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email} ({u.role})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  const userId = memberAdds[group.id];
                  if (userId) addMember(group.id, userId);
                }}
              >
                Add
              </button>
            </div>
          </div>
        ))}
        {groups.length === 0 ? <p className="muted">{t("No groups yet.")}</p> : null}
      </Card>
    </ConsoleShell>
  );
}
