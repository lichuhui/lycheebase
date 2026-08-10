// @ts-nocheck
// Webhooks: outbound event delivery + delivery stats (PRD M4/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Webhook = { id: string; url: string; events: string[]; is_active: boolean };
type Stats = { by_status: Record<string, number> };

export default function WebhooksPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  const load = () => {
    apiPost<{ webhooks: Webhook[] }>("/api/v1/webhooks/list", {})
      .then((r) => setWebhooks(r.webhooks ?? []))
      .catch((err: Error) => setError(err.message));
    apiPost<Stats>("/api/v1/webhooks/stats", {})
      .then(setStats)
      .catch(() => {});
  };

  useEffect(load, []);

  const create = async () => {
    try {
      await apiPost("/api/v1/webhooks/create", { url, events: [] });
      setUrl("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/webhooks">
      <h1>{t("Webhooks")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      {stats ? (
        <div className="stat-grid">
          {Object.entries(stats.by_status).map(([status, n]) => (
            <div key={status} className="stat">
              <strong>{n}</strong>
              <span className="muted">{status}</span>
            </div>
          ))}
        </div>
      ) : null}

      <Card title={t("New webhook")}>
        <div className="form-row">
          <input
            placeholder={t("https://example.com/hook")}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <button className="btn" onClick={create} disabled={!url}>
            Create
          </button>
        </div>
      </Card>

      <Card title={`Webhooks (${webhooks.length})`}>
        <table>
          <thead>
            <tr>
              <th>{t("URL")}</th>
              <th>{t("Events")}</th>
              <th>{t("Status")}</th>
            </tr>
          </thead>
          <tbody>
            {webhooks.map((w) => (
              <tr key={w.id}>
                <td>
                  <code>{w.url}</code>
                </td>
                <td>
                  {w.events.length ? w.events.join(", ") : <span className="muted">{t("all")}</span>}
                </td>
                <td>
                  {w.is_active ? (
                    <Badge kind="ok">{t("active")}</Badge>
                  ) : (
                    <Badge kind="warn">{t("paused")}</Badge>
                  )}
                </td>
              </tr>
            ))}
            {webhooks.length === 0 ? (
              <tr>
                <td className="muted" colSpan={3}>
                  No webhooks yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
