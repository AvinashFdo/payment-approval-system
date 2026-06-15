// Fetches the exchange rate from a base currency to a target currency
// Returns the rate (e.g. 1 USD = 325.00 LKR returns 325.00)
// Falls back to 1.0 if the API fails - never block a payment completion
export async function getExchangeRate(from: string, to: string): Promise<number> {
  if (from === to) return 1.0;
  try {
    const res = await fetch(
      `https://v6.exchangerate-api.com/v6/${process.env.EXCHANGE_RATE_API_KEY}/pair/${from}/${to}`,
      { next: { revalidate: 3600 } } // cache for 1 hour
    );
    const data = await res.json();
    if (data.result === 'success') return data.conversion_rate;
    return 1.0;
  } catch {
    return 1.0;
  }
}
