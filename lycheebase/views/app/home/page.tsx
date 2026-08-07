// @ts-nocheck
import { useServer } from "./_server";

export default function HomePage() {
  const serverState = useServer();
  return (
    <main>
      <h1>{serverState.app_name}</h1>
      <p>Version {serverState.version}</p>
      <p>Welcome to the LycheeBase admin console (M0 scaffold).</p>
    </main>
  );
}
