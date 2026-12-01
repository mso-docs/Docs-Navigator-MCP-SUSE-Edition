/**
 * Detect a documentation product and version from a search query, and
 * rerank hits so current matching pages outrank older manuals.
 */

export const DOC_PRODUCTS = ['leap', 'tumbleweed', 'agama', 'sles', 'sle-micro', 'sled'];

const PRODUCT_ALIASES = {
  leap: 'leap',
  'opensuse leap': 'leap',
  tumbleweed: 'tumbleweed',
  'opensuse tumbleweed': 'tumbleweed',
  slowroll: 'tumbleweed',
  agama: 'agama',
  sles: 'sles',
  sle: 'sles',
  sled: 'sled',
  'sle-micro': 'sle-micro',
  slemicro: 'sle-micro',
  'leap micro': 'sle-micro',
  'leap-micro': 'sle-micro',
  'suse linux enterprise': 'sles',
  'suse linux enterprise server': 'sles',
  'suse linux enterprise micro': 'sle-micro',
  'suse linux enterprise desktop': 'sled',
};

export function normalizeProduct(value) {
  if (!value || typeof value !== 'string') return null;
  const key = value.trim().toLowerCase().replace(/[_]+/g, '-').replace(/\s+/g, ' ');
  return PRODUCT_ALIASES[key] || (DOC_PRODUCTS.includes(key) ? key : null);
}

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Canonical Leap-style 15.6 or SLE-style 15-SP6, plus plain 16 / 16.1. */
export function canonicalizeVersion(value, product = null) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  const sp = raw.match(/^15[\s._-]*sp[\s._-]*(\d)$/i);
  if (sp) {
    return product === 'leap' || product === 'tumbleweed' ? `15.${sp[1]}` : `15-SP${sp[1]}`;
  }
  const leap15 = raw.match(/^15\.(\d)$/);
  if (leap15) {
    return product === 'sles' || product === 'sled' || product === 'sle-micro'
      ? `15-SP${leap15[1]}`
      : `15.${leap15[1]}`;
  }
  const major = raw.match(/^(16|15)(?:\.(\d+))?$/);
  if (major) return major[2] != null ? `${major[1]}.${major[2]}` : major[1];
  const micro = raw.match(/^6(?:\.(\d+))?$/);
  if (micro && (product === 'sle-micro' || product == null)) {
    return micro[1] != null ? `6.${micro[1]}` : '6';
  }
  return raw;
}

function servicePackNumber(version) {
  const sp = String(version).match(/^15(?:-SP|\.)(\d)$/i);
  return sp ? Number(sp[1]) : null;
}

export function versionAliases(version, product = null) {
  if (!version) return { exact: [], family: [] };
  const exact = new Set();
  const family = new Set();
  const add = (set, ...values) => values.filter(Boolean).forEach((v) => set.add(String(v).toLowerCase()));

  add(exact, version, version.toLowerCase());

  const spNum = servicePackNumber(version);
  if (spNum != null) {
    add(exact, `15.${spNum}`, `15-sp${spNum}`, `15-SP${spNum}`, `15_sp${spNum}`, `15 sp${spNum}`);
  }

  if (version === '16' || version.startsWith('16.')) {
    add(exact, `/${version}/`, `/leap/${version}`, `/sles/${version}`);
    if (version === '16') {
      add(family, '16.0', '16.1', '/16.0/', '/16.1/', '/leap/16', '/sles/16', 'leap 16', 'sles 16');
    } else {
      add(family, '16', '/leap/16/', '/sles/16/');
      add(exact, `leap-${version.replace('.', '')}`, `leap ${version}`);
    }
  }

  if (version.startsWith('15')) {
    add(exact, `/leap/${version}`);
    if (spNum != null) add(exact, `/sles/15-sp${spNum}`);
  }

  if (product === 'tumbleweed') {
    add(exact, 'tumbleweed');
  }

  return { exact: [...exact], family: [...family].filter((v) => !exact.has(v)) };
}

export function preferredSources(product, version) {
  if (!product) return [];
  const is16 = version === '16' || (version && version.startsWith('16.'));
  switch (product) {
    case 'leap':
      return is16 || !version ? ['leap', 'agama'] : ['leap'];
    case 'tumbleweed':
      return ['tumbleweed', 'agama'];
    case 'agama':
      return ['agama'];
    case 'sles':
    case 'sled':
      return is16 || !version ? ['suse', 'agama'] : ['suse'];
    case 'sle-micro':
      return ['suse'];
    default:
      return [];
  }
}

