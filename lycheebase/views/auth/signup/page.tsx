// @ts-nocheck
// Signup page (PRD M1 tenant provisioning). Local view replacing the
// mountaineer-auth precompiled one: i18n + language/theme switchers.
import { useState } from "react";
import { I18nProvider, LOCALES, useI18n } from "../../lib/i18n";
import { ThemeSwitcher } from "../../lib/themeSwitcher";
import { RequestValidationError, SignupInvalid } from "./_server/actions";
import { useServer } from "./_server/useServer";

const pageStyles: Record<string, React.CSSProperties> = {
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
  error: { color: "#f87171", fontSize: 13, marginTop: 12 },
  link: {
    color: "var(--auth-sub, #8b93a3)",
    fontSize: 13,
    display: "block",
    marginTop: 14,
    textAlign: "center",
    textDecoration: "none",
  },
};

function SignupForm() {
  const serverState = useServer();
  const { t, locale, setLocale } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [signupError, setSignupError] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);

  const switchLocale = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const v = e.target.value;
    if (v === "zh" || v === "en") setLocale(v);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setSignupError(t("Passwords do not match."));
      return;
    }
    setLoading(true);
    setSignupError(undefined);
    try {
      await serverState.signup({ requestBody: { username: email, password } });
      window.location.href = serverState.post_signup_redirect;
    } catch (err) {
      if (err instanceof SignupInvalid) {
        setSignupError(t(err.body.invalid_reason));
      } else if (err instanceof RequestValidationError) {
        setSignupError(err.body.errors[0].message);
      } else {
        setSignupError(t("Unknown server error occurred. Please try again."));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={pageStyles.wrap}>
      <div style={pageStyles.card}>
        <div style={pageStyles.lang}>
          <select
            aria-label="Language"
            value={locale}
            onChange={switchLocale}
            style={pageStyles.langSelect}
          >
            {LOCALES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          <ThemeSwitcher style={pageStyles.langSelect} />
        </div>
        <h1 style={pageStyles.title}>{t("Create your account")}</h1>
        <p style={pageStyles.subtitle}>
          {t("Already have an account?")}{" "}
          <a style={{ color: "var(--auth-sub, #8b93a3)" }} href={serverState.linkGenerator.loginController({})}>
            {t("Sign in")}
          </a>
        </p>
        <form onSubmit={submit}>
          {signupError ? <p style={pageStyles.error}>{signupError}</p> : null}
          <label style={pageStyles.label} htmlFor="email">
            {t("Email")}
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            placeholder={t("you@example.com")}
            style={pageStyles.input}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <label style={pageStyles.label} htmlFor="password">
            {t("Password")}
          </label>
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            placeholder={t("Create a password")}
            style={pageStyles.input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <label style={pageStyles.label} htmlFor="confirm">
            {t("Confirm password")}
          </label>
          <input
            id="confirm"
            type="password"
            autoComplete="new-password"
            placeholder={t("Confirm your password")}
            style={pageStyles.input}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
          <button style={pageStyles.button} type="submit" disabled={loading}>
            {loading ? t("Creating account…") : t("Create account")}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function SignupPage() {
  return (
    <I18nProvider>
      <SignupForm />
    </I18nProvider>
  );
}
