// Automation hub: hooks / webhooks / custom endpoints / schedules tabs (M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, PageHeader } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Tab = "hooks" | "webhooks" | "endpoints" | "schedules";

export default function AutomationPage() {
  const { t } = useI18n();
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
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <PageHeader title={t("Automation")} subtitle={serverState.app_name} />
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="flex items-center gap-1">
            {tabs.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`btn btn-sm ${tab === key ? "btn-neutral" : "btn-ghost"}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "hooks" ? (
            <Card title={t("Hooks — fire workflows on record events")}>
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("Collection")}</th>
                      <th>{t("Event")}</th>
                      <th>{t("Workflow")}</th>
                      <th>{t("Status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hooks.map((h: any) => (
                      <tr key={h.id}>
                        <td className="font-mono text-sm">{h.collection}</td>
                        <td>
                          <Badge kind="info">{h.event}</Badge>
                        </td>
                        <td className="font-mono text-sm">{h.workflow}</td>
                        <td>
                          {h.is_active ? (
                            <Badge kind="ok">{t("active")}</Badge>
                          ) : (
                            <Badge kind="warn">{t("inactive")}</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                    {hooks.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="text-base-content/50">
                          {t("No hooks configured. Create one via the API.")}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {tab === "webhooks" ? (
            <Card title={t("Webhooks — outbound deliveries on record events")}>
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("URL")}</th>
                      <th>{t("Events")}</th>
                      <th>{t("Status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {webhooks.map((w: any) => (
                      <tr key={w.id}>
                        <td className="font-mono text-sm">{w.url}</td>
                        <td className="text-sm">
                          {Array.isArray(w.events) && w.events.length ? w.events.join(", ") : "all"}
                        </td>
                        <td>
                          {w.is_active ? (
                            <Badge kind="ok">{t("active")}</Badge>
                          ) : (
                            <Badge kind="warn">{t("inactive")}</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                    {webhooks.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="text-base-content/50">
                          {t("No webhooks configured.")}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {tab === "endpoints" ? (
            <Card title={t("Custom endpoints — public slugs that run workflows")}>
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("Slug")}</th>
                      <th>{t("Workflow")}</th>
                      <th>{t("Status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {endpoints.map((e: any) => (
                      <tr key={e.slug}>
                        <td>
                          <code className="font-mono text-sm">/api/v1/custom_endpoints/{e.slug}/dispatch</code>
                        </td>
                        <td className="font-mono text-sm">{e.workflow}</td>
                        <td>
                          {e.is_active ? (
                            <Badge kind="ok">{t("active")}</Badge>
                          ) : (
                            <Badge kind="warn">{t("inactive")}</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                    {endpoints.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="text-base-content/50">
                          {t("No custom endpoints configured.")}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {tab === "schedules" ? (
            <Card title={t("Schedules — Waymark cron / interval workflows")}>
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("Workflow")}</th>
                      <th>{t("Schedule name")}</th>
                      <th>{t("Expression")}</th>
                      <th>{t("Status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedules.map((s: any, i: number) => (
                      <tr key={i}>
                        <td className="font-mono text-sm">{s.workflow_name}</td>
                        <td className="text-sm">{s.schedule_name}</td>
                        <td className="font-mono text-sm">{s.cron_expression ?? `every ${s.interval_seconds}s`}</td>
                        <td>
                          <Badge kind={s.status === "active" ? "ok" : "warn"}>
                            {s.status ?? "unknown"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                    {schedules.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="text-base-content/50">
                          {t("No schedules registered.")}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}
        </div>
      </div>
    </ConsoleShell>
  );
}
