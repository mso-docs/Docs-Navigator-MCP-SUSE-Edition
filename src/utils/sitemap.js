import axios from 'axios';
import * as cheerio from 'cheerio';

const UA = { 'User-Agent': 'docs-navigator-mcp (+https://github.com/mso-docs/Docs-Navigator-MCP-SUSE-Edition)' };
export const DEFAULT_SKIP = /\/(blog|archive|search|tags|authors|release-notes|changelog|single-html|yast-html)(\/|$)|\.(pdf|epub|zip|png|jpe?g|svg|txt)$/i;
/** Same filters, but keep official release notes (needed for Leap 16 and Tumbleweed). */
export const SKIP_KEEPING_RELEASE_NOTES = /\/(blog|archive|search|tags|authors|changelog|single-html|yast-html)(\/|$)|\.(pdf|epub|zip|png|jpe?g|svg|txt)$/i;
const PREFER = /install|quick|getting-started|requirements|architecture|upgrade|backup|network|security|storage|cluster|overview|introduction|concepts|high-avail|zypper|agama|release-notes/i;
const VERSION = /\/(v?\d+\.\d+(?:\.\d+)?)(?=\/)/;
const LOCALE = /\/(es|fr|de|ja|zh|pt|ko)\//i;

async function readSitemap(url, depth = 0) {
  const { data } = await axios.get(url, { timeout: 30000, headers: UA });
  const $ = cheerio.load(data, { xmlMode: true });
  const nested = $('sitemap > loc')
    .map((_, e) => $(e).text().trim())
    .get();
  if (nested.length && depth < 1) {
    const all = [];
    for (const n of nested.slice(0, 6)) {
      try {
        all.push(...(await readSitemap(n, depth + 1)));
      } catch {
        // one broken child sitemap should not hide the others
      }
    }
    return all;
  }
  return $('url')
    .map((_, e) => ({
      url: $(e).find('loc').text().trim(),
      lastmod: $(e).find('lastmod').text().trim() || null,
    }))
    .get();
}

/** Read a site's sitemap, trying the docs path first and the site root second. */
export async function fetchSitemapUrls(baseUrl) {
  const root = new URL(baseUrl).origin;
  const candidates = [`${baseUrl.replace(/\/$/, '')}/sitemap.xml`, `${root}/sitemap.xml`];
  let lastError;
  for (const candidate of [...new Set(candidates)]) {
    try {
      const urls = await readSitemap(candidate);
      if (urls.length) return urls;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Sitemap was empty');
}

function skipPattern(options = {}) {
  if (options.skip) return options.skip;
  return options.keepReleaseNotes ? SKIP_KEEPING_RELEASE_NOTES : DEFAULT_SKIP;
}

/** Keep pages under baseUrl (or prefixes), drop blogs and old versions, and put setup topics first. */
export function rankUrls(entries, baseUrl, options = {}) {
  const prefixes = options.prefixes?.length ? options.prefixes : [baseUrl];
  const exclude = options.exclude || [];
  const skip = skipPattern(options);
  const pages = entries.filter((e) => {
    if (!e?.url) return false;
    if (!prefixes.some((prefix) => e.url.startsWith(prefix))) return false;
    if (exclude.some((ex) => (typeof ex === 'string' ? e.url.includes(ex) : ex.test(e.url)))) return false;
    if (skip.test(e.url) || LOCALE.test(e.url)) return false;
    return true;
  });
  const versions = pages.map((e) => VERSION.exec(e.url)?.[1]).filter(Boolean);
  const numeric = (v) => v.replace(/^v/, '').split('.').map(Number);
  const latest = versions.sort((a, b) => {
    const [x, y] = [numeric(a), numeric(b)];
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0);
    return 0;
  })[0];
  const current = latest ? pages.filter((e) => !VERSION.test(e.url) || VERSION.exec(e.url)[1] === latest) : pages;
  const score = (u) => (PREFER.test(u) ? 0 : 10) + u.split('/').length;
  return [...new Map(current.map((e) => [e.url, e])).values()].sort(
    (a, b) => score(a.url) - score(b.url) || a.url.localeCompare(b.url)
  );
}

export function rankSourceUrls(entries, source) {
  return rankUrls(entries, source.baseUrl, {
    prefixes: source.prefixes,
    exclude: source.exclude,
    keepReleaseNotes: source.keepReleaseNotes,
  });
}

/** Drop directory indexes that are not actual documentation pages. */
export function isUsefulDocPage(url, source) {
  if (!url) return false;
  if (/\/single-html\//i.test(url) || /\/yast-html\//i.test(url)) return false;
  if (source?.id === 'leap' || source?.keepReleaseNotes) {
    if (/\/documentation\/leap\/[^/]+\/?$/.test(url)) return false;
    if (/\/documentation\/leap\/[^/]+\/html\/?$/.test(url)) return false;
  }
  return true;
}

function bookKey(url) {
  const match = url.match(/\/documentation\/leap\/([^/]+)\//);
  return match ? match[1] : 'other';
}

function diversifyByBook(entries, slots) {
  const groups = new Map();
  for (const entry of entries) {
    const key = bookKey(entry.url);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  const keys = [...groups.keys()].sort();
  const out = [];
  let index = 0;
  while (out.length < slots) {
    let added = false;
    for (const key of keys) {
      const entry = groups.get(key)[index];
      if (entry) {
        out.push(entry);
        added = true;
        if (out.length >= slots) break;
      }
    }
    if (!added) break;
    index += 1;
  }
  return out;
}

/**
 * Pin each source's fallback URLs first (so Leap 16 release notes are never
 * squeezed out), then fill the remaining slots. Leap pages are spread across
 * books so the Security Guide cannot consume the whole budget.
 */
export function selectIndexUrls(entries, source, limit = source.pageLimit || 30) {
  const fallbackEntries = (source.fallbackUrls || []).map((url) => ({ url, lastmod: null }));
  const ranked = rankSourceUrls([...entries, ...fallbackEntries], source).filter((entry) =>
    isUsefulDocPage(entry.url, source)
  );
  const rankedUrls = new Set(ranked.map((entry) => entry.url));
  const pinned = [];
  const seen = new Set();
  for (const url of source.fallbackUrls || []) {
    if (!rankedUrls.has(url) || seen.has(url)) continue;
    pinned.push(ranked.find((entry) => entry.url === url));
    seen.add(url);
  }
  const rest = ranked.filter((entry) => !seen.has(entry.url));
  const slots = Math.max(0, limit - pinned.length);
  const filled = source.id === 'leap' ? diversifyByBook(rest, slots) : rest.slice(0, slots);
  return [...pinned, ...filled].slice(0, limit);
}
