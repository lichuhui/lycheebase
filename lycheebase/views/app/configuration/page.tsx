// Configuration: non-sensitive app settings (PRD M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote, PageHeader } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Config = {
  app_name: string;
  version: string;
  single_tenant: boolean;
  package: string | null;
  database_host: string;
  database_port: number;
  database_name: string;
};

export default function ConfigurationPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiPost<Config>("/api/v1/config", {})
      .then(setConfig)
      .catch((err: Error) => setError(err.message));
  }, []);

  const rows: Array<[string, string]> = config
    ? [
        ["App name", config.app_name],
        ["Version", config.version],
        ["Tenancy", config.single_tenant ? "single-tenant" : "multi-tenant"],
        ["Package", config.package ?? "—"],
        ["Database host", config.database_host],
        ["Database port", String(config.database_port)],
        ["Database name", config.database_name],
      ]
    : [];

  return (
    <ConsoleShell active="/configuration">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <PageHeader title={t("Configuration")} subtitle={serverState.app_name} />
        <div className="flex-1 overflow-y-auto p-6">
          <Card title={t("Application")}>
            <div className="overflow-x-auto">
              <table className="table">
                <tbody>
                  {rows.map(([key, value]) => (
                    <tr key={key}>
                      <td className="w-48 font-medium">{key}</td>
                      <td>
                        <code className="font-mono text-sm">{value}</code>
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 ? (
                    <tr>
                      <td className="text-base-content/50">{t("Loading…")}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </ConsoleShell>
  );
}
