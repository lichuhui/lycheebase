// @ts-nocheck
// Notifications: live record-event stream over SSE (PRD M6/M7).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Event = { event: string; collection: string; record_id: string; data: unknown };

export default function NotificationsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [events, setEvents] = useState<Event[]>([]);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const source = new EventSource("/api/v1/stream");
    source.onopen = () => setConnected(true);
    source.onerror = () => {
      setConnected(false);
      setError("stream disconnected");
    };
    source.onmessage = (msg) => {
      setError("");
      try {
        const event = JSON.parse(msg.data) as Event;
        setEvents((prev) => [event, ...prev].slice(0, 50));
      } catch {
        /* ignore malformed frames */
      }
    };
    return () => source.close();
  }, []);

  return (
    <ConsoleShell active="/notifications">
      <h1>{t("Notifications")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />
      <p className="muted">
        {connected ? <Badge kind="ok">{t("live")}</Badge> : <Badge kind="warn">{t("connecting")}</Badge>} realtime
        record events
      </p>

      <Card title={`Recent events (${events.length})`}>
        <table>
          <thead>
            <tr>
              <th>{t("Event")}</th>
              <th>{t("Collection")}</th>
              <th>{t("Record")}</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e, i) => (
              <tr key={i}>
                <td>
                  <Badge kind={e.event === "delete" ? "warn" : "info"}>{e.event}</Badge>
                </td>
                <td>
                  <code>{e.collection}</code>
                </td>
                <td>
                  <code>{e.record_id}</code>
                </td>
              </tr>
            ))}
            {events.length === 0 ? (
              <tr>
                <td className="muted" colSpan={3}>
                  Waiting for record mutations…
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
