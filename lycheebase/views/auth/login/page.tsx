// @ts-nocheck
// Login page with OAuth/SAML single sign-on buttons (PRD M1/M9).
// Component-level i18n: wrapped in I18nProvider, language switcher is a
// <select> fed from LOCALES (scales to N languages).
import { useState } from "react";
import { I18nProvider, LOCALES, useI18n } from "../../lib/i18n";
import { ThemeSwitcher } from "../../lib/themeSwitcher";
import { LoginInvalid, RequestValidationError } from "./_server/actions";
import { useServer } from "./_server/useServer";

type Provider = { kind: "oauth" | "saml"; name: string };

const loginStyles: Record<string, React.CSSProperties> = {
  wrap: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "var(--auth-bg, #0f1115)",
    fontFamily: "ui-sans-serif, system-ui, sans-serif",
    position: "relative",
  },
  card: {
    width: 380,
    padding: 32,
    borderRadius: 12,
    background: "var(--auth-card, #161a22)",
    border: "1px solid var(--auth-border, #262c38)",
    color: "var(--auth-text, #e6e8ee)",
    position: "relative",
  },
  lang: {
    position: "absolute",
    top: 12,
    right: 12,
    display: "flex",
    gap: 6,
  },
  langSelect: {
    padding: "4px 10px",
    borderRadius: 6,
    border: "1px solid var(--auth-input-border, #303848)",
    background: "var(--auth-input, #10141b)",
    color: "var(--auth-sub, #8b93a3)",
    fontSize: 12,
    cursor: "pointer",
    outline: "none",
  },
  title: { margin: "0 0 4px", fontSize: 22, fontWeight: 600 },
  subtitle: { margin: "0 0 20px", fontSize: 13, color: "var(--auth-sub, #8b93a3)" },
  label: { display: "block", fontSize: 13, margin: "12px 0 4px", color: "var(--auth-sub, #8b93a3)" },
  input: {
    width: "100%",
    boxSizing: "border-box",
    padding: "9px 11px",
    borderRadius: 8,
    border: "1px solid var(--auth-input-border, #303848)",
    background: "var(--auth-input, #10141b)",
    color: "var(--auth-text, #e6e8ee)",
    fontSize: 14,
  },
  button: {
    width: "100%",
    marginTop: 18,
    padding: "10px 0",
    borderRadius: 8,
    border: 0,
    background: "#3b82f6",
    color: "#fff",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
  },
  sso: {
    width: "100%",
    marginTop: 8,
    padding: "9px 0",
    borderRadius: 8,
    border: "1px solid var(--auth-input-border, #303848)",
    background: "transparent",
    color: "var(--auth-sub, #8b93a3)",
    fontSize: 13,
    textAlign: "center",
    textDecoration: "none",
    display: "block",
    boxSizing: "border-box",
  },
  error: { color: "#f87171", fontSize: 13, marginTop: 12 },
  divider: { margin: "20px 0 4px", borderTop: "1px solid #262c38" },
  link: {
    color: "var(--auth-sub, #8b93a3)",
    fontSize: 13,
    display: "block",
    marginTop: 14,
    textAlign: "center",
    textDecoration: "none",
  },
};

function LoginForm() {
  const serverState = useServer();
  const { t, locale, setLocale } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const providers: Provider[] = serverState.providers ?? [];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setLoginError(undefined);
    try {
      await serverState.login({ requestBody: { username: email, password } });
      window.location.href = serverState.post_login_redirect || "/dashboard";
    } catch (err) {
      if (err instanceof LoginInvalid) {
        setLoginError(t(err.body.invalid_reason));
      } else if (err instanceof RequestValidationError) {
        setLoginError(err.body.errors[0].message);
      } else {
        setLoginError(t("Unknown server error occurred. Please try again."));
      }
    } finally {
      setLoading(false);
    }
  };

  const switchLocale = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const v = e.target.value;
    if (v === "zh" || v === "en") setLocale(v);
  };

  return (
    <div style={loginStyles.wrap}>
      <div style={loginStyles.card}>
        <div style={loginStyles.lang}>
          <select
            aria-label="Language"
            value={locale}
            onChange={switchLocale}
            style={loginStyles.langSelect}
          >
            {LOCALES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          <ThemeSwitcher style={loginStyles.langSelect} />
        </div>
        <h1 style={loginStyles.title}>{t("Sign in to LycheeBase")}</h1>
        <p style={loginStyles.subtitle}>
          {serverState.include_signup_link ? (
            <>
              {t("Don't have an account?")}{" "}
              <a style={{ color: "var(--auth-sub, #8b93a3)" }} href={serverState.linkGenerator.signupController({})}>
                {t("Create one")}
              </a>
            </>
          ) : null}
        </p>
        <form onSubmit={submit}>
          <label style={loginStyles.label} htmlFor="email">
            {t("Email")}
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            placeholder={t("you@example.com")}
            style={loginStyles.input}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <label style={loginStyles.label} htmlFor="password">
            {t("Password")}
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            placeholder={t("Enter your password")}
            style={loginStyles.input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button style={loginStyles.button} type="submit" disabled={loading}>
            {loading ? t("Signing in…") : t("Sign in")}
          </button>
          {loginError ? <p style={loginStyles.error}>{loginError}</p> : null}
        </form>
        {providers.length > 0 ? (
          <>
            <div style={loginStyles.divider} />
            <p style={{ ...loginStyles.subtitle, margin: "10px 0 0" }}>{t("or continue with")}</p>
            {providers.map((p) => (
              <a
                key={`${p.kind}-${p.name}`}
                style={loginStyles.sso}
                href={`/auth/${p.kind}/${p.name}/login`}
              >
                {p.kind === "oauth" ? t("Continue with") : t("Sign in via")} {p.name}
              </a>
            ))}
          </>
        ) : null}
        <a style={loginStyles.link} href={serverState.linkGenerator.forgotPasswordController({})}>
          {t("Forgot your password?")}
        </a>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <I18nProvider>
      <LoginForm />
    </I18nProvider>
  );
}
