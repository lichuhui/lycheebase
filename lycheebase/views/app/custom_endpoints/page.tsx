// @ts-nocheck
// Custom endpoints: slug -> workflow dispatch (PRD M4/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";

type Endpoint = {
  slug: string;
  workflow: string;
  description: string | null;
  is_active: boolean;
};

export default function CustomEndpointsPage() {
  const serverState = useServer();
  const [endpoints, setEndpoints] = useState<Endpoint[]>([]);
  const [slug, setSlug] = useState("");
  const [workflow, setWorkflow] = useState("RecordHookWorkflow");
  const [error, setError] = useState("");

  const load = () => {
    apiPost<{ endpoints: Endpoint[] }>("/api/v1/custom_endpoints/list", {})
      .then((r) => setEndpoints(r.endpoints ?? []))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(load, []);

  const create = async () => {
    try {
      await apiPost("/api/v1/custom_endpoints/create", {
        slug,
        workflow,
        description: "",
      });
      setSlug("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (s: string) => {
    try {
      await apiPost("/api/v1/custom_endpoints/delete", { slug: s });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/custom_endpoints">
      <h1>Custom Endpoints</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title="New endpoint">
        <div className="form-row">
          <input
            placeholder="slug (e.g. checkout)"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
          />
          <input
            placeholder="workflow"
            value={workflow}
            onChange={(e) => setWorkflow(e.target.value)}
          />
          <button className="btn" onClick={create} disabled={!slug || !workflow}>
            Create
          </button>
        </div>
      </Card>

      <Card title={`Endpoints (${endpoints.length})`}>
        <table>
          <thead>
            <tr>
              <th>Slug</th>
              <th>Workflow</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {endpoints.map((e) => (
              <tr key={e.slug}>
                <td>
                  <code>/api/v1/custom_endpoints/{e.slug}/dispatch</code>
                </td>
                <td>{e.workflow}</td>
                <td>
                  {e.is_active ? <Badge kind="ok">active</Badge> : <Badge kind="warn">off</Badge>}
                </td>
                <td>
                  <button className="btn" onClick={() => remove(e.slug)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {endpoints.length === 0 ? (
              <tr>
                <td className="muted" colSpan={4}>
                  No endpoints yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
