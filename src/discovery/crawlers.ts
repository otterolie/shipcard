// Crawlers that decide whether a site shows up in search and AI answers.
// "search" crawlers fetch pages to show and cite them in results; blocking
// them hides the site. "training" crawlers collect data for model training;
// blocking them is a legitimate choice and does not affect search results.
// Add a crawler here and the robots.txt check picks it up.

export type CrawlerPurpose = "search" | "training";

export type Crawler = {
  /** The product token used in robots.txt. */
  token: string;
  owner: string;
  /** The name people know, e.g. "ChatGPT". */
  product: string;
  purpose: CrawlerPurpose;
  /** What the crawler is for, in a few words. */
  role: string;
};

export const CRAWLERS: readonly Crawler[] = [
  { token: "Googlebot", owner: "Google", product: "Google", purpose: "search", role: "Google Search and AI Overviews" },
  { token: "Bingbot", owner: "Microsoft", product: "Bing", purpose: "search", role: "Bing and Copilot answers" },
  { token: "Applebot", owner: "Apple", product: "Siri", purpose: "search", role: "Apple Search, Siri and Spotlight" },
  { token: "DuckDuckBot", owner: "DuckDuckGo", product: "DuckDuckGo", purpose: "search", role: "DuckDuckGo search and Duck.ai" },
  { token: "Amazonbot", owner: "Amazon", product: "Alexa", purpose: "search", role: "Alexa and Amazon answers" },
  { token: "OAI-SearchBot", owner: "OpenAI", product: "ChatGPT", purpose: "search", role: "ChatGPT search results" },
  { token: "ChatGPT-User", owner: "OpenAI", product: "ChatGPT", purpose: "search", role: "pages ChatGPT opens for a user" },
  { token: "Claude-SearchBot", owner: "Anthropic", product: "Claude", purpose: "search", role: "Claude search results" },
  { token: "Claude-User", owner: "Anthropic", product: "Claude", purpose: "search", role: "pages Claude opens for a user" },
  { token: "PerplexityBot", owner: "Perplexity", product: "Perplexity", purpose: "search", role: "Perplexity answers" },
  { token: "Perplexity-User", owner: "Perplexity", product: "Perplexity", purpose: "search", role: "pages Perplexity opens for a user" },
  { token: "Meta-ExternalFetcher", owner: "Meta", product: "Meta AI", purpose: "search", role: "pages Meta AI opens for a user" },
  { token: "GPTBot", owner: "OpenAI", product: "ChatGPT", purpose: "training", role: "OpenAI model training" },
  { token: "ClaudeBot", owner: "Anthropic", product: "Claude", purpose: "training", role: "Anthropic model training" },
  { token: "Google-Extended", owner: "Google", product: "Google", purpose: "training", role: "Gemini training and grounding" },
  { token: "Applebot-Extended", owner: "Apple", product: "Siri", purpose: "training", role: "Apple model training" },
  { token: "CCBot", owner: "Common Crawl", product: "Common Crawl", purpose: "training", role: "the Common Crawl dataset" },
  { token: "Meta-ExternalAgent", owner: "Meta", product: "Meta AI", purpose: "training", role: "Meta model training" },
];
