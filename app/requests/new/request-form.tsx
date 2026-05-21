"use client";

import { useState, useTransition, useRef } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { createRequest } from "@/app/actions/requests";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/format";
import type { Role } from "@prisma/client";
import { DEPARTMENTS } from "@/lib/constants/departments";
import { CreditCardDisplay } from "@/components/credit-card-display";

const CURRENCIES = [
  { value: "USD", label: "USD – US Dollar" },
  { value: "AED", label: "AED – UAE Dirham" },
  { value: "LKR", label: "LKR – Sri Lankan Rupee" },
  { value: "EUR", label: "EUR – Euro" },
  { value: "GBP", label: "GBP – British Pound" },
];
const BILLING_CYCLES = ["One-time", "Monthly", "Quarterly", "Annual"];

const schema = z.object({
  department: z.string().min(1, "Required"),
  description: z.string().min(1, "Required"),
  vendor: z.string().min(1, "Required"),
  amount: z.string().min(1, "Required").refine(
    (v) => !isNaN(parseFloat(v)) && parseFloat(v) > 0,
    "Must be a positive number"
  ),
  currency: z.string().min(1, "Required"),
  billingCycle: z.string().min(1, "Required"),
  businessJustification: z.string().min(10, "Minimum 10 characters"),
  neededByDate: z.string().min(1, "Required"),
  lineManagerId: z.string().optional(),
  financeTeamMemberId: z.string().optional(),
  execId: z.string().optional(),
  budgetSourceId: z.string().min(1, "Please select a budget source"),
  budgetJustification: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.budgetSourceId === "NOT_BUDGETED" && !data.budgetJustification?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Please provide a justification for unbudgeted requests",
      path: ["budgetJustification"],
    });
  }
});
type FormValues = z.infer<typeof schema>;

interface LineManager { id: string; name: string; email: string; department: string | null; role: string; }
interface FinanceTeamMember { id: string; name: string | null; email: string; }
interface ExecUser { id: string; name: string | null; email: string; role: string; }
interface LineManagerInfo { id: string; name: string | null; role: string; }
interface BudgetSourceOption { id: string; name: string; }
interface CardOption {
  id: string;
  last4: string;
  cardHolder: string;
  expiryMonth: number;
  expiryYear: number;
  colorScheme: string;
  currency: string;
  isActive: boolean;
  remainingBalance: number;
  totalAvailable: number;
  totalSpent: number;
}

interface Props {
  userRole: Role;
  userDepartment: string | null;
  userLineManager: LineManagerInfo | null;
  userCompany: string | null;
  lineManagers: LineManager[];
  financeTeamMembers: FinanceTeamMember[];
  execUsers: ExecUser[];
  budgetSources: BudgetSourceOption[];
  activeCards?: CardOption[];
  userName: string;
}

// ── Module-level sub-components ───────────────────────────────────────────────

