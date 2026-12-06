/**
 * The sign-up attestation's own rows in better-auth's `verification` table, beside the
 * challenges and tokens `signup-attestation.ts` keeps there through better-auth's adapter: every
 * one has an identifier starting `signup-attestation-`, and none outlives its `expiresAt`.
 *
 * The table holds only these short-lived values (sign-in step-ups, email links and the like), no
 * household's data; each query here names the `signup-attestation-` prefix, so it touches no
 * other feature's rows.
 */

/**
 * A query on a connection that can reach the `better_auth` schema, answering its rows. The SQL
 * numbers its parameters (`$1`, `$2`, ...) in order, each used once, so a connection that takes
 * `?` instead can rewrite them (`verificationQueryOf`).
 */
export type VerificationQuery = <R extends object>(sql: string, params: unknown[]) => Promise<R[]>;

/** A {@link VerificationQuery} on a MikroORM entity manager, whose raw queries take `?` parameters. */
export function verificationQueryOf(em: { getConnection: () => { execute: (sql: string, params: unknown[]) => Promise<unknown> } }): VerificationQuery {
  return async <R extends object>(sql: string, params: unknown[]) => await em.getConnection().execute(sql.replace(/\$\d+/gu, '?'), params) as R[];
}

/** Every identifier the sign-up attestation writes starts with this. */
export const SIGNUP_ATTESTATION_IDENTIFIER_PREFIX = 'signup-attestation-';

const DECODES_PREFIX = `${SIGNUP_ATTESTATION_IDENTIFIER_PREFIX}decodes:`;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Count one Play Integrity decode for the UTC day of `now`, across every API process, and answer
 * the day's count including it. The day's row has a fixed id, so concurrent counts add up in one
 * statement; it expires a day after its day ends.
 */
export async function countPlayIntegrityDecode(query: VerificationQuery, now: Date = new Date()): Promise<number> {
  const day = now.toISOString().slice(0, 10);
  const id = `${DECODES_PREFIX}${day}`;
  const expiresAt = new Date(Date.parse(`${day}T00:00:00Z`) + 2 * DAY_MS);
  const rows = await query<{ count: number }>(
    `insert into better_auth.verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
     values ($1, $2, '1', $3, now(), now())
     on conflict (id) do update set value = (better_auth.verification.value::int + 1)::text, "updatedAt" = now()
     returning value::int as count`,
    [id, id, expiresAt],
  );
  return rows[0]?.count ?? Number.MAX_SAFE_INTEGER;
}

/** Delete the sign-up attestation's rows that expired before `now`; answers how many. */
export async function deleteExpiredSignupAttestations(query: VerificationQuery, now: Date = new Date()): Promise<number> {
  const rows = await query<{ id: string }>(
    `delete from better_auth.verification
      where starts_with(identifier, $1) and "expiresAt" < $2
      returning id`,
    [SIGNUP_ATTESTATION_IDENTIFIER_PREFIX, now],
  );
  return rows.length;
}
