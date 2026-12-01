/**
 * Discover current openSUSE documentation URLs.
 *
 * The official doc.opensuse.org sitemap is missing Leap 16, Tumbleweed, and
 * Agama pages, so indexing those sources also parses the live docs homepage
 * and the Tumbleweed manuals nav.
 */
import * as cheerio from 'cheerio';
import axios from 'axios';

const UA = { 'User-Agent': 'docs-navigator-mcp (+https://github.com/mso-docs/Docs-Navigator-MCP-SUSE-Edition)' };

export function parseHtmlLinks(html, pageUrl) {
  const $ = cheerio.load(html);
  const links = [];
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;
    try {
      const url = new URL(href, pageUrl);
      url.hash = '';
      links.push({
        url: url.toString(),
        text: $(el).text().replace(/\s+/g, ' ').trim(),
      });
    } catch {
      // ignore malformed hrefs
    }
  });
  return links;
}

export function isIndexableDocUrl(url) {
  if (/\.(pdf|epub|zip|png|jpe?g|svg|txt)$/i.test(url)) return false;
  if (/\/single-html\//i.test(url)) return false;
  if (/\/yast-html\//i.test(url)) return false;
  if (/\/archive\//i.test(url)) return false;
  return /^https?:\/\//i.test(url);
}

function unique(urls) {
  return [...new Set(urls)];
}

/**
 * From the doc.opensuse.org homepage, keep Leap 16 release notes and the
 * current (non-archive) Leap manuals. Leap 16 currently publishes release
 * notes plus the Agama installer guide; the complete manuals on the site
 * are still the latest Leap 15.6 set.
 */
export function discoverLeapUrls(homepageHtml, pageUrl = 'https://doc.opensuse.org/') {
  const kept = [];
  for (const { url } of parseHtmlLinks(homepageHtml, pageUrl)) {
    if (!isIndexableDocUrl(url)) continue;
    const isLeap16Notes = /\/release-notes\/.*\/Leap\/16\./i.test(url);
    const isCurrentManual = /\/documentation\/leap\//i.test(url) && !/\/archive\//i.test(url);
    if (isLeap16Notes || isCurrentManual) kept.push(url);
  }
  return unique(kept);
}

/** From the Tumbleweed user docs nav, keep unique HTML pages (no heading hashes). */
export function discoverTumbleweedUrls(docsHtml, pageUrl = 'https://doc.opensuse.org/documentation/tumbleweed/') {
  const kept = [];
  for (const { url } of parseHtmlLinks(docsHtml, pageUrl)) {
    if (!isIndexableDocUrl(url)) continue;
    if (/\/documentation\/tumbleweed/i.test(url)) {
      if (/\/(todo|markdown)(\/|$|\.md)/i.test(url)) continue;
      kept.push(url.replace(/\.md$/i, '/'));
    }
    if (/\/release-notes\/.*\/Tumbleweed/i.test(url)) kept.push(url);
  }
  const origin = new URL(pageUrl).origin;
  kept.push(`${origin}/documentation/tumbleweed/`);
  kept.push(`${origin}/release-notes/x86_64/openSUSE/Tumbleweed/`);
  return unique(kept);
}

export async function fetchHtml(url) {
  const { data } = await axios.get(url, { timeout: 30000, headers: UA });
  return typeof data === 'string' ? data : String(data);
}

export async function discoverSourceUrls(source) {
  if (source.discover === 'leap') {
    try {
      const html = await fetchHtml(`${source.baseUrl}/`);
      return discoverLeapUrls(html, `${source.baseUrl}/`).map((url) => ({ url, lastmod: null }));
    } catch (error) {
      console.warn(`Leap homepage discovery failed: ${error.message}`);
      return [];
    }
  }

  if (source.discover === 'tumbleweed') {
    try {
      const html = await fetchHtml(`${source.baseUrl}/documentation/tumbleweed/`);
      return discoverTumbleweedUrls(html, `${source.baseUrl}/documentation/tumbleweed/`).map((url) => ({
        url,
        lastmod: null,
      }));
    } catch (error) {
      console.warn(`Tumbleweed docs discovery failed: ${error.message}`);
      return [];
    }
  }

  return [];
}
