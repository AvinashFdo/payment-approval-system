// Fetches the exchange rate from a base currency to a target currency
// Returns the rate (e.g. 1 USD = 325.00 LKR returns 325.00), or null when no trustworthy rate
// could be obtained (API error, network failure/timeout, missing or expired key, malformed
// response). It NEVER substitutes a guessed rate: callers must treat null as "stop and tell the
// user", because a made-up 1.0 would be written into the card ledger as if it were real.
// Same currency to same currency is always exactly 1 and never calls the API.

export const EXCHANGE_RATE_UNAVAILABLE_MESSAGE =
  "Exchange rate is currently unavailable. Please try again in a few minutes.";

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour, same lifetime as the old fetch cache
const REQUEST_TIMEOUT_MS = 8000;

// Only SUCCESSFUL rates are ever stored here. The fetch itself uses cache: "no-store", so
// Next's data cache never holds a response either - a failure can't be remembered by anything,
// regardless of which HTTP status the API (or a proxy in front of it) happens to use.
const rateCache = new Map<string, { rate: number; expiresAt: number }>();

function unavailable(reason: string): null {
  // Never include the request URL here: it contains the API key.
  console.error(`[exchange-rate] lookup failed: ${reason}`);
  return null;
}

export async function getExchangeRate(from: string, to: string): Promise<number | null> {
  if (from === to) return 1.0;

  const cacheKey = `${from}>${to}`;
  const hit = rateCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.rate;

  const apiKey = process.env.EXCHANGE_RATE_API_KEY;
  if (!apiKey) return unavailable("EXCHANGE_RATE_API_KEY is not set");

  let res: Response;
  try {
    res = await fetch(`https://v6.exchangerate-api.com/v6/${apiKey}/pair/${from}/${to}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    return unavailable(`request failed (${err instanceof Error ? err.name : "unknown error"})`);
  }

  let data: { result?: string; conversion_rate?: unknown; "error-type"?: string } | null = null;
  try {
    data = await res.json();
  } catch {
    return unavailable(`HTTP ${res.status} with a non-JSON body`);
  }

  const rate = res.ok && data?.result === "success" ? Number(data.conversion_rate) : NaN;
  if (!Number.isFinite(rate) || rate <= 0) {
    return unavailable(`HTTP ${res.status}, result "${data?.result ?? "none"}", ${data?.["error-type"] ?? "no error-type"}`);
  }

  rateCache.set(cacheKey, { rate, expiresAt: Date.now() + CACHE_TTL_MS });
  return rate;
}
