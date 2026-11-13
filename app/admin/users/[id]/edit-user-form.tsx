"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateUser } from "@/app/actions/admin";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SELECTABLE_DEPARTMENTS } from "@/lib/constants/departments";
import { Button } from "@/components/ui/button";
import { humanRole, humanDepartment } from "@/lib/format";

// Stage 3: Faculty Payments routing/approval behavior for HEAD_OF_ACADEMICS is now real (see
// app/actions/vouchers.ts's hoaApproveAndSignVoucher), so it's included in ALL_ROLES below -
// an Admin can assign it to a real user going forward.
type Role = "EMPLOYEE" | "LINE_MANAGER" | "FINANCE_DIRECTOR" | "FINANCE_TEAM" | "ADMIN" | "CHAIRMAN" | "CEO" | "COO" | "HEAD_OF_ACADEMICS";
type UserStatus = "PENDING" | "ACTIVE" | "INACTIVE";
type Company = "NEXT_EDUCATION_GROUP" | "NEXT_CAMPUS";

const ALL_ROLES: Role[] = ["EMPLOYEE", "LINE_MANAGER", "FINANCE_DIRECTOR", "FINANCE_TEAM", "ADMIN", "CHAIRMAN", "CEO", "COO", "HEAD_OF_ACADEMICS"];
const ALL_STATUSES: UserStatus[] = ["PENDING", "ACTIVE", "INACTIVE"];
const ALL_COMPANIES: { value: Company; label: string }[] = [
  { value: "NEXT_EDUCATION_GROUP", label: "NEXT Education Group" },
  { value: "NEXT_CAMPUS",          label: "NEXT Campus" },
];

// Roles that are global across both companies - no company assignment needed
const GLOBAL_ROLES: Role[] = ["FINANCE_DIRECTOR", "CHAIRMAN"];

interface LineManager { id: string; name: string }
interface Props {
  userId: string;
  name: string;
  email: string;
  role: Role;
  company: Company | null;
  department: string | null;
  lineManagerId: string | null;
  status: UserStatus;
  isSpvSeniorContact: boolean;
  skipsLineManagerReview: boolean;
  canEditCardStatements: boolean;
  lineManagers: LineManager[];
}

