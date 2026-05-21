import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { HelpContent } from "./help-content";

export default async function HelpPage() {
  const session = await requireActiveUser();
  const user = {
    name:    session.user.name  ?? null,
    role:    session.user.role,
    company: session.user.company ?? null,
  };

  return (
    <AppShell user={session.user}>
      <HelpContent user={user} />
    </AppShell>
  );
}
