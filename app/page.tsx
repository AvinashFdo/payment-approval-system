import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";

export default async function Home() {
  const session = await getServerSession(authOptions);

  if (!session?.user) redirect("/login");

  const { role } = session.user;
  if (role === "FINANCE_DIRECTOR" || role === "ADMIN" || role === "CHAIRMAN" || role === "CEO" || role === "COO") {
    redirect("/dashboard");
  }
  redirect("/requests/my");
}
