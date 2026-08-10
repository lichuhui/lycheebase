// @ts-nocheck
// Workflows: DAG list + invocation list (M9.5 console: search/status/paging,
// detail, JSON export, requeue).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Instance = {
  instance_id: string;
  workflow_name: string;
  current_status: string;
  created_at: string;
  has_error: boolean;
  has_result: boolean;
};

const STATUS_KIND = (s: string): "ok" | "warn" | "info" =>
  s === "completed" || s === "success" ? "ok" : s === "failed" ? "warn" : "info";

export default function WorkflowsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [workflows, setWorkflows] = useState<string[]>([]);
  const [instances, setInstances] = useState<Instance[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [selected, setSelected] = useState<Instance | null>(null);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadInstances = (cursor?: string) => {
    apiPost<{ instances: Instance[]; next_cursor: string | null }>(
      "/api/v1/workflows/instances/list",
      { status: statusFilter || undefined, cursor: cursor ?? undefined, limit: 25 },
    )
      .then((r) => {
        setInstances(cursor ? [...instances, ...r.instances] : r.instances);
        setNextCursor(r.next_cursor);
      })
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    apiPost<{ workflows: string[] }>("/api/v1/workflows/list", {})
      .then((r) => setWorkflows(r.workflows))
      .catch((err: Error) => setError(err.message));
    loadInstances();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showDetail = async (instance: Instance) => {
    setSelected(instance);
    setDetail(null);
    try {
      const r = await apiPost<{ instance: Record<string, unknown> }>(
        "/api/v1/workflows/instances/detail",
        { instance_id: instance.instance_id },
      );
      setDetail(r.instance);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const requeue = async (instance: Instance) => {
    try {
      const r = await apiPost<{ queued: boolean }>("/api/v1/workflows/instances/requeue", {
        instance_id: instance.instance_id,
      });
      setResult(`Requeued ${instance.workflow_name} (ad-hoc run scheduled)`);
      void r;
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const exportJson = async () => {
    try {
      const r = await apiPost<{ instances: Instance[]; count: number }>(
        "/api/v1/workflows/instances/export",
        { status: statusFilter || undefined },
      );
      const blob = new Blob([JSON.stringify(r.instances, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "workflow-instances.json";
      a.click();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const run = async (name: string) => {
    setError("");
    setResult(null);
    try {
      const response = await apiPost<{ workflow: string; result: unknown }>(
        `/api/v1/workflows/${name}/run`,
        { inputs: {} },
      );
      setResult(`${response.workflow} → ${JSON.stringify(response.result)}`);
      setTimeout(loadInstances, 1500);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/workflows">
      <h1>{t("Workflows")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />
      {result ? <p className="muted">{result}</p> : null}

      <Card title={`Workflows (${workflows.length})`}>
        {workflows.map((name) => (
          <div className="form-row" key={name}>
            <code>{name}</code>
            <button className="btn" onClick={() => run(name)}>
              Run once
            </button>
          </div>
        ))}
        {workflows.length === 0 ? <p className="muted">{t("No workflows registered.")}</p> : null}
      </Card>

      <Card title={`Invocations (${instances.length})`}>
        <div className="form-row">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              loadInstances();
            }}
          >
            <option value="">{t("all statuses")}</option>
            {["queued", "running", "completed", "failed", "pending"].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button className="btn" onClick={() => loadInstances()}>
            Refresh
          </button>
          <button className="btn" onClick={exportJson}>
            Export JSON
          </button>
        </div>
        <table>
          <thead>
            <tr>
              <th>{t("Workflow")}</th>
              <th>{t("Status")}</th>
              <th>{t("Created")}</th>
              <th>{t("Error")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {instances.map((inst) => (
              <tr key={inst.instance_id}>
                <td>
                  <code>{inst.workflow_name}</code>
                </td>
                <td>
                  <Badge kind={STATUS_KIND(inst.current_status)}>{inst.current_status}</Badge>
                </td>
                <td className="muted">{inst.created_at}</td>
                <td>{inst.has_error ? <Badge kind="warn">{t("error")}</Badge> : "—"}</td>
                <td>
                  <button className="btn" onClick={() => showDetail(inst)}>
                    Detail
                  </button>{" "}
                  <button
                    className="btn"
                    onClick={() => requeue(inst)}
                    disabled={inst.current_status === "completed"}
                  >
                    Requeue
                  </button>
                </td>
              </tr>
            ))}
            {instances.length === 0 ? (
              <tr>
                <td className="muted" colSpan={5}>
                  No invocations yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        {nextCursor ? (
          <button className="btn" onClick={() => loadInstances(nextCursor)}>
            Load more
          </button>
        ) : null}
      </Card>

      {selected && detail ? (
        <Card title={`Instance ${selected.instance_id.slice(0, 8)}…`}>
          <table>
            <tbody>
              {Object.entries(detail).map(([key, value]) => (
                <tr key={key}>
                  <td style={{ width: 180 }}>{key}</td>
                  <td>
                    <code>{typeof value === "string" ? value : JSON.stringify(value)}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
    </ConsoleShell>
  );
}
