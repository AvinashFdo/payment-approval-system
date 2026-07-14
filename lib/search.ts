import { Prisma } from "@prisma/client";

export type RequestSearchField = "description" | "vendor" | "requestNumber" | "requesterName";

/**
 * Shared case-insensitive "contains" search across PaymentRequest fields.
 * Callers pick which fields are searchable for their page (matching that
 * page's own search placeholder text) - the match semantics (contains,
 * insensitive, OR-combined) stay identical everywhere so pages can't drift
 * apart the way requestNumber vs. id did previously.
 */
export function buildRequestSearchFilter(
  search: string | undefined,
  fields: RequestSearchField[]
): Prisma.PaymentRequestWhereInput {
  if (!search) return {};

  const clauses: Prisma.PaymentRequestWhereInput[] = fields.map((field) => {
    if (field === "requesterName") {
      return { requester: { name: { contains: search, mode: "insensitive" } } };
    }
    return { [field]: { contains: search, mode: "insensitive" } };
  });

  return { OR: clauses };
}
