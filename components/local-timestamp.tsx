"use client";

// Formats a date+time value in the VIEWER's own browser timezone. Must stay a
// Client Component: Intl.DateTimeFormat with no explicit timeZone resolves to
// the JS runtime's local timezone - in the browser that's the viewer's real
// timezone, but on the server (Amplify/Lambda) it would be the server's
// timezone (UTC), which is wrong for whoever is actually looking at the page.
// Never format date+time server-side - always render it through this component.

interface LocalTimestampProps {
  date: Date | string;
  className?: string;
}

export function LocalTimestamp({ date, className }: LocalTimestampProps) {
  const formatted = new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));

  return <span className={className}>{formatted}</span>;
}