function conflictPatterns(version, product) {
  const patterns = [];
  if (version === '16' || (version && version.startsWith('16.'))) {
    patterns.push(/\/15(?:\.\d+|[\s._-]*sp[\s._-]*\d)/i, /\/leap\/15/i, /\/sles\/15/i, /15-sp\d/i);
    if (version.startsWith('16.')) {
      const other = version === '16.1' ? '16.0' : version === '16.0' ? '16.1' : null;
      if (other) patterns.push(new RegExp(other.replace('.', '\\.')));
    }
  }
  const spNum = servicePackNumber(version);
  if (spNum != null) {
    patterns.push(/\/16(?:\.\d+)?(?:\/|$)/, /\/leap\/16/i, /\/sles\/16/i);
    for (let n = 1; n <= 6; n += 1) {
      if (n !== spNum) {
        patterns.push(new RegExp(`15[._-](?:sp)?${n}(?!\\d)`, 'i'));
        patterns.push(new RegExp(`15\\.${n}(?!\\d)`));
      }
    }
  }
  if (product === 'tumbleweed') {
    patterns.push(/\/documentation\/leap\/archive\//i, /\/leap\/15/i);
  }
  return patterns;
}

function detectFromText(text) {
  const t = normalizeText(text);
  const found = { products: [], version: null, product: null };
  const addProduct = (id) => {
    if (id && !found.products.includes(id)) found.products.push(id);
    if (!found.product) found.product = id;
  };

  if (/\bagama\b/.test(t)) addProduct('agama');
  if (/\b(?:open\s*suse\s+)?tumbleweed\b/.test(t) || /\bslowroll\b/.test(t)) addProduct('tumbleweed');

  const leapVersion = t.match(/\b(?:open\s*suse\s+)?leap\s+(16(?:\.\d+)?|15(?:\.\d+)?)\b/);
  const opensuse16 = t.match(/\bopen\s*suse\s+(16(?:\.\d+)?)\b/);
  if (leapVersion) {
    addProduct('leap');
    found.version = canonicalizeVersion(leapVersion[1], 'leap');
  } else if (opensuse16) {
    addProduct('leap');
    found.version = canonicalizeVersion(opensuse16[1], 'leap');
  } else if (/\b(?:open\s*suse\s+)?leap\b/.test(t) && !/\bleap micro\b/.test(t)) {
    addProduct('leap');
  }

  const sleSp = t.match(
    /\b(?:sles|sled|sle|suse linux enterprise(?: server| desktop| micro)?)\s*15[\s-]*sp\s*(\d)\b/
  );
  const sleVer = t.match(
    /\b(?:sles|sled|sle|suse linux enterprise(?: server| desktop| micro)?)\s*(16(?:\.\d+)?|15(?:\.\d+)?)\b/
  );
  const bareSp = t.match(/\b15[\s-]*sp\s*(\d)\b/);
  if (/\bsle[\s-]*micro\b/.test(t) || /\bleap micro\b/.test(t)) addProduct('sle-micro');
  if (/\bsled\b/.test(t) || /\bsuse linux enterprise desktop\b/.test(t)) addProduct('sled');

  if (sleSp) {
    addProduct(found.products.includes('sle-micro') ? 'sle-micro' : found.products.includes('sled') ? 'sled' : 'sles');
    found.version = found.version || canonicalizeVersion(`15-SP${sleSp[1]}`, found.product || 'sles');
  } else if (sleVer) {
    addProduct(found.products.includes('sle-micro') ? 'sle-micro' : found.products.includes('sled') ? 'sled' : 'sles');
    found.version = found.version || canonicalizeVersion(sleVer[1], found.product || 'sles');
  } else if (/\b(?:sles|suse linux enterprise(?: server)?)\b/.test(t)) {
    addProduct('sles');
  } else if (bareSp && !found.version) {
    if (!found.product) addProduct('sles');
    found.version = canonicalizeVersion(`15-SP${bareSp[1]}`, found.product || 'sles');
  }

  const osProduct = found.products.find((id) =>
    ['leap', 'tumbleweed', 'sles', 'sled', 'sle-micro'].includes(id)
  );
  if (osProduct) found.product = osProduct;
  return found;
}

function buildIntent(product, version, products) {
  const aliases = versionAliases(version, product);
  const preferred = new Set(preferredSources(product, version));
  for (const extra of products || []) {
    for (const src of preferredSources(extra, version)) preferred.add(src);
  }
  return {
    product,
    version,
    products: [...new Set([product, ...(products || [])].filter(Boolean))],
    preferredSources: [...preferred],
    exactAliases: aliases.exact,
    familyAliases: aliases.family,
    conflictPatterns: conflictPatterns(version, product),
  };
}

/**
 * Combine an optional explicit product/version from the client with whatever
 * the query text mentions. Explicit values win; a missing piece is filled in
 * from the query.
 */
export function parseDocIntent(text = '', explicit = {}) {
  const detected = detectFromText(text);
  const product = normalizeProduct(explicit.product) || detected.product;
  const version = canonicalizeVersion(explicit.version, product) || detected.version;
  const products = [...detected.products];
  if (product && !products.includes(product)) products.unshift(product);
  if (!product && !version) {
    return {
      product: null,
      version: null,
      products: [],
      preferredSources: [],
      exactAliases: [],
      familyAliases: [],
      conflictPatterns: [],
    };
  }
  return buildIntent(product, version, products);
}

export function scoreVersionAffinity(metadata = {}, intent) {
  if (!intent || (!intent.product && !intent.version)) return 0;
  let score = 0;
  const source = metadata.source || '';
  const hay = `${metadata.url || ''} ${metadata.title || ''} ${source}`.toLowerCase();

  if (intent.preferredSources.includes(source)) score += 4;

  if (intent.exactAliases.some((alias) => hay.includes(String(alias).toLowerCase()))) score += 6;
  else if (intent.familyAliases.some((alias) => hay.includes(String(alias).toLowerCase()))) score += 3;

  if (/\/archive\//i.test(hay)) score -= 5;
  if (intent.conflictPatterns.some((pattern) => pattern.test(hay))) score -= 4;

  return score;
}

/** Reorder keyword or semantic hits so the matching product/version comes first. */
export function rerankByVersion(results = [], intent, limit = results.length) {
  if (!intent || (!intent.product && !intent.version)) return results.slice(0, limit);
  const decorated = results.map((result, index) => {
    const affinity = scoreVersionAffinity(result.metadata, intent);
    return { result, affinity, original: result.metadata?.score || 0, index };
  });
  decorated.sort((a, b) => b.affinity - a.affinity || b.original - a.original || a.index - b.index);
  return decorated.slice(0, limit).map(({ result, affinity }) => ({
    ...result,
    metadata: {
      ...result.metadata,
      versionAffinity: affinity,
      score: (result.metadata?.score || 0) + affinity,
    },
  }));
}
