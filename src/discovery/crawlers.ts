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
  purpose: CrawlerPurpose;
  /** What the crawler is for, in a few words. */
  role: string;
};

export const CRAWLERS: readonly Crawler[] = [
  { token: "Googlebot", owner: "Google", purpose: "search", role: "Google Search and AI Overviews" },
  { token: "Bingbot", owner: "Microsoft", purpose: "search", role: "Bing and Copilot answers" },
  { token: "Applebot", owner: "Apple", purpose: "search", role: "Apple Search, Siri and Spotlight" },
  { token: "DuckDuckBot", owner: "DuckDuckGo", purpose: "search", role: "DuckDuckGo search and Duck.ai" },
  { token: "Amazonbot", owner: "Amazon", purpose: "search", role: "Alexa and Amazon answers" },
  { token: "OAI-SearchBot", owner: "OpenAI", purpose: "search", role: "ChatGPT search results" },
  { token: "ChatGPT-User", owner: "OpenAI", purpose: "search", role: "pages ChatGPT opens for a user" },
  { token: "Claude-SearchBot", owner: "Anthropic", purpose: "search", role: "Claude search results" },
  { token: "Claude-User", owner: "Anthropic", purpose: "search", role: "pages Claude opens for a user" },
  { token: "PerplexityBot", owner: "Perplexity", purpose: "search", role: "Perplexity answers" },
  { token: "Perplexity-User", owner: "Perplexity", purpose: "search", role: "pages Perplexity opens for a user" },
  { token: "Meta-ExternalFetcher", owner: "Meta", purpose: "search", role: "pages Meta AI opens for a user" },
  { token: "GPTBot", owner: "OpenAI", purpose: "training", role: "OpenAI model training" },
  { token: "ClaudeBot", owner: "Anthropic", purpose: "training", role: "Anthropic model training" },
  { token: "Google-Extended", owner: "Google", purpose: "training", role: "Gemini training and grounding" },
  { token: "Applebot-Extended", owner: "Apple", purpose: "training", role: "Apple model training" },
  { token: "CCBot", owner: "Common Crawl", purpose: "training", role: "the Common Crawl dataset" },
  { token: "Meta-ExternalAgent", owner: "Meta", purpose: "training", role: "Meta model training" },
];
