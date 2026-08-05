"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { withdrawVoucher } from "@/app/actions/vouchers";

interface Props { requestId: string }

export function SpvWithdrawButton({ requestId }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleWithdraw() {
    if (!confirm("Withdraw this voucher? It will be marked as withdrawn and cannot be reversed.")) return;
    startTransition(async () => {
      const result = await withdrawVoucher(requestId);
      if (result.ok) {
        router.refresh();
      } else {
        alert(result.error);
      }
    });
  }

  return (
    <button
      onClick={handleWithdraw}
      disabled={isPending}
      className="rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
    >
      {isPending ? "Withdrawing…" : "Withdraw"}
    </button>
  );
}
