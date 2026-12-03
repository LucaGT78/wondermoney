import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('../../app.js', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('@service/auth/better-auth', async () => (await import('@app/__tests__/__helpers__/auth-session-double')).mockAuthSession());

import { addBudget } from '@app/__tests__/__helpers__/budget-fixtures';
import { addCategory, addTransaction, type Household, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { tenantHttp, useRequestContextEm } from '@app/__tests__/__helpers__/tenant-http';
import { BudgetTemplateCategory } from '@entity/BudgetTemplateCategory';
import accountRoutes from '@route/account';
import budgetRoutes from '@route/budget';

import { OPERATIONS } from '../route-catalog';

/*
 * The public OpenAPI document against what the routes really send. A client generated from the
 * document reads these shapes, so a documented field the route does not send, or a body it does
 * not answer with, breaks that client. Each case calls the real router on the test database and
 * checks the response against the route's catalog entry: the success status, and either every
 * documented field and no other (the catalog's schemas pass unknown keys through) or no JSON body.
 * A route that answers a body only sometimes (`bodyOnlyWhen`) has a case for each outcome.
 */
describe('documented responses match the API', () => {
  const db = useTestDatabase();
  useRequestContextEm(db);
  const accounts = tenantHttp('/v1/account', accountRoutes, { enqueue: { send: () => Promise.resolve('job-1'), sendAfter: () => Promise.resolve(null) } });
  const budgets = tenantHttp('/v1/budget', budgetRoutes);
  const expense = (household: Household) => addTransaction(db.em(), household, { amount: -12.5, date: new Date(), status: 'BOOKED' });
  const thisYear = new Date().getFullYear();
  const budgetWithOneCategory = async (household: Household) => {
    const category = await addCategory(db.em(), household, 'Groceries');
    const { budget } = await addBudget(db.em(), household, { lines: [{ amount: 100, category, year: thisYear }] });
    const january = await db.em().findOneOrFail(BudgetTemplateCategory, { budgetKey: { budgetKey: budget.budgetKey }, month: 1 });
    return { budget, category, january };
  };

  /** `outcome` names which documented outcome the call produces, for a route with a body only sometimes. */
  const cases: { call: (household: Household) => Promise<{ body: unknown; headers: Record<string, string>; status: number }>; outcome?: 'body' | 'empty'; route: string }[] = [
    {
      call: (household) => accounts.as(household.appuser).get('/v1/account/transaction/review-summary'),
      route: 'GET /v1/account/transaction/review-summary',
    },
    {
      call: (household) => accounts.as(household.appuser).patch(`/v1/account/${household.account.accountKey}`).send({ accountName: 'Everyday' }),
      outcome: 'empty',
      route: 'PATCH /v1/account/:accountId',
    },
    {
      call: (household) => accounts.as(household.appuser).patch(`/v1/account/${household.account.accountKey}`).send({ openingBalance: 250.5, openingBalanceDate: '2026-01-01' }),
      outcome: 'body',
      route: 'PATCH /v1/account/:accountId',
    },
    {
      call: (household) =>
        accounts.as(household.appuser).post(`/v1/account/${household.account.accountKey}/transaction`).send({ settlementAmount: -20, settlementCurrencyId: household.currency.currencyKey, transactionDate: '2026-11-02', transactionMerchantName: 'Corner shop', transactionTypeId: household.types.cardPayment.transactionTypeKey }),
      route: 'POST /v1/account/:accountId/transaction',
    },
    {
      call: async (household) => accounts.as(household.appuser).patch('/v1/account/transaction').send({ reviewed: true, transactionIds: [(await expense(household)).transactionKey] }),
      route: 'PATCH /v1/account/transaction',
    },
    {
      call: async (household) => accounts.as(household.appuser).put(`/v1/account/transaction/${(await expense(household)).transactionKey}/tags`).send({ tagIds: [] }),
      route: 'PUT /v1/account/transaction/:transactionId/tags',
    },
    {
      call: async (household) => {
        const spent = await expense(household);
        const refund = await addTransaction(db.em(), household, { amount: 5, date: new Date(), status: 'BOOKED', type: household.types.income });
        return accounts.as(household.appuser).post(`/v1/account/transaction/${refund.transactionKey}/reimbursements`).send({ amount: 5, expenseTransactionId: spent.transactionKey });
      },
      route: 'POST /v1/account/transaction/:transactionId/reimbursements',
    },
    {
      call: (household) =>
        accounts.as(household.appuser).post('/v1/account/offline').send({ currencyId: household.currency.currencyKey, currentBalance: 250, name: 'Savings' }),
      route: 'POST /v1/account/offline',
    },
    {
      call: (household) => budgets.as(household.appuser).post('/v1/budget').send({ houseHoldSize: 1 }),
      route: 'POST /v1/budget',
    },
    {
      call: async (household) => {
        const { budget } = await budgetWithOneCategory(household);
        const category = await addCategory(db.em(), household, 'Transport');
        return budgets.as(household.appuser).post(`/v1/budget/${budget.budgetKey}/category`).send({ amountBudgeted: 60, categoryKey: category.categoryKey });
      },
      route: 'POST /v1/budget/:budgetKey/category',
    },
    {
      call: async (household) => {
        const { budget } = await budgetWithOneCategory(household);
        return budgets.as(household.appuser).patch(`/v1/budget/${budget.budgetKey}`).send({ name: 'Household' });
      },
      route: 'PATCH /v1/budget/:budgetKey',
    },
    {
      call: async (household) => {
        const { budget } = await budgetWithOneCategory(household);
        return budgets.as(household.appuser).patch(`/v1/budget/${budget.budgetKey}/accounts`).send({ accountKeys: [household.account.accountKey] });
      },
      route: 'PATCH /v1/budget/:budgetKey/accounts',
    },
    {
      call: async (household) => {
        const { budget, january } = await budgetWithOneCategory(household);
        return budgets.as(household.appuser).patch(`/v1/budget/${budget.budgetKey}/${january.budgetTemplateCategoryKey}`).send({ accountKeys: [household.account.accountKey] });
      },
      route: 'PATCH /v1/budget/:budgetKey/:budgetTemplateCategoryKey',
    },
    {
      call: async (household) => {
        const { budget, category } = await budgetWithOneCategory(household);
        return budgets.as(household.appuser).patch(`/v1/budget/${budget.budgetKey}/${thisYear}/3/${category.categoryKey}`).send({ amount: 120 });
      },
      route: 'PATCH /v1/budget/:budgetKey/:year/:month/:categoryKey',
    },
    {
      call: async (household) => {
        const { budget } = await addBudget(db.em(), household, { lines: [{ amount: 100, name: 'Groceries', year: new Date().getFullYear() }] });
        return budgets.as(household.appuser).post(`/v1/budget/${budget.budgetKey}/incomes`).send({ incomes: [{ amount: 1850.5, isRecurrent: true, name: 'Net salary', recurrency: 'MONTHLY' }] });
      },
      route: 'POST /v1/budget/:budgetKey/incomes',
    },
  ];

  const titled = cases.map((testCase) => ({ ...testCase, title: testCase.outcome ? `${testCase.route} (${testCase.outcome === 'body' ? 'with a body' : 'no body'})` : testCase.route }));

  it.each(titled)('$title', async ({ call, outcome, route }) => {
    const em = db.em();
    const household = await seedHousehold(em);
    await addTransaction(em, household, { amount: -12.5, date: new Date(), status: 'BOOKED' });
    const definition = OPERATIONS[route];
    expect(definition, `${route} is not in the catalog`).toBeDefined();
    const sendsBody = outcome ? outcome === 'body' : !definition?.noContent;
    // Answering without the documented body is right only where the catalog says so.
    const documentsNoBody = Boolean(definition?.noContent) || definition?.bodyOnlyWhen !== undefined;
    expect(sendsBody || documentsNoBody, `${route} documents a body on every success`).toBe(true);

    const response = await call(household);

    // The catalog's schemas pass unknown keys through, so compare the field names as well.
    const schema = sendsBody ? (definition?.response as undefined | z.ZodObject) : undefined;
    const sentJson = (response.headers['content-type'] ?? '').includes('application/json');
    expect({ fields: sentJson ? Object.keys(response.body as object).sort() : null, status: response.status }).toEqual({
      fields: schema ? Object.keys(schema.shape).sort() : null,
      status: definition?.status ?? 200,
    });
    expect(schema?.safeParse(response.body).error?.issues ?? []).toEqual([]);
  });
});
