import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { filterSearchItems, type SearchableItem } from "@/lib/contentSearch";
import type { Lang } from "@/lib/i18nLocale";
import { ReactTranslationsProvider, useTranslations } from "@/lib/reactTranslations";
import { cn } from "@/lib/utils";

export type { SearchableItem };

type Props = {
  items: SearchableItem[];
  placeholder?: string;
  /** The field's accessible name, naming what it searches ("Search guides"); a placeholder is not one. */
  label?: string;
  /** Optional container layout classes; defaults to `mt-8`. */
  className?: string;
};

export default function ContentSearch({ items, placeholder, label, className, locale }: Props & { locale: Lang }) {
  return (
    <ReactTranslationsProvider locale={locale}>
      <ContentSearchContent items={items} placeholder={placeholder} label={label} className={className} />
    </ReactTranslationsProvider>
  );
}

function ContentSearchContent({ items, placeholder, label, className }: Props) {
  const { t } = useTranslations();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const resultRefs = useRef<Array<HTMLAnchorElement | null>>([]);

  const searchLabel = label || t("global.search.label");
  const resolveCategory = useCallback(
    (category: string) => t(`category.${category}`, { defaultValue: category }),
    [t],
  );

  const filtered = useMemo(
    () => filterSearchItems(items, query, { resolveCategory }),
    [query, items, resolveCategory],
  );

  resultRefs.current.length = filtered?.length ?? 0;

  const clearSearch = () => {
    setQuery("");
    inputRef.current?.focus();
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      if (query.length > 0) {
        event.preventDefault();
        clearSearch();
      }
      return;
    }

    if (!filtered || filtered.length === 0) return;

    if (event.key === "ArrowDown" || event.key === "Enter") {
      event.preventDefault();
      resultRefs.current[0]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      resultRefs.current[filtered.length - 1]?.focus();
    }
  };

  const handleResultKeyDown = (event: KeyboardEvent<HTMLAnchorElement>, index: number) => {
    const count = filtered?.length ?? 0;
    if (count === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      resultRefs.current[(index + 1) % count]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (index === 0) {
        inputRef.current?.focus();
      } else {
        resultRefs.current[index - 1]?.focus();
      }
    } else if (event.key === "Home") {
      event.preventDefault();
      resultRefs.current[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      resultRefs.current[count - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      clearSearch();
    }
  };

  const statusText =
    filtered === null
      ? ""
      : filtered.length === 0
        ? t("global.search.noResults")
        : filtered.length === 1
          ? t("global.search.resultsCountOne")
          : t("global.search.resultsCount", { count: filtered.length });

  return (
    <div role="search" aria-label={searchLabel} className={cn("mt-8", className)}>
      <div className="flex items-center gap-2">
        <Input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleInputKeyDown}
          autoComplete="off"
          spellCheck={false}
          aria-label={searchLabel}
          placeholder={placeholder || t("global.search.placeholder")}
          wrapperClassName="min-w-0 flex-1"
          className="[&::-webkit-search-cancel-button]:hidden"
          prefix={
            <svg
              aria-hidden="true"
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
              />
            </svg>
          }
        />
        {query.length > 0 && (
          <button
            type="button"
            onClick={clearSearch}
            aria-label={t("global.search.clearLabel")}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md border border-input bg-secondary px-3 text-sm font-medium text-secondary-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:min-h-10 sm:min-w-10"
          >
            <X aria-hidden="true" className="h-4 w-4" />
            <span className="hidden sm:inline">{t("global.search.clear")}</span>
          </button>
        )}
      </div>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={filtered === null ? "sr-only" : "mt-3 text-sm text-muted-foreground"}
      >
        {statusText}
      </div>

      {filtered !== null && filtered.length > 0 && (
        <ul
          role="list"
          aria-label={t("global.search.resultsLabel")}
          className="mt-4 grid grid-cols-1 gap-3 border-b border-border pb-8 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3"
        >
          {filtered.map((item, index) => {
            const categoryLabel = item.category ? resolveCategory(item.category) : undefined;

            return (
              <li key={item.href} className="min-w-0">
                <a
                  ref={(node) => {
                    resultRefs.current[index] = node;
                  }}
                  href={item.href}
                  {...item.data}
                  onKeyDown={(event) => handleResultKeyDown(event, index)}
                  className="group flex h-full min-h-11 min-w-0 items-start justify-between gap-3 rounded-card border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent focus-visible:border-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-5"
                >
                  <div className="min-w-0 flex-1">
                    {categoryLabel && (
                      <span className="block text-xs font-medium text-muted-foreground">
                        {categoryLabel}
                      </span>
                    )}
                    <h3
                      className={cn(
                        "text-base font-semibold leading-6 tracking-[-0.01em] text-foreground group-hover:text-primary group-focus-visible:text-primary",
                        categoryLabel && "mt-1",
                      )}
                    >
                      {item.title}
                    </h3>
                    {item.description && (
                      <p className="mt-1 line-clamp-2 text-sm leading-6 text-muted-foreground">
                        {item.description}
                      </p>
                    )}
                  </div>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:text-primary group-focus-visible:text-primary motion-safe:group-hover:translate-x-0.5"
                  >
                    <path d="M3 8h10M9 4l4 4-4 4" />
                  </svg>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
