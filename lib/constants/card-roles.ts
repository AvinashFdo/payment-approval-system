// The one place the credit card statement role lists live, so the statement page and the
// date-range export action cannot drift apart.

// Roles that may open a card statement and export it.
export const CARD_VIEW_ROLES = ["FINANCE_DIRECTOR", "FINANCE_TEAM", "CHAIRMAN", "CEO", "COO", "ADMIN"] as const;

// Roles that also see pending and rejected adjustment rows. Chairman, CEO and COO see confirmed
// (ACTIVE) rows only.
export const CARD_PENDING_VISIBLE_ROLES = ["FINANCE_DIRECTOR", "FINANCE_TEAM", "ADMIN"] as const;

export const canViewCardStatements = (role: string): boolean => (CARD_VIEW_ROLES as readonly string[]).includes(role);
export const seesPendingCardChanges = (role: string): boolean => (CARD_PENDING_VISIBLE_ROLES as readonly string[]).includes(role);
