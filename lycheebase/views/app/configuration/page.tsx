// @ts-nocheck
// Configuration: non-sensitive app settings (PRD M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote } from "../../components/ui";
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
      <h1>{t("Configuration")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={t("Application")}>
        <table>
          <tbody>
            {rows.map(([key, value]) => (
              <tr key={key}>
                <td style={{ width: 180 }}>{key}</td>
                <td>
                  <code>{value}</code>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td className="muted">{t("Loading\u2026")}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
