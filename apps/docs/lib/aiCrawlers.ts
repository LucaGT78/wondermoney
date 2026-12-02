/**
 * AI assistants' crawlers that robots.txt allows by name, so a broad block elsewhere never
 * catches them. Keep the same roster and decisions as the marketing site's
 * `apps/landing/public/robots.txt` (one app can't import the other).
 *
 * - Search indexes: OAI-SearchBot, Claude-SearchBot, PerplexityBot, Meta-WebIndexer (Meta AI
 *   citations), Amzn-SearchBot (Alexa, Rufus), DuckAssistBot (DuckDuckGo's DuckAssist), xAI-Grok,
 *   TikTokSpider.
 * - Fetches a user asks for: ChatGPT-User, Claude-User, Perplexity-User, MistralAI-User,
 *   Meta-ExternalFetcher.
 * - Training and grounding: GPTBot, ClaudeBot, Google-Extended, Applebot-Extended,
 *   Meta-ExternalAgent, Amazonbot, Bytespider, Google-CloudVertexBot (Vertex AI agents). Allowed on
 *   purpose: blocking them doesn't remove a site from answer engines, and the docs want to be known.
 *
 * Policy decisions reviewed 2026-12-02 (#951); primary sources are in the marketing robots.txt:
 * keep Meta-ExternalFetcher explicitly allowed, even though Meta says it may bypass robots.txt.
 * Do not send `__usage_ai-training`: retain the named training allows without adding a cross-vendor
 * training preference. The wildcard group is not an aipref preference; Anthropic's explicit
 * ClaudeBot rule takes priority. The signal is an individual IETF draft, not a standard. Google
 * plans support for early 2027 and OpenAI has announced future support. Re-check in Q1 2027.
 * Allow verified user-directed agentic browsers through bot protection so users can complete tasks:
 * verify Claude-Agent against Anthropic's published IP list and ChatGPT's cloud browser via Web Bot
 * Auth, keeping normal access and security controls. These browsers are separate from crawlers,
 * so no extra robots groups are needed. This is the intended CDN/firewall policy; live enforcement
 * is unverified and must be checked at the hosting layer. This registry does not configure it.
 */
export const AI_CRAWLERS = [
  'OAI-SearchBot',
  'ChatGPT-User',
  'GPTBot',
  'PerplexityBot',
  'Perplexity-User',
  'ClaudeBot',
  'Claude-User',
  'Claude-SearchBot',
  'Google-Extended',
  'Google-CloudVertexBot',
  'Applebot-Extended',
  'Meta-WebIndexer',
  'Meta-ExternalAgent',
  'Meta-ExternalFetcher',
  'MistralAI-User',
  'DuckAssistBot',
  'Amazonbot',
  'Amzn-SearchBot',
  'xAI-Grok',
  'TikTokSpider',
  'Bytespider',
] as const;
