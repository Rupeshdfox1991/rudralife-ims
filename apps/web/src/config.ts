// ============================================================================
// Runtime config. The Vite envs (VITE_*) are inlined at build time; runtime
// fallback uses the current origin so dev/preview still get a clickable
// invoice URL (just not one a customer can actually open from their phone).
//
// Override at build/deploy time:
//   echo "VITE_PUBLIC_URL=https://app.rudralife.com" > .env.production
// ============================================================================

const fromEnv = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_PUBLIC_URL ?? '').trim()

/** Public base URL the customer-facing invoice link points at — used in the
 *  WhatsApp / email pre-fill so customers can tap to view their invoice. */
export const PUBLIC_BASE_URL: string =
  fromEnv ||
  (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5190')
