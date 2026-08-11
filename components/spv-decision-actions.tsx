"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { rejectVoucher, requestVoucherChanges } from "@/app/actions/vouchers";

type SignStage = "LM_APPROVE" | "VERIFY" | "APPROVE" | "HOA_APPROVE" | "FD";
type Mode = "reject" | "changes";

interface Props {
  requestId: string;
  stage: SignStage;
}

export function SpvDecisionActions({ requestId, stage }: Props) {
  const router = useRouter();
  const canReject = stage === "LM_APPROVE" || stage === "APPROVE" || stage === "HOA_APPROVE" || stage === "FD"; // FT verification cannot reject
  const [mode, setMode] = useState<Mode | null>(null);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open(next: Mode) {
    setMode(next);
    setReason("");
    setError(null);
  }

  function submit() {
    setError(null);
    if (!reason.trim()) {
      setError("A reason is required.");
      return;
    }
    setSubmitting(true);
    (async () => {
      const result = mode === "reject"
        ? await rejectVoucher(requestId, reason.trim())
        : await requestVoucherChanges(requestId, reason.trim());
      if (result.ok) {
        router.refresh();
      } else {
        setError(result.error);
        setSubmitting(false);
      }
    })();
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
          Other Actions
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {mode === null ? (
          <>
            <p className="text-xs text-gray-500">
              Signing above approves and advances the voucher. Use these only to send it back.
            </p>
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => open("changes")}
                className="w-full border-amber-300 text-amber-700 hover:bg-amber-50"
              >
                Request Changes
              </Button>
              {canReject && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => open("reject")}
                  className="w-full border-red-300 text-red-700 hover:bg-red-50"
                >
                  Reject
                </Button>
              )}
            </div>
          </>
        ) : (
          <div className="space-y-2">
            <p className="text-sm font-medium text-gray-800">
              {mode === "reject" ? "Reject voucher" : "Request changes"}
            </p>
            <Textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={mode === "reject" ? "Reason for rejection (required)" : "What needs to change? (required)"}
            />
            {error && <p className="text-xs text-red-600">{error}</p>}
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => setMode(null)} disabled={submitting} className="text-xs">
                Cancel
              </Button>
              <Button
                type="button"
                onClick={submit}
                disabled={submitting}
                className={mode === "reject"
                  ? "bg-red-600 hover:bg-red-700 text-white text-xs"
                  : "bg-amber-600 hover:bg-amber-700 text-white text-xs"}
              >
                {submitting ? "Submitting…" : mode === "reject" ? "Confirm Reject" : "Confirm Request"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
