import { describe, expect, it } from 'vitest';

import { ADVISORY_LOCK_NAMESPACE } from '@app/database/advisory-locks';

const INT4_MIN = -(2 ** 31);
const INT4_MAX = 2 ** 31 - 1;

describe('advisory lock namespaces', () => {
  // Two services on one namespace serialise unrelated work whenever their keys coincide: the
  // restore of person 5 waits for the rule run of household 5.
  it('gives every lock its own namespace', () => {
    const owners = new Map<number, string[]>();
    for (const [name, value] of Object.entries(ADVISORY_LOCK_NAMESPACE)) owners.set(value, [...(owners.get(value) ?? []), name]);
    const shared = [...owners.values()].filter((names) => names.length > 1);
    expect(shared).toEqual([]);
  });

  it('uses values Postgres accepts as the int4 first argument of pg_advisory_xact_lock', () => {
    for (const value of Object.values(ADVISORY_LOCK_NAMESPACE)) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(INT4_MIN);
      expect(value).toBeLessThanOrEqual(INT4_MAX);
    }
  });
});
