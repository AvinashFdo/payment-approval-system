// Configurable business constants.

export const PAYMENT_METHODS = [
  "Corporate Credit Card",
  "Bank Transfer",
  "Other",
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
