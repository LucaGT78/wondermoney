/**
 * The page's Content-Security-Policy nonce, read in the browser from a script Next.js stamped
 * with it. Browsers hide the attribute's value but keep the `nonce` property. Undefined on the
 * server and on a page served without the policy.
 */
export function getDocumentNonce(): string | undefined {
  if (typeof document === "undefined") return undefined;
  return (
    document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce ||
    undefined
  );
}
