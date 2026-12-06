import type { Job } from 'pg-boss';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { ensureSignupAttestationCleanupQueue, scheduleSignupAttestationCleanupJob } from '@app/jobs/signup-attestation-cleanup.queue';
import { handleSignupAttestationCleanupJob } from '@app/jobs/signup-attestation-cleanup.worker';
import { countPlayIntegrityDecode, countUnattestedAppSignup, verificationQueryOf } from '@service/auth/signup-attestation-store';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));

// better-auth's verification table has no entity, so the schema comes from the migrations. The
// real server when TEST_POSTGRES_URL is set, else PGlite.
const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'], schema: 'migrations' });
const NOW = new Date('2026-12-06T10:25:00Z');
const MINUTE = 60 * 1000;
const job = { data: {}, id: 'job-1' } as unknown as Job<Record<string, never>>;

const sql = <R extends object>(query: string, params: unknown[] = []) => db.em().getConnection().execute<R[]>(query, params);

async function addValue(identifier: string, expiresAt: Date): Promise<void> {
  await sql('insert into better_auth.verification (id, identifier, value, "expiresAt") values (?, ?, ?, ?)', [`${identifier}#${expiresAt.getTime()}`, identifier, 'v', expiresAt]);
}

const identifiers = async () => (await sql<{ identifier: string }>('select identifier from better_auth.verification order by identifier')).map((row) => row.identifier);

describe('signup-attestation.cleanup', () => {
  beforeEach(async () => {
    await sql('delete from better_auth.verification');
  });

  it('deletes the sign-up attestation\'s expired challenges, tokens and past days\' counts, and keeps live ones', async () => {
    await addValue('signup-attestation-challenge:expired', new Date(NOW.getTime() - MINUTE));
    await addValue('signup-attestation-pass:expired', new Date(NOW.getTime() - 60 * MINUTE));
    await addValue('signup-attestation-decodes:2026-12-03', new Date('2026-12-05T00:00:00Z'));
    await addValue('signup-attestation-unattested:2026-12-06T08', new Date('2026-12-06T10:00:00Z'));
    await addValue('signup-attestation-challenge:live', new Date(NOW.getTime() + 4 * MINUTE));
    await addValue('signup-attestation-decodes:2026-12-06', new Date('2026-12-08T00:00:00Z'));
    await addValue('signup-attestation-unattested:2026-12-06T10', new Date('2026-12-06T12:00:00Z'));

    const result = await handleSignupAttestationCleanupJob(job, { em: db.em(), logger: { info: vi.fn() }, now: () => NOW });

    expect(result).toEqual({ deleted: 4 });
    expect(await identifiers()).toEqual(['signup-attestation-challenge:live', 'signup-attestation-decodes:2026-12-06', 'signup-attestation-unattested:2026-12-06T10']);
  });

  it('leaves every other feature\'s values alone, expired or not', async () => {
    await addValue('passkey-registration-step-up:session-1', new Date(NOW.getTime() - MINUTE));
    await addValue('one-time-token:abc', new Date(NOW.getTime() - MINUTE));
    await addValue('signup-attestation', new Date(NOW.getTime() - MINUTE));

    const result = await handleSignupAttestationCleanupJob(job, { em: db.em(), logger: { info: vi.fn() }, now: () => NOW });

    expect(result).toEqual({ deleted: 0 });
    expect(await identifiers()).toHaveLength(3);
  });

  it('gives pg-boss only names it accepts', async () => {
    const names: string[] = [];
    const record = (name: string, options?: Record<string, unknown>) => {
      names.push(name);
      for (const key of ['deadLetter', 'singletonKey', 'key']) if (typeof options?.[key] === 'string') names.push(options[key]);
      return Promise.resolve();
    };
    await ensureSignupAttestationCleanupQueue({ createQueue: record });
    await scheduleSignupAttestationCleanupJob({ schedule: (name, _cron, _data, options) => record(name, options) });

    expect(names.length).toBeGreaterThanOrEqual(3);
    for (const name of names) expect(name).toMatch(/^[\w./-]+$/u);
  });
});

describe('the Play Integrity daily decode count', () => {
  beforeEach(async () => {
    await sql('delete from better_auth.verification');
  });

  it('counts every decode of a UTC day in one shared row, concurrent ones included, and starts again the next day', async () => {
    const query = verificationQueryOf(db.em());
    const day = new Date('2026-12-06T23:59:00Z');

    const counts = await Promise.all(Array.from({ length: 5 }, () => countPlayIntegrityDecode(verificationQueryOf(db.em().fork()), day)));
    const nextDay = await countPlayIntegrityDecode(query, new Date('2026-12-07T00:01:00Z'));

    expect([...counts].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    expect(nextDay).toBe(1);
    const [row] = await sql<{ expiresAt: Date; identifier: string }>('select identifier, "expiresAt" from better_auth.verification where identifier = ?', ['signup-attestation-decodes:2026-12-06']);
    expect(row?.identifier).toBe('signup-attestation-decodes:2026-12-06');
    // Kept a day past its own, then the cleanup takes it.
    expect(new Date(row?.expiresAt ?? 0).toISOString()).toBe('2026-12-08T00:00:00.000Z');
  });
});

describe('the hourly count of app sign-ups without an attestation', () => {
  beforeEach(async () => {
    await sql('delete from better_auth.verification');
  });

  it('counts every one of a UTC hour in one shared row, concurrent ones included, and starts again the next hour', async () => {
    const hour = new Date('2026-12-06T10:59:00Z');

    const counts = await Promise.all(Array.from({ length: 5 }, () => countUnattestedAppSignup(verificationQueryOf(db.em().fork()), hour)));
    const nextHour = await countUnattestedAppSignup(verificationQueryOf(db.em()), new Date('2026-12-06T11:00:30Z'));

    expect([...counts].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    expect(nextHour).toBe(1);
    const [row] = await sql<{ expiresAt: Date }>('select "expiresAt" from better_auth.verification where identifier = ?', ['signup-attestation-unattested:2026-12-06T10']);
    // Kept an hour past its own, then the cleanup takes it.
    expect(new Date(row?.expiresAt ?? 0).toISOString()).toBe('2026-12-06T12:00:00.000Z');
  });

  it('keeps its count apart from the Play Integrity decodes and from every other feature\'s values', async () => {
    const query = verificationQueryOf(db.em());
    const at = new Date('2026-12-06T10:00:00Z');
    await addValue('passkey-registration-step-up:session-1', new Date(at.getTime() + MINUTE));

    await countPlayIntegrityDecode(query, at);
    await countPlayIntegrityDecode(query, at);

    expect(await countUnattestedAppSignup(query, at)).toBe(1);
    const [other] = await sql<{ value: string }>('select value from better_auth.verification where identifier = ?', ['passkey-registration-step-up:session-1']);
    expect(other?.value).toBe('v');
  });
});
