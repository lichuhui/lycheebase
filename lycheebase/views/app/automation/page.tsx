// @ts-nocheck
// Automation hub: hooks / webhooks / custom endpoints / schedules tabs (M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";

type Tab = "hooks" | "webhooks" | "endpoints" | "schedules";

export default function AutomationPage() {
  const serverState = useServer();
  const [tab, setTab] = useState<Tab>("hooks");
  const [error, setError] = useState("");
  const [hooks, setHooks] = useState<Array<Record<string, unknown>>>([]);
  const [webhooks, setWebhooks] = useState<Array<Record<string, unknown>>>([]);
  const [endpoints, setEndpoints] = useState<Array<Record<string, unknown>>>([]);
  const [schedules, setSchedules] = useState<Array<Record<string, unknown>>>([]);

  const loadAll = () => {
    apiPost<{ hooks: Array<Record<string, unknown>> }>("/api/v1/hooks/list", {})
      .then((r) => setHooks(r.hooks))
      .catch((err: Error) => setError(err.message));
    apiPost<{ webhooks: Array<Record<string, unknown>> }>("/api/v1/webhooks/list", {})
      .then((r) => setWebhooks(r.webhooks))
      .catch(() => {});
    apiPost<{ endpoints: Array<Record<string, unknown>> }>("/api/v1/custom_endpoints/list", {})
      .then((r) => setEndpoints(r.endpoints))
      .catch(() => {});
    apiPost<{ schedules: Array<Record<string, unknown>> }>("/api/v1/schedules/list", {})
      .then((r) => setSchedules(r.schedules))
      .catch(() => {});
  };

  useEffect(() => {
    loadAll();
  }, []);

  const tabs: Array<[Tab, string]> = [
    ["hooks", "Hooks"],
    ["webhooks", "Webhooks"],
    ["endpoints", "Custom endpoints"],
    ["schedules", "Schedules"],
  ];

  return (
    <ConsoleShell active="/automation">
      <h1>Automation</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <div className="tabs">
        {tabs.map(([key, label]) => (
          <button key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "hooks" ? (
        <Card title="Hooks — fire workflows on record events">
          <table>
            <thead>
              <tr>
                <th>Collection</th>
                <th>Event</th>
                <th>Workflow</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {hooks.map((h: any) => (
                <tr key={h.id}>
                  <td>{h.collection}</td>
                  <td>{h.event}</td>
                  <td className="muted">{h.workflow}</td>
                  <td>
                    {h.is_active ? (
                      <Badge kind="ok">active</Badge>
                    ) : (
                      <Badge kind="warn">inactive</Badge>
                    )}
                  </td>
                </tr>
              ))}
              {hooks.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    No hooks configured. Create one via the API.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      ) : null}

      {tab === "webhooks" ? (
        <Card title="Webhooks — outbound deliveries on record events">
          <table>
            <thead>
              <tr>
                <th>URL</th>
                <th>Events</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {webhooks.map((w: any) => (
                <tr key={w.id}>
                  <td className="muted">{w.url}</td>
                  <td>
                    {Array.isArray(w.events) && w.events.length ? w.events.join(", ") : "all"}
                  </td>
                  <td>
                    {w.is_active ? (
                      <Badge kind="ok">active</Badge>
                    ) : (
                      <Badge kind="warn">inactive</Badge>
                    )}
                  </td>
                </tr>
              ))}
              {webhooks.length === 0 ? (
                <tr>
                  <td colSpan={3} className="muted">
                    No webhooks configured.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      ) : null}

      {tab === "endpoints" ? (
        <Card title="Custom endpoints — public slugs that run workflows">
          <table>
            <thead>
              <tr>
                <th>Slug</th>
                <th>Workflow</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {endpoints.map((e: any) => (
                <tr key={e.slug}>
                  <td>
                    <code>/api/v1/custom_endpoints/{e.slug}/dispatch</code>
                  </td>
                  <td className="muted">{e.workflow}</td>
                  <td>
                    {e.is_active ? (
                      <Badge kind="ok">active</Badge>
                    ) : (
                      <Badge kind="warn">inactive</Badge>
                    )}
                  </td>
                </tr>
              ))}
              {endpoints.length === 0 ? (
                <tr>
                  <td colSpan={3} className="muted">
                    No custom endpoints configured.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      ) : null}

      {tab === "schedules" ? (
        <Card title="Schedules — Waymark cron / interval workflows">
          <table>
            <thead>
              <tr>
                <th>Workflow</th>
                <th>Schedule name</th>
                <th>Expression</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {schedules.map((s: any, i: number) => (
                <tr key={i}>
                  <td>{s.workflow_name}</td>
                  <td>{s.schedule_name}</td>
                  <td className="muted">{s.cron_expression ?? `every ${s.interval_seconds}s`}</td>
                  <td>
                    <Badge kind={s.status === "active" ? "ok" : "warn"}>
                      {s.status ?? "unknown"}
                    </Badge>
                  </td>
                </tr>
              ))}
              {schedules.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    No schedules registered.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      ) : null}
    </ConsoleShell>
  );
}
