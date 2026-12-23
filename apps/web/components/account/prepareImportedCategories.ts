import type { Category } from "@/lib/api/category/useCategories";
import type { CreateCategoryRequest } from "@/lib/api/category/useCreateCategory";
import type { ImportSourceCategory } from "@/lib/api/transaction-import/useTransactionImport";

type CreatedCategory = { categoryKey: number; name: string };

const key = (name: string) => name.trim().normalize("NFC").toLowerCase();

function findUnique(
  categories: Category[],
  name: string,
): Category | undefined {
  const matches = categories.filter(
    (category) =>
      !category.isSystemCategory && key(category.name) === key(name),
  );
  if (matches.length > 1) throw new Error("Ambiguous category");
  return matches[0];
}

/**
 * Prepare the hierarchy explicitly named by the file. System categories are not reused:
 * matching a translated name alone does not establish its meaning or spending settings.
 */
export async function prepareImportedCategories(
  sources: ImportSourceCategory[],
  existing: Category[],
  create: (input: CreateCategoryRequest) => Promise<CreatedCategory>,
): Promise<Record<string, number>> {
  if (sources.some((source) => !source.group?.trim() || !source.name.trim())) {
    throw new Error("Each category needs a group and name");
  }
  const categories: Category[] = existing.map((parent) => ({
    ...parent,
    childCategory: [...(parent.childCategory ?? [])],
  }));
  for (const source of sources) {
    const parent = findUnique(categories, source.group!);
    if (parent) findUnique(parent.childCategory ?? [], source.name);
  }

  const mapping: Record<string, number> = {};
  for (const source of sources) {
    const group = source.group!.trim();
    const name = source.name.trim();
    let parent = findUnique(categories, group);
    if (!parent) {
      const created = await create({ name: group });
      parent = {
        ...created,
        bgColor: "#f3f3f3",
        childCategory: [],
        isSystemCategory: false,
        textColor: "#030303",
      };
      categories.push(parent);
    }
    let child = findUnique(parent.childCategory ?? [], name);
    if (!child) {
      const created = await create({
        name,
        parentCategoryKey: String(parent.categoryKey),
      });
      child = {
        ...created,
        bgColor: "#f3f3f3",
        isSystemCategory: false,
        textColor: "#030303",
      };
      parent.childCategory!.push(child);
    }
    mapping[source.label] = child.categoryKey;
  }
  return mapping;
}
