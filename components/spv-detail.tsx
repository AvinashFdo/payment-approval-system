import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/format";
import type { RequestStatus, VoucherSignatureRole, SignatureType } from "@prisma/client";

const CURSIVE_FONT = "'Segoe Script', 'Brush Script MT', 'Snell Roundhand', cursive";

export interface VoucherSig {
  role: VoucherSignatureRole;
  signatureType: SignatureType;
  signatureValue: string;
  signedAt: Date;
  signedBy: { id: string; name: string } | null;
}

// ── Progress tracker (right sidebar) ──────────────────────────────────────────

type StepState = "done" | "active" | "pending";

interface Props {
  status: RequestStatus;
  requesterName: string;
  assignedExecName?: string | null;
  signatures: VoucherSig[];
  spvExecRoute?: string | null;
}

export function SpvProgress({ status, requesterName, assignedExecName, signatures, spvExecRoute }: Props) {
  const has = (role: VoucherSignatureRole) => signatures.some((s) => s.role === role);

  // spvExecRoute === "FD" means this voucher's department routes straight to the Finance
  // Director, skipping Exec Review entirely - there was never an Executive Approval stage,
  // so the step is omitted rather than shown as skipped/blank. Any other value (including
  // null, on historical pre-feature rows) keeps the step, matching today's behavior.
  const steps: { label: string; sublabel?: string; state: StepState }[] = [
    {
      label: "Prepared By",
      sublabel: requesterName,
      state: "done",
    },
    // The LM step is shared between two independent mechanisms - Faculty Payments (NEG,
    // spvExecRoute === "FACULTY") and the NC Line Manager approval stage (NC, spvExecRoute
    // always null) - so it is deliberately NOT gated on spvExecRoute at all; either mechanism
    // can reach a point with no LM_APPROVED_BY signature for two different reasons that must
    // not be conflated: (a) genuinely still awaiting it (status === SPV_AWAITING_LM_APPROVAL -
    // show "pending"), or (b) it was skipped entirely and will never happen for this cycle -
    // either the creator was the Line Manager himself (or, for NC, has skipsLineManagerReview),
    // or a full-restart changes-request wiped it and routed straight back to
    // SPV_AWAITING_VERIFICATION (skipped for this resubmission cycle) - in both (b) cases the
    // step must be omitted, not "pending". has("LM_APPROVED_BY") covers "already signed";
    // status === "SPV_AWAITING_LM_APPROVAL" covers "genuinely still pending". Anything else -
    // including a request where the LM stage never applies at all (NEXT Finance, classic NEG
    // CEO/FD routing) - is case (b) - omitted.
    ...(has("LM_APPROVED_BY") || status === "SPV_AWAITING_LM_APPROVAL" ? [{
      label: "Line Manager Approval",
      sublabel: has("LM_APPROVED_BY") ? signatures.find((s) => s.role === "LM_APPROVED_BY")?.signedBy?.name ?? undefined : undefined,
      state: (has("LM_APPROVED_BY") ? "done" : status === "SPV_AWAITING_LM_APPROVAL" ? "active" : "pending") as StepState,
    }] : []),
    {
      label: "Finance Verification",
      sublabel: has("VERIFIED_BY") ? signatures.find((s) => s.role === "VERIFIED_BY")?.signedBy?.name ?? undefined : undefined,
      state: has("VERIFIED_BY") ? "done" : status === "SPV_AWAITING_VERIFICATION" ? "active" : "pending",
    },
    // For Faculty Payments the exec approval step is Head of Academics, not CEO/COO - a
    // distinct step from "Executive Approval" below (which never applies to a Faculty Payment;
    // the two are mutually exclusive, mirroring how spvExecRoute === "FD" mutually excludes both).
    ...(spvExecRoute === "FACULTY" ? [{
      label: "Head of Academics Approval",
      sublabel: has("HEAD_OF_ACADEMICS_APPROVED_BY") ? signatures.find((s) => s.role === "HEAD_OF_ACADEMICS_APPROVED_BY")?.signedBy?.name ?? undefined : undefined,
      state: (has("HEAD_OF_ACADEMICS_APPROVED_BY") ? "done" : status === "SPV_AWAITING_HOA_APPROVAL" ? "active" : "pending") as StepState,
    }] : []),
    ...(spvExecRoute === "FD" || spvExecRoute === "FACULTY" ? [] : [
      {
        label: "Executive Approval",
        sublabel: assignedExecName ?? undefined,
        state: (has("APPROVED_BY") ? "done" : status === "SPV_AWAITING_APPROVAL" ? "active" : "pending") as StepState,
      },
    ]),
    {
      label: "Finance Director",
      sublabel: has("RECEIVED_BY") ? signatures.find((s) => s.role === "RECEIVED_BY")?.signedBy?.name ?? undefined : undefined,
      state: has("RECEIVED_BY") ? "done" : status === "SPV_AWAITING_FD" ? "active" : "pending",
    },
    {
      label: "Payment Processing",
      state: status === "COMPLETED" ? "done" : status === "PENDING_PAYMENT" ? "active" : "pending",
    },
    {
      label: "Completed",
      state: status === "COMPLETED" ? "done" : "pending",
    },
  ];

  return (
    <ol className="relative space-y-0">
      {steps.map((step, i) => {
        const isLast = i === steps.length - 1;
        const isDone = step.state === "done";
        const isActive = step.state === "active";
        return (
          <li key={step.label} className="flex gap-3">
            <div className="flex flex-col items-center">
              <div
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold z-10",
                  isDone
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : isActive
                    ? "border-indigo-600 bg-white text-indigo-600"
                    : "border-gray-200 bg-white text-gray-400"
                )}
              >
                {isDone ? (
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  i + 1
                )}
              </div>
              {!isLast && <div className={cn("w-0.5 flex-1 my-1", isDone ? "bg-indigo-200" : "bg-gray-200")} />}
            </div>
            <div className={cn("pb-6 min-w-0", isLast && "pb-0")}>
              <p className={cn("text-sm font-medium", isDone ? "text-gray-900" : isActive ? "text-indigo-700" : "text-gray-400")}>
                {step.label}
              </p>
              {step.sublabel && <p className="text-xs text-gray-500 mt-0.5 truncate">{step.sublabel}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ── Four-block signatures panel ───────────────────────────────────────────────
// Shared presentational pieces so the detail page and the request form render
// identical blocks. The form makes the Prepared By block interactive by passing
// custom children; every other block reuses PendingSignatureBody.

// HEAD_OF_ACADEMICS_APPROVED_BY is Faculty-Payments-only (spvExecRoute === "FACULTY") - every
// consumer of this array filters it out by default, same as APPROVED_BY is filtered out for
// spvExecRoute === "FD". For a Faculty Payment, both LM_APPROVED_BY and
// HEAD_OF_ACADEMICS_APPROVED_BY show and APPROVED_BY does not - they are mutually exclusive
// routes through this array, not additive. LM_APPROVED_BY itself is NOT Faculty-Payments-only -
// it's shared with the NC Line Manager approval stage - so its visibility is decided by each
// consumer from signature/status data (see SpvSignatures/SpvProgress below), not from this list.
export const SIGNATURE_BLOCKS: { role: VoucherSignatureRole; label: string; sub: string }[] = [
  { role: "PREPARED_BY", label: "Prepared By", sub: "Requester" },
  { role: "LM_APPROVED_BY", label: "LM Approved By", sub: "Line Manager" },
  { role: "VERIFIED_BY", label: "Verified By", sub: "Finance Team" },
  { role: "APPROVED_BY", label: "Approved By", sub: "CEO / COO" },
  { role: "HEAD_OF_ACADEMICS_APPROVED_BY", label: "HOA Approved By", sub: "Head of Academics" },
  { role: "RECEIVED_BY", label: "Received By", sub: "Finance Director" },
];

// Renders a signature value as cursive text (TYPED) or the uploaded image (UPLOADED)
export function SignatureValueMark({ signatureType, signatureValue }: { signatureType: SignatureType; signatureValue: string }) {
  if (signatureType === "UPLOADED") {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={signatureValue} alt="Signature" className="max-h-16 max-w-full object-contain" />;
  }
  return (
    <span style={{ fontFamily: CURSIVE_FONT }} className="text-2xl text-gray-800 leading-none">
      {signatureValue}
    </span>
  );
}

// Outer bordered block with role header; children render the body
export function SignatureBlockShell({
  label, sub, filled, children,
}: { label: string; sub: string; filled?: boolean; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "rounded-lg border p-4 flex flex-col",
        filled ? "border-gray-300 bg-white shadow-sm" : "border-dashed border-gray-200 bg-gray-50"
      )}
    >
      <div className="mb-3">
        <p className="text-sm font-semibold text-gray-900">{label}</p>
        <p className="text-xs text-gray-400">{sub}</p>
      </div>
      {children}
    </div>
  );
}

export function PendingSignatureBody({ label }: { label: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-4 text-gray-300">
      <svg className="h-6 w-6 mb-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M12 11c1.657 0 3-1.343 3-3V6a3 3 0 00-6 0v2c0 1.657 1.343 3 3 3zm0 0v0m-7 0h14a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2z" />
      </svg>
      <p className="text-xs font-medium">Pending - {label}</p>
    </div>
  );
}

export function SignedSignatureBody({ sig }: { sig: VoucherSig }) {
  return (
    <div className="flex flex-1 flex-col justify-end">
      <div className="flex min-h-[4.5rem] items-end">
        <SignatureValueMark signatureType={sig.signatureType} signatureValue={sig.signatureValue} />
      </div>
      <div className="mt-2 border-t border-gray-200 pt-2">
        <p className="text-xs font-medium text-gray-700 truncate">{sig.signedBy?.name ?? "-"}</p>
        <p className="text-xs text-gray-400">{formatDate(sig.signedAt)}</p>
      </div>
    </div>
  );
}

export function SpvSignatures({
  signatures, spvExecRoute, status,
}: { signatures: VoucherSig[]; spvExecRoute?: string | null; status?: RequestStatus }) {
  // Same "FD skips Exec Review entirely" rule as SpvProgress above - the APPROVED_BY block is
  // omitted when this voucher's department routes straight to FD; HEAD_OF_ACADEMICS_APPROVED_BY
  // is the mirror case, only ever shown for Faculty Payments (and mutually exclusive with
  // APPROVED_BY, not additive to it). LM_APPROVED_BY needs the same "signed, genuinely pending,
  // or skipped" distinction as SpvProgress above - see its comment for the full reasoning - but
  // is deliberately NOT gated on spvExecRoute, since it's shared with the NC Line Manager stage
  // (NC always has spvExecRoute === null).
  const hasLm = signatures.some((s) => s.role === "LM_APPROVED_BY");
  const blocks = SIGNATURE_BLOCKS.filter((b) => {
    if (b.role === "LM_APPROVED_BY") return hasLm || status === "SPV_AWAITING_LM_APPROVAL";
    if (b.role === "HEAD_OF_ACADEMICS_APPROVED_BY") return spvExecRoute === "FACULTY";
    if (b.role === "APPROVED_BY") return spvExecRoute !== "FD" && spvExecRoute !== "FACULTY";
    return true;
  });
  return (
    <div className={cn("grid grid-cols-1 sm:grid-cols-2 gap-4", blocks.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4")}>
      {blocks.map(({ role, label, sub }) => {
        const sig = signatures.find((s) => s.role === role);
        return (
          <SignatureBlockShell key={role} label={label} sub={sub} filled={!!sig}>
            {sig ? <SignedSignatureBody sig={sig} /> : <PendingSignatureBody label={label} />}
          </SignatureBlockShell>
        );
      })}
    </div>
  );
}