interface FieldProps { label: string; children: React.ReactNode }
function Field({ label, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}


const STATUS_STYLE: Record<UserStatus, string> = {
  PENDING:  "bg-amber-50 text-amber-700 border-amber-200",
  ACTIVE:   "bg-green-50 text-green-700 border-green-200",
  INACTIVE: "bg-gray-100 text-gray-500 border-gray-200",
};

export function EditUserForm({
  userId, name, email, role: initialRole, company: initialCompany,
  department: initialDepartment, lineManagerId: initialLineManagerId,
  status: initialStatus, isSpvSeniorContact: initialIsSpvSeniorContact,
  skipsLineManagerReview: initialSkipsLineManagerReview,
  canEditCardStatements: initialCanEditCardStatements, lineManagers,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<Role>(initialRole);
  const [skipsLM, setSkipsLM] = useState(initialSkipsLineManagerReview);
  const [canEditCards, setCanEditCards] = useState(initialCanEditCardStatements);

  const isGlobalRole = GLOBAL_ROLES.includes(selectedRole);

  // Retired departments (e.g. "L3 - Pathway Programme") are excluded from selection
  // for everyone else, but a user currently assigned to one must still see their own
  // value here - otherwise this uncontrolled <select> would silently fall back to no
  // selection and a save without touching this field would blank out their department.
  const departmentOptions =
    initialDepartment && !SELECTABLE_DEPARTMENTS.includes(initialDepartment)
      ? [initialDepartment, ...SELECTABLE_DEPARTMENTS]
      : SELECTABLE_DEPARTMENTS;

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    setWarning(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await updateUser(userId, fd);
      if (result.ok) {
        setSuccess(true);
        if (result.warning) setWarning(result.warning);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Editable identity */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Name">
          <Input name="name" defaultValue={name} placeholder="Full name" />
        </Field>
        <Field label="Email">
          <Input name="email" type="email" defaultValue={email} placeholder="user@example.com" className="truncate" />
        </Field>
      </div>

      {/* Editable fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Role">
          <Select
            name="role"
            defaultValue={initialRole}
            onChange={(e) => setSelectedRole(e.target.value as Role)}
          >
            {ALL_ROLES.map((r) => (
              <option key={r} value={r}>{humanRole(r)}</option>
            ))}
          </Select>
        </Field>
        <Field label="Status">
          <Select name="status" defaultValue={initialStatus}>
            {ALL_STATUSES.map((s) => (
              <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>
            ))}
          </Select>
        </Field>
      </div>

      {isGlobalRole ? (
        /* Hidden input sends empty value - server action will set company to null */
        <div>
          <input type="hidden" name="company" value="" />
          <div className="rounded-lg bg-indigo-50 border border-indigo-100 px-3 py-2.5">
            <p className="text-sm text-indigo-700 font-medium">
              {humanRole(selectedRole)} is a global role - not assigned to a specific company.
            </p>
          </div>
        </div>
      ) : (
        <Field label="Company *">
          <Select name="company" defaultValue={initialCompany ?? ""}>
            <option value="">- Not assigned -</option>
            {ALL_COMPANIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </Select>
        </Field>
      )}

      <Field label="Department">
        <Select name="department" defaultValue={initialDepartment ?? ""}>
          <option value="">- Not assigned -</option>
          {departmentOptions.map((d) => (
            <option key={d} value={d}>{humanDepartment(d)}</option>
          ))}
        </Select>
      </Field>

      <Field label="Line Manager">
        <Select name="lineManagerId" defaultValue={initialLineManagerId ?? ""}>
          <option value="">- No line manager -</option>
          {lineManagers.map((lm) => (
            <option key={lm.id} value={lm.id}>{lm.name}</option>
          ))}
        </Select>
      </Field>

      {(selectedRole === "EMPLOYEE" || selectedRole === "HEAD_OF_ACADEMICS") && (
        <div className="rounded-lg border border-gray-200 px-3 py-3">
          <input type="hidden" name="skipsLineManagerReview" value={skipsLM ? "true" : "false"} />
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={skipsLM}
              onChange={(e) => setSkipsLM(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>
              <span className="block text-sm font-medium text-gray-800">
                Skip Line Manager review (reports directly to an Executive)
              </span>
              <span className="block text-xs text-gray-500 mt-0.5">
                Routes this user&apos;s requests straight to Executive Review, bypassing the Line Manager stage.
                Intended for rare cases such as an Executive&apos;s direct personal assistant. Off by default.
              </span>
            </span>
          </label>
        </div>
      )}

      {selectedRole === "FINANCE_TEAM" && (
        <div className="rounded-lg border border-gray-200 px-3 py-3">
          <input type="hidden" name="canEditCardStatements" value={canEditCards ? "true" : "false"} />
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={canEditCards}
              onChange={(e) => setCanEditCards(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>
              <span className="block text-sm font-medium text-gray-800">
                Can edit credit card statements
              </span>
              <span className="block text-xs text-gray-500 mt-0.5">
                Lets this Finance Team member propose manual adjustments to credit card statements. Their changes
                stay pending until the Finance Director approves them. Off by default, and separate from the
                notification setting below.
              </span>
            </span>
          </label>
        </div>
      )}

      {selectedRole === "FINANCE_TEAM" && (
        <Field label="Receives new Supplier Payment Voucher notifications">
          <Select name="isSpvSeniorContact" defaultValue={initialIsSpvSeniorContact ? "true" : "false"}>
            <option value="false">No</option>
            <option value="true">Yes</option>
          </Select>
          <p className="text-xs text-gray-500">
            Off by default. Turn this on for one Finance Team member per company to receive new SPV submission notifications.
          </p>
        </Field>
      )}

      {/* Current status callout */}
      <div className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${STATUS_STYLE[initialStatus]}`}>
        <span className="font-medium">Current status:</span>
        <span>{initialStatus}</span>
        {initialStatus === "PENDING" && (
          <span className="text-xs">- set Company, Role &amp; Status to ACTIVE to activate</span>
        )}
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-100 px-3 py-2">
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}
      {success && (
        <div className="rounded-lg bg-green-50 border border-green-100 px-3 py-2">
          <p className="text-sm text-green-700">User updated successfully.</p>
        </div>
      )}
      {warning && (
        <div className="rounded-lg bg-amber-50 border border-amber-100 px-3 py-2">
          <p className="text-sm text-amber-700">{warning}</p>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.push("/admin/users")}
          disabled={isPending}
          className="sm:w-auto"
        >
          ← Back
        </Button>
        <Button
          type="submit"
          disabled={isPending}
          className="bg-indigo-600 hover:bg-indigo-700 text-white sm:w-auto"
        >
          {isPending ? "Saving…" : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
