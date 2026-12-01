/**
 * Catalog of documentation sources for Docs Navigator MCP — SUSE Edition.
 * Independent community project, not an official SUSE product.
 */

const DOC_OPENSUSE = 'https://doc.opensuse.org';

function envUrl(name, fallback) {
  const value = process.env[name];
  return (value || fallback).replace(/\/$/, '');
}

/** Curated openSUSE Wiki pages (the full wiki is too large to index blindly). */
export const WIKI_SEED_PATHS = [
  '/Portal:Documentation',
  '/Portal:Leap',
  '/Portal:Tumbleweed',
  '/Portal:Installation',
  '/SDB:Zypper_usage',
  '/SDB:Add_package_repositories',
  '/SDB:System_upgrade',
  '/SDB:Live_USB_stick',
  '/Package_management',
  '/YaST_Software_Management',
  '/Snapper',
  '/SDB:NVIDIA_drivers',
  '/openSUSE:Tumbleweed_installation',
  '/openSUSE:Leap_installation',
  '/Portal:Zypper',
];

export function getDocSources() {
  const suseBase = envUrl('SUSE_DOCS_BASE_URL', 'https://documentation.suse.com');
  const leapBase = envUrl('LEAP_DOCS_BASE_URL', DOC_OPENSUSE);
  const tumbleweedBase = envUrl('TUMBLEWEED_DOCS_BASE_URL', DOC_OPENSUSE);
  const agamaBase = envUrl('AGAMA_DOCS_URL', 'https://agama-project.github.io/docs');
  const wikiBase = envUrl('OPENSUSE_WIKI_URL', 'https://en.opensuse.org');

  return [
    {
      id: 'suse',
      name: 'SUSE Documentation',
      baseUrl: suseBase,
      pageLimit: 50,
      fallbackUrls: [`${suseBase}/sles/15-SP5/`, `${suseBase}/sle-micro/5.5/`],
    },
    {
      id: 'leap',
      name: 'openSUSE Leap Documentation',
      baseUrl: leapBase,
      prefixes: [
        `${leapBase}/documentation/leap`,
        `${leapBase}/release-notes/x86_64/openSUSE/Leap`,
      ],
      exclude: ['/archive/'],
      keepReleaseNotes: true,
      discover: 'leap',
      pageLimit: 50,
      fallbackUrls: [
        `${leapBase}/release-notes/x86_64/openSUSE/Leap/16.1/html/release-notes-leap-161/`,
        `${leapBase}/release-notes/x86_64/openSUSE/Leap/16.0/html/release-notes-leap-160/`,
        `${leapBase}/documentation/leap/startup/html/book-startup/index.html`,
        `${leapBase}/documentation/leap/reference/html/book-reference/index.html`,
        `${leapBase}/documentation/leap/security/html/book-security/index.html`,
        `${leapBase}/documentation/leap/tuning/html/book-tuning/index.html`,
        `${leapBase}/documentation/leap/virtualization/html/book-virtualization/index.html`,
        `${leapBase}/documentation/leap/autoyast/html/book-autoyast/index.html`,
        `${leapBase}/documentation/leap/gnome-user/html/book-gnome-user/index.html`,
      ],
    },
    {
      id: 'tumbleweed',
      name: 'openSUSE Tumbleweed Documentation',
      baseUrl: tumbleweedBase,
      prefixes: [
        `${tumbleweedBase}/documentation/tumbleweed`,
        `${tumbleweedBase}/release-notes/x86_64/openSUSE/Tumbleweed`,
      ],
      keepReleaseNotes: true,
      discover: 'tumbleweed',
      pageLimit: 40,
      fallbackUrls: [
        `${tumbleweedBase}/documentation/tumbleweed/`,
        `${tumbleweedBase}/documentation/tumbleweed/pick_an_image/`,
        `${tumbleweedBase}/documentation/tumbleweed/image_choice/`,
        `${tumbleweedBase}/documentation/tumbleweed/yast_installer/`,
        `${tumbleweedBase}/documentation/tumbleweed/zypper/`,
        `${tumbleweedBase}/documentation/tumbleweed/updating_upgrading_reverting/`,
        `${tumbleweedBase}/documentation/tumbleweed/snapper/`,
        `${tumbleweedBase}/documentation/tumbleweed/safety_usability/`,
        `${tumbleweedBase}/release-notes/x86_64/openSUSE/Tumbleweed/`,
      ],
    },
    {
      id: 'agama',
      name: 'Agama Installer Documentation',
      baseUrl: agamaBase,
      prefixes: [agamaBase],
      pageLimit: 50,
      fallbackUrls: [
        `${agamaBase}/overview`,
        `${agamaBase}/overview/webui`,
        `${agamaBase}/overview/unattended`,
        `${agamaBase}/overview/cli`,
        `${agamaBase}/overview/remote`,
        `${agamaBase}/user`,
        `${agamaBase}/user/profile`,
        `${agamaBase}/user/guides/storage`,
        `${agamaBase}/user/guides/network`,
        `${agamaBase}/user/reference/boot_options`,
      ],
    },
    {
      id: 'wiki',
      name: 'openSUSE Wiki',
      baseUrl: wikiBase,
      prefixes: [`${wikiBase}/`],
      discover: 'wiki',
      skipSitemap: true,
      pageLimit: 30,
      fallbackUrls: WIKI_SEED_PATHS.map((path) => `${wikiBase}${path}`),
    },
    {
      id: 'rancher',
      name: 'Rancher Documentation',
      baseUrl: envUrl('RANCHER_DOCS_URL', 'https://ranchermanager.docs.rancher.com'),
      fallbackUrls: [
        `${envUrl('RANCHER_DOCS_URL', 'https://ranchermanager.docs.rancher.com')}/getting-started/overview`,
        `${envUrl('RANCHER_DOCS_URL', 'https://ranchermanager.docs.rancher.com')}/how-to-guides/new-user-guides/kubernetes-clusters-in-rancher-setup/launch-kubernetes-with-rancher`,
      ],
    },
    {
      id: 'k3s',
      name: 'K3s Documentation',
      baseUrl: envUrl('K3S_DOCS_URL', 'https://docs.k3s.io'),
      fallbackUrls: [
        `${envUrl('K3S_DOCS_URL', 'https://docs.k3s.io')}/`,
        `${envUrl('K3S_DOCS_URL', 'https://docs.k3s.io')}/installation`,
        `${envUrl('K3S_DOCS_URL', 'https://docs.k3s.io')}/architecture`,
      ],
    },
    {
      id: 'rke2',
      name: 'RKE2 Documentation',
      baseUrl: envUrl('RKE2_DOCS_URL', 'https://docs.rke2.io'),
      fallbackUrls: [
        `${envUrl('RKE2_DOCS_URL', 'https://docs.rke2.io')}/install/quickstart`,
        `${envUrl('RKE2_DOCS_URL', 'https://docs.rke2.io')}/install/configuration`,
        `${envUrl('RKE2_DOCS_URL', 'https://docs.rke2.io')}/architecture`,
        `${envUrl('RKE2_DOCS_URL', 'https://docs.rke2.io')}/advanced`,
      ],
    },
    {
      id: 'longhorn',
      name: 'Longhorn Documentation',
      baseUrl: envUrl('LONGHORN_DOCS_URL', 'https://longhorn.io/docs'),
      fallbackUrls: [
        `${envUrl('LONGHORN_DOCS_URL', 'https://longhorn.io/docs')}/latest/`,
        `${envUrl('LONGHORN_DOCS_URL', 'https://longhorn.io/docs')}/latest/deploy/install/`,
        `${envUrl('LONGHORN_DOCS_URL', 'https://longhorn.io/docs')}/latest/concepts/`,
        `${envUrl('LONGHORN_DOCS_URL', 'https://longhorn.io/docs')}/latest/best-practices/`,
      ],
    },
    {
      id: 'harvester',
      name: 'Harvester Documentation',
      baseUrl: envUrl('HARVESTER_DOCS_URL', 'https://docs.harvesterhci.io'),
      fallbackUrls: [
        `${envUrl('HARVESTER_DOCS_URL', 'https://docs.harvesterhci.io')}/v1.3/`,
        `${envUrl('HARVESTER_DOCS_URL', 'https://docs.harvesterhci.io')}/v1.3/install/requirements`,
        `${envUrl('HARVESTER_DOCS_URL', 'https://docs.harvesterhci.io')}/v1.3/vm/create-vm`,
      ],
    },
    {
      id: 'neuvector',
      name: 'NeuVector Documentation',
      baseUrl: envUrl('NEUVECTOR_DOCS_URL', 'https://open-docs.neuvector.com'),
      fallbackUrls: [
        `${envUrl('NEUVECTOR_DOCS_URL', 'https://open-docs.neuvector.com')}/basics/overview`,
        `${envUrl('NEUVECTOR_DOCS_URL', 'https://open-docs.neuvector.com')}/deploying/kubernetes`,
        `${envUrl('NEUVECTOR_DOCS_URL', 'https://open-docs.neuvector.com')}/navigation/multicluster`,
      ],
    },
    {
      id: 'kubewarden',
      name: 'Kubewarden Documentation',
      baseUrl: envUrl('KUBEWARDEN_DOCS_URL', 'https://docs.kubewarden.io'),
      fallbackUrls: [
        `${envUrl('KUBEWARDEN_DOCS_URL', 'https://docs.kubewarden.io')}/quick-start`,
        `${envUrl('KUBEWARDEN_DOCS_URL', 'https://docs.kubewarden.io')}/writing-policies/`,
        `${envUrl('KUBEWARDEN_DOCS_URL', 'https://docs.kubewarden.io')}/operator-manual/`,
      ],
    },
  ];
}

/** Source ids plus the "all" search/index target used by MCP tools. */
export function getSourceIds({ includeAll = true } = {}) {
  const ids = getDocSources().map((source) => source.id);
  return includeAll ? [...ids, 'all'] : ids;
}

/** Longest-prefix match so Leap and Tumbleweed can share doc.opensuse.org. */
export function sourceIdFromUrl(url, sources = getDocSources()) {
  let best = null;
  let bestLen = -1;
  for (const source of sources) {
    const prefixes = source.prefixes || [source.baseUrl];
    for (const prefix of prefixes) {
      if (url.startsWith(prefix) && prefix.length > bestLen) {
        best = source.id;
        bestLen = prefix.length;
      }
    }
  }
  return best;
}
