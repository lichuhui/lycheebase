// Notifications: live record-event stream over SSE (PRD M6/M7).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { Pagination } from "../../components/pagination";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Event = { event: string; collection: string; record_id: string; data: unknown };

export default function NotificationsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [events, setEvents] = useState<Event[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const totalPages = Math.max(1, Math.ceil(events.length / pageSize));
  const start = (curPage - 1) * pageSize;
  const slice = events.slice(start, start + pageSize);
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
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card title={`${t("Recent events")} (${events.length})`}>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Event")}</th>
                    <th>{t("Collection")}</th>
                    <th>{t("Record")}</th>
                  </tr>
                </thead>
                <tbody>
                  {slice.map((e, i) => (
                    <tr key={i}>
                      <td>
                        <Badge kind={e.event === "delete" ? "warn" : "info"}>{e.event}</Badge>
                      </td>
                      <td>
                        <code className="font-mono text-sm">{e.collection}</code>
                      </td>
                      <td>
                        <code className="font-mono text-sm">{e.record_id}</code>
                      </td>
                    </tr>
                  ))}
                  {events.length === 0 ? (
                    <tr>
                      <td className="text-base-content/50" colSpan={3}>
                        {t("Waiting for record mutations…")}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
                        {/* Pagination */}
<Pagination
  total={events.length}
  page={curPage}
  pageSize={pageSize}
  onPageChange={setCurPage}
  onPageSizeChange={setPageSize}
/>


          </Card>
        </div>
      </div>
    </ConsoleShell>
  );
}
