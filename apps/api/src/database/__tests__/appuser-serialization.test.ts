import { wrap } from '@mikro-orm/core';
import { describe, expect, it } from 'vitest';

import { seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { Goal, GoalStatus, GoalType } from '@entity/Goal';

/*
 * A serialized entity that refers to a member carries the member's key and public fields only:
 * their sign-in identity, contact details and settings stay out, whether the member is the root
 * of the serialization or a relation loaded beside it. Routes build their responses field by
 * field; this is the floor under that.
 */
const HIDDEN_FIELDS = ['emailAddress', 'externalUserId', 'mobileNumber', 'mobileNumberPrefix', 'preferences', 'signupCountry'];

describe('member serialization', () => {
  const db = useTestDatabase();

  it('leaves out identity, contact and settings fields, at the root and as a loaded relation', async () => {
    const em = db.em();
    const household = await seedHousehold(em);
    household.appuser.preferences = { aiHidden: true };
    const goal = em.create(Goal, { appuserKey: household.appuser, currencyKey: household.currency, name: 'Holiday', priority: 0, status: GoalStatus.ACTIVE, targetAmount: 100, tenantKey: household.tenant, type: GoalType.SAVE_UP }, { partial: true });
    await em.flush();

    const asRoot = JSON.parse(JSON.stringify(household.appuser)) as Record<string, unknown>;
    const asRelation = JSON.parse(JSON.stringify(wrap(goal).toObject())) as { appuserKey: number | Record<string, unknown> };

    expect(asRoot['appuserKey']).toBe(household.appuser.appuserKey);
    expect(HIDDEN_FIELDS.filter((field) => field in asRoot)).toEqual([]);
    // The insert marks the goal's member as loaded, so it serializes as a row, without those fields.
    expect(typeof asRelation.appuserKey).toBe('object');
    expect(HIDDEN_FIELDS.filter((field) => typeof asRelation.appuserKey === 'object' && field in asRelation.appuserKey)).toEqual([]);
    // The fields are still there to read.
    expect(household.appuser.emailAddress).toMatch(/@/);
  });
});
