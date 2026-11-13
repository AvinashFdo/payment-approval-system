// The one list of currencies a user can choose, shared by the request forms (new and edit, Payment,
// Reimbursement and Supplier Payment Voucher) and the credit card statement adjustment modal and
// its server-side validation. Extracted so they cannot drift apart. The credit card currency options
// (lib/... and the card forms) are a separate, deliberately narrower list and are NOT this one.

export const CURRENCIES = [
  { value: "USD", label: "USD - US Dollar" },
  { value: "AED", label: "AED - UAE Dirham" },
  { value: "LKR", label: "LKR - Sri Lankan Rupee" },
  { value: "KES", label: "KES - Kenyan Shilling" },
  { value: "EUR", label: "EUR - Euro" },
  { value: "GBP", label: "GBP - British Pound" },
] as const;

export type CurrencyCode = (typeof CURRENCIES)[number]["value"];

export const CURRENCY_CODES: readonly string[] = CURRENCIES.map((c) => c.value);

export function isSupportedCurrency(code: string): boolean {
  return CURRENCY_CODES.includes(code);
}
