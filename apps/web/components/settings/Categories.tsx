"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import useCategories from "@/lib/api/category/useCategories";
import useUpdateUserPreferences from "@/lib/api/user-preferences/useUpdateUserPreferences";
import useUserPreferences from "@/lib/api/user-preferences/useUserPreferences";

import { Button } from "../ui/button";
import { Spinner } from "../ui/Spinner";
import { Switch } from "../ui/switch";
import { Heading, Text } from "../ui/Typography";
import CategoriesTable from "./CategoriesTable";
import CategoryForm from "./CategoryForm";
import { CategoryWithUI, transformCategoryToUI } from "./types";

const UserCategoriesTable: React.FC = () => {
  const t = useTranslations();
  const preferences = useUserPreferences();
  const updatePreferences = useUpdateUserPreferences();
  const hideSystemCategories = preferences.data?.hideSystemCategories === true;
  const [editingCategory, setEditingCategory] = useState<CategoryWithUI | null>(
    null,
  );

  const { data, isLoading } = useCategories(undefined, {
    select: (data) => {
      if (data.categories.length > 0) {
        return {
          categories: data.categories
            .map((c) => transformCategoryToUI(c))
            .sort((a, b) => {
              // System categories first, custom categories at the bottom
              if (a.isSystemCategory && !b.isSystemCategory) return -1;
              if (!a.isSystemCategory && b.isSystemCategory) return 1;
              return 0;
            }),
        };
      }
      return { categories: [] };
    },
  });

  const handleEditCategory = (category: CategoryWithUI) => {
    setEditingCategory(category);
  };

  const handleFormReset = () => {
    setEditingCategory(null);
  };

  const categories = data?.categories;
  const visibleCategories = useMemo(() => {
    if (!data) return [];
    if (!hideSystemCategories) return data.categories;
    return data.categories.flatMap((category) => {
      const subRows = category.subRows.filter((child) => !child.isSystemCategory);
      return category.isSystemCategory ? subRows : [{ ...category, subRows }];
    });
  }, [data, hideSystemCategories]);
  const allCategoriesFlattened = useMemo(() => {
    if (!categories) return [];

    return categories.flatMap((c) => [
      {
        name: c.name,
        categoryKey: c.categoryKey,
        textColor: c.textColor,
        bgColor: c.bgColor,
        icon: c.icon,
        isSystemCategory: c.isSystemCategory,
        countsAsSpending: c.countsAsSpending,
        parentCategoryKey: null,
      },
      ...c.subRows.map((subCategory) => ({
        name: subCategory.name,
        categoryKey: subCategory.categoryKey,
        textColor: subCategory.textColor,
        bgColor: subCategory.bgColor,
        icon: subCategory.icon,
        isSystemCategory: subCategory.isSystemCategory,
        countsAsSpending: subCategory.countsAsSpending,
        parentCategoryKey: c.categoryKey,
      })),
    ]);
  }, [categories]);

  if (isLoading || !data) {
    return <Spinner />;
  }

  return (
    <div className="space-y-6">
      <div>
        <Heading variant="h2">{t("navigation.categories")}</Heading>
        <Text variant="lead" className="mt-1 text-sm">
          {t("categories-description")}
        </Text>
      </div>

      <div className="flex items-start justify-between gap-4">
        <div>
          <label htmlFor="hide-system-categories" className="text-sm font-medium">
            {t("hide-system-categories")}
          </label>
          <Text className="text-muted-foreground text-sm">
            {t("hide-system-categories-description")}
          </Text>
          {preferences.isError || updatePreferences.isError ? (
            <div role="alert">
              <Text className="text-destructive-text text-sm">
                {t("hide-system-categories-error")}
              </Text>
              <Button variant="link" onClick={() => {
                if (updatePreferences.isError && updatePreferences.variables) {
                  updatePreferences.mutate(updatePreferences.variables);
                } else {
                  void preferences.refetch();
                }
              }}>
                {t("retry")}
              </Button>
            </div>
          ) : null}
        </div>
        <Switch
          id="hide-system-categories"
          checked={hideSystemCategories}
          disabled={!preferences.data || updatePreferences.isPending}
          onCheckedChange={(checked) =>
            updatePreferences.mutate({ hideSystemCategories: checked })
          }
        />
      </div>

      <CategoriesTable
        categories={visibleCategories}
        parentCategories={data.categories}
        onEditCategory={handleEditCategory}
      />

      <div className="space-y-6">
        <Heading variant="h4">
          {editingCategory ? t("edit-category") : t("add-category")}
        </Heading>
        <CategoryForm
          categories={allCategoriesFlattened}
          hideSystemCategories={hideSystemCategories}
          editingCategory={
            editingCategory
              ? {
                  name: editingCategory.name,
                  categoryKey: editingCategory.categoryKey,
                  textColor: editingCategory.textColor,
                  bgColor: editingCategory.bgColor,
                  icon: editingCategory.icon,
                  isSystemCategory: editingCategory.isSystemCategory,
                  countsAsSpending: editingCategory.countsAsSpending,
                  parentCategoryKey: editingCategory.parentCategoryKey ?? null,
                }
              : null
          }
          onFormReset={handleFormReset}
        />
      </div>
    </div>
  );
};

export default UserCategoriesTable;
