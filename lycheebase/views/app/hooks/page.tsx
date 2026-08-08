// @ts-nocheck
// Hooks: record-event -> workflow triggers (PRD M4/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";

type Hook = {
  id: string;
  collection_id: string;
  event: string;
  workflow: string;
  is_active: boolean;
};

export default function HooksPage() {
  const serverState = useServer();
  const [hooks, setHooks] = useState<Hook[]>([]);
  const [error, setError] = useState("");

  const load = () => {
    apiPost<{ hooks: Hook[] }>("/api/v1/hooks/list", {})
      .then((r) => setHooks(r.hooks ?? []))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(load, []);

  const remove = async (id: string) => {
    try {
      await apiPost("/api/v1/hooks/delete", { id });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/hooks">
      <h1>Hooks</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={`Record hooks (${hooks.length})`}>
        <table>
          <thead>
            <tr>
              <th>Event</th>
              <th>Workflow</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {hooks.map((h) => (
              <tr key={h.id}>
                <td>
                  <Badge kind="info">{h.event}</Badge>
                </td>
                <td>
                  <code>{h.workflow}</code>
                </td>
                <td>
                  {h.is_active ? (
                    <Badge kind="ok">active</Badge>
                  ) : (
                    <Badge kind="warn">paused</Badge>
                  )}
                </td>
                <td>
                  <button className="btn" onClick={() => remove(h.id)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {hooks.length === 0 ? (
              <tr>
                <td className="muted" colSpan={4}>
                  No hooks yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
