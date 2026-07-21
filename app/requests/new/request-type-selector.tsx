"use client";

import { CreditCard, Receipt, FileText } from "lucide-react";

export type RequestTypeChoice = "PAYMENT" | "REIMBURSEMENT" | "SUPPLIER_PAYMENT";

interface Props {
  active: RequestTypeChoice;
  onSelect: (type: RequestTypeChoice) => void;
}

export function RequestTypeSelector({ active, onSelect }: Props) {
  return (
    <div>
      <p className="text-sm font-medium text-gray-700 mb-3">What type of request is this?</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Payment */}
        <button
          type="button"
          onClick={() => onSelect("PAYMENT")}
          className={[
            "flex flex-col items-start gap-2 rounded-xl border-2 p-4 text-left transition-all",
            active === "PAYMENT" ? "border-indigo-600 bg-indigo-50" : "border-gray-200 bg-white hover:border-gray-300",
          ].join(" ")}
        >
          <div className={["flex items-center gap-2", active === "PAYMENT" ? "text-indigo-700" : "text-gray-500"].join(" ")}>
            <CreditCard className="h-5 w-5 shrink-0" />
            <span className="font-semibold text-sm">Credit Card Payment Request</span>
          </div>
        </button>

        {/* Reimbursement */}
        <button
          type="button"
          onClick={() => onSelect("REIMBURSEMENT")}
          className={[
            "flex flex-col items-start gap-2 rounded-xl border-2 p-4 text-left transition-all",
            active === "REIMBURSEMENT" ? "border-amber-500 bg-amber-50" : "border-gray-200 bg-white hover:border-gray-300",
          ].join(" ")}
        >
          <div className={["flex items-center gap-2", active === "REIMBURSEMENT" ? "text-amber-700" : "text-gray-500"].join(" ")}>
            <Receipt className="h-5 w-5 shrink-0" />
            <span className="font-semibold text-sm">Expense Reimbursement</span>
          </div>
        </button>

        {/* Supplier Payment */}
        <button
          type="button"
          onClick={() => onSelect("SUPPLIER_PAYMENT")}
          className={[
            "flex flex-col items-start gap-2 rounded-xl border-2 p-4 text-left transition-all",
            active === "SUPPLIER_PAYMENT" ? "border-teal-600 bg-teal-50" : "border-gray-200 bg-white hover:border-gray-300",
          ].join(" ")}
        >
          <div className={["flex items-center gap-2", active === "SUPPLIER_PAYMENT" ? "text-teal-700" : "text-gray-500"].join(" ")}>
            <FileText className="h-5 w-5 shrink-0" />
            <span className="font-semibold text-sm">Supplier Payment Request</span>
          </div>
        </button>
      </div>
    </div>
  );
}
