// @ts-nocheck
// LycheeBase admin console shared UI kit (M5).
import type { ReactNode } from "react";

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="card">
      {title ? <h2>{title}</h2> : null}
      {children}
    </div>
  );
}

export function Badge({ kind, children }: { kind: "ok" | "warn" | "info"; children: ReactNode }) {
  return <span className={`badge ${kind}`}>{children}</span>;
}

export function Sidebar({ active }: { active: string }) {
  const links = [
    ["/dashboard", "Dashboard"],
    ["/collections", "Collections"],
    ["/records", "Records"],
    ["/audit", "Audit Logs"],
    ["/groups", "Groups"],
    ["/users", "Users"],
    ["/roles", "Roles"],
    ["/macros", "Macros"],
    ["/migrations", "Migrations"],
    ["/accounts", "Accounts"],
    ["/api_keys", "API Keys"],
    ["/analytics", "Analytics"],
    ["/workflows", "Workflows"],
    ["/email_templates", "Email Templates"],
    ["/configuration", "Configuration"],
    ["/workers", "Workers"],
    ["/automation", "Automation"],
  ];
  return (
    <aside className="sidebar">
      <h1>LycheeBase</h1>
      {links.map(([href, label]) => (
        <a key={href} href={href} className={active === href ? "active" : ""}>
          {label}
        </a>
      ))}
    </aside>
  );
}

export function ConsoleShell({ active, children }: { active: string; children: ReactNode }) {
  return (
    <div className="shell">
      <Sidebar active={active} />
      <main className="content">{children}</main>
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return message ? <p className="error">{message}</p> : null;
}
