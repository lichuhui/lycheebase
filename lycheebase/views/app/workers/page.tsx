// @ts-nocheck
// Workers: Waymark queue depth + worker health (PRD M6 观测).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Worker = {
  worker_id: number;
  throughput_per_min: number;
  total_completed: number;
  median_dequeue_ms: number | null;
  median_handling_ms: number | null;
  dispatch_queue_size: number | null;
  last_action_at: string | null;
};

type Observability = {
  queue_depth: number;
  workers: Worker[];
  instances_total: number;
  instances_by_status: Record<string, number>;
  schedules: number;
};

export default function WorkersPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [data, setData] = useState<Observability | null>(null);
  const [error, setError] = useState("");

  const load = () => {
    apiPost<Observability>("/api/v1/observability", {})
      .then(setData)
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, []);

  return (
    <ConsoleShell active="/workers">
      <h1>{t("Workers & Queue")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <div className="stat-grid">
        <div className="stat">
          <div className="value">{data?.queue_depth ?? "…"}</div>
          <div className="label">{t("Queue depth")}</div>
        </div>
        <div className="stat">
          <div className="value">{data?.workers?.length ?? "…"}</div>
          <div className="label">{t("Workers")}</div>
        </div>
        <div className="stat">
          <div className="value">{data?.instances_total ?? "…"}</div>
          <div className="label">{t("Instances")}</div>
        </div>
        <div className="stat">
          <div className="value">{data?.schedules ?? "…"}</div>
          <div className="label">{t("Schedules")}</div>
        </div>
      </div>

      <Card title={t("Workers")}>
        {data && data.workers.length === 0 ? (
          <p className="muted">{t("No workers connected (start `lycheebase workflow-worker`).")}</p>
        ) : null}
        {data && data.workers.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>{t("Worker")}</th>
                <th>{t("Throughput/min")}</th>
                <th>{t("Completed")}</th>
                <th>{t("Dequeue ms")}</th>
                <th>{t("Handling ms")}</th>
              </tr>
            </thead>
            <tbody>
              {data.workers.map((w) => (
                <tr key={w.worker_id}>
                  <td>{w.worker_id}</td>
                  <td>{w.throughput_per_min.toFixed(1)}</td>
                  <td>{w.total_completed}</td>
                  <td>{w.median_dequeue_ms ?? "—"}</td>
                  <td>{w.median_handling_ms ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </Card>

      <Card title={t("Instances by status")}>
        {data && Object.keys(data.instances_by_status).length === 0 ? (
          <p className="muted">{t("No workflow instances yet.")}</p>
        ) : null}
        {data && Object.keys(data.instances_by_status).length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>{t("Status")}</th>
                <th>{t("Count")}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(data.instances_by_status).map(([status, count]) => (
                <tr key={status}>
                  <td>
                    <Badge kind={status === "completed" ? "ok" : "info"}>{status}</Badge>
                  </td>
                  <td>{count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </Card>
    </ConsoleShell>
  );
}
