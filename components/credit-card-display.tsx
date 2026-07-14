"use client";

import { parseColorScheme } from "@/lib/card-colors";

interface CreditCardDisplayProps {
  last4: string;
  cardHolder: string;
  expiryMonth?: number;
  expiryYear?: number;
  colorScheme: string;
  isActive: boolean;
  /** Currency code for the card (e.g. "USD", "LKR", "AED"). Defaults to "USD". */
  currency?: string;
  /** Issuing bank name displayed top-left of the card */
  bankName?: string;
  /** Optional balance info shown below the card */
  remainingBalance?: number;
  totalAvailable?: number;
  totalSpent?: number;
  /** Compact size for pickers (~280px wide) */
  compact?: boolean;
}

export function CreditCardDisplay({
  last4,
  cardHolder,
  expiryMonth,
  expiryYear,
  colorScheme,
  isActive,
  currency = "USD",
  bankName,
  remainingBalance,
  totalAvailable,
  totalSpent,
  compact = false,
}: CreditCardDisplayProps) {
  const colors = parseColorScheme(colorScheme);
  const showExpiry = expiryMonth != null && expiryYear != null;
  const mm = showExpiry ? String(expiryMonth).padStart(2, "0") : "";
  // expiryYear is always stored as 2 digits (MM/YY, matching real card industry
  // convention). The modulo is a defensive no-op kept as a safety net.
  const yy = showExpiry ? String(expiryYear! % 100).padStart(2, "0") : "";

  const cardW = compact ? 280 : 380;
  const cardH = compact ? 176 : 240;
  const hasBalance = remainingBalance !== undefined && totalAvailable !== undefined;
  const spentPct =
    hasBalance && totalAvailable! > 0
      ? Math.min(100, ((totalSpent ?? 0) / totalAvailable!) * 100)
      : 0;

  return (
    <div className="inline-block">
      {/* Card */}
      <div
        className="relative select-none overflow-hidden"
        style={{
          width: cardW,
          height: cardH,
          borderRadius: 16,
          background: `linear-gradient(135deg, ${colors.from} 0%, ${colors.to} 100%)`,
          boxShadow: "0 8px 32px rgba(0,0,0,0.22), 0 2px 8px rgba(0,0,0,0.12)",
        }}
      >
        {/* Subtle radial gloss */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "radial-gradient(ellipse at 20% 20%, rgba(255,255,255,0.18) 0%, transparent 60%)",
          }}
        />

        {/* Top row: chip + status badge */}
        <div
          className="absolute flex items-center justify-between"
          style={{
            top: compact ? 14 : 20,
            left: compact ? 16 : 24,
            right: compact ? 16 : 24,
          }}
        >
          {/* Chip */}
          <svg
            width={compact ? 32 : 42}
            height={compact ? 24 : 32}
            viewBox="0 0 42 32"
            fill="none"
          >
            <rect width="42" height="32" rx="5" fill="#c9a84c" />
            <rect x="1" y="1" width="40" height="30" rx="4" fill="#e8c96d" />
            <rect x="14" y="0" width="2" height="32" fill="#c9a84c" opacity="0.5" />
            <rect x="26" y="0" width="2" height="32" fill="#c9a84c" opacity="0.5" />
            <rect x="0" y="10" width="42" height="2" fill="#c9a84c" opacity="0.5" />
            <rect x="0" y="20" width="42" height="2" fill="#c9a84c" opacity="0.5" />
            <rect x="14" y="10" width="14" height="12" rx="2" fill="#c9a84c" opacity="0.6" />
          </svg>

          {/* Active / Inactive badge */}
          <span
            className="flex items-center gap-1 rounded-full px-2 py-0.5 text-white/90"
            style={{
              fontSize: compact ? 9 : 11,
              fontWeight: 600,
              background: "rgba(0,0,0,0.25)",
              backdropFilter: "blur(4px)",
            }}
          >
            <span
              className="rounded-full"
              style={{
                width: compact ? 5 : 6,
                height: compact ? 5 : 6,
                background: isActive ? "#4ade80" : "#9ca3af",
                display: "inline-block",
              }}
            />
            {isActive ? "Active" : "Inactive"}
          </span>
        </div>

        {/* Bank name - just above card number */}
        {bankName && (
          <div
            className="absolute text-white font-bold uppercase"
            style={{
              bottom: compact ? 68 : 96,
              left: compact ? 16 : 24,
              fontSize: compact ? 8 : 10,
              letterSpacing: "0.1em",
              textShadow: "0 1px 2px rgba(0,0,0,0.3)",
            }}
          >
            {bankName}
          </div>
        )}

        {/* Card number */}
        <div
          className="absolute text-white font-mono tracking-widest"
          style={{
            bottom: compact ? 48 : 68,
            left: compact ? 16 : 24,
            fontSize: compact ? 14 : 20,
            fontWeight: 700,
            letterSpacing: "0.18em",
            textShadow: "0 1px 3px rgba(0,0,0,0.3)",
          }}
        >
          **** **** **** {last4}
        </div>

        {/* Bottom row: holder + expiry */}
        <div
          className="absolute flex items-end justify-between"
          style={{
            bottom: compact ? 14 : 20,
            left: compact ? 16 : 24,
            right: compact ? 16 : 24,
          }}
        >
          <div>
            <p
              className="text-white/60 uppercase"
              style={{ fontSize: compact ? 7 : 9, letterSpacing: "0.08em", marginBottom: 2 }}
            >
              CARDHOLDER
            </p>
            <p
              className="text-white font-semibold uppercase tracking-wide truncate"
              style={{ fontSize: compact ? 11 : 14, maxWidth: compact ? 160 : 220, textShadow: "0 1px 2px rgba(0,0,0,0.3)" }}
            >
              {cardHolder}
            </p>
          </div>
          {showExpiry && (
            <div className="text-right">
              <p
                className="text-white/60 uppercase"
                style={{ fontSize: compact ? 7 : 9, letterSpacing: "0.08em", marginBottom: 2 }}
              >
                VALID THRU
              </p>
              <p
                className="text-white font-semibold font-mono"
                style={{ fontSize: compact ? 12 : 15, textShadow: "0 1px 2px rgba(0,0,0,0.3)" }}
              >
                {mm}/{yy}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Balance info below the card */}
      {hasBalance && (
        <div className="mt-3 space-y-2" style={{ width: cardW }}>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-gray-500">Remaining balance</span>
            <span
              className="text-xl font-bold"
              style={{
                color:
                  remainingBalance! < 0
                    ? "#dc2626"
                    : remainingBalance! < totalAvailable! * 0.2
                    ? "#d97706"
                    : "#16a34a",
              }}
            >
              {remainingBalance! < 0 ? "-" : ""}{currency}{" "}
              {Math.abs(remainingBalance!).toLocaleString("en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          </div>

          {totalAvailable! > 0 && (
            <>
              <div
                className="h-1.5 w-full rounded-full overflow-hidden"
                style={{ background: "#e5e7eb" }}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${spentPct}%`,
                    background:
                      spentPct > 90
                        ? "#dc2626"
                        : spentPct > 70
                        ? "#d97706"
                        : colors.from,
                  }}
                />
              </div>
              <div className="flex justify-between text-xs text-gray-400">
                <span>
                  Spent: {currency}{" "}
                  {(totalSpent ?? 0).toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
                <span>
                  Available: {currency}{" "}
                  {totalAvailable!.toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </div>
            </>
          )}

          {totalAvailable === 0 && (
            <p className="text-xs text-gray-400">No balance set for this month.</p>
          )}
        </div>
      )}
    </div>
  );
}
