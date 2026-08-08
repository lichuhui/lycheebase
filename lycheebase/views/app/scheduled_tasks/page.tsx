// @ts-nocheck
// Scheduled tasks: Waymark cron schedules (PRD M4/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";

type Schedule = {
  id: string;
  workflow_name: string;
  schedule_name: string;
  cron_expression: string;
  is_enabled: boolean;
};

export default function ScheduledTasksPage() {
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
      <h1>Scheduled Tasks</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={`Cron schedules (${schedules.length})`}>
        <table>
          <thead>
            <tr>
              <th>Workflow</th>
              <th>Schedule</th>
              <th>Cron</th>
              <th>Status</th>
              <th></th>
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
                    <Badge kind="ok">enabled</Badge>
                  ) : (
                    <Badge kind="warn">paused</Badge>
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
