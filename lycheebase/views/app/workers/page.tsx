// Workers: Waymark queue depth + worker health (PRD M6 观测).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, PageHeader } from "../../components/ui";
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
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <PageHeader title={t("Workers & Queue")} subtitle={serverState.app_name} />
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
              <strong className="text-2xl font-bold">{data?.queue_depth ?? "…"}</strong>
              <p className="mt-1 text-xs text-base-content/50">{t("Queue depth")}</p>
            </div>
            <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
              <strong className="text-2xl font-bold">{data?.workers?.length ?? "…"}</strong>
              <p className="mt-1 text-xs text-base-content/50">{t("Workers")}</p>
            </div>
            <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
              <strong className="text-2xl font-bold">{data?.instances_total ?? "…"}</strong>
              <p className="mt-1 text-xs text-base-content/50">{t("Instances")}</p>
            </div>
            <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
              <strong className="text-2xl font-bold">{data?.schedules ?? "…"}</strong>
              <p className="mt-1 text-xs text-base-content/50">{t("Schedules")}</p>
            </div>
          </div>

          <Card title={t("Workers")}>
            {data && data.workers.length === 0 ? (
              <p className="text-base-content/50">{t("No workers connected (start `lycheebase workflow-worker`).")}</p>
            ) : null}
            {data && data.workers.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="table">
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
                        <td className="font-mono">{w.worker_id}</td>
                        <td className="font-mono">{w.throughput_per_min.toFixed(1)}</td>
                        <td className="font-mono">{w.total_completed}</td>
                        <td className="font-mono">{w.median_dequeue_ms ?? "—"}</td>
                        <td className="font-mono">{w.median_handling_ms ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </Card>

          <Card title={t("Instances by status")}>
            {data && Object.keys(data.instances_by_status).length === 0 ? (
              <p className="text-base-content/50">{t("No workflow instances yet.")}</p>
            ) : null}
            {data && Object.keys(data.instances_by_status).length > 0 ? (
              <div className="overflow-x-auto">
                <table className="table">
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
                        <td className="font-mono">{count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </Card>
        </div>
      </div>
    </ConsoleShell>
  );
}
