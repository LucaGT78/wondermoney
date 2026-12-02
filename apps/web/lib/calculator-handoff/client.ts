/**
 * Clears the short-lived `HttpOnly` calculator handoff cookie once the user
 * saves or discards the proposed items. Failures are ignored so navigation is
 * never blocked by a transient network issue.
 */
export async function clearCalculatorHandoffCookie(): Promise<void> {
  try {
    await fetch("/api/calculator-handoff", {
      credentials: "same-origin",
      method: "DELETE",
    });
  } catch {
    // no-excuse-ok: catch -- cookie expires on its own; never block user navigation
  }
}
