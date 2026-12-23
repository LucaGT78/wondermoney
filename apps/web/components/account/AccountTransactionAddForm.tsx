"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ComboBox, ComboBoxForm } from "@/components/ui/combobox";
import { ComboboxCreatable } from "@/components/ui/combobox-creatable";
import DatePicker from "@/components/ui/DatePicker";
import {
  Form,
  FormContent,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/Form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/Label";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/Typography";
import {
  createTransactionFormSchema,
  type TransactionFormValues,
} from "@/lib/account/transaction-form-schema";
import { createNewMerchantSelection } from "@/lib/account/transaction-merchant";
import { transactionTemplatePrefill } from "@/lib/account/transaction-template";
import useAccounts, { Account } from "@/lib/api/account/useAccounts";
import { TransactionOCRInfo } from "@/lib/api/account/useCreateTransactionOcr";
import useTransactionMerchants from "@/lib/api/account/useTransactionMerchants";
import type { Category } from "@/lib/api/category/useCategories";
import useConfigs from "@/lib/api/configs/useConfigs";
import type { TransactionTemplate } from "@/lib/api/transaction-template/useTransactionTemplates";
import useHideSystemCategories from "@/lib/api/user-preferences/useHideSystemCategories";
import { cn } from "@/lib/utils";
import { getCategoryTranslationKey } from "@/lib/utils/categories";
import {
  buildCurrencyOptions,
  CURRENCY_TRIGGER_CLASS,
} from "@/lib/utils/currency-field";
import { getCurrencySymbol } from "@/lib/utils/currencySymbol";

import { TagPicker } from "../tags/TagPicker";
import { TransactionTemplateDialog } from "./TransactionTemplateDialog";
import { TransactionTemplatesMenu } from "./TransactionTemplatesMenu";

interface AccountTransactionAddFormProps {
  accounts: Account[];
  ocrData?: TransactionOCRInfo;
  onSubmit: (data: TransactionFormValues) => Promise<void> | void;
}

const AccountTransactionAddForm: React.FC<AccountTransactionAddFormProps> = ({
  accounts,
  ocrData,
  onSubmit,
}) => {
  const t = useTranslations();
  const locale = useLocale();
  const hideSystemCategories = useHideSystemCategories();
  const formSchema = useMemo(
    () => createTransactionFormSchema(t, locale),
    [t, locale],
  );
  const defaultAccountId =
    accounts.length === 1 ? accounts[0].accountKey.toString() : "";
  const autoSelectedAccountIdRef = useRef<string | undefined>(
    defaultAccountId || undefined,
  );
  const submittingRef = useRef(false);

  const form = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: {
      accountId: defaultAccountId,
      destinationAccountId: "",
      transactionDate: ocrData?.transactionDate
        ? new Date(ocrData?.transactionDate)
        : new Date(),
      settlementAmount: ocrData?.settlementAmount
        ? Number(ocrData.settlementAmount)
        : undefined,
      settlementCurrencyId: ocrData?.settlementCurrencyId
        ? String(ocrData.settlementCurrencyId)
        : "151",
      transactionMerchantId: ocrData?.transactionMerchantId
        ? String(ocrData.transactionMerchantId)
        : ocrData?.transactionMerchantName
          ? `[NewMerchant]-${ocrData.transactionMerchantName}`
          : undefined,
      transactionMerchantName: ocrData?.transactionMerchantName ?? "",
      hasOriginalAmount: false,
      originalAmount: undefined,
      originalCurrencyId: undefined,
      exchangeRate: undefined,
      description: "",
      notes: "",
      categoryId: "",
      tagIds: [],
    },
  });

  const { control, register, handleSubmit, resetField, setValue, getValues } =
    form;

  useEffect(() => {
    register("settlementCurrencyId");
    register("originalCurrencyId");
  }, [register]);

  const selectedAccount = useWatch({ control, name: "accountId" });
  const selectedType = useWatch({ control, name: "transactionTypeId" });
  const watchedSettlementCurrency = useWatch({
    control,
    name: "settlementCurrencyId",
  });
  const selectedCurrency =
    watchedSettlementCurrency === undefined && ocrData?.settlementCurrencyId
      ? String(ocrData.settlementCurrencyId)
      : watchedSettlementCurrency;
  const selectedOriginalCurrency = useWatch({
    control,
    name: "originalCurrencyId",
  });
  const isOriginalAmountChecked = useWatch({
    control,
    name: "hasOriginalAmount",
  });

  const [isOtherDetailsOpen, setIsOtherDetailsOpen] = useState(false);
  const [isTemplateDialogOpen, setIsTemplateDialogOpen] = useState(false);
  const [newMerchantNames, setNewMerchantNames] = useState<string[]>([]);
  const [parentCategoryId, setParentCategoryId] = useState("");
  const [retainedCategory, setRetainedCategory] = useState<Category | null>(
    null,
  );
  const [merchantSearch, setMerchantSearch] = useState("");
  const [debouncedMerchantSearch, setDebouncedMerchantSearch] = useState("");

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedMerchantSearch(merchantSearch);
    }, 250);

    return () => window.clearTimeout(timeout);
  }, [merchantSearch]);

  const { data: configsData, isLoading: isLoadingConfigs } = useConfigs();
  const categoryParents = useMemo(() => {
    const categories = configsData?.categories ?? [];
    const visible = hideSystemCategories
      ? categories.flatMap((parent) => {
          const children = (parent.childCategory ?? []).filter(
            (child) => !child.isSystemCategory,
          );
          return parent.isSystemCategory
            ? children.map((child) => ({ ...child, childCategory: [] }))
            : [{ ...parent, childCategory: children }];
        })
      : categories;
    return retainedCategory &&
      !visible.some(
        (category) => category.categoryKey === retainedCategory.categoryKey,
      )
      ? [...visible, retainedCategory]
      : visible;
  }, [configsData?.categories, hideSystemCategories, retainedCategory]);
  const selectedParent = categoryParents.find(
    (category) => String(category.categoryKey) === parentCategoryId,
  );
  const categoryLabel = (category: Category) =>
    category.isSystemCategory
      ? t(getCategoryTranslationKey(category.name))
      : category.name;
  const { data: accountsData, isLoading: isLoadingAccountsData } =
    useAccounts();
  const {
    data: transactionMerchantsData,
    isLoading: isLoadingTransactionMerchants,
  } = useTransactionMerchants({
    limit: 20,
    search: debouncedMerchantSearch || undefined,
  });

  const selectableAccounts = accountsData?.accounts ?? accounts;
  const accountsOptions = selectableAccounts.map((account) => ({
    label: account.accountName ?? t("unknown"),
    value: account.accountKey.toString(),
  }));

  useEffect(() => {
    const onlyAccountId =
      accounts.length === 1
        ? accounts[0].accountKey.toString()
        : selectableAccounts.length === 1
          ? selectableAccounts[0].accountKey.toString()
          : undefined;
    const currentAccountId = getValues("accountId");
    const currentAccountIsAvailable = selectableAccounts.some(
      (account) => account.accountKey.toString() === currentAccountId,
    );

    if (onlyAccountId) {
      if (
        !currentAccountId ||
        currentAccountId === autoSelectedAccountIdRef.current ||
        !currentAccountIsAvailable
      ) {
        setValue("accountId", onlyAccountId);
        autoSelectedAccountIdRef.current = onlyAccountId;
      }
      return;
    }

    if (
      autoSelectedAccountIdRef.current &&
      currentAccountId === autoSelectedAccountIdRef.current
    ) {
      setValue("accountId", "");
    }

    autoSelectedAccountIdRef.current = undefined;
  }, [accounts, selectableAccounts, getValues, setValue]);
  const transactionMerchantsOptions =
    transactionMerchantsData?.transactionMerchants
      .map((transactionMerchant) => ({
        label: transactionMerchant.name,
        value: transactionMerchant.transactionMerchantKey.toString(),
      }))
      .concat(
        newMerchantNames.map((merchantName) => ({
          label: merchantName,
          value: `[NewMerchant]-${merchantName}`,
        })),
      )
      .concat(
        !ocrData?.transactionMerchantId && !!ocrData?.transactionMerchantName
          ? [
              {
                label: ocrData.transactionMerchantName,
                value: `[NewMerchant]-${ocrData.transactionMerchantName}`,
              },
            ]
          : [],
      );

  const transactionTypesOptions = [
    { name: "PAYMENT", label: t("manual-type-payment") },
    { name: "DEPOSIT", label: t("manual-type-income") },
    ...(!ocrData
      ? [{ name: "TRANSFER_OUT", label: t("manual-type-transfer") }]
      : []),
  ].flatMap(({ name, label }) => {
    const type = configsData?.transactionTypes.find(
      (item) => item.name.toUpperCase() === name,
    );
    return type ? [{ label, value: String(type.transactionTypeKey) }] : [];
  });
  const transferTypeId = configsData?.transactionTypes
    .find((item) => item.name.toUpperCase() === "TRANSFER_OUT")
    ?.transactionTypeKey.toString();
  const isTransfer =
    !ocrData && transferTypeId !== undefined && selectedType === transferTypeId;
  const sourceAccount = selectableAccounts.find(
    (account) => String(account.accountKey) === selectedAccount,
  );
  const destinationAccounts = selectableAccounts.filter(
    (account) =>
      String(account.accountKey) !== selectedAccount &&
      !account.closed &&
      account.myAccess !== "read" &&
      sourceAccount?.currencyKey?.code === account.currencyKey?.code,
  );

  /**
   * Choosing a template only fills the form; the person still reviews and submits it. The date
   * is today, and an account it names is used only while that account is still selectable.
   */
  const applyTemplate = (template: TransactionTemplate) => {
    const prefill = transactionTemplatePrefill(
      template,
      configsData?.transactionTypes ?? [],
    );
    if (
      prefill.accountId &&
      selectableAccounts.some(
        (account) => account.accountKey.toString() === prefill.accountId,
      )
    ) {
      setValue("accountId", prefill.accountId);
    }
    setValue("transactionDate", prefill.transactionDate);
    if (prefill.settlementAmount === undefined) {
      resetField("settlementAmount");
    } else {
      setValue("settlementAmount", prefill.settlementAmount);
    }
    setValue("description", prefill.description);
    setValue("notes", prefill.notes);
    const selected = (configsData?.categories ?? [])
      .flatMap((category) => [category, ...(category.childCategory ?? [])])
      .find((category) => String(category.categoryKey) === prefill.categoryId);
    const parent = categoryParents.find(
      (category) =>
        String(category.categoryKey) === prefill.categoryId ||
        category.childCategory?.some(
          (child) => String(child.categoryKey) === prefill.categoryId,
        ),
    );
    setRetainedCategory(
      !parent && selected ? { ...selected, childCategory: [] } : null,
    );
    setParentCategoryId(
      parent ? String(parent.categoryKey) : (prefill.categoryId ?? ""),
    );
    setValue(
      "categoryId",
      parent &&
        String(parent.categoryKey) === prefill.categoryId &&
        parent.childCategory?.length
        ? ""
        : (prefill.categoryId ?? ""),
    );
    setValue("transactionMerchantId", prefill.transactionMerchantId ?? "");
    setValue("transactionMerchantName", prefill.transactionMerchantName);
    if (prefill.transactionTypeId) {
      setValue("transactionTypeId", prefill.transactionTypeId);
    }
    setValue("hasOriginalAmount", false);
    setValue("originalAmount", undefined);
    setValue("originalCurrencyId", undefined);
    setValue("exchangeRate", undefined);
  };

  const currenciesOptions = configsData?.currencies.map((currency) => ({
    shortLabel: getCurrencySymbol(currency.code),
    label: `${currency.code} (${currency.description})`,
    value: currency.currencyKey.toString(),
    keywords: [currency.code, currency.description],
  }));

  useEffect(() => {
    if (!configsData?.currencies) return;
    const defaultCurrency = configsData?.currencies.find(
      (currency) => currency.code === "EUR",
    );

    const selectedAccountId = getValues("accountId");
    const selectedAccount = accountsData?.accounts.find(
      (account) => account.accountKey.toString() === selectedAccountId,
    );
    if (!selectedAccount) {
      defaultCurrency &&
        setValue(
          "settlementCurrencyId",
          defaultCurrency?.currencyKey.toString(),
        );
      return;
    }

    const currency = configsData?.currencies.find(
      (currency) => currency.code === selectedAccount.currencyKey.code,
    );
    if (!currency) {
      defaultCurrency &&
        setValue(
          "settlementCurrencyId",
          defaultCurrency.currencyKey.toString(),
        );
      return;
    }
    setValue("settlementCurrencyId", currency.currencyKey.toString());
  }, [
    selectedAccount,
    configsData?.currencies,
    accountsData?.accounts,
    getValues,
    setValue,
  ]);

  const submitOnce = async (data: TransactionFormValues) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await onSubmit(data);
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <>
      <Form {...form}>
        <FormContent
          className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-4"
          onSubmit={(event) => void handleSubmit(async (data) => {
            if (!isTransfer) {
              const {
                destinationAccountId: _destination,
                incomingDescription: _incoming,
                outgoingDescription: _outgoing,
                ...transaction
              } = data;
              await submitOnce(transaction);
              return;
            }
            const destination = destinationAccounts.find(
              (account) =>
                String(account.accountKey) === data.destinationAccountId,
            );
            if (!sourceAccount || !destination) {
              form.setError("destinationAccountId", {
                message: t("transfer-destination-required"),
              });
              return;
            }
            if (data.settlementAmount <= 0) {
              form.setError("settlementAmount", { message: t("invalid-value") });
              return;
            }
            const sourceName = sourceAccount.accountName || t("unknown");
            const destinationName = destination.accountName || t("unknown");
            await submitOnce({
              ...data,
              destinationAccountId: String(destination.accountKey),
              outgoingDescription: t("transfer-description-to", {
                account: destinationName,
              }),
              incomingDescription: t("transfer-description-from", {
                account: sourceName,
              }),
            });
          })(event)}
          id="add-account-transaction-form"
        >
          {!ocrData ? (
            <div className="col-span-2 flex flex-wrap items-center gap-2">
              <TransactionTemplatesMenu
                onCreate={() => setIsTemplateDialogOpen(true)}
                onSelect={applyTemplate}
              />
            </div>
          ) : null}
          <FormField
            control={control}
            name="accountId"
            rules={{ required: true }}
            render={({ field }) => (
              <FormItem>
                <FormLabel required>{t("account")}</FormLabel>
                <ComboBoxForm
                  field={field}
                  onSelect={(opt) => {
                    setValue(field.name, opt?.value || "");
                  }}
                  placeholder={t("transaction-account-placeholder")}
                  options={accountsOptions}
                />
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="transactionDate"
            rules={{ required: true }}
            render={({ field }) => (
              <FormItem>
                <FormLabel required>{t("date")}</FormLabel>
                <DatePicker
                  form
                  inModal
                  onSelect={field.onChange}
                  value={field.value}
                  placeholder={t("transaction-date")}
                  disabled={{ after: new Date() }}
                />
                <FormMessage />
              </FormItem>
            )}
          />
          {!isTransfer ? (
            <FormField
              control={control}
              name="description"
              render={({ field }) => (
                <FormItem className="col-span-2">
                  <FormLabel>{t("description")}</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      placeholder={t("transaction-description-placeholder")}
                      className="w-full"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : null}
          <FormField
            control={form.control}
            name="transactionTypeId"
            rules={{ required: true }}
            render={({ field }) => (
              <FormItem>
                <FormLabel required>{t("transaction-type")}</FormLabel>
                <ComboBoxForm
                  field={field}
                  onSelect={(opt) => {
                    setValue(field.name, opt?.value || "");
                    if (
                      transferTypeId !== undefined &&
                      opt?.value === transferTypeId
                    ) {
                      const currency = configsData?.currencies.find(
                        (item) =>
                          item.code === sourceAccount?.currencyKey?.code,
                      );
                      if (currency)
                        setValue(
                          "settlementCurrencyId",
                          String(currency.currencyKey),
                        );
                      setValue("hasOriginalAmount", false);
                      setValue("originalAmount", undefined);
                      setValue("originalCurrencyId", undefined);
                      setValue("exchangeRate", undefined);
                    }
                  }}
                  placeholder={t("transaction-type-placeholder")}
                  options={transactionTypesOptions}
                />
                <FormMessage />
              </FormItem>
            )}
          />
          {isTransfer ? (
            <FormField
              control={control}
              name="destinationAccountId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel required>
                    {t("transfer-destination-account")}
                  </FormLabel>
                  <ComboBoxForm
                    field={field}
                    options={destinationAccounts.map((account) => ({
                      label: account.accountName || t("unknown"),
                      value: String(account.accountKey),
                    }))}
                    placeholder={t("transfer-destination-placeholder")}
                    onSelect={(option) => field.onChange(option?.value ?? "")}
                  />
                  {destinationAccounts.length === 0 ? <Text>{t("transfer-no-destination")}</Text> : null}
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : null}
          <FormField
            control={form.control}
            name="transactionMerchantId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("transaction-merchant")}</FormLabel>
                <ComboboxCreatable
                  form={true}
                  selected={field.value}
                  onChange={(value) => {
                    setValue(field.name, value as string);
                  }}
                  onCreate={(value) => {
                    const merchant = createNewMerchantSelection(value);

                    if (!merchant) return;

                    setNewMerchantNames([...newMerchantNames, merchant.name]);
                    setValue("transactionMerchantId", merchant.id);
                    setValue("transactionMerchantName", merchant.name);
                  }}
                  createLabel={(value) =>
                    t("create-merchant", { merchant: value })
                  }
                  createEmptyHint={t("type-merchant-name-to-create")}
                  onQueryChange={setMerchantSearch}
                  placeholder={t("transaction-merchant-placeholder")}
                  options={transactionMerchantsOptions}
                />
                <FormMessage role="alert" />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="settlementAmount"
            render={({ field }) => (
              <FormItem>
                <FormLabel required>{t("settlement-amount")}</FormLabel>
                <FormControl>
                  <MoneyInput
                    type="tel"
                    step="0.01"
                    min="0"
                    {...field}
                    onEvaluated={field.onChange}
                    currencySlot={
                      <ComboBoxForm
                        triggerClassName={CURRENCY_TRIGGER_CLASS}
                        disabled={isTransfer}
                        field={{ value: selectedCurrency }}
                        onSelect={(opt) => {
                          form.setValue(
                            "settlementCurrencyId",
                            opt?.value || "",
                          );
                        }}
                        placeholder={t("currency")}
                        options={buildCurrencyOptions(configsData?.currencies)}
                      />
                    }
                  />
                </FormControl>
                <FormMessage role="alert" />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="categoryId"
            render={({ field }) => (
              <>
                <FormItem>
                  <FormLabel required>{t("category")}</FormLabel>
                  <ComboBoxForm
                    field={{ value: parentCategoryId }}
                    options={categoryParents.map((category) => ({
                      label: categoryLabel(category),
                      value: String(category.categoryKey),
                    }))}
                    placeholder={t("select-category")}
                    onSelect={(option) => {
                      const parent = categoryParents.find(
                        (category) =>
                          String(category.categoryKey) === option?.value,
                      );
                      if (retainedCategory?.categoryKey !== parent?.categoryKey)
                        setRetainedCategory(null);
                      setParentCategoryId(option?.value ?? "");
                      field.onChange(
                        parent && !parent.childCategory?.length
                          ? String(parent.categoryKey)
                          : "",
                      );
                    }}
                  />
                  {!selectedParent?.childCategory?.length ? (
                    <FormMessage />
                  ) : null}
                </FormItem>
                {selectedParent &&
                selectedParent.childCategory &&
                selectedParent.childCategory.length > 0 ? (
                  <FormItem>
                    <FormLabel required>{t("subcategory")}</FormLabel>
                    <ComboBoxForm
                      field={field}
                      options={selectedParent.childCategory.map((category) => ({
                        label: categoryLabel(category),
                        value: String(category.categoryKey),
                      }))}
                      placeholder={t("select-subcategory")}
                      onSelect={(option) => field.onChange(option?.value ?? "")}
                    />
                    <FormMessage />
                  </FormItem>
                ) : null}
              </>
            )}
          />
          {/* Tags only on manual entry: the receipt-confirmation endpoint takes
            no tags, so offering them there would drop them silently. */}
          {!ocrData ? (
            <FormField
              control={control}
              name="tagIds"
              render={({ field }) => (
                <FormItem className="col-span-2">
                  <FormLabel>{t("transactionTags.label")}</FormLabel>
                  <TagPicker
                    value={field.value ?? []}
                    onChange={(tagKeys) => field.onChange(tagKeys)}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : null}
          <Collapsible
            open={isOtherDetailsOpen}
            onOpenChange={() => setIsOtherDetailsOpen(!isOtherDetailsOpen)}
            defaultOpen={isOtherDetailsOpen}
            className="col-span-2"
          >
            <CollapsibleTrigger asChild>
              <button type="button" className="text-left">
                <ChevronRight
                  className={cn(
                    isOtherDetailsOpen ? "rotate-90" : "",
                    "text-foreground mr-2 inline-block h-5 w-5 shrink-0 transform transition-transform motion-reduce:transition-none",
                  )}
                  aria-hidden="true"
                />
                <Text variant="smallText">{t("other-details")}</Text>
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent asChild className="px-2 pt-2">
              <div className="mb-1 flex flex-col gap-4">
                <FormField
                  control={form.control}
                  name="hasOriginalAmount"
                  render={({ field }) => (
                    <div className="flex flex-row items-center gap-2">
                      <Switch
                        id="original-amount"
                        checked={field.value}
                        disabled={isTransfer}
                        onCheckedChange={field.onChange}
                      />
                      <Label htmlFor="original-amount">
                        {t("original-currency-amount")}
                      </Label>
                    </div>
                  )}
                />
                {isOriginalAmountChecked && (
                  <FormField
                    control={form.control}
                    name="originalAmount"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("original-amount")}</FormLabel>
                        <FormControl>
                          <MoneyInput
                            type="tel"
                            step="0.01"
                            min="0"
                            {...field}
                            onEvaluated={field.onChange}
                            currencySlot={
                              <ComboBoxForm
                                triggerClassName={CURRENCY_TRIGGER_CLASS}
                                field={{ value: selectedOriginalCurrency }}
                                onSelect={(opt) => {
                                  form.setValue(
                                    "originalCurrencyId",
                                    opt?.value || "",
                                  );
                                }}
                                placeholder={t("currency")}
                                options={buildCurrencyOptions(
                                  configsData?.currencies.filter(
                                    (currency) =>
                                      currency.currencyKey.toString() !==
                                      selectedCurrency,
                                  ),
                                )}
                              />
                            }
                          />
                        </FormControl>
                        <FormMessage role="alert" />
                      </FormItem>
                    )}
                  />
                )}
                {isOriginalAmountChecked && (
                  <FormField
                    control={form.control}
                    name="exchangeRate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("exchange-rate")}</FormLabel>
                        <FormControl>
                          <Input
                            type="tel"
                            step="0.0001"
                            min="0"
                            placeholder={t("exchange-rate-placeholder")}
                            {...field}
                            value={field.value || ""}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                <FormField
                  control={form.control}
                  name="notes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("notes")}</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder={t("transaction-notes-placeholder")}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </CollapsibleContent>
          </Collapsible>
        </FormContent>
      </Form>
      {isTemplateDialogOpen ? (
        <TransactionTemplateDialog
          open
          onOpenChange={setIsTemplateDialogOpen}
        />
      ) : null}
    </>
  );
};

export default AccountTransactionAddForm;
