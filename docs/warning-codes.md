# Warning codes

Generated from `src/codes.ts` by `npm run docs`. Do not edit by hand.

Every warning in a report has a stable `code`, a `severity` (`error`, `warning` or `info`), a `message` with the
page-specific detail, and a `hint` with the fix below.

| Code | Severity | Meaning | Fix |
| --- | --- | --- | --- |
| `missing-og-title` | warning | The page has no og:title, so platforms fall back to &lt;title> or show nothing. | Add &lt;meta property="og:title" content="..."> to &lt;head>. |
| `missing-og-description` | warning | The page has no og:description, so cards show no summary or a fallback. | Add &lt;meta property="og:description" content="..."> with a 50-200 character summary. |
| `missing-og-image` | error | The page has no og:image, so most platforms show a text-only card. | Add &lt;meta property="og:image" content="https://..."> pointing at a 1200x630 PNG or JPEG. |
| `missing-twitter-card` | warning | The page has no twitter:card, so X and Discord show a small card or none. | Add &lt;meta name="twitter:card" content="summary_large_image">. |
| `invalid-twitter-card` | warning | twitter:card has a value X does not recognise. | Use "summary_large_image" (large image) or "summary" (thumbnail). |
| `missing-canonical` | info | The page has no canonical link, so crawlers may treat URL variants as separate pages. | Add &lt;link rel="canonical" href="https://..."> with the page's public URL. |
| `duplicate-core-tags` | warning | A core tag appears more than once, and platforms disagree on which copy wins. | Keep one og:title, og:description, og:image, twitter:card and canonical per page. |
| `meta-too-late` | warning | The social tags sit far into the HTML, past where some crawlers stop reading. | Move the og:* and twitter:* tags to the top of &lt;head>, before large inline scripts or styles. |
| `spa-client-only-shell` | warning | The HTML looks like an empty client-rendered SPA shell; social crawlers do not execute JavaScript. | Set og:* and twitter:* tags in static HTML, SSR, prerendering, or edge middleware instead of client-side JS. |
| `tags-only-for-some-apps` | warning | The server sends card tags to some link checkers but not to ordinary requests, so apps it does not recognise show no card. | Send the same og:* and twitter:* tags to every visitor, not only to a list of known crawlers. |
| `title-placeholder` | warning | The card title is template text such as "Vite App" or "Home". | Write a title that names the page and the site, 10-70 characters. |
| `description-placeholder` | warning | The card description is template or placeholder text. | Write a 50-200 character summary of what the page offers. |
| `title-length` | info | The card title is very short or long enough to be cut off. | Aim for 3-70 characters (10-70 when you have more than a brand name). |
| `description-length` | info | The card description is very short or long enough to be cut off. | Aim for 50-200 characters. |
| `description-same-as-title` | info | The description repeats the title word for word. | Use the description to say something the title does not. |
| `og-image-alt-missing` | info | og:image has no alt text for screen readers on platforms that support it. | Add &lt;meta property="og:image:alt" content="..."> describing the image. |
| `og-image-dimensions-mismatch` | warning | og:image:width/height do not match the real image size. | Update og:image:width and og:image:height to the file's real size, or remove them. |
| `og-url-localhost` | warning | og:url points at localhost, which no crawler can reach. | Set og:url to the page's public https:// URL. |
| `og-url-relative` | warning | og:url is a relative path; crawlers need an absolute URL. | Set og:url to the page's full https:// URL. |
| `canonical-localhost` | warning | The canonical link points at localhost. | Set the canonical href to the page's public https:// URL. |
| `canonical-relative` | warning | The canonical link is a relative path; search engines expect an absolute URL. | Set the canonical href to the page's full https:// URL. |
| `placeholder-url` | warning | A social or canonical URL uses a placeholder domain (such as your-site.com) or bracketed template. | Replace the placeholder URL with your site's real public https:// URL. |
| `og-image-relative` | warning | The image URL is relative; crawlers cannot resolve it. | Use an absolute https:// URL for the image. |
| `og-image-localhost` | warning | The image URL points at localhost. | Point the image at its public https:// URL. |
| `og-image-insecure` | warning | The image uses http://, which some platforms block. | Serve the image over https://. |
| `og-image-data-uri` | warning | The image is an inline data: URI; crawlers need a URL they can fetch. | Save the image as a file and reference it by https:// URL. |
| `og-image-local-map` | info | The production image URL was matched to a file in the build folder and checked there. | Nothing to fix. Re-run without --offline after deploying to check the live URL. |
| `og-image-external-host` | info | The image lives on another host and was fetched live. | Nothing to fix if the host is yours. Use --offline to skip remote fetches. |
| `og-image-offline` | warning | The image is remote and --offline skipped fetching it, so it was not checked. | Re-run without --offline (after deploying) to check it. |
| `og-image-not-found` | error | The image could not be found: no file at that path, the host does not exist, or the server answered with an HTTP error. | Make the og:image URL return the image with HTTP 200: fix the path, add the file, or allow it in CDN/WAF rules. |
| `og-image-fetch-error` | warning | The image could not be fetched because of a network error (DNS failure, timeout, refused connection), so it was not checked. | Check your network and the image host, then re-run. Before deploying, use --offline. |
| `og-image-found-elsewhere` | warning | The image is missing here but exists in another folder, so the wrong folder may have been scanned. | Point shipcard at the folder that holds both the HTML and the image. |
| `og-image-unreadable` | error | The image file exists but could not be decoded. | Re-export the image as PNG or JPEG. |
| `og-image-bad-content-type` | error | The server sent the image with a non-image content type. | Serve the file with an image/* Content-Type. |
| `og-image-svg` | warning | The image is an SVG, which most platforms do not render in cards. | Export a 1200x630 PNG or JPEG and use that instead. |
| `og-image-avif` | warning | The image is AVIF, which X, LinkedIn and others do not reliably render. | Use a PNG, JPEG or WebP version for og:image. |
| `og-image-too-small` | warning | The image is smaller than 1200x630, so platforms show a small card or none. | Use an image at least 1200x630. |
| `og-image-aspect-ratio` | warning | The image is far from the 1.91:1 card shape and will be cropped. | Use a 1200x630 (1.91:1) image. |
| `og-image-too-large` | warning | The image file is over 5 MB, which many platforms refuse. | Compress the image to well under 5 MB (under 600 KB also suits WhatsApp). |
| `platform-missing-og-title` | warning | This platform has no title to show. | Add &lt;meta property="og:title" content="...">. |
| `platform-missing-og-description` | info | This platform has no description to show. | Add &lt;meta property="og:description" content="...">. |
| `platform-missing-og-image` | warning | This platform has no image to show. | Add &lt;meta property="og:image" content="https://...">. |
| `meta-image-too-small` | warning | Facebook and Instagram need at least 200x200, or they show a text-only card. | Use an image at least 1200x630. |
| `meta-image-small-card` | info | Facebook and Instagram show a small thumbnail below 600x315. | Use an image at least 1200x630 for the large card. |
| `linkedin-no-image` | warning | LinkedIn shows a text-only card without og:image. | Add &lt;meta property="og:image" content="https://...">. |
| `linkedin-image-too-small` | warning | LinkedIn uses the large layout only from about 1200x627. | Use an image at least 1200x630. |
| `platform-title-truncated` | info | This platform cuts the end off the title. | Put the words that matter first, or shorten the title. WhatsApp and iMessage have the lowest limit, about 60 characters. |
| `linkedin-cache` | info | LinkedIn caches previews for about 7 days. | After changing tags, refresh the preview in LinkedIn Post Inspector. |
| `x-missing-card` | warning | X needs twitter:card to show a card. | Add &lt;meta name="twitter:card" content="summary_large_image">. |
| `x-unknown-card` | warning | twitter:card has a value X does not recognise. | Use "summary_large_image" or "summary". |
| `x-image-too-small` | warning | summary_large_image needs an image of at least 300x157. | Use an image at least 1200x630. |
| `pinterest-no-image` | warning | Pinterest needs og:image to make a pin. | Add &lt;meta property="og:image" content="https://...">. |
| `pinterest-image-not-vertical` | info | Pinterest favours tall 2:3 images; the 1.91:1 image other platforms want is shown smaller. | Nothing to fix unless Pinterest matters for this page; then provide a 1000x1500 image. |
| `discord-small-embed` | info | Discord shows a small embed image without summary_large_image. | Set &lt;meta name="twitter:card" content="summary_large_image">. |
| `whatsapp-image-too-large` | warning | WhatsApp often skips images over 600 KB. | Compress og:image below 600 KB. |
| `mastodon-cache` | info | Mastodon servers cache a preview the first time a link is shared. | Get the tags right before sharing; there is no way to refresh it remotely. |
| `imessage-image-small` | info | iMessage wants images of at least 144x144. | Use an image at least 1200x630. |
| `meta-robots-noindex` | warning | meta robots says noindex, so search engines and AI search leave the page out. | Remove noindex from &lt;meta name="robots"> if this page should be found. |
| `meta-robots-nosnippet` | warning | nosnippet stops search engines quoting the page, which also keeps it out of AI answers. | Remove nosnippet unless the page should stay out of snippets and AI answers. |
| `meta-robots-noai` | info | noai/noimageai ask AI tools not to use the page; few crawlers honour them. | Keep it if intended. To block AI training reliably, disallow training crawlers in robots.txt. |
| `x-robots-tag-noindex` | warning | The HTTP X-Robots-Tag header says noindex, so search engines and AI search leave the page out. | Remove noindex from the server, CDN, or hosting X-Robots-Tag response header if this page should be indexed. |
| `x-robots-tag-nosnippet` | warning | The HTTP X-Robots-Tag header says nosnippet, stopping search engines and AI answers from quoting the page. | Remove nosnippet from the X-Robots-Tag response header unless snippets should be disabled. |
| `robots-blocks-page` | warning | robots.txt disallows this page path for search or AI search crawlers. | Remove or narrow the matching Disallow rule in robots.txt if this page should appear in search and AI answers. |
| `jsonld-invalid` | warning | A JSON-LD block is not valid JSON, so crawlers ignore it. | Fix the JSON inside the &lt;script type="application/ld+json"> block. |
| `jsonld-missing` | info | The page has no JSON-LD, which search and AI tools use to understand what it is about. | Add a JSON-LD block that describes the page, e.g. Organization, WebSite, Article or Product. |
| `jsonld-missing-fields` | warning | A JSON-LD Product, LocalBusiness, BreadcrumbList or home page WebSite lacks a property Google requires, so its rich result is not shown. | Add the listed properties to the JSON-LD block, using values that are visible on the page. |
| `html-lang-missing` | info | &lt;html> has no lang attribute, so crawlers have to guess the language. | Add the page language to &lt;html>, e.g. &lt;html lang="en">. |
| `robots-blocks-all` | error | robots.txt blocks every crawler from the whole site. | Remove Disallow: / under User-agent: * unless the site should stay hidden. |
| `robots-blocks-ai-search` | warning | robots.txt blocks crawlers that search engines and AI assistants use to show and cite pages. | Allow these crawlers in robots.txt if the site should appear in their answers. |
| `robots-blocks-ai-training` | info | robots.txt blocks AI training crawlers. This does not affect search or AI answers. | Nothing to fix if this is intended. |
| `robots-txt-missing` | info | There is no robots.txt. Crawlers treat that as allow-all, but it is also where they look for the sitemap. | Add /robots.txt with a Sitemap: line. |
| `robots-sitemap-missing` | info | robots.txt does not point crawlers to a sitemap. | Add a line like Sitemap: https://example.com/sitemap.xml to robots.txt. |
| `sitemap-missing` | warning | No sitemap was found, so crawlers can only find pages by following links. | Publish /sitemap.xml listing every public page and reference it in robots.txt. |
| `sitemap-url-not-found` | warning | The sitemap lists URLs that have no page or file in the build, so crawlers will hit 404s. | Remove these URLs from the sitemap or restore the pages. If a server or rewrite answers them, suppress this code for those paths under overrides in shipcard.config.json. |
| `sitemap-url-noindex` | warning | The sitemap asks search engines to index pages that say noindex. | Remove these URLs from the sitemap, or remove noindex if the pages should be found. |
| `sitemap-url-not-canonical` | warning | The sitemap lists URLs whose page names a different canonical URL, which sends search engines mixed signals. | List the canonical URL in the sitemap, or correct the canonical link on the page. |
| `sitemap-pages-missing` | info | Some indexable pages are not in the sitemap, so crawlers find them more slowly. | Add these pages to the sitemap, or mark them noindex if they should stay out of search. |
| `llms-txt-broken-link` | warning | llms.txt links to pages on this site that are not in the build. | Update or remove these links in llms.txt. |
| `llms-txt-missing` | info | There is no /llms.txt, the short Markdown guide LLM tools read to understand a site. | Add /llms.txt with a # title, a > one-line summary, and ## sections listing key pages as [name](url) links. |
| `llms-txt-invalid` | warning | llms.txt exists but does not follow the llms.txt format. | Start with a # title, then a > summary, then ## sections of [name](url) links. |
| `duplicate-site-title` | warning | Several pages share the same title, so their cards look identical. | Give each page its own og:title. |
| `duplicate-site-description` | warning | Several pages share the same description. | Give each page its own og:description. |
| `page-audit-failed` | error | The page could not be read or parsed. | Check that the file is readable HTML; the message has the underlying error. |
