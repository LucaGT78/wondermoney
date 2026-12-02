export type SearchableItem = {
  title: string;
  description?: string;
  href: string;
  category?: string;
  date?: string;
  /** Additional localized names, acronyms and familiar terms people search for. */
  keywords?: readonly string[];
  /** Extra `data-*` attributes applied to the result link, e.g. hub click tracking. */
  data?: Record<`data-${string}`, string>;
};

const SHORT_TOKEN_MAX_LENGTH = 4;

/**
 * Normalizes text for accent-insensitive, case-insensitive search matching.
 * Strips combining diacritics, folds German ß, and collapses punctuation into spaces.
 */
export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

type MatchKind = "exact" | "prefix" | "substring";

function wordsOf(normalized: string): string[] {
  return normalized ? normalized.split(" ") : [];
}

function matchToken(token: string, fieldText: string, fieldWords: readonly string[]): MatchKind | null {
  for (const word of fieldWords) {
    if (word === token) return "exact";
  }
  for (const word of fieldWords) {
    if (word.startsWith(token)) return "prefix";
  }
  if (token.length > SHORT_TOKEN_MAX_LENGTH && fieldText.includes(token)) {
    return "substring";
  }
  return null;
}

function containsPhraseAtWordBoundary(fieldText: string, phrase: string): boolean {
  if (!fieldText || !phrase) return false;
  if (fieldText === phrase || fieldText.startsWith(`${phrase} `)) return true;
  return fieldText.includes(` ${phrase}`);
}

const TOKEN_SCORE: Record<"title" | "keyword" | "category" | "description", Record<MatchKind, number>> = {
  title: { exact: 30, prefix: 24, substring: 14 },
  keyword: { exact: 26, prefix: 20, substring: 12 },
  category: { exact: 12, prefix: 9, substring: 5 },
  description: { exact: 8, prefix: 6, substring: 3 },
};

export interface FilterSearchOptions {
  /** Maps an item's raw `category` key to its visible label before matching. */
  resolveCategory?: (category: string) => string;
}

/**
 * Filters and ranks searchable items for `query`.
 * Returns `null` when `query` is empty/whitespace so the caller can show the default browsing state.
 */
export function filterSearchItems<T extends SearchableItem>(
  items: readonly T[],
  query: string,
  options: FilterSearchOptions = {},
): T[] | null {
  if (!query.trim()) return null;

  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];

  const queryTokens = wordsOf(normalizedQuery);
  const scored: Array<{ item: T; score: number; index: number }> = [];

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const titleText = normalizeSearchText(item.title);
    const titleWords = wordsOf(titleText);

    const resolvedCategory = item.category
      ? (options.resolveCategory ? options.resolveCategory(item.category) : item.category)
      : "";
    const categoryText = normalizeSearchText(resolvedCategory);
    const categoryWords = wordsOf(categoryText);

    const descriptionText = item.description ? normalizeSearchText(item.description) : "";
    const descriptionWords = wordsOf(descriptionText);

    const keywordFields = (item.keywords ?? [])
      .map((keyword) => {
        const text = normalizeSearchText(keyword);
        return { text, words: wordsOf(text) };
      })
      .filter((entry) => entry.text.length > 0);

    let matchedAllTokens = true;
    let score = 0;

    for (const token of queryTokens) {
      let bestTokenScore = 0;

      const titleMatch = matchToken(token, titleText, titleWords);
      if (titleMatch) bestTokenScore = Math.max(bestTokenScore, TOKEN_SCORE.title[titleMatch]);

      for (const keyword of keywordFields) {
        const keywordMatch = matchToken(token, keyword.text, keyword.words);
        if (keywordMatch) bestTokenScore = Math.max(bestTokenScore, TOKEN_SCORE.keyword[keywordMatch]);
      }

      const categoryMatch = matchToken(token, categoryText, categoryWords);
      if (categoryMatch) bestTokenScore = Math.max(bestTokenScore, TOKEN_SCORE.category[categoryMatch]);

      const descriptionMatch = matchToken(token, descriptionText, descriptionWords);
      if (descriptionMatch) bestTokenScore = Math.max(bestTokenScore, TOKEN_SCORE.description[descriptionMatch]);

      if (bestTokenScore === 0) {
        matchedAllTokens = false;
        break;
      }

      score += bestTokenScore;
    }

    if (!matchedAllTokens) continue;

    if (titleText === normalizedQuery) {
      score += 140;
    } else if (titleText.startsWith(normalizedQuery)) {
      score += 110;
    } else if (containsPhraseAtWordBoundary(titleText, normalizedQuery)) {
      score += 90;
    }

    let bestKeywordPhraseBonus = 0;
    for (const keyword of keywordFields) {
      if (keyword.text === normalizedQuery) {
        bestKeywordPhraseBonus = Math.max(bestKeywordPhraseBonus, 80);
      } else if (keyword.text.startsWith(normalizedQuery)) {
        bestKeywordPhraseBonus = Math.max(bestKeywordPhraseBonus, 65);
      } else if (containsPhraseAtWordBoundary(keyword.text, normalizedQuery)) {
        bestKeywordPhraseBonus = Math.max(bestKeywordPhraseBonus, 55);
      }
    }
    score += bestKeywordPhraseBonus;

    if (containsPhraseAtWordBoundary(categoryText, normalizedQuery)) {
      score += 30;
    }

    if (containsPhraseAtWordBoundary(descriptionText, normalizedQuery)) {
      score += 15;
    }

    scored.push({ item, score, index });
  }

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((entry) => entry.item);
}
