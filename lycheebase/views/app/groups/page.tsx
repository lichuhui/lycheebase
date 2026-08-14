// Groups: manage user groups and memberships (PRD M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote, Input, Label, Modal } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Group = { id: string; name: string; description: string | null; member_count: number };
type User = { id: string; email: string; role: string };

export default function GroupsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [groups, setGroups] = useState<Group[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  const filtered = groups.filter((group_) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (group_.name ?? "").toLowerCase().includes(q);
  });
const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const start = (curPage - 1) * pageSize;
const slice = filtered.slice(start, start + pageSize);
  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 600);
  };
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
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
    if (!newName.trim()) return;
    try {
      await apiPost("/api/v1/groups/create", { name: newName });
      setNewName("");
      setCreateOpen(false);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const addMember = async (groupId: string, userId: string) => {
    try {
      await apiPost(`/api/v1/groups/${groupId}/members/add`, { user_ids: [userId] });
      setMemberAdds({ ...memberAdds, [groupId]: "" });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const deleteGroup = async (group: Group) => {
    if (!window.confirm(t('Delete group "{name}"?', { name: group.name }))) return;
    try {
      await apiPost("/api/v1/groups/delete", { group_id: group.id });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/groups">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
                

        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card title={`${groups.length} ${t("group(s)")}`} actions={
            <>
              <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
              <button type="button" className="btn btn-neutral rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {t("Create group")}
              </button>
            </>
          }>
            <div className="mb-4 flex items-center gap-2">
                <label className="input input-bordered rounded-xl flex-1 max-w-sm flex items-center gap-2.5">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/40" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                  </svg>
                  <input type="text" className="grow" placeholder={t("Search groups...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
                </label>
              </div>
              
            <div className="space-y-4">
              {slice.map((group) => (
                <div key={group.id} className="rounded-2xl border border-base-300 p-4">
                  <div className="flex items-center justify-between">
                    <div className="min-w-0">
                      <strong className="font-mono text-sm">{group.name}</strong>
                      <span className="ml-2 text-xs text-base-content/50">
                        {group.description ?? ""} · {group.member_count} {t("member(s)")}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs btn-square btn-error"
                      title={t("Delete")}
                      onClick={() => deleteGroup(group)}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                      </svg>
                    </button>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <select
                      className="select select-bordered select-sm rounded-xl flex-1"
                      value={memberAdds[group.id] ?? ""}
                      onChange={(e) => setMemberAdds({ ...memberAdds, [group.id]: e.target.value })}
                    >
                      <option value="">{t("— select user —")}</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.email} ({u.role})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-outline rounded-xl btn-sm"
                      onClick={() => {
                        const userId = memberAdds[group.id];
                        if (userId) addMember(group.id, userId);
                      }}
                    >
                      {t("Add")}
                    </button>
                  </div>
                </div>
              ))}
              {groups.length === 0 ? (
                <p className="text-base-content/50">{t("No groups yet.")}</p>
              ) : null}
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
                    {groups.length
                      ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, filtered.length)} ${t("of")} ${groups.length} ${t("entries")}`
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
          </Card>
        </div>
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("Create group")}
        subtitle={t("Groups bundle account members for shared access.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={createGroup}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div>
          <Label htmlFor="group-name">{t("Name")}</Label>
          <Input
            id="group-name"
            className="input-bordered rounded-xl font-mono"
            placeholder={t("e.g. pii_access")}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
        </div>
      </Modal>
    </ConsoleShell>
  );
}
