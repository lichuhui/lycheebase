// @ts-nocheck
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

export default function HomePage() {
  const { t } = useI18n();
  const serverState = useServer();
  return (
    <main>
      <h1>{serverState.app_name}</h1>
      <p>Version {serverState.version}</p>
      <p>{t("Welcome to the LycheeBase admin console (M0 scaffold).")}</p>
    </main>
  );
}
