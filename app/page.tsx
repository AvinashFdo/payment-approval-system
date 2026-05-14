import { redirect } from "next/navigation";
import { auth } from "@/auth";

export default async function Home() {
  const session = await auth();

  if (!session?.user) redirect("/login");

  const { role } = session.user;
  if (role === "FINANCE_DIRECTOR" || role === "ADMIN" || role === "CHAIRMAN" || role === "CEO" || role === "COO") {
    redirect("/dashboard");
  }
  redirect("/requests/my");
}
