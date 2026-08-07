// @ts-nocheck
// Workflows: list registered DAGs + run one once (PRD M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";

export default function WorkflowsPage() {
  const serverState = useServer();
  const [workflows, setWorkflows] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    apiPost<{ workflows: string[] }>("/api/v1/workflows/list", {})
      .then((r) => setWorkflows(r.workflows))
      .catch((err: Error) => setError(err.message));
  }, []);

  const run = async (name: string) => {
    setError("");
    setResult(null);
    try {
      const response = await apiPost<{ workflow: string; result: unknown }>(
        `/api/v1/workflows/${name}/run`,
        { inputs: {} },
      );
      setResult(`${response.workflow} → ${JSON.stringify(response.result)}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/workflows">
      <h1>Workflows</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />
      {result ? (
        <p>
          <Badge kind="ok">ran</Badge> {result}
        </p>
      ) : null}

      <Card title={`${workflows.length} registered workflow(s)`}>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {workflows.map((name) => (
              <tr key={name}>
                <td>
                  <code>{name}</code>
                </td>
                <td>
                  <button type="button" className="secondary" onClick={() => run(name)}>
                    Run once
                  </button>
                </td>
              </tr>
            ))}
            {workflows.length === 0 ? (
              <tr>
                <td colSpan={2} className="muted">
                  No workflows registered.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
