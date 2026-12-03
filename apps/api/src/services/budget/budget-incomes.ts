import { LockMode } from '@mikro-orm/core';
import type { EntityManager } from '@mikro-orm/postgresql';

import { Budget } from '@entity/Budget';
import { BudgetTemplateIncome } from '@entity/BudgetTemplateIncome';
import type { Tenant } from '@entity/Tenant';
import { Recurrency } from '@utils/budget';

/**
 * An income as a client sends it, on a new budget or an existing one. `amount` is already the
 * income's monthly equivalent (the budget wizard converts it: 2200 a year is sent as 183.33), and
 * `recurrency` is the frequency it is paid at, kept beside it for display. Readers add the stored
 * amounts up as monthly income and never apply the frequency again.
 */
export interface BudgetIncomeInput {
  amount: number;
  isRecurrent: boolean;
  name: string;
  recurrency?: Recurrency;
}

/** A one-off income has no frequency of its own and is stored as a monthly one. */
function setIncomeAmount(income: BudgetTemplateIncome, input: BudgetIncomeInput) {
  income.amount = input.amount;
  income.recurrency = input.isRecurrent && input.recurrency ? input.recurrency : Recurrency.MONTHLY;
}

/** A new income row of `budget`, stored as given (see `BudgetIncomeInput`). */
export function newBudgetIncome(budget: Budget, input: BudgetIncomeInput): BudgetTemplateIncome {
  const income = new BudgetTemplateIncome();
  income.budgetKey = budget;
  income.name = input.name;
  setIncomeAmount(income, input);
  return income;
}

/** Names compare without case or surrounding spaces: "Net Salary " is the same income as "net salary". */
export const budgetIncomeNameKey = (name: string) => name.trim().toLocaleLowerCase();

/**
 * Adds incomes to an existing budget the caller can see, and answers with all of the budget's
 * incomes afterwards, or null when there is no such budget (another household's, another
 * member's personal one, or a deleted one: the tenant filter hides them).
 *
 * An income named like one the budget already has replaces that income's amount and frequency
 * instead of adding a second one, so sending a recalculated salary again does not count it twice.
 * The budget keeps its own spelling of the name. The budget row is locked for the change, so two
 * requests adding the same name cannot both insert it.
 */
export async function addIncomesToBudget(
  em: EntityManager,
  input: { budgetKey: number; incomes: BudgetIncomeInput[]; tenant: Tenant },
): Promise<BudgetTemplateIncome[] | null> {
  return em.transactional(async (tx) => {
    const budget = await tx.findOne(
      Budget,
      { budgetKey: input.budgetKey, deletedAt: null, tenantKey: input.tenant },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!budget) return null;

    const existing = await tx.find(BudgetTemplateIncome, { budgetKey: budget }, { orderBy: { budgetTemplateIncomeKey: 'asc' } });
    const byName = new Map<string, BudgetTemplateIncome>();
    for (const income of existing) {
      const key = budgetIncomeNameKey(income.name);
      if (!byName.has(key)) byName.set(key, income);
    }

    for (const income of input.incomes) {
      const key = budgetIncomeNameKey(income.name);
      const match = byName.get(key);
      if (match) {
        setIncomeAmount(match, income);
      } else {
        const created = newBudgetIncome(budget, income);
        tx.persist(created);
        byName.set(key, created);
      }
    }
    await tx.flush();

    return tx.find(BudgetTemplateIncome, { budgetKey: budget }, { orderBy: { budgetTemplateIncomeKey: 'asc' } });
  });
}
