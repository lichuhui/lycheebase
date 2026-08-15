// Root landing: 307-redirects to /dashboard (see controllers/home.py).
import { ConsoleShell } from "../../components/ui";
import { useI18n } from "../../lib/i18n";

export default function HomePage() {
  const { t } = useI18n();
  return (
    <ConsoleShell active="/">
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <h1 className="text-2xl font-bold">LycheeBase</h1>
            <p className="mt-4 text-base-content/70">
              {t("Welcome to the LycheeBase admin console (M0 scaffold).")}
            </p>
          </div>
        </div>
      </div>
    </ConsoleShell>
  );
}
