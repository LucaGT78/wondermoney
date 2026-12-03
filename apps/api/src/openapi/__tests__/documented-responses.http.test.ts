import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('../../app.js', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('@service/auth/better-auth', async () => (await import('@app/__tests__/__helpers__/auth-session-double')).mockAuthSession());

import { addBudget } from '@app/__tests__/__helpers__/budget-fixtures';
import { addTransaction, type Household, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { tenantHttp, useRequestContextEm } from '@app/__tests__/__helpers__/tenant-http';
import accountRoutes from '@route/account';
import budgetRoutes from '@route/budget';

import { OPERATIONS } from '../route-catalog';

/*
 * The public OpenAPI document against what the routes really send. A client generated from the
 * document reads these shapes, so a documented field the route does not send, or a body it does
 * not answer with, breaks that client. Each case calls the real router on the test database and
 * checks the response against the route's catalog entry: the success status, and either every
 * documented field and no other (the catalog's schemas pass unknown keys through) or no JSON body.
 */
describe('documented responses match the API', () => {
  const db = useTestDatabase();
  useRequestContextEm(db);
  const accounts = tenantHttp('/v1/account', accountRoutes);
  const budgets = tenantHttp('/v1/budget', budgetRoutes);

  const cases: { call: (household: Household) => Promise<{ body: unknown; headers: Record<string, string>; status: number }>; route: string }[] = [
    {
      call: (household) => accounts.as(household.appuser).get('/v1/account/transaction/review-summary'),
      route: 'GET /v1/account/transaction/review-summary',
    },
    {
      call: (household) =>
        accounts.as(household.appuser).post('/v1/account/offline').send({ currencyId: household.currency.currencyKey, currentBalance: 250, name: 'Savings' }),
      route: 'POST /v1/account/offline',
    },
    {
      call: async (household) => {
        const { budget } = await addBudget(db.em(), household, { lines: [{ amount: 100, name: 'Groceries', year: new Date().getFullYear() }] });
        return budgets.as(household.appuser).post(`/v1/budget/${budget.budgetKey}/incomes`).send({ incomes: [{ amount: 1850.5, isRecurrent: true, name: 'Net salary', recurrency: 'MONTHLY' }] });
      },
      route: 'POST /v1/budget/:budgetKey/incomes',
    },
  ];

  it.each(cases)('$route', async ({ call, route }) => {
    const em = db.em();
    const household = await seedHousehold(em);
    await addTransaction(em, household, { amount: -12.5, date: new Date(), status: 'BOOKED' });
    const definition = OPERATIONS[route];
    expect(definition, `${route} is not in the catalog`).toBeDefined();

    const response = await call(household);

    // The catalog's schemas pass unknown keys through, so compare the field names as well.
    const schema = definition?.noContent ? undefined : (definition?.response as undefined | z.ZodObject);
    const sentJson = (response.headers['content-type'] ?? '').includes('application/json');
    expect({ fields: sentJson ? Object.keys(response.body as object).sort() : null, status: response.status }).toEqual({
      fields: schema ? Object.keys(schema.shape).sort() : null,
      status: definition?.status ?? 200,
    });
    expect(schema?.safeParse(response.body).error?.issues ?? []).toEqual([]);
  });
});
