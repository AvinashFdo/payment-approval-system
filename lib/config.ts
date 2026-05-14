// Configurable business constants.
// Update CARD_HOLDER_NAME to match the name embossed on the company credit card.
export const CARD_HOLDER_NAME = "Sarah Mitchell";

export const PAYMENT_METHODS = [
  "Corporate Credit Card",
  "Bank Transfer",
  "Other",
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
