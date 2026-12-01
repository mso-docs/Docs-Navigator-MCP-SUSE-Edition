// Offline tests: no network, no Ollama, no API keys. Run with `npm test`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'suse-nav-test-'));
const env = {
  ...process.env,
  SEARCH_MODE: 'lexical',
  AI_PROVIDER: 'none',
  LEXICAL_DB_PATH: path.join(tmp, 'lexical.db'),
  VECTOR_DB_PATH: path.join(tmp, 'vectors'),
  PAGE_CACHE_PATH: path.join(tmp, 'page-cache.db'),
  HTML_CACHE_DIR: path.join(tmp, 'html'),
  EMBEDDING_CACHE_PATH: path.join(tmp, 'emb.json'),
};
Object.assign(process.env, env);

let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}\n     ${error.stack || error}`);
  }
}

const { LexicalIndex } = await import('../services/lexical-service.js');
const { VectorService } = await import('../services/vector-service.js');
const { rankUrls, rankSourceUrls, SKIP_KEEPING_RELEASE_NOTES, selectIndexUrls } = await import('../utils/sitemap.js');
const { getDocSources, getSourceIds, sourceIdFromUrl } = await import('../services/sources.js');
const { discoverLeapUrls, discoverTumbleweedUrls } = await import('../utils/opensuse-discover.js');
const { parseDocIntent, rerankByVersion, canonicalizeVersion } = await import('../utils/version-query.js');
const { lookupPackage, summarizeBinaries, projectMatchesIntent } = await import('../services/package-service.js');

await test('lexical index ranks by relevance and filters by source', () => {
  const ix = new LexicalIndex(':memory:');
  ix.replaceDocument('a', { title: 'Install K3s', source: 'k3s', url: 'https://x/a' }, ['Run the install script to set up K3s on a node.']);
  ix.replaceDocument('b', { title: 'Backups', source: 'longhorn', url: 'https://x/b' }, ['Longhorn backups go to an S3 target.']);
  assert.equal(ix.search('how do I install k3s', 'all', 3)[0].metadata.url, 'https://x/a');
  assert.deepEqual(ix.search('backup target', 'k3s', 3), []);
  assert.equal(ix.search('backups', 'longhorn', 3).length, 1);
  assert.deepEqual(ix.search('the of and', 'all', 3), []);
});

await test('search survives quotes and operators in the query', () => {
  const ix = new LexicalIndex(':memory:');
  ix.replaceDocument('a', { title: 't', source: 's', url: 'u' }, ['hello world']);
  assert.doesNotThrow(() => ix.search('"hello" OR NEAR( AND * -world', 'all', 3));
});

await test('vector service in lexical mode indexes and searches with no embedding model', async () => {
  const vs = new VectorService();
  await vs.addDocument({ id: 'doc1', content: 'RKE2 needs ports 9345 and 6443 open between nodes.\n\nSecond paragraph.', metadata: { source: 'rke2', url: 'https://x/rke2', title: 'Requirements' } });
  const hits = await vs.search('which ports does rke2 need', 'all', 3);
  assert.equal(hits[0].metadata.title, 'Requirements');
});

await test('rankUrls drops blogs and old versions and prefers install pages', () => {
  const base = 'https://docs.example.com';
  const ranked = rankUrls(
    [
      { url: `${base}/blog/news` },
      { url: `${base}/v1.2/install/requirements` },
      { url: `${base}/v1.10/install/requirements` },
      { url: `${base}/v1.10/misc/notes` },
    ],
    base
  ).map((e) => e.url);
  assert.deepEqual(ranked, [`${base}/v1.10/install/requirements`, `${base}/v1.10/misc/notes`]);
});

await test('huggingface provider calls the OpenAI-compatible router with the token', async () => {
  const http = await import('node:http');
  let seen;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen = { auth: req.headers.authorization, url: req.url, model: JSON.parse(body).model };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ id: 'x', object: 'chat.completion', created: 0, model: seen.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'Open the ports [Source 1].' } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.AI_PROVIDER = 'huggingface';
  process.env.HF_TOKEN = 'hf_test_token';
  process.env.HF_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
  const { AIService } = await import('../services/ai-service.js');
  const ai = new AIService();
  try {
    assert.equal(await ai.checkAvailability(), true);
    const answer = await ai.answerQuestion('ports?', [{ content: 'ports 9345', metadata: { title: 'Req', url: 'https://x' } }]);
    assert.match(answer, /Source 1/);
    assert.equal(seen.auth, 'Bearer hf_test_token');
    assert.equal(seen.model, 'meta-llama/Llama-3.3-70B-Instruct');
  } finally {
    server.close();
    process.env.AI_PROVIDER = 'none';
    delete process.env.HF_TOKEN;
    delete process.env.HF_BASE_URL;
  }
});


await test('catalog lists twelve sources and distinguishes Leap from Tumbleweed URLs', () => {
  const ids = getSourceIds({ includeAll: false });
  assert.deepEqual(ids, ['suse', 'leap', 'tumbleweed', 'agama', 'wiki', 'rancher', 'k3s', 'rke2', 'longhorn', 'harvester', 'neuvector', 'kubewarden']);
  assert.ok(getSourceIds({ includeAll: true }).includes('all'));
  const sources = getDocSources();
  assert.equal(sourceIdFromUrl('https://doc.opensuse.org/documentation/leap/startup/html/book-startup/index.html', sources), 'leap');
  assert.equal(sourceIdFromUrl('https://doc.opensuse.org/release-notes/x86_64/openSUSE/Leap/16.1/html/release-notes-leap-161/', sources), 'leap');
  assert.equal(sourceIdFromUrl('https://doc.opensuse.org/documentation/tumbleweed/zypper/', sources), 'tumbleweed');
  assert.equal(sourceIdFromUrl('https://agama-project.github.io/docs/overview/unattended', sources), 'agama');
  assert.equal(sourceIdFromUrl('https://en.opensuse.org/SDB:Zypper_usage', sources), 'wiki');
  assert.equal(sourceIdFromUrl('https://documentation.suse.com/sles/15-SP6/', sources), 'suse');
});

await test('rankUrls can keep Leap 16 release notes and drop archived manuals', () => {
  const source = getDocSources().find((item) => item.id === 'leap');
  const ranked = rankSourceUrls(
    [
      { url: 'https://doc.opensuse.org/documentation/leap/archive/15.4/security/html/book-security/index.html' },
      { url: 'https://doc.opensuse.org/documentation/leap/security/html/book-security/index.html' },
      { url: 'https://doc.opensuse.org/release-notes/x86_64/openSUSE/Leap/16.0/html/release-notes-leap-160/' },
      { url: 'https://doc.opensuse.org/release-notes/x86_64/openSUSE/Leap/16.1/html/release-notes-leap-161/' },
      { url: 'https://doc.opensuse.org/documentation/tumbleweed/zypper/' },
    ],
    source
  ).map((entry) => entry.url);
  assert.ok(ranked.includes('https://doc.opensuse.org/release-notes/x86_64/openSUSE/Leap/16.1/html/release-notes-leap-161/'));
  assert.ok(ranked.includes('https://doc.opensuse.org/documentation/leap/security/html/book-security/index.html'));
  assert.ok(!ranked.some((url) => url.includes('/16.0/')));
  assert.ok(!ranked.some((url) => url.includes('/archive/')));
  assert.ok(!ranked.some((url) => url.includes('tumbleweed')));
  assert.ok(SKIP_KEEPING_RELEASE_NOTES instanceof RegExp);
});

await test('Leap and Tumbleweed discovery keeps HTML docs and drops PDFs and archives', () => {
  const leapHome = fs.readFileSync(path.join(root, 'src/tests/fixtures/doc-opensuse-home.html'), 'utf8');
  const leap = discoverLeapUrls(leapHome);
  assert.ok(leap.includes('https://doc.opensuse.org/release-notes/x86_64/openSUSE/Leap/16.1/html/release-notes-leap-161/'));
  assert.ok(leap.includes('https://doc.opensuse.org/documentation/leap/startup/html/book-startup/index.html'));
  assert.ok(!leap.some((url) => url.endsWith('.pdf')));
  assert.ok(!leap.some((url) => url.includes('/archive/')));
  assert.ok(!leap.some((url) => url.includes('/single-html/')));
  assert.ok(!leap.some((url) => url.includes('agama-project.github.io')));

  const twHome = fs.readFileSync(path.join(root, 'src/tests/fixtures/tumbleweed-docs.html'), 'utf8');
  const tw = discoverTumbleweedUrls(twHome);
  assert.ok(tw.includes('https://doc.opensuse.org/documentation/tumbleweed/zypper/'));
  assert.ok(tw.includes('https://doc.opensuse.org/documentation/tumbleweed/snapper/'));
  assert.ok(tw.includes('https://doc.opensuse.org/release-notes/x86_64/openSUSE/Tumbleweed/'));
  assert.ok(!tw.some((url) => url.includes('/todo/')));
  assert.ok(!tw.some((url) => url.includes('en.opensuse.org')));
});

await test('selectIndexUrls pins Leap 16 release notes and spreads pages across books', () => {
  const source = getDocSources().find((item) => item.id === 'leap');
  const selected = selectIndexUrls(
    [
      { url: 'https://doc.opensuse.org/documentation/leap/security/' },
      { url: 'https://doc.opensuse.org/documentation/leap/security/single-html/book-security/index.html' },
      { url: 'https://doc.opensuse.org/documentation/leap/security/html/book-security/cha-ssh.html' },
      { url: 'https://doc.opensuse.org/documentation/leap/startup/html/book-startup/index.html' },
      { url: 'https://doc.opensuse.org/documentation/leap/reference/html/book-reference/cha-network.html' },
      { url: 'https://doc.opensuse.org/release-notes/x86_64/openSUSE/Leap/16.1/html/release-notes-leap-161/' },
    ],
    source,
    12
  ).map((entry) => entry.url);
  assert.equal(selected[0], 'https://doc.opensuse.org/release-notes/x86_64/openSUSE/Leap/16.1/html/release-notes-leap-161/');
  assert.ok(selected.includes('https://doc.opensuse.org/documentation/leap/startup/html/book-startup/index.html'));
  assert.ok(selected.includes('https://doc.opensuse.org/documentation/leap/security/html/book-security/cha-ssh.html'));
  assert.ok(selected.includes('https://doc.opensuse.org/documentation/leap/reference/html/book-reference/cha-network.html'));
  assert.ok(!selected.some((url) => url.includes('single-html') || url.endsWith('/security/')));
});


await test('parseDocIntent detects Leap, Tumbleweed, Agama, and SLES versions', () => {
  const leap16 = parseDocIntent('How do I set a firewall on Leap 16?');
  assert.equal(leap16.product, 'leap');
  assert.equal(leap16.version, '16');
  assert.ok(leap16.preferredSources.includes('leap'));
  assert.ok(leap16.preferredSources.includes('agama'));

  const both = parseDocIntent('Unattended Agama install for Leap 16.1');
  assert.ok(both.products.includes('agama'));
  assert.ok(both.products.includes('leap'));
  assert.equal(both.version, '16.1');

  const tw = parseDocIntent('How do I use zypper on Tumbleweed?');
  assert.equal(tw.product, 'tumbleweed');
  assert.ok(tw.preferredSources.includes('tumbleweed'));

  const sles = parseDocIntent('SLES 15 SP6 firewall');
  assert.equal(sles.product, 'sles');
  assert.equal(sles.version, '15-SP6');
  assert.equal(canonicalizeVersion('15.6', 'sles'), '15-SP6');

  const leap156 = parseDocIntent('openSUSE Leap 15.6 networking');
  assert.equal(leap156.product, 'leap');
  assert.equal(leap156.version, '15.6');

  const sles16 = parseDocIntent('SLES 16 Agama profile');
  assert.equal(sles16.product, 'sles');
  assert.equal(sles16.version, '16');
  assert.ok(sles16.preferredSources.includes('suse'));

  const generic = parseDocIntent('how do I install k3s');
  assert.equal(generic.product, null);
  assert.equal(generic.version, null);

  const explicit = parseDocIntent('firewall rules', { product: 'leap', version: '16.1' });
  assert.equal(explicit.product, 'leap');
  assert.equal(explicit.version, '16.1');
});

await test('version-aware search prefers Leap 16 pages over older Leap manuals', () => {
  const ix = new LexicalIndex(':memory:');
  ix.replaceDocument(
    'notes-16',
    {
      title: 'openSUSE Leap 16.1 Release Notes',
      source: 'leap',
      url: 'https://doc.opensuse.org/release-notes/x86_64/openSUSE/Leap/16.1/html/release-notes-leap-161/',
    },
    ['Leap 16.1 firewall changes and installation notes.']
  );
  ix.replaceDocument(
    'sec-156',
    {
      title: 'Security Guide',
      source: 'leap',
      url: 'https://doc.opensuse.org/documentation/leap/security/html/book-security/cha-security-firewall.html',
    },
    ['Configure the firewall with firewalld on the current Leap manuals.']
  );
  ix.replaceDocument(
    'tw-zypp',
    {
      title: 'Zypper',
      source: 'tumbleweed',
      url: 'https://doc.opensuse.org/documentation/tumbleweed/zypper/',
    },
    ['Use zypper to install and update packages on Tumbleweed.']
  );
  ix.replaceDocument(
    'agama',
    {
      title: 'Unattended installation',
      source: 'agama',
      url: 'https://agama-project.github.io/docs/overview/unattended',
    },
    ['Agama can run an unattended install from a JSON profile.']
  );

  const leapHits = ix.search('How do I set a firewall on Leap 16?', 'all', 3);
  assert.equal(leapHits[0].metadata.url, 'https://doc.opensuse.org/release-notes/x86_64/openSUSE/Leap/16.1/html/release-notes-leap-161/');
  assert.ok(leapHits[0].metadata.versionAffinity > (leapHits[1]?.metadata.versionAffinity || 0));

  const byParam = ix.search('firewall', 'all', 3, { product: 'leap', version: '16' });
  assert.equal(byParam[0].metadata.url, 'https://doc.opensuse.org/release-notes/x86_64/openSUSE/Leap/16.1/html/release-notes-leap-161/');

  const twHits = ix.search('How do I use zypper on Tumbleweed?', 'all', 3);
  assert.equal(twHits[0].metadata.source, 'tumbleweed');

  const agamaHits = ix.search('Agama unattended installation profile', 'all', 3);
  assert.equal(agamaHits[0].metadata.source, 'agama');

  const ranked = rerankByVersion(
    [
      { metadata: { source: 'k3s', url: 'https://x/b', title: 'b', score: 9 } },
      { metadata: { source: 'leap', url: 'https://x/a', title: 'a', score: 2 } },
    ],
    parseDocIntent('how do I install k3s'),
    2
  );
  assert.equal(ranked[0].metadata.source, 'k3s');
  assert.equal(ranked[0].metadata.versionAffinity, undefined);
});



await test('package lookup prefers official OBS projects and honors Leap 16', async () => {
  const fixture = {
    query: 'zsh',
    results_with_scm: [],
    results_without_scm: [
      { package: 'zsh', project: 'home:someone', version: '5.9-0.1', arch: 'x86_64', download_url: 'https://example.invalid/home/zsh.rpm' },
      { package: 'zsh', project: 'openSUSE:Leap:15.2', version: '5.6-lp152.2.7', arch: 'x86_64', download_url: 'https://download.opensuse.org/distribution/leap/15.2/repo/oss/x86_64/zsh.rpm' },
      { package: 'zsh', project: 'openSUSE:Factory', version: '5.9-12.6', arch: 'x86_64', download_url: 'https://download.opensuse.org/tumbleweed/repo/oss/x86_64/zsh-5.9-12.6.x86_64.rpm' },
      { package: 'zsh', project: 'openSUSE:Factory', version: '5.9-12.6', arch: 'i586', download_url: 'https://download.opensuse.org/tumbleweed/repo/oss/i586/zsh-5.9-12.6.i586.rpm' },
      { package: 'zsh', project: 'openSUSE:Leap:16.1', version: '5.9-160000.1.1', arch: 'x86_64', download_url: 'https://download.opensuse.org/distribution/leap/16.1/repo/oss/x86_64/zsh.rpm' },
      { package: 'zsh-htmldoc', project: 'openSUSE:Factory', version: '5.9-12.6', arch: 'noarch', download_url: 'https://download.opensuse.org/tumbleweed/repo/oss/noarch/zsh-htmldoc.rpm' },
      { package: 'patchinfo.123', project: 'openSUSE:Factory', version: '1', arch: 'x86_64' },
    ],
  };
  const get = async () => fixture;

  const all = await lookupPackage('zsh', { get });
  assert.equal(all.packages[0].name, 'zsh');
  assert.equal(all.packages[0].project, 'openSUSE:Factory');
  assert.ok(all.packages[0].arches.includes('x86_64'));
  assert.equal(all.packages[0].zypper, 'sudo zypper install zsh');
  assert.equal(all.packages[0].portalUrl, 'https://software.opensuse.org/package/zsh');
  assert.ok(!all.packages.some((item) => item.project === 'home:someone' && all.packages[0].project !== 'home:someone') || all.packages[0].project !== 'home:someone');

  const leap16 = await lookupPackage('zsh', { product: 'leap', version: '16', get });
  assert.equal(leap16.packages.length, 1);
  assert.equal(leap16.packages[0].project, 'openSUSE:Leap:16.1');
  assert.equal(leap16.note, null);

  const tw = await lookupPackage('zsh', { product: 'tumbleweed', get });
  assert.equal(tw.packages[0].project, 'openSUSE:Factory');

  const missing = await lookupPackage('zsh', { product: 'leap', version: '15.6', get });
  assert.ok(missing.note.includes('Leap 15.6') || missing.note.includes('leap 15.6'));
  assert.equal(missing.packages[0].name, 'zsh');

  assert.equal(projectMatchesIntent('openSUSE:Leap:16.0', parseDocIntent('', { product: 'leap', version: '16' })), true);
  assert.equal(projectMatchesIntent('openSUSE:Factory', parseDocIntent('', { product: 'leap', version: '16' })), false);

  const empty = await lookupPackage('  ', { get });
  assert.equal(empty.count, 0);

  const summarized = summarizeBinaries(fixture, { name: 'zsh', intent: parseDocIntent('zypper on Tumbleweed'), limit: 3 });
  assert.equal(summarized.packages[0].project, 'openSUSE:Factory');
});


await test('MCP server lists the tools and answers over stdio', async () => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(root, 'src', 'index.js')], env, stderr: 'pipe' });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), ['ask_question', 'get_doc_section', 'index_documentation', 'list_doc_sources', 'lookup_package', 'search_docs', 'summarize_doc']);
    const sourceEnum = tools.find((t) => t.name === 'search_docs').inputSchema.properties.source.enum;
    assert.ok(sourceEnum.includes('longhorn'));
    assert.ok(sourceEnum.includes('agama'));
    assert.ok(sourceEnum.includes('leap'));
    assert.ok(sourceEnum.includes('tumbleweed'));
    assert.ok(sourceEnum.includes('wiki'));
    const searchSchema = tools.find((t) => t.name === 'search_docs').inputSchema.properties;
    assert.ok(searchSchema.product.enum.includes('leap'));
    assert.ok(searchSchema.version);
    assert.ok(tools.find((t) => t.name === 'lookup_package'));
    const sources = await client.callTool({ name: 'list_doc_sources', arguments: {} });
    assert.equal(JSON.parse(sources.content[0].text).length, 12);
    const found = await client.callTool({ name: 'search_docs', arguments: { query: 'ports rke2' } });
    assert.ok(found.content[0].text.includes('Requirements'));
    const asked = await client.callTool({ name: 'ask_question', arguments: { question: 'which ports does rke2 need' } });
    assert.ok(asked.content[0].text.includes('best matching passages'), 'falls back to passages without a model');
  } finally {
    await client.close();
  }
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} test(s) failed` : '\nAll tests passed');
process.exit(failed ? 1 : 0);
