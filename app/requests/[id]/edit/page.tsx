import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { getRequestById } from "@/lib/data/requests";
import { shortId } from "@/lib/format";
import { EditRequestForm } from "./edit-request-form";

interface Props { params: Promise<{ id: string }> }

export default async function EditRequestPage({ params }: Props) {
  const session = await requireActiveUser();
  const { user } = session;
  const { id } = await params;

  const request = await getRequestById(id, user.id, user.role);
  if (!request) notFound();

  if (request.requesterId !== user.id || request.status !== "LM_REVIEW") notFound();

  return (
    <AppShell user={user}>
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <Link href={`/requests/${id}`} className="text-sm text-indigo-600 hover:text-indigo-800">
            ← Back to Request #{shortId(id)}
          </Link>
          <h1 className="mt-3 text-2xl font-bold text-gray-900">Edit Request</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Changes are only allowed while the request is awaiting Line Manager review.
          </p>
        </div>

        <EditRequestForm
          requestId={id}
          defaultValues={{
            description: request.description,
            vendor: request.vendor,
            amount: String(request.amount),
            currency: request.currency,
            billingCycle: request.billingCycle,
            businessJustification: request.businessJustification,
            neededByDate: new Date(request.neededByDate).toISOString().split("T")[0],
          }}
        />
      </main>
    </AppShell>
  );
}
