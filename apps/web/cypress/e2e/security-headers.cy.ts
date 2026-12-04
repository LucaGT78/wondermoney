// The web app sets its own security headers, so every deployment gets them whatever hosts it
// (#1027): the Content-Security-Policy from proxy.ts, the rest from next.config.ts. CI runs
// `next dev`, whose policy also allows eval, and leaves HSTS out, so neither is asserted here.
//
// Cypress does not enforce the application's policy in the page it drives (an inline script
// without the nonce still runs there, `experimentalCspAllowList` or not), so a visit cannot show
// a violation. These read the real responses instead: the headers, and the nonce on every
// script the server renders, which is what the policy lets run.
const API_URL = Cypress.expose("NEXT_PUBLIC_API_URL") || "http://localhost:3001";

const PAGES = ["/en/auth/login", "/en/auth/signup", "/pt/auth/login"];

function directive(policy: string, name: string): string[] {
  const found = policy
    .split(";")
    .map((part) => part.trim().split(/\s+/))
    .find(([directiveName]) => directiveName === name);
  return found ? found.slice(1) : [];
}

function nonceOf(policy: string): string | undefined {
  return /'nonce-([^']+)'/.exec(policy)?.[1];
}

/** Script types the browser runs, which the policy therefore checks. */
function isExecutable(script: HTMLScriptElement): boolean {
  const type = script.type.trim().toLowerCase();
  return type === "" || type === "module" || type.includes("javascript");
}

describe("Security headers", () => {
  it("serves pages with a nonce-based policy and the hardening headers", () => {
    cy.request("/en/auth/login").then((response) => {
      const policy = String(response.headers["content-security-policy"] ?? "");
      const nonce = nonceOf(policy);

      expect(nonce, "nonce").to.be.a("string");
      expect(directive(policy, "script-src")).to.include.members([
        `'nonce-${nonce}'`,
        "'strict-dynamic'",
      ]);
      expect(directive(policy, "script-src")).not.to.include("'unsafe-inline'");
      expect(directive(policy, "frame-ancestors")).to.deep.equal(["'none'"]);
      expect(directive(policy, "object-src")).to.deep.equal(["'none'"]);
      expect(directive(policy, "base-uri")).to.deep.equal(["'self'"]);
      expect(directive(policy, "form-action")).to.deep.equal(["'self'"]);
      expect(directive(policy, "connect-src")).to.include(new URL(API_URL).origin);

      expect(response.headers["x-content-type-options"]).to.equal("nosniff");
      expect(response.headers["x-frame-options"]).to.equal("DENY");
      expect(response.headers["referrer-policy"]).to.equal(
        "strict-origin-when-cross-origin",
      );
      expect(String(response.headers["permissions-policy"])).to.include("camera=()");
    });
  });

  it("gives every response a new nonce", () => {
    cy.request("/en/auth/login").then((first) => {
      cy.request("/en/auth/login").then((second) => {
        expect(nonceOf(String(second.headers["content-security-policy"]))).not.to.equal(
          nonceOf(String(first.headers["content-security-policy"])),
        );
      });
    });
  });

  it("stamps the response's nonce on every script the page renders", () => {
    for (const page of PAGES) {
      cy.request(page).then((response) => {
        const nonce = nonceOf(String(response.headers["content-security-policy"]));
        const document = new DOMParser().parseFromString(String(response.body), "text/html");
        const scripts = [...document.querySelectorAll("script")].filter(isExecutable);
        const withoutNonce = scripts
          .filter((script) => script.getAttribute("nonce") !== nonce)
          .map((script) => script.src || script.textContent?.slice(0, 80));

        expect(scripts.length, `${page}: scripts`).to.be.greaterThan(0);
        expect(withoutNonce, `${page}: scripts the policy would block`).to.deep.equal([]);
      });
    }
  });
});