interface FieldProps { label: string; error?: string; children: React.ReactNode }
function Field({ label, error, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}

function ReadOnlyValue({ value }: { value: string }) {
  return (
    <p className="flex h-10 w-full items-center rounded-md border border-gray-200 bg-gray-50 px-3 text-sm text-gray-700">
      {value}
    </p>
  );
}

interface RouteStepProps { label: string; sub?: string; state: "done" | "active" | "pending" | "skipped" }
function RouteStep({ label, sub, state }: RouteStepProps) {
  return (
    <div className="flex items-start gap-3">
      <div className={cn(
        "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold",
        state === "done"    && "border-indigo-600 bg-indigo-600 text-white",
        state === "active"  && "border-indigo-600 bg-white text-indigo-700",
        state === "pending" && "border-gray-200 bg-white text-gray-400",
        state === "skipped" && "border-gray-200 bg-gray-100 text-gray-400",
      )}>
        {state === "done" ? "✓" : state === "skipped" ? "–" : ""}
      </div>
      <div>
        <p className={cn("text-sm font-medium",
          state === "active"  ? "text-indigo-700" :
          state === "pending" ? "text-gray-400"   :
          state === "skipped" ? "text-gray-400"   : "text-gray-700"
        )}>{label}</p>
        {sub && <p className="text-xs text-gray-500 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

const EXEC_ROLES = ["CHAIRMAN", "CEO", "COO"] as const;

// ── Card Picker Modal ─────────────────────────────────────────────────────────

function CardPickerModal({
  cards,
  selectedId,
  onSelect,
  onClose,
}: {
  cards: CardOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Select Payment Card</h2>
            <p className="text-sm text-gray-500 mt-0.5">Choose the credit card to use for this payment.</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto p-6">
          {cards.length === 0 ? (
            <div className="text-center py-10 text-gray-400">
              <p className="text-sm">No active credit cards found.</p>
              <p className="text-xs mt-1">Add a card in Finance → Credit Cards first.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {cards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => { onSelect(card.id); onClose(); }}
                  onMouseEnter={() => setHovered(card.id)}
                  onMouseLeave={() => setHovered(null)}
                  className={[
                    "rounded-xl p-3 text-left transition-all border-2",
                    selectedId === card.id
                      ? "border-indigo-500 bg-indigo-50"
                      : hovered === card.id
                      ? "border-indigo-300 bg-gray-50"
                      : "border-transparent bg-gray-50 hover:border-indigo-200",
                  ].join(" ")}
                >
                  <CreditCardDisplay
                    last4={card.last4}
                    cardHolder={card.cardHolder}
                    expiryMonth={card.expiryMonth}
                    expiryYear={card.expiryYear}
                    colorScheme={card.colorScheme}
                    currency={card.currency}
                    isActive={card.isActive}
                    remainingBalance={card.remainingBalance}
                    totalAvailable={card.totalAvailable}
                    totalSpent={card.totalSpent}
                    compact
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main form ─────────────────────────────────────────────────────────────────

export function RequestForm({
  userRole, userDepartment, userLineManager,
  lineManagers, financeTeamMembers, execUsers, budgetSources, activeCards = [], userName,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const [selectedAttachment, setSelectedAttachment] = useState<File | null>(null);
  const attachmentRef = useRef<HTMLInputElement>(null);
  const [selectedCardId, setSelectedCardId] = useState<string>("");
  const [showCardPicker, setShowCardPicker] = useState(false);

  const isLMRequester   = userRole === "LINE_MANAGER";
  const isFDRequester   = userRole === "FINANCE_DIRECTOR";
  const isExecRequester = (EXEC_ROLES as readonly string[]).includes(userRole);
  const selectedCard    = activeCards.find((c) => c.id === selectedCardId) ?? null;
  // Pre-fill applies to regular employees/admins/finance_team — not LM/FD/exec
  const showPrefilledLM = !!userLineManager && !isLMRequester && !isFDRequester && !isExecRequester;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      department: userDepartment ?? "",
      currency: "USD",
      billingCycle: "One-time",
      lineManagerId: userLineManager?.id ?? "",
    },
  });

  const watchedValues  = watch();
  const amountField    = register("amount");
  const selectedLM     = lineManagers.find((lm) => lm.id === watchedValues.lineManagerId);
  const selectedFT     = financeTeamMembers.find((m) => m.id === watchedValues.financeTeamMemberId);
  const selectedExec   = execUsers.find((m) => m.id === watchedValues.execId);

  // Effective LM name/role for sidebar — prefer the pre-filled object, fall back to selected
  const effectiveLMName   = userLineManager?.name ?? selectedLM?.name ?? null;
  const effectiveLMIsFD   = userLineManager
    ? userLineManager.role === "FINANCE_DIRECTOR"
    : selectedLM?.role === "FINANCE_DIRECTOR";
  const selectedLMIsFD    = !isLMRequester && !isFDRequester && !isExecRequester && effectiveLMIsFD;

  // Incomplete profile banner: show when both department and LM are unset
  // (not relevant for LM/FD/exec who manage their own routing)
  const showIncompleteWarning =
    !userDepartment && !userLineManager &&
    !isLMRequester && !isFDRequester && !isExecRequester;

  function onSubmit(values: FormValues) {
    setServerError(null);
    if (isFDRequester && !selectedCardId) {
      setServerError("Please select a payment card before submitting.");
      return;
    }
    const fd = new FormData();
    Object.entries(values).forEach(([k, v]) => {
      if (v !== undefined && v !== null) fd.append(k, String(v));
    });
    if (isFDRequester && selectedCardId) fd.append("creditCardId", selectedCardId);
    if (selectedAttachment) fd.append("attachment", selectedAttachment);
    startTransition(async () => {
      const result = await createRequest(fd);
      if (result.ok) {
        router.push(`/requests/${result.id}`);
      } else {
        setServerError(result.error);
      }
    });
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">

        {/* ── Left: form fields ──────────────────────────────────────────── */}
        <div className="col-span-1 lg:col-span-2 space-y-6">

          {/* Incomplete profile warning */}
          {showIncompleteWarning && (
            <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <span className="text-amber-500 text-base leading-5 shrink-0">⚠</span>
              <p className="text-sm text-amber-800">
                <span className="font-semibold">Your profile is incomplete.</span> Your department
                and line manager have not been assigned yet. Please contact your administrator
                before submitting a request, or fill in the fields manually below.
              </p>
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Payment Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              {/* Row 1 — Department + Currency */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Department" error={errors.department?.message}>
                  {userDepartment ? (
                    <>
                      {/* Hidden input keeps the value in RHF for form submission */}
                      <input type="hidden" {...register("department")} />
                      <ReadOnlyValue value={userDepartment} />
                    </>
                  ) : (
                    <Select {...register("department")} defaultValue="">
                      <option value="">— Not assigned —</option>
                      {DEPARTMENTS.map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Currency" error={errors.currency?.message}>
                  <Select {...register("currency")}>
                    {CURRENCIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </Select>
                </Field>
              </div>

              {/* Payment description */}
              <Field label="Payment Description / Purpose" error={errors.description?.message}>
                <Input placeholder="e.g. Annual software license, office supplies, consulting fee" {...register("description")} />
              </Field>

              {/* Row 2 — Vendor + LM / Exec / Finance Team */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Payee / Vendor" error={errors.vendor?.message}>
                  <Input placeholder="e.g. Adobe Inc." {...register("vendor")} />
                </Field>

                {isFDRequester ? (
                  <Field label="Assign to Finance Team Member" error={errors.financeTeamMemberId?.message}>
                    <Select {...register("financeTeamMemberId")}>
                      <option value="">Select team member</option>
                      {financeTeamMembers.map((m) => (
                        <option key={m.id} value={m.id}>{m.name ?? m.email}</option>
                      ))}
                    </Select>
                  </Field>
                ) : isLMRequester ? (
                  <Field label="Executive Approver" error={errors.execId?.message}>
                    <Select {...register("execId")}>
                      <option value="">Select executive</option>
                      {execUsers.map((m) => (
                        <option key={m.id} value={m.id}>{m.name ?? m.email}</option>
                      ))}
                    </Select>
                  </Field>
                ) : !isExecRequester && (
                  <Field label="Line Manager" error={errors.lineManagerId?.message}>
                    {showPrefilledLM ? (
                      <>
                        {/* Hidden input carries the pre-filled LM ID through RHF */}
                        <input type="hidden" {...register("lineManagerId")} />
                        <ReadOnlyValue value={userLineManager!.name ?? ""} />
                        <p className="text-xs text-gray-400 mt-1">
                          Your line manager is set by your administrator
                        </p>
                      </>
                    ) : (
                      <Select {...register("lineManagerId")}>
                        <option value="">Select line manager</option>
                        {lineManagers.map((lm) => (
                          <option key={lm.id} value={lm.id}>
                            {lm.name}{lm.department ? ` — ${lm.department}` : ""}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                )}
              </div>

              {/* Payment Card — required for FD requesters */}
              {isFDRequester && (
                <div className="space-y-1.5">
                  <Label>
                    Payment Card <span className="text-red-500">*</span>
                  </Label>
                  {selectedCard ? (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 space-y-2">
                      <CreditCardDisplay
                        last4={selectedCard.last4}
                        cardHolder={selectedCard.cardHolder}
                        expiryMonth={selectedCard.expiryMonth}
                        expiryYear={selectedCard.expiryYear}
                        colorScheme={selectedCard.colorScheme}
                        currency={selectedCard.currency}
                        isActive={selectedCard.isActive}
                        remainingBalance={selectedCard.remainingBalance}
                        totalAvailable={selectedCard.totalAvailable}
                        totalSpent={selectedCard.totalSpent}
                        compact
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setShowCardPicker(true)}
                          className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
                        >
                          Change card →
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowCardPicker(true)}
                      disabled={isPending}
                      className="w-full flex items-center justify-between rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-600 hover:border-indigo-400 hover:bg-indigo-50/40 transition-colors disabled:opacity-50"
                    >
                      <span>Select Card →</span>
                      <svg className="h-4 w-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                          d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                      </svg>
                    </button>
                  )}
                </div>
              )}

              {/* Row 3 — Amount + Frequency */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Amount" error={errors.amount?.message}>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    {...amountField}
                    onBlur={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!isNaN(val)) {
                        const rounded = val.toFixed(2);
                        e.target.value = rounded;
                        setValue("amount", rounded, { shouldValidate: false });
                      }
                      void amountField.onBlur(e);
                    }}
                  />
                </Field>
                <Field label="Payment Frequency" error={errors.billingCycle?.message}>
                  <Select {...register("billingCycle")}>
                    {BILLING_CYCLES.map((b) => <option key={b} value={b}>{b}</option>)}
                  </Select>
                </Field>
              </div>

              {/* Justification */}
              <Field label="Business Justification" error={errors.businessJustification?.message}>
                <Textarea
                  rows={4}
                  placeholder="Explain why this payment is required and how it benefits the organisation…"
                  {...register("businessJustification")}
                />
              </Field>

              {/* Budget Source */}
              <Field label="Budget Source" error={errors.budgetSourceId?.message}>
                <Select {...register("budgetSourceId")}>
                  <option value="">— Select budget source —</option>
                  {budgetSources.map((bs) => (
                    <option key={bs.id} value={bs.id}>{bs.name}</option>
                  ))}
                  <option value="NOT_BUDGETED">Not Budgeted</option>
                </Select>
              </Field>

              {/* Budget justification — shown only when "Not Budgeted" is selected */}
              {watchedValues.budgetSourceId === "NOT_BUDGETED" && (
                <Field label="Budget Justification" error={errors.budgetJustification?.message}>
                  <Textarea
                    rows={3}
                    placeholder="Please justify why this expense is not in an existing budget…"
                    {...register("budgetJustification")}
                  />
                </Field>
              )}

              {/* Row 4 — Date + Attachment */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Needed By Date" error={errors.neededByDate?.message}>
                  <Input type="date" {...register("neededByDate")} />
                </Field>
                <div className="space-y-1.5">
                  <Label>Quotation / Invoice</Label>
                  <input
                    ref={attachmentRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg"
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-gray-500 file:mr-3 file:border-0 file:bg-indigo-50 file:text-indigo-700 file:text-xs file:font-medium file:rounded file:px-2 file:py-1 cursor-pointer"
                    onChange={(e) => setSelectedAttachment(e.target.files?.[0] ?? null)}
                    disabled={isPending}
                  />
                  {selectedAttachment ? (
                    <p className="text-xs text-green-600">{selectedAttachment.name} selected</p>
                  ) : (
                    <p className="text-xs text-gray-400">PDF, PNG or JPG · optional</p>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {serverError && (
            <div className="rounded-lg bg-red-50 border border-red-100 p-3">
              <p className="text-sm text-red-700">{serverError}</p>
            </div>
          )}

          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => router.push("/requests")}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} className="bg-indigo-600 hover:bg-indigo-700 text-white">
              {isPending ? "Submitting…" : "Submit Request"}
            </Button>
          </div>
        </div>

        {/* ── Right: sidebar ─────────────────────────────────────────────── */}
        <div className="space-y-4">
          {/* Approval route */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
                Approval Route
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <RouteStep label="Requester" sub={userName} state="done" />
              <Separator />
              {isFDRequester ? (
                <>
                  <RouteStep label="Line Manager" sub="Skipped — you are Finance Director" state="skipped" />
                  <Separator />
                  <RouteStep label="Executive" sub="Skipped — you are Finance Director" state="skipped" />
                  <Separator />
                  <RouteStep label="Finance Director" sub="Skipped — you are Finance Director" state="skipped" />
                </>
              ) : isExecRequester ? (
                <>
                  <RouteStep label="Line Manager" sub="Skipped — you are an executive" state="skipped" />
                  <Separator />
                  <RouteStep label="Executive" sub="Skipped — you are an executive" state="skipped" />
                  <Separator />
                  <RouteStep label="Finance Director" state="pending" />
                </>
              ) : isLMRequester ? (
                <>
                  <RouteStep label="Line Manager" sub="Skipped — you are a Line Manager" state="skipped" />
                  <Separator />
                  <RouteStep
                    label="Executive"
                    sub={selectedExec ? (selectedExec.name ?? selectedExec.email) : "Not selected"}
                    state={selectedExec ? "active" : "pending"}
                  />
                  <Separator />
                  <RouteStep label="Finance Director" state="pending" />
                </>
              ) : selectedLMIsFD ? (
                <>
                  <RouteStep
                    label="Line Manager"
                    sub="Skipped — Line Manager is Finance Director"
                    state="skipped"
                  />
                  <Separator />
                  <RouteStep label="Executive" sub="Selected by Line Manager" state="pending" />
                  <Separator />
                  <RouteStep
                    label="Finance Director"
                    sub={effectiveLMName ?? ""}
                    state="active"
                  />
                </>
              ) : (
                <>
                  <RouteStep
                    label="Line Manager"
                    sub={effectiveLMName ?? "Not selected"}
                    state={effectiveLMName ? "active" : "pending"}
                  />
                  <Separator />
                  <RouteStep label="Executive" sub="Selected by Line Manager" state="pending" />
                  <Separator />
                  <RouteStep label="Finance Director" state="pending" />
                </>
              )}
              <Separator />
              <RouteStep
                label="Finance Team"
                sub={isFDRequester ? (selectedFT?.name ?? selectedFT?.email ?? "Not selected") : undefined}
                state={isFDRequester ? (selectedFT ? "active" : "pending") : "pending"}
              />
              <Separator />
              <RouteStep label="Completed" state="pending" />
            </CardContent>
          </Card>

          {/* Live request summary */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
                Request Summary
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-2 text-sm">
                {[
                  { label: "Description", value: watchedValues.description || "—" },
                  { label: "Payee",       value: watchedValues.vendor || "—" },
                  {
                    label: "Amount",
                    value: watchedValues.amount && watchedValues.currency
                      ? formatCurrency(Number(watchedValues.amount).toFixed(2), watchedValues.currency)
                      : "—",
                  },
                  { label: "Frequency",  value: watchedValues.billingCycle || "—" },
                  {
                    label: "Needed by",
                    value: watchedValues.neededByDate
                      ? new Date(watchedValues.neededByDate).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })
                      : "—",
                  },
                ].map(({ label, value }) => (
                  <div key={label} className="flex justify-between gap-2">
                    <dt className="text-gray-500 shrink-0">{label}</dt>
                    <dd className="text-gray-900 text-right font-medium truncate">{value}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>

      {showCardPicker && (
        <CardPickerModal
          cards={activeCards}
          selectedId={selectedCardId}
          onSelect={setSelectedCardId}
          onClose={() => setShowCardPicker(false)}
        />
      )}
    </form>
  );
}
