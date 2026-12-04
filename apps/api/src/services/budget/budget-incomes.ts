import { LockMode } from '@mikro-orm/core';
import type { EntityManager } from '@mikro-orm/postgresql';

import { Budget } from '@entity/Budget';
import { BudgetTemplateIncome } from '@entity/BudgetTemplateIncome';
import type { Tenant } from '@entity/Tenant';
import { Recurrency } from '@utils/budget';
import { BadRequestError } from '@utils/errors';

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

/** An income sent to an existing budget: added, or replacing the budget's income it names. */
export interface AddedBudgetIncomeInput extends BudgetIncomeInput {
  /** The budget's income this one replaces (`budgetTemplateIncomeKey`); without it, it is added. */
  replaceIncomeKey?: number;
}

/**
 * Adds incomes to an existing budget the caller can see, and answers with all of the budget's
 * incomes afterwards, or null when there is no such budget (another household's, another
 * member's personal one, or a deleted one: the tenant filter hides them).
 *
 * An income that names one of the budget's incomes (`replaceIncomeKey`) replaces that income's
 * amount and frequency, and the budget keeps its name for it; any other is added as a new income,
 * whatever its name, since a name says nothing across languages ("Salary", "Salário"). A key that
 * is not one of this budget's incomes is refused (400), the same for another household's income as
 * for one that does not exist, and nothing is changed. The budget row is locked for the change, so
 * a save that waits for a deletion of the budget finds no budget.
 */
export async function addIncomesToBudget(
  em: EntityManager,
  input: { budgetKey: number; incomes: AddedBudgetIncomeInput[]; tenant: Tenant },
): Promise<BudgetTemplateIncome[] | null> {
  return em.transactional(async (tx) => {
    const budget = await tx.findOne(
      Budget,
      { budgetKey: input.budgetKey, deletedAt: null, tenantKey: input.tenant },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!budget) return null;

    const existing = await tx.find(BudgetTemplateIncome, { budgetKey: budget }, { orderBy: { budgetTemplateIncomeKey: 'asc' } });
    const byKey = new Map(existing.map((income) => [income.budgetTemplateIncomeKey, income]));

    for (const income of input.incomes) {
      if (income.replaceIncomeKey === undefined) {
        tx.persist(newBudgetIncome(budget, income));
        continue;
      }
      const replaced = byKey.get(income.replaceIncomeKey);
      if (!replaced) throw new BadRequestError('replaceIncomeKey names no income of this budget');
      setIncomeAmount(replaced, income);
    }
    await tx.flush();

    return tx.find(BudgetTemplateIncome, { budgetKey: budget }, { orderBy: { budgetTemplateIncomeKey: 'asc' } });
  });
}
