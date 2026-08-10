// @ts-nocheck
// Scheduled tasks: Waymark cron schedules (PRD M4/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Schedule = {
  id: string;
  workflow_name: string;
  schedule_name: string;
  cron_expression: string;
  is_enabled: boolean;
};

export default function ScheduledTasksPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [error, setError] = useState("");

  const load = () => {
    apiPost<{ schedules: Schedule[] }>("/api/v1/schedules/list_detailed", {})
      .then((r) => setSchedules(r.schedules ?? []))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(load, []);

  const pause = async (s: Schedule) => {
    try {
      await apiPost("/api/v1/schedules/pause", {
        workflow: s.workflow_name,
        schedule_name: s.schedule_name,
      });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const resume = async (s: Schedule) => {
    try {
      await apiPost("/api/v1/schedules/resume", {
        workflow: s.workflow_name,
        schedule_name: s.schedule_name,
      });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (s: Schedule) => {
    try {
      await apiPost("/api/v1/schedules/delete", {
        workflow: s.workflow_name,
        schedule_name: s.schedule_name,
      });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/scheduled_tasks">
      <h1>{t("Scheduled Tasks")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={`Cron schedules (${schedules.length})`}>
        <table>
          <thead>
            <tr>
              <th>{t("Workflow")}</th>
              <th>{t("Schedule")}</th>
              <th>{t("Cron")}</th>
              <th>{t("Status")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {schedules.map((s) => (
              <tr key={s.id}>
                <td>
                  <code>{s.workflow_name}</code>
                </td>
                <td>{s.schedule_name}</td>
                <td>
                  <code>{s.cron_expression}</code>
                </td>
                <td>
                  {s.is_enabled ? (
                    <Badge kind="ok">{t("enabled")}</Badge>
                  ) : (
                    <Badge kind="warn">{t("paused")}</Badge>
                  )}
                </td>
                <td>
                  <button className="btn" onClick={() => (s.is_enabled ? pause(s) : resume(s))}>
                    {s.is_enabled ? "Pause" : "Resume"}
                  </button>{" "}
                  <button className="btn" onClick={() => remove(s)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {schedules.length === 0 ? (
              <tr>
                <td className="muted" colSpan={5}>
                  No schedules yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
