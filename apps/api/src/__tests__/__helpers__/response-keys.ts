/**
 * Checks that a response body is made of the route's own fields: no object in it, at any depth,
 * is a member's or a household's stored row, and members are named by key only.
 */

/** Keys of a member's (`Appuser`) or a household's (`Tenant`) stored row, which no data response carries. */
const ROW_ONLY_KEYS = ['emailAddress', 'externalUserId', 'mobileNumber', 'mobileNumberPrefix', 'preferences', 'signupCountry', 'tenantType', 'ownerAppuserKey', 'tentantStatusKey'];

/** Fields that name a member: a key, or null. */
const MEMBER_KEY_FIELDS = ['appuserKey', 'createdByAppuserKey', 'accountOwnerAppuserKey', 'uploadedByAppuserKey'];

function walk(value: unknown, visit: (key: string, child: unknown) => void) {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, visit);
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  for (const [key, child] of Object.entries(value)) {
    visit(key, child);
    walk(child, visit);
  }
}

/**
 * What in `body` belongs to a stored row: a member's or household's row field, a `tenantKey` that is
 * not null (a data response never names the household), or a member field that is an object rather
 * than a key.
 * Empty when the body is clean.
 */
export function storedRowFieldsIn(body: unknown): string[] {
  const found = new Set<string>();
  walk(body, (key, child) => {
    if (ROW_ONLY_KEYS.includes(key) || (key === 'tenantKey' && child !== null)) found.add(key);
    if (MEMBER_KEY_FIELDS.includes(key) && child !== null && child !== undefined && typeof child !== 'number') found.add(`${key} (an object)`);
  });
  return [...found].sort();
}
