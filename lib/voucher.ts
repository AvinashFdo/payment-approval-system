import { db } from "@/lib/db";
import type { RequestType, Company } from "@prisma/client";

type Entity = "NEG" | "NC";
type NumberingTypeCode = "SPV" | "PMT" | "RMB";

const TYPE_CODE_TO_REQUEST_TYPE: Record<NumberingTypeCode, RequestType> = {
  SPV: "SUPPLIER_PAYMENT",
  PMT: "PAYMENT",
  RMB: "REIMBURSEMENT",
};

/**
 * Generates an entity-prefixed, type-coded, monthly-reset request number.
 *
 * Format: {ENTITY}-{TYPE}-{YYMM}-{NNNN}
 *   - ENTITY = 'NEG' or 'NC'
 *   - TYPE   = 'SPV' | 'PMT' | 'RMB'
 *   - YYMM   = 2-digit year + 2-digit month of current date (July 2026 -> '2607')
 *   - NNNN   = zero-padded 4-digit counter, reset monthly, scoped per entity + type
 *
 * Example: NEG-SPV-2607-0001, NC-PMT-2607-0001, NEG-RMB-2607-0001
 *
 * Shared by generateVoucherNumber (SPV, unchanged behavior) and new PAYMENT/
 * REIMBURSEMENT numbering. Existing requests created before this numbering
 * scheme (e.g. REQ-2026-0003, REQ-2026-0004) are untouched - this only affects
 * requestNumber generation for requests created going forward.
 */
export async function generateEntityRequestNumber(entity: Entity, typeCode: NumberingTypeCode): Promise<string> {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const yymm = `${yy}${mm}`;

  const prefix = `${entity}-${typeCode}-${yymm}-`;

  // Count existing requests of this type for this entity in the current month
  // by matching the requestNumber prefix (which encodes entity + type + YYMM).
  const countThisMonth = await db.paymentRequest.count({
    where: {
      requestType: TYPE_CODE_TO_REQUEST_TYPE[typeCode],
      requestNumber: { startsWith: prefix },
    },
  });

  const next = String(countThisMonth + 1).padStart(4, "0");
  return `${prefix}${next}`;
}

// Unchanged signature/behavior - existing callers (SPV creation) are unaffected.
export async function generateVoucherNumber(entity: Entity): Promise<string> {
  return generateEntityRequestNumber(entity, "SPV");
}

/**
 * Resolves the entity code from a request's company.
 *
 * company === null happens when the requester is FINANCE_DIRECTOR or
 * CHAIRMAN/MD - global roles with no fixed company. SPV has no fallback for
 * the equivalent null-department case (it hard-blocks with an error asking
 * the user to contact Admin - see getEntityForDepartment in
 * lib/constants/departments.ts). For PAYMENT/REIMBURSEMENT we chose NOT to
 * block existing working FD/MD self-submission; instead we default to NEG
 * (FD/MD are physically based at NEXT Education Group per the org chart).
 * This default was chosen because the user did not respond to an explicit
 * clarifying question about this edge case - revisit if that's wrong.
 */
export function resolveEntityFromCompany(company: Company | null): Entity {
  if (company === "NEXT_CAMPUS") return "NC";
  return "NEG";
}
