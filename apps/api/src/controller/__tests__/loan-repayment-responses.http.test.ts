import { describe, expect, it, vi } from 'vitest';

vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('@service/auth/better-auth', async () => (await import('@app/__tests__/__helpers__/auth-session-double')).mockAuthSession());

import { addTransaction, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { storedRowFieldsIn } from '@app/__tests__/__helpers__/response-keys';
import { tenantHttp, useRequestContextEm } from '@app/__tests__/__helpers__/tenant-http';
import { Loan } from '@entity/Loan';
import loanRoutes from '@route/loan';
import { LoanAmortizationMethod, LoanPaymentFrequency, LoanRateType, LoanStatus, LoanType } from '@service/loan/loan-types';

/*
 * Linking a payment to a loan, and editing that repayment, answer the repayment as the loan's
 * repayment list shows it.
 */
describe('loan repayment writes answer the repayment the list shows', () => {
  const db = useTestDatabase({ postgresUrl: process.env['TEST_POSTGRES_URL'], schema: 'migrations' });
  useRequestContextEm(db);
  const http = tenantHttp('/v1/loan', loanRoutes);

  it('link and edit answer the list entry, and only repayment fields', async () => {
    const em = db.em();
    const household = await seedHousehold(em);
    const loan = em.create(Loan, {
      amortizationMethod: LoanAmortizationMethod.FRENCH,
      annualInterestRateBps: 500,
      currencyKey: household.currency,
      includeInNetWorth: true,
      name: 'Mortgage',
      openingBalanceDate: new Date('2026-01-01T00:00:00Z'),
      openingPrincipalBalance: 1000,
      ownerAppuserKey: household.appuser,
      paymentFrequency: LoanPaymentFrequency.MONTHLY,
      rateType: LoanRateType.VARIABLE,
      status: LoanStatus.ACTIVE,
      tenantKey: household.tenant,
      type: LoanType.MORTGAGE,
    }, { partial: true });
    await em.flush();
    const payment = await addTransaction(em, household, { amount: -50, date: new Date('2026-03-10T00:00:00Z'), status: 'BOOKED' });
    const as = http.as(household.appuser);
    const listed = async () => ((await as.get(`/v1/loan/${loan.loanKey}/repayments`).expect(200)).body as { repayments: unknown[] }).repayments;

    const linked = await as.post(`/v1/loan/${loan.loanKey}/repayments/link?transactionKey=${payment.transactionKey}`).send({ feeAmount: 0, interestAmount: 5, principalAmount: 45, totalPaymentAmount: 50 }).expect(201);
    expect(await listed()).toEqual([linked.body.repayment]);

    const repaymentLinkId = (linked.body as { repayment: { loanRepaymentLinkKey: number } }).repayment.loanRepaymentLinkKey;
    const edited = await as.patch(`/v1/loan/${loan.loanKey}/repayments/${repaymentLinkId}`).send({ interestAmount: 10, principalAmount: 40 }).expect(200);
    expect(await listed()).toEqual([edited.body.repayment]);
    expect(edited.body.repayment).toMatchObject({ interestAmount: 10, principalAmount: 40, transaction: { transactionKey: payment.transactionKey } });

    for (const body of [linked.body, edited.body]) expect(storedRowFieldsIn(body)).toEqual([]);
    expect(JSON.stringify([linked.body, edited.body])).not.toContain('emailAddress');
  });
});
