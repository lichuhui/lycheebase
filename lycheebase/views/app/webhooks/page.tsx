// Webhooks: outbound event delivery + delivery stats (PRD M4/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal, PageHeader } from "../../components/ui";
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
  const [createOpen, setCreateOpen] = useState(false);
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
    if (!url.trim()) return;
    try {
      await apiPost("/api/v1/webhooks/create", { url, events: [] });
      setUrl("");
      setCreateOpen(false);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/webhooks">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <PageHeader
          title={t("Webhooks")}
          subtitle={serverState.app_name}
          actions={
            <button type="button" className="btn btn-neutral rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              {t("New webhook")}
            </button>
          }
        />
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {stats ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {Object.entries(stats.by_status).map(([status, n]) => (
                <div key={status} className="rounded-2xl border border-base-300 bg-base-100 p-4">
                  <strong className="text-2xl font-bold">{n}</strong>
                  <p className="mt-1 text-xs text-base-content/50 font-mono">{status}</p>
                </div>
              ))}
            </div>
          ) : null}

          <Card title={`${t("Webhooks")} (${webhooks.length})`}>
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
                  {webhooks.map((w) => (
                    <tr key={w.id}>
                      <td>
                        <code className="font-mono text-sm">{w.url}</code>
                      </td>
                      <td className="text-sm">
                        {w.events.length ? w.events.join(", ") : <span className="text-base-content/50">{t("all")}</span>}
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
                      <td className="text-base-content/50" colSpan={3}>
                        {t("No webhooks yet.")}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("New webhook")}
        subtitle={t("Deliver record events to an external endpoint.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={create} disabled={!url}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div>
          <Label htmlFor="wh-url">{t("URL")}</Label>
          <Input
            id="wh-url"
            className="input-bordered rounded-xl font-mono"
            placeholder={t("https://example.com/hook")}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>
      </Modal>
    </ConsoleShell>
  );
}
