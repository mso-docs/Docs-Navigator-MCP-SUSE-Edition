/**
 * Look up published RPM metadata from the official openSUSE OBS index
 * (OBS Git Explorer /api/search/binary). This is not an official SUSE product.
 */
import axios from 'axios';
import { parseDocIntent } from '../utils/version-query.js';

const DEFAULT_URL =
  process.env.PACKAGE_SEARCH_URL || 'https://gitexplorer.opensuse.org/api/search/binary';
const UA = 'docs-navigator-mcp (+https://github.com/mso-docs/Docs-Navigator-MCP-SUSE-Edition)';

export function portalUrl(packageName) {
  return `https://software.opensuse.org/package/${encodeURIComponent(packageName)}`;
}

export function projectMatchesIntent(project, intent) {
  if (!project) return false;
  if (!intent?.product && !intent?.version) return true;
  const p = project;
  const version = intent.version || '';
  switch (intent.product) {
    case 'tumbleweed':
      return p === 'openSUSE:Factory' || p.startsWith('openSUSE:Tumbleweed');
    case 'leap': {
      const minor = version === '16' ? '' : version;
      if (version === '16' || version.startsWith('16.')) {
        if (version === '16') return /^openSUSE:Leap:16(\.|$)/.test(p);
        return p.startsWith(`openSUSE:Leap:${minor}`) || p.startsWith(`openSUSE:Leap:${version}`);
      }
      if (version.startsWith('15.')) return p.startsWith(`openSUSE:Leap:${version}`);
      if (version) return p.includes(`Leap:${version}`);
      return p.startsWith('openSUSE:Leap:');
    }
    case 'sles':
    case 'sled':
      if (version === '16' || version.startsWith('16.')) {
        return /^SUSE:SLFO/.test(p) || /^SUSE:SLE-16/.test(p);
      }
      if (/^15-SP\d$/i.test(version)) return p.includes(`SLE-15-${version.replace(/^15-/, 'SP').replace('sp', 'SP')}`) || p.includes(`SLE-15-${version.slice(3)}`);
      // 15-SP6 -> SLE-15-SP6
      if (version) return p.includes(version) || p.includes(version.replace('.', '-SP'));
      return /^SUSE:SLE-/.test(p) || /^SUSE:SLFO/.test(p);
    default:
      return true;
  }
}

export function officialRank(project) {
  if (project === 'openSUSE:Factory') return 0;
  if (/^openSUSE:Leap:16(\.|$)/.test(project)) return 1;
  if (/^openSUSE:Leap:15\.6/.test(project)) return 2;
  if (/^SUSE:SLE-15-SP6/.test(project) || /^SUSE:SLFO/.test(project)) return 2;
  if (/^openSUSE:Leap:/.test(project) || /^SUSE:SLE-/.test(project)) return 3;
  if (/Staging|home:|DISCONTINUED|:Maintenance/.test(project)) return 8;
  return 5;
}

function nameRank(packageName, query) {
  const name = (packageName || '').toLowerCase();
  const q = query.toLowerCase();
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.includes(q)) return 2;
  return 3;
}

function rpmVersion(entry) {
  return entry.version || '';
}

export function summarizeBinaries(payload, { name, intent, limit = 8 } = {}) {
  const rows = [...(payload.results_with_scm || []), ...(payload.results_without_scm || [])];
  const query = (name || payload.query || '').trim();
  const relevant = rows.filter((row) => {
    const pkg = row.package || '';
    if (/^patchinfo/i.test(pkg)) return false;
    if (row.arch === 'src') return false;
    return pkg.toLowerCase().includes(query.toLowerCase()) || (row.name || '').toLowerCase().includes(query.toLowerCase());
  });

  const groups = new Map();
  for (const row of relevant) {
    const pkg = row.package || query;
    const project = row.project || '';
    const key = `${pkg}@@${project}`;
    if (!groups.has(key)) {
      groups.set(key, {
        name: pkg,
        project,
        version: rpmVersion(row),
        arches: new Set(),
        downloadUrl: row.download_url || null,
        sourceUrl: row.source_url || null,
        portalUrl: portalUrl(pkg),
        zypper: `sudo zypper install ${pkg}`,
      });
    }
    const group = groups.get(key);
    if (row.arch) group.arches.add(row.arch);
    if ((!group.downloadUrl || group.downloadUrl.includes('/src/')) && row.download_url && row.arch !== 'src') {
      group.downloadUrl = row.download_url;
    }
    if (!group.sourceUrl && row.source_url) group.sourceUrl = row.source_url;
  }

  let items = [...groups.values()].map((item) => ({ ...item, arches: [...item.arches].sort() }));
  const matched = intent?.product || intent?.version
    ? items.filter((item) => projectMatchesIntent(item.project, intent))
    : items;
  const usedFallback = Boolean((intent?.product || intent?.version) && matched.length === 0 && items.length);
  if (matched.length) items = matched;

  items.sort(
    (a, b) =>
      nameRank(a.name, query) - nameRank(b.name, query) ||
      officialRank(a.project) - officialRank(b.project) ||
      a.project.localeCompare(b.project)
  );

  return {
    query,
    product: intent?.product || null,
    version: intent?.version || null,
    count: items.length,
    note: usedFallback
      ? `No published binaries were found for ${[intent.product, intent.version].filter(Boolean).join(' ')} in the OBS index; showing other official results.`
      : null,
    packages: items.slice(0, limit),
  };
}

export async function fetchBinaryIndex(name, { url = DEFAULT_URL, get } = {}) {
  const getter =
    get ||
    (async (target) => {
      const { data } = await axios.get(target, {
        timeout: 20000,
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        params: { q: name },
      });
      return data;
    });
  if (get) return getter(url, name);
  return getter(url);
}

/** Look up a package. `get` may be injected in tests to avoid network access. */
export async function lookupPackage(name, options = {}) {
  const query = String(name || '').trim();
  if (!query) {
    return { query: '', product: null, version: null, count: 0, note: 'A package name is required.', packages: [] };
  }
  const intent = parseDocIntent(options.query || '', { product: options.product, version: options.version });
  const payload = await fetchBinaryIndex(query, { url: options.url, get: options.get });
  return summarizeBinaries(payload, { name: query, intent, limit: options.limit || 8 });
}
