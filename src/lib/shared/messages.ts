// User-facing explanations for error codes that arrive via redirects (e.g. ?x_error=...) or
// as a fallback when an API response carries no message. Safe to import in the browser.

export const ERROR_MESSAGES: Record<string, string> = {
  x_state_invalid: "We couldn't match that X sign-in to this browser session. Please press “Connect X” again on this page.",
  x_state_reused: "That X sign-in link was already used. Please connect X again.",
  x_state_expired: "The X sign-in took too long. Please connect X again.",
  x_denied: "X sign-in was cancelled. Connect X whenever you're ready.",
  x_error: "X reported a problem with the sign-in. Please try again.",
  x_code_missing: "X didn't return a sign-in code. Please try again.",
  x_token_exchange_failed: "X sign-in couldn't be completed. Please try again.",
  x_profile_failed: "We couldn't read your X profile. Please try again.",
  x_rate_limited: "X is limiting sign-ins right now. Please try again in a few minutes.",
  x_unavailable: "X verification is temporarily unavailable. Please try again later.",
  x_not_configured: "X verification is still being set up. Please check back soon.",
  x_daily_limit: "X verification is paused for today because our daily capacity was reached. Please try again tomorrow.",
  session_missing: "Your session expired. Please start again.",
  session_bound_to_other_captain: "You're signed in as a different captain. Sign out first to use another wallet or X account.",
  wallet_linked_to_other_x: "This wallet is already registered with a different X account.",
  x_linked_to_other_wallet: "This X account is already registered with a different wallet. Sign in with that wallet instead.",
  rate_limited: "Too many attempts. Please wait a moment and try again.",
  internal_error: "Something went wrong on our side. Please try again.",
  network_error: "We couldn't reach the server. Check your connection and try again.",
};

export function messageFor(code: string | null | undefined, fallback?: string): string {
  return (code && ERROR_MESSAGES[code]) || fallback || ERROR_MESSAGES.internal_error!;
}
