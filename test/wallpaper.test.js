import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import http from 'node:http';
import { getEventListeners } from 'node:events';
import { discoverWorkshopRoots, libraryPaths, scanLibrary } from '../src/library.js';
import { createWallpaperServer, parseRange } from '../src/server.js';
import { isWorkbench, injectionSource, watchWorkbenches } from '../src/cdp.js';
import { QuotaForceRefreshGuard, createUsageService, discoverAntigravity, callAntigravity, normalizeQuota } from '../src/usage.js';

test('QuotaForceRefreshGuard reserves a global 60s cooldown, including failed attempts', () => {
  let now = 0;
  const guard = new QuotaForceRefreshGuard({ now: () => now, cooldownMs: 1 });
  assert.equal(guard.cooldownMs, 60_000);
  assert.equal(guard.prepare({ forceRefresh: true }).body.forceRefresh, true);
  const downgraded = guard.prepare({ forceRefresh: true });
  assert.equal(downgraded.body.forceRefresh, false);
  assert.equal(downgraded.downgraded, true);
  assert.equal(downgraded.remainingMs, 60_000);
  const cached = { groups: [] };
  guard.recordSuccess(cached);
  now = 59_999;
  assert.equal(guard.prepare({ forceRefresh: true }).result, cached);
  assert.equal(guard.prepare({ forceRefresh: true }).action, 'cached');
  assert.equal(guard.prepare({}).body.forceRefresh, false);
  now = 60_000;
  assert.equal(guard.prepare({ forceRefresh: true }).body.forceRefresh, true);
  assert.equal(guard.remainingMs, 60_000);
});

test('Windows discovery associates local listeners with Antigravity CSRF command lines', async () => {
  const endpoints = await discoverAntigravity({ platform: 'win32', run: async command => ({ stdout: command === 'powershell.exe'
    ? JSON.stringify([{ ProcessId: 42, CommandLine: 'language_server_windows_x64.exe --csrf_token="local-secret" --hub-port=54321' }, { ProcessId: 43, CommandLine: 'agy.exe --hub' }])
    : '  TCP    127.0.0.1:54322    0.0.0.0:0    LISTENING    42\n  TCP    127.0.0.1:55555    0.0.0.0:0    LISTENING    99\n' }) });
  assert.deepEqual(endpoints, [{ port: 54321, csrf: 'local-secret' }, { port: 54322, csrf: 'local-secret' }]);
  assert.deepEqual(await discoverAntigravity({ platform: 'unsupported' }), []);
});

test('quota normalization keeps model families paired and missing values unknown', () => {
  const quota = normalizeQuota({ response: { groups: [
    { displayName: 'Partial', buckets: [{ window: '5h', remainingFraction: null }] },
    { displayName: 'Complete', buckets: [{ bucketId: 'gemini-5h', remainingFraction: 0.72, resetTime: '2026-12-01T00:00:00Z' }, { window: 'QUOTA_WINDOW_WEEKLY', remaining: { remainingFraction: '0.81' } }] },
  ] } });
  assert.equal(quota.fiveHour.remaining, 0.72);
  assert.equal(quota.weekly.remaining, 0.81);
  assert.equal(quota.groups[0].fiveHour.available, false);
  assert.equal(quota.groups[0].fiveHour.remaining, null);
});

test('usage RPC metadata pagination, latest conversation, delta TPS, idle speed and guarded force', async () => {
  let now = 1_000_000, output = 100, requestId = 'r1';
  const calls = [];
  const guard = new QuotaForceRefreshGuard({ now: () => now });
  const service = createUsageService({ now: () => now, guard, discover: async () => [{ port: 1, csrf: 'secret' }], rpc: async (_, method, body) => {
    calls.push({ method, body });
    if (method === 'GetUserStatus') return {};
    if (method === 'RetrieveUserQuotaSummary') return { buckets: [{ window: '5h', remainingFraction: 0.72 }, { window: 'weekly', remainingFraction: 0.81 }] };
    if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: { old: { lastModifiedTime: { seconds: '1' } }, latest: { lastModifiedTime: { seconds: '2' } } } };
    assert.equal(method, 'GetCascadeTrajectoryGeneratorMetadata');
    assert.equal(body.cascadeId, 'latest');
    assert.equal(body.includeMessages, false);
    if (body.generatorMetadataOffset === 0) return { numTotalGeneratorMetadata: 3, generatorMetadata: [
      { chatModel: { usage: { inputTokens: '1000', cacheReadTokens: '4000', cacheWriteTokens: '500', outputTokens: '50' }, streamingDuration: '1s' } },
      { chatModel: { usage: { responseId: 'micro-tool', outputTokens: '600' }, streamingDuration: '0.15s' } },
    ] };
    assert.equal(body.generatorMetadataOffset, 2);
    return { numTotalGeneratorMetadata: 3, contextWindowUsage: { estimatedTokensUsed: '194560' }, generatorMetadata: [{ chatModel: { usage: { responseId: requestId, inputTokens: '500', cacheReadTokens: '2000', outputTokens: String(output) }, streamingDuration: { seconds: '2' } } }] };
  } });
  const first = await service.getUsage({ force: true });
  assert.equal(first.available, true);
  assert.equal(first.refresh.throttled, false);
  assert.equal(first.refresh.remainingMs, 60_000);
  assert.equal(first.context.ratio, 0.38);
  assert.equal(first.context.inputTokens, 8000);
  assert.equal(first.context.outputTokens, 750);
  assert.equal(first.context.cachedTokens, 6000);
  assert.equal(first.context.cacheHitRate, 0.75);
  assert.equal(first.tps.live, 0);
  assert.equal(first.tps.average, 50, 'short tool-call frame is excluded from average TPS');
  now += 2000; output += 125;
  const live = await service.getUsage({ force: true });
  assert.equal(live.refresh.throttled, true);
  assert.equal(live.tps.live, 62.5);
  assert.equal(live.tps.generating, true);
  assert.equal(calls.filter(c => c.method === 'RetrieveUserQuotaSummary').length, 1);
  now += 2000;
  const idle = await service.getUsage();
  assert.equal(idle.tps.live, 0);
  assert.equal(idle.tps.recent, 112.5);
  now += 2000; requestId = 'r2'; output = 9999;
  assert.equal((await service.getUsage()).tps.live, 0, 'new request must not count historical output as a burst');
  now += 54_000;
  await service.getUsage({ force: true });
  assert.equal(calls.filter(c => c.method === 'RetrieveUserQuotaSummary' && c.body.forceRefresh).length, 2);
});

test('renderer usage fallback normalizes read-only RPC data and enforces its 60s force cooldown', async () => {
  const uuid = '123e4567-e89b-12d3-a456-426614174000';
  let now = 100_000;
  const calls = [];
  const sandbox = { window: null, Date, document: { querySelector: () => null }, location: { pathname: `/c/${uuid}` } };
  sandbox.window = sandbox;
  sandbox.__agPrismRendererRpc = async ({ method, ...params }) => {
    calls.push({ method, params });
    if (method === 'RetrieveUserQuotaSummary') return { ok: true, data: { response: { groups: [{ displayName: 'Gemini', buckets: [
      { window: '5h', remainingFraction: .7, resetTime: { seconds: 200 } }, { window: 'weekly', remainingFraction: .8 },
    ] }] } } };
    if (method === 'GetAllCascadeTrajectories') return { ok: true, data: { trajectorySummaries: {
      [uuid]: { lastModifiedTime: { seconds: 99 }, contextWindowUsage: { estimatedTokensUsed: 128000, maxContextTokens: 256000 } },
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa': { lastModifiedTime: { seconds: 100 } },
    } } };
    if (method === 'GetCascadeTrajectory') return { ok: true, data: { contextWindowUsage: { estimatedTokensUsed: 128000, maxContextTokens: 256000 }, trajectory: { generatorMetadata: [
      { chatModel: { modelDisplayName: 'Gemini 3', streamingDuration: '2s', usage: { responseId: 'r1', inputTokens: '1000', cacheReadTokens: '400', outputTokens: '60' } } },
    ] } } };
    throw new Error(`Unexpected RPC ${method}`);
  };
  vm.runInNewContext(await readFile(new URL('../src/renderer-usage.js', import.meta.url), 'utf8'), sandbox);
  const read = () => sandbox.__agWallpaperRendererUsage({ now: () => now });
  const result = await read();
  assert.equal(result.available, true, result.reason); assert.equal(result.source, 'renderer');
  assert.equal(result.modelName, 'Gemini 3');
  assert.equal(result.quota.fiveHour.remaining, .7); assert.equal(result.quota.weekly.remaining, .8);
  assert.equal(result.context.used, 128000); assert.equal(result.context.capacity, 256000); assert.equal(result.context.ratio, .5);
  assert.equal(result.context.inputTokens, 1400); assert.equal(result.context.cachedTokens, 400); assert.equal(result.context.cacheHitRate, 400 / 1400);
  assert.equal(result.tps.recent, 30); assert.equal(calls.at(-1).params.cascadeId, uuid, 'current URL conversation wins over a newer summary');
  await read();
  const forced = await sandbox.__agWallpaperRendererUsage({ force: true, now: () => now });
  assert.equal(forced.refresh.remainingMs, 60_000);
  const callCount = calls.length;
  const blocked = await sandbox.__agWallpaperRendererUsage({ force: true, now: () => now + 1 });
  assert.equal(blocked.refresh.throttled, true); assert.equal(blocked.refresh.remainingMs, 59_999);
  assert.equal(calls.length, callCount, 'cooldown blocks the force RPC');
  now += 60_000;
  const allowed = await sandbox.__agWallpaperRendererUsage({ force: true, now: () => now });
  assert.equal(allowed.refresh.throttled, false);
  assert.deepEqual([...new Set(calls.map(call => call.method))].sort(), ['GetAllCascadeTrajectories', 'GetCascadeTrajectory', 'RetrieveUserQuotaSummary']);
});

test('renderer usage discovers Antigravity LS client from React Fiber and normalizes protobuf-es values', async () => {
  const uuid = '123e4567-e89b-12d3-a456-426614174000';
  const calls = [];
  const ls = {
    async retrieveUserQuotaSummary(options) {
      calls.push(['quota', options]);
      return { response: { groups: [{ displayName: 'Gemini Models', buckets: [
        { bucketId: 'gemini-5h', remaining: { case: 'remainingFraction', value: .735 }, resetTime: { seconds: 1_800_000_000n, nanos: 500_000_000 } },
        { bucketId: 'gemini-weekly', remaining: { case: 'remainingFraction', value: .62 }, resetTime: { seconds: '1800003600', nanos: 0 } },
      ] }] } };
    },
    async getCascadeTrajectory(params) {
      calls.push(['trajectory', params]);
      return { trajectory: { generatorMetadata: [{ metadata: { case: 'chatModel', value: {
        responseModel: 'Gemini Pro', streamingDuration: { seconds: 2n, nanos: 500_000_000 },
        usage: { responseId: 'r1', inputTokens: 1000n, outputTokens: '80', cacheReadTokens: 400n, cacheWriteTokens: 20n },
        chatStartMetadata: { contextWindowMetadata: { estimatedTokensUsed: 240200n, maxContextTokens: 512000n,
          tokenBreakdown: { groups: [{ name: 'System Prompt', numTokens: 40n }, { name: 'Conversation', numTokens: 180n }, { name: 'Tools', numTokens: '20' }] } } },
      } } }] } };
    },
  };
  const root = { __reactContainer$fiber: { child: { memoizedProps: { value: ls } } } };
  const sandbox = { window: null, Date, location: { pathname: `/c/${uuid}` }, document: {
    getElementById: () => root, body: root, querySelector: selector => selector === '[data-testid="model-selector-trigger"]' ? { textContent: 'Gemini 3.1' } : null,
  } };
  sandbox.window = sandbox;
  vm.runInNewContext(await readFile(new URL('../src/renderer-usage.js', import.meta.url), 'utf8'), sandbox);
  const result = await sandbox.__agWallpaperRendererUsage();
  assert.equal(result.available, true);
  assert.equal(result.modelName, 'Gemini 3.1');
  assert.equal(result.quota.fiveHour.remaining, .735);
  assert.equal(result.quota.fiveHour.resetAt, new Date(1_800_000_000_500).toISOString());
  assert.equal(result.context.used, 240200);
  assert.equal(result.context.capacity, 512000);
  assert.deepEqual(JSON.parse(JSON.stringify(result.context.breakdown)), [
    { name: 'System Prompt', numTokens: 40 }, { name: 'Conversation', numTokens: 180 }, { name: 'Tools', numTokens: 20 },
  ]);
  assert.equal(calls[0][0], 'quota'); assert.equal(Object.keys(calls[0][1]).length, 0);
  assert.equal(calls[1][0], 'trajectory'); assert.equal(calls[1][1].cascadeId, uuid);
  const forced = await sandbox.__agWallpaperRendererUsage({ force: true });
  assert.equal(forced.refresh.remainingMs, 60_000);
  assert.equal(calls[2][0], 'quota'); assert.equal(calls[2][1].forceRefresh, true);
});

test('local Connect JSON transport, usage endpoints, degraded mode, settings restart and single bundle', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'ag-usage-test-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const rpcServer = http.createServer(async (req, res) => {
    assert.equal(req.url, '/exa.language_server_pb.LanguageServerService/GetUserStatus');
    assert.equal(req.headers['x-codeium-csrf-token'], 'local-only');
    assert.equal(req.headers['connect-protocol-version'], '1');
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString()), {});
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
  });
  await new Promise(resolve => rpcServer.listen(0, '127.0.0.1', resolve));
  t.after(() => { rpcServer.closeAllConnections(); rpcServer.close(); });
  assert.deepEqual(await callAntigravity({ port: rpcServer.address().port, csrf: 'local-only' }, 'GetUserStatus', {}), { ok: true });
  const usage = createUsageService({ discover: async () => { throw new Error('Host unavailable'); } });
  const settingsFile = path.join(temp, 'settings.json');
  const library = { wallpapers: [], counts: {}, customDirs: [] };
  const options = { port: 0, customDir: path.join(temp, 'custom'), settingsFile, usage };
  const { server, baseUrl, client } = await createWallpaperServer(library, options);
  t.after(() => { server.closeAllConnections(); server.close(); });
  const demoResponse = await fetch(`${baseUrl}/api/usage?demo=1`);
  assert.equal(demoResponse.status, 200);
  const demo = await demoResponse.json();
  assert.equal(demo.available, true); assert.equal(demo.demo, true);
  assert.ok(Math.abs(demo.context.ratio - 0.38) < 0.01);
  assert.ok(demo.tps.live > 50 && demo.tps.live < 75);
  assert.equal(demo.context.cacheHitRate, 0.84);
  assert.equal(demo.context.capacity, 512000);
  const offlineResponse = await fetch(`${baseUrl}/api/usage?force=1`);
  assert.equal(offlineResponse.status, 200);
  const offline = await offlineResponse.json();
  assert.equal(offline.available, false); assert.equal(typeof offline.reason, 'string');
  assert.equal(offline.context.ratio, null); assert.equal(offline.quota.fiveHour.remaining, null);
  assert.equal(offline.tps.generating, false); assert.equal(offline.tps.live, 0);
  assert.equal(typeof offline.refresh.remainingMs, 'number');
  const defaults = { showUsage: true, showMascots: true, adaptiveTint: true, opticalComposer: true, facetedSurfaces: true, codeEnhance: true, convOverlay: 0.22, composerAura: true, mascotAnchor: 'composer-right', mascotPosition: null, habitatProp: 'auto' };
  const toggles = { showUsage: false, showMascots: false, adaptiveTint: false };
  assert.deepEqual(await (await fetch(`${baseUrl}/api/settings`)).json(), defaults);
  const save = body => fetch(`${baseUrl}/api/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  const positioned = { ...toggles, opticalComposer: false, facetedSurfaces: false, codeEnhance: false, convOverlay: 0.22, composerAura: true, mascotAnchor: 'custom', mascotPosition: { x: 0.23, y: 0.91 }, habitatProp: 'vinyl' };
  assert.deepEqual(await save(positioned), positioned);
  assert.deepEqual(await save({ showUsage: 'true', showMascots: null, adaptiveTint: 1, opticalComposer: 'false', facetedSurfaces: 'false', codeEnhance: 'false', convOverlay: 'bad', composerAura: 1, mascotAnchor: 'invalid', mascotPosition: { x: -4, y: 2 }, habitatProp: 'bogus' }), { ...toggles, opticalComposer: false, facetedSurfaces: false, codeEnhance: false, convOverlay: 0.22, composerAura: true, mascotAnchor: 'custom', mascotPosition: { x: 0, y: 1 }, habitatProp: 'vinyl' });
  for (const habitatProp of ['auto', 'lamp', 'candle', 'starjar', 'coffee', 'cactus', 'books', 'vinyl']) assert.equal((await save({ habitatProp })).habitatProp, habitatProp);
  const sanitized = { ...toggles, opticalComposer: false, facetedSurfaces: false, codeEnhance: false, convOverlay: 0.22, composerAura: true, mascotAnchor: 'custom', mascotPosition: { x: 0, y: 1 }, habitatProp: 'vinyl' };
  assert.deepEqual(JSON.parse(await readFile(settingsFile, 'utf8')), sanitized);
  const restored = await createWallpaperServer(library, options);
  t.after(() => { restored.server.closeAllConnections(); restored.server.close(); });
  assert.deepEqual(await (await fetch(`${restored.baseUrl}/api/settings`)).json(), sanitized);
  const stacked = { clawd: { x: .72, stackedOn: null }, cat: { x: .72, stackedOn: 'clawd' } };
  assert.deepEqual((await save({ mascotPosition: stacked })).mascotPosition, stacked);
  const clamped = await save({ mascotPosition: { clawd: { x: -2, stackedOn: 'cat' }, cat: { x: 4, stackedOn: 'clawd' } } });
  assert.deepEqual(clamped.mascotPosition, { clawd: { x: 0, stackedOn: null }, cat: { x: 1, stackedOn: null } });
  assert.deepEqual((await save({ mascotPosition: { clawd: { x: 'invalid' }, cat: { x: .2 } } })).mascotPosition, clamped.mascotPosition);
  const bundle = await (await fetch(`${baseUrl}/client.js`)).text();
  assert.equal(bundle, client);
  assert.ok(bundle.includes('__agWallpaperInstall') && bundle.includes('__agWallpaperWidgets'));
  assert.ok(bundle.includes('__agWallpaperRendererUsage'));
  assert.doesNotThrow(() => new Function(injectionSource(bundle, { baseUrl, wallpapers: [] })));
});

test('widget lifecycle stops timers on pause/hidden and removes observers, listeners and tint on destroy', async () => {
  const timers = new Map(), observers = [], elements = [];
  const persistedMascots = [];
  let nextTimer = 0, playing = true, now = 100_000;
  class Element extends EventTarget {
    constructor(tag = 'div') {
      super(); this.tagName = tag.toUpperCase(); this.children = []; this.hidden = false; this.dataset = {}; this.offsetWidth = tag === 'div' ? 138 : 66; this.offsetHeight = 66; this.parentElement = null;
      this.style = { setProperty(key, value) { this[key] = value; }, getPropertyValue(key) { return this[key] || ''; }, removeProperty(key) { delete this[key]; } };
      this.classList = { toggle: (name, force) => { const names = new Set(String(this.className || '').split(/\s+/).filter(Boolean)); if (force === undefined ? !names.has(name) : force) names.add(name); else names.delete(name); this.className = [...names].join(' '); return names.has(name); },
        add: name => { const names = new Set(String(this.className || '').split(/\s+/).filter(Boolean)); names.add(name); this.className = [...names].join(' '); },
        remove: name => { const names = new Set(String(this.className || '').split(/\s+/).filter(Boolean)); names.delete(name); this.className = [...names].join(' '); },
        contains: name => String(this.className || '').split(/\s+/).includes(name) }; this.attributes = new Map();
      elements.push(this);
    }
    append(...children) { for (const child of children) { if (child.parentElement) child.remove(); this.children.push(child); child.parentElement = this; } }
    insertBefore(child, before) { this.insertCount = (this.insertCount || 0) + 1; if (child.parentElement) child.remove(); const index = this.children.indexOf(before); this.children.splice(index < 0 ? this.children.length : index, 0, child); child.parentElement = this; }
    get lastElementChild() { return this.children.at(-1) || null; }
    get nextElementSibling() { const siblings = this.parentElement?.children || []; return siblings[siblings.indexOf(this) + 1] || null; }
    get isConnected() { let node = this; while (node?.parentElement) node = node.parentElement; return node?.tagName === 'BODY' || node?.tagName === 'HTML'; }
    remove() { this.removed = true; if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this); }
    setAttribute(key, value) { this.attributes.set(key, value); }
    removeAttribute(key) { this.attributes.delete(key); }
    hasAttribute(key) { return this.attributes.has(key); }
    toggleAttribute(key, value) { if (value) this.attributes.set(key, ''); else this.attributes.delete(key); }
    getBoundingClientRect() { return this.rect || (this.id === 'pets' ? { left: 400, right: 538, top: 400, bottom: 400, width: 138, height: 0 } : this.hasAttribute('data-ag-wallpaper-telemetry') ? { left: 600, right: 900, top: 500, bottom: 528, width: this.parentElement?.rect?.width || 300, height: 28 } : { left: 1100, right: 1134, top: 600, bottom: 634, width: 34, height: 34 }); }
    setPointerCapture() {}
    getContext() { return { clearRect() {}, fillRect() {} }; }
    contains(target) { for (let node = target; node; node = node.parentElement) if (node === this) return true; return false; }
    querySelector(selector) { return this._selectors?.get(selector) || null; }
    matches(selector) { return selector === '.agy-composer-footer' && this.className === 'agy-composer-footer'; }
    attachShadow() {
      const nodes = new Map();
      this.shadow = { innerHTML: '', querySelector(selector) {
        if (!nodes.has(selector)) { const node = new Element(); node.hidden = selector === '#popover'; nodes.set(selector, node); }
        return nodes.get(selector);
      } };
      return this.shadow;
    }
  }
  class Observer {
    constructor(callback) { this.callback = callback; this.connected = false; observers.push(this); }
    observe() { this.connected = true; }
    unobserve() {}
    disconnect() { this.connected = false; }
  }
  let generationControl = null;
  let usagePayload = { available: true, demo: true, context: { ratio: 0.38, used: 194560, capacity: 512000, inputTokens: 18000, outputTokens: 192300, cachedTokens: 48400, breakdown: [{ name: 'system', numTokens: 18400 }, { name: 'conversation', numTokens: 192300 }, { name: 'tools', numTokens: 48400 }] }, quota: { fiveHour: { remaining: .72 }, weekly: { remaining: .81 } }, tps: { generating: false, live: 0 }, refresh: {} };
  const document = Object.assign(new EventTarget(), {
    body: new Element('body'), documentElement: new Element('html'), visibilityState: 'visible',
    createElement: tag => new Element(tag), querySelectorAll: selector => selector === '.surface-composer, [data-testid="agent-input-box"], [data-ag-composer]' ? [composer] : [],
    querySelector: () => generationControl,
  });
  const windowTarget = new EventTarget();
  const reducedMotion = Object.assign(new EventTarget(), { matches: false });
  const sandbox = { document, window: null, innerWidth: 1280, innerHeight: 720, AbortController, AbortSignal, URLSearchParams,
    Date: class extends Date { static now() { return now; } },
    MutationObserver: Observer, ResizeObserver: Observer, matchMedia: () => reducedMotion, Event, navigator: { clipboard: { writeText: async value => { sandbox.clipboardValue = value; } } },
    getComputedStyle: node => ({ overflowY: node.overflowY || 'visible' }),
    addEventListener: windowTarget.addEventListener.bind(windowTarget),
    setTimeout(fn) { const id = ++nextTimer; timers.set(id, fn); return id; }, clearTimeout: id => timers.delete(id),
    fetch: async () => ({ ok: true, json: async () => usagePayload }),
  };
  sandbox.window = sandbox;
  vm.runInNewContext(await readFile(new URL('../src/mascots.js', import.meta.url), 'utf8'), sandbox);
  vm.runInNewContext(await readFile(new URL('../src/widgets.js', import.meta.url), 'utf8'), sandbox);
  const composer = new Element(); composer.className = 'composer';
  composer.getBoundingClientRect = () => ({ left: 200, right: 1000, top: 500, bottom: 620, width: 800, height: 120 });
  const footer = new Element(); footer.className = 'agy-composer-footer';
  const left = new Element(), nativeLast = new Element(); footer.append(left, nativeLast);
  footer.rect = { left: 200, right: 1000, top: 570, bottom: 600, width: 800, height: 30 };
  composer._selectors = new Map([['.agy-composer-footer', footer], ['.agy-composer-footer, [data-ag-composer] .toolbar', footer]]);
  const editor = new Element(); editor.closest = () => composer;
  editor.tagName = 'TEXTAREA'; editor.value = 'draft'; editor.selectionStart = editor.selectionEnd = 5;
  editor.focus = () => { editor.focused = true; };
  editor.setSelectionRange = (start, end) => { editor.selectionStart = start; editor.selectionEnd = end; };
  editor.dispatchEvent = event => { if (event.type === 'input') editor.inputEvents = (editor.inputEvents || 0) + 1; return EventTarget.prototype.dispatchEvent.call(editor, event); };
  composer._selectors.set('[data-lexical-editor="true"], [contenteditable="true"], textarea', editor);
  editor.getBoundingClientRect = composer.getBoundingClientRect;
  const makeScroller = () => {
    const node = new Element();
    Object.assign(node, { scrollHeight: 2000, clientHeight: 400, scrollTop: 300, clientTop: 0, overflowY: 'auto',
      rect: { top: 100, bottom: 500, left: 200, right: 1000, width: 800, height: 400 } });
    node.scrollTo = options => { node.lastScroll = options; node.scrollTop = Math.min(options.top, node.scrollHeight - node.clientHeight); node.dispatchEvent(new Event('scroll')); };
    return node;
  };
  let scroller = makeScroller(), turns = [];
  const turnSelector = '[data-testid="user-message"], [data-message-author="user"], .surface-user-message';
  const markers = ['[data-testid="user-message"]', '[data-testid="conversation-view"]', '[data-cascade-id]', 'main'];
  let markerSelector = markers[0];
  const turnCalls = [];
  for (const offset of [0, 300, 600]) {
    const turn = new Element(); scroller.append(turn);
    turn.getBoundingClientRect = () => ({ top: scroller.rect.top + offset - scroller.scrollTop });
    turn.scrollIntoView = options => { turnCalls.push({ turn, options }); scroller.scrollTop = offset; scroller.dispatchEvent(new Event('scroll')); };
    turns.push(turn);
  }
  document.querySelectorAll = selector => selector === '[data-ag-composer]' ? [editor]
    : selector === '.surface-composer, [data-testid="agent-input-box"], [data-ag-composer]' ? [composer]
    : selector === turnSelector ? turns : selector === markerSelector ? [turns[0] || scroller] : [];
  const widgets = sandbox.__agWallpaperWidgets({ baseUrl: 'http://localhost', layer: new Element(), dock: new Element(), getMedia: () => null,
    isPlaying: () => playing, settings: { showUsage: true, showMascots: true, adaptiveTint: true, mascotAnchor: 'custom', mascotPosition: { x: .5, y: .75 }, habitatProp: 'auto' }, usageDemo: true,
    onSettingsChange: value => { persistedMascots.push(value); } });
  // Drain the asynchronous poll without advancing animation timers.
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(timers.size > 0);
  const host = document.body.children[0];
  const inlineHost = footer.children.find(el => el.hasAttribute('data-ag-wallpaper-telemetry'));
  const pill = inlineHost.shadow.querySelector('#pill');
  const popover = host.shadow.querySelector('#popover');
  const scrollBottom = host.shadow.querySelector('#scroll-bottom');
  assert.match(host.shadow.innerHTML, /id="scroll-bottom"[^>]*aria-label="回到底部"[^>]*title="回到底部"/);
  assert.equal(scrollBottom.hidden, false, 'scrolled-up conversation shows the button');
  assert.equal(scrollBottom.style.left, '584px', 'button is centered over the composer');
  assert.equal(scrollBottom.style.top, '456px');
  assert.equal(getEventListeners(scroller, 'scroll').length, 1);
  scroller.scrollTop = 1461; scroller.dispatchEvent(new Event('scroll'));
  assert.equal(scrollBottom.hidden, true, '139px from the bottom hides the button');
  scroller.scrollTop = 1460; scroller.dispatchEvent(new Event('scroll'));
  assert.equal(scrollBottom.hidden, false, '140px from the bottom shows the button');
  scrollBottom.dispatchEvent(new Event('click'));
  assert.equal(scroller.lastScroll.top, 2000);
  assert.equal(scroller.lastScroll.behavior, 'smooth');
  assert.equal(scrollBottom.hidden, true);
  const key = (name, modifiers = {}) => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: name, altKey: true, ctrlKey: false, metaKey: false, ...modifiers });
    document.dispatchEvent(event); return event;
  };
  scroller.scrollTop = 450;
  assert.equal(key('ArrowUp').defaultPrevented, true);
  assert.equal(turnCalls.at(-1).turn, turns[1], 'up jumps to the preceding turn from between turns');
  assert.equal(turnCalls.at(-1).options.behavior, 'smooth');
  assert.equal(turnCalls.at(-1).options.block, 'start');
  key('ArrowUp'); assert.equal(turnCalls.at(-1).turn, turns[0], 'up skips the currently aligned turn');
  assert.equal(key('ArrowUp').defaultPrevented, false, 'first turn leaves browser behavior alone');
  assert.equal(key('ArrowDown').defaultPrevented, true);
  assert.equal(turnCalls.at(-1).turn, turns[1]);
  key('ArrowDown'); assert.equal(turnCalls.at(-1).turn, turns[2]);
  assert.equal(key('ArrowDown').defaultPrevented, false, 'last turn leaves browser behavior alone');
  for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { altKey: false }]) assert.equal(key('ArrowUp', modifiers).defaultPrevented, false);
  reducedMotion.matches = true;
  key('ArrowUp'); assert.equal(turnCalls.at(-1).options.behavior, 'auto');
  scrollBottom.dispatchEvent(new Event('click')); assert.equal(scroller.lastScroll.behavior, 'auto');
  reducedMotion.matches = false;
  for (const selector of markers) {
    markerSelector = selector; widgets.syncPower();
    assert.equal(getEventListeners(scroller, 'scroll').length, 1, `${selector} resolves the scroller without duplicate listeners`);
  }
  scroller.overflowY = 'hidden'; widgets.syncPower();
  assert.equal(scrollBottom.hidden, true, 'overflowing but non-scrollable ancestors are ignored');
  assert.equal(getEventListeners(scroller, 'scroll').length, 0);
  scroller.overflowY = 'auto'; scroller.scrollHeight = 480; widgets.syncPower();
  assert.equal(scrollBottom.hidden, true, 'overflow must exceed 80px');
  scroller.scrollHeight = 2000; scroller.scrollTop = 300; widgets.syncPower();
  const oldScroller = scroller;
  scroller = makeScroller(); scroller.append(...turns);
  const mutation = observers.find(observer => String(observer.callback).includes('const relevant'));
  mutation.callback([{ type: 'childList', target: document.body }]);
  const layout = [...timers].find(([, fn]) => fn.name === 'findComposer');
  assert.ok(layout, 'conversation replacement schedules layout through the existing observer');
  timers.delete(layout[0]); layout[1]();
  assert.equal(getEventListeners(oldScroller, 'scroll').length, 0, 'old conversation listener is detached');
  assert.equal(getEventListeners(scroller, 'scroll').length, 1);
  assert.equal(scrollBottom.hidden, false);
  scroller.scrollTop = 1600; scroller.dispatchEvent(new Event('scroll'));
  assert.equal(scrollBottom.hidden, true);
  scroller.scrollHeight += 300;
  mutation.callback([{ type: 'characterData', target: turns[0] }]);
  assert.equal(scrollBottom.hidden, false, 'streamed content updates distance without a scroll event or polling');
  const savedMarker = markerSelector; markerSelector = null; widgets.syncPower();
  assert.equal(scrollBottom.hidden, true, 'no conversation hides the button');
  assert.equal(getEventListeners(scroller, 'scroll').length, 0);
  markerSelector = savedMarker; widgets.syncPower();
  const savedTurns = turns; turns = [];
  assert.equal(key('ArrowUp').defaultPrevented, false, 'no turns leaves browser behavior alone');
  turns = savedTurns;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(host.shadow.querySelector('#quota-pace').textContent, '充裕');
  assert.equal(host.shadow.querySelector('#quota-pace').dataset.state, 'healthy');
  usagePayload = { ...usagePayload, quota: { fiveHour: { remaining: .35 }, weekly: { remaining: .7 } } };
  widgets.setDemo(true); await new Promise(resolve => setImmediate(resolve));
  assert.equal(host.shadow.querySelector('#quota-pace').textContent, '余量偏紧');
  assert.equal(host.shadow.querySelector('#quota-pace').dataset.state, 'tight');
  usagePayload = { ...usagePayload, quota: { fiveHour: { remaining: .15 }, weekly: { remaining: .7 } } };
  widgets.setDemo(true); await new Promise(resolve => setImmediate(resolve));
  assert.equal(host.shadow.querySelector('#quota-pace').textContent, '额度偏低');
  assert.equal(host.shadow.querySelector('#five-bar').dataset.health, 'low');
  const conversation = host.shadow.querySelector('#segment-conversation');
  conversation.dispatchEvent(new Event('pointerenter'));
  assert.match(host.shadow.querySelector('#slice-readout').textContent, /^对话轮次 · 192\.3k \(37\.6%\)$/);
  assert.equal(conversation.hasAttribute('data-active'), true);
  conversation.dispatchEvent(new Event('pointerleave'));
  assert.equal(host.shadow.querySelector('#slice-readout').textContent, '输入 18.0K / 输出 192.3K / 缓存 48.4K');
  assert.equal(conversation.hasAttribute('data-active'), false);
  assert.equal(footer.children.at(-2), inlineHost, 'inline telemetry sits before the native footer last child');
  assert.equal(footer.insertCount, 1);
  widgets.syncPower(); widgets.syncPower();
  assert.equal(footer.insertCount, 1, 'repeated positioning keeps an already-mounted inline host in place');
  generationControl = new Element();
  widgets.syncPower();
  assert.equal(composer.classList.contains('ag-wp-composer-aura'), true, `active generation applies composer aura (${composer.className}; control=${Boolean(generationControl)})`);
  assert.equal(composer.hasAttribute('data-ag-aura-active'), true);
  generationControl = null;
  widgets.syncPower();
  assert.equal(composer.classList.contains('ag-wp-composer-aura'), false, 'aura clears after generation');
  generationControl = new Element(); widgets.syncPower();
  const pets = host.shadow.querySelector('#pets');
  const [clawd, cat] = pets.children.filter(el => el.tagName === 'BUTTON');
  const habitat = pets.children.find(el => el.className === 'habitat');
  habitat.dispatchEvent(new Event('click'));
  assert.equal(habitat.dataset.prop, 'lamp');
  assert.equal(persistedMascots.at(-1).habitatProp, 'lamp', 'habitat cycles and persists its selected prop');
  widgets.updateSettings({ habitatProp: 'auto' });
  const pointer = (actor, type, x, y) => actor.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { button: 0, pointerId: 1, clientX: x, clientY: y }));
  const xOf = actor => parseFloat(actor.style.left) + 36;
  const yOf = actor => -(parseFloat(actor.style.bottom) || 0);
  const advance = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      now += 16;
      const entries = [...timers]; timers.clear();
      for (const [, fn] of entries) fn();
    }
  };
  assert.equal(pets.style.top, '500px');
  assert.equal(pets.style.height, '0px');
  assert.equal(pets.style.left, '200px');
  assert.equal(pets.style.width, '800px');
  assert.equal(clawd.style.bottom, '0px');
  assert.equal(cat.style.bottom, '0px');
  assert.ok(elements.filter(el => el.tagName === 'CANVAS' && el.width === 72).every(el => el.height === 78), 'pet sprite canvas keeps its 78px standing frame with feet on its bottom edge');
  assert.equal(pill.dataset.compact, 'false'); assert.equal(pill.dataset.minimal, 'false');
  footer.rect.width = 600; widgets.syncPower();
  assert.equal(pill.dataset.compact, 'true'); assert.equal(pill.dataset.minimal, 'false');
  footer.rect.width = 430; widgets.syncPower();
  assert.equal(pill.dataset.minimal, 'true');
  assert.ok(Math.abs(yOf(clawd)) <= 2, 'feet start within 2px of composer ledge');
  const catStart = xOf(cat), clawdStart = xOf(clawd);
  pointer(clawd, 'pointerdown', 500, 480);
  pointer(clawd, 'pointermove', 400, 370);
  assert.equal(clawd.dataset.pose, 'dangle');
  assert.equal(xOf(cat), catStart, 'dragging Clawd does not move the cat');
  assert.equal(yOf(clawd), -110);
  pointer(clawd, 'pointerup', 400, 370);
  assert.equal(persistedMascots.at(-1).mascotAnchor, 'custom');
  assert.ok(persistedMascots.at(-1).mascotPosition.clawd.x >= 0 && persistedMascots.at(-1).mascotPosition.clawd.x <= 1);
  assert.equal(persistedMascots.at(-1).mascotPosition.cat.stackedOn, null);
  advance(45);
  assert.ok(Math.abs(yOf(clawd)) <= 2, 'gravity settles back to y=0');
  assert.equal(xOf(clawd), clawdStart - 100);
  // Drop the cat above Clawd, then carry the complete stack using its base.
  pointer(cat, 'pointerdown', catStart, 480);
  pointer(cat, 'pointermove', xOf(clawd), 380);
  pointer(cat, 'pointerup', xOf(clawd), 380);
  assert.equal(cat.dataset.stackedOn, 'clawd');
  assert.equal(yOf(cat), -30);
  assert.equal(cat.style.zIndex, '20', 'stacked top mascot layers above its grounded partner');
  assert.equal(clawd.style.zIndex, '10');
  assert.equal(cat.style.height, '40px', 'mascot hitbox stays close to the visible standing sprite');
  assert.equal(persistedMascots.at(-1).mascotPosition.cat.stackedOn, 'clawd');
  pointer(clawd, 'pointerdown', 500, 480);
  pointer(clawd, 'pointermove', 550, 430);
  assert.equal(xOf(cat), xOf(clawd));
  assert.equal(yOf(cat), yOf(clawd) - 30);
  pointer(clawd, 'pointerup', 550, 430); advance(45);
  assert.equal(yOf(cat), -30);
  // A short pointer click hops once; its following DOM click is suppressed.
  pointer(clawd, 'pointerdown', 500, 480); pointer(clawd, 'pointerup', 502, 481); clawd.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }));
  advance(5); assert.ok(yOf(clawd) < 0); assert.equal(yOf(cat), yOf(clawd) - 30);
  advance(50); assert.ok(Math.abs(yOf(clawd)) <= 2);
  // Lifting the top actor detaches it without moving its former base.
  const baseX = xOf(clawd);
  pointer(cat, 'pointerdown', 500, 450); pointer(cat, 'pointermove', 2000, 320); pointer(cat, 'pointerup', 2000, 320);
  advance(60); assert.equal(cat.dataset.stackedOn, ''); assert.ok(Math.abs(yOf(cat)) <= 2);
  assert.equal(xOf(clawd), baseX); assert.ok(xOf(cat) <= 776, 'drag is clamped inside composer width');
  assert.ok(Math.abs(xOf(cat) - xOf(clawd)) >= 40, 'dragging the top mascot away lands it beside its former base');
  widgets.updateSettings({ mascotAnchor: 'composer-left' }); advance(260);
  assert.equal(xOf(clawd), 54); assert.equal(xOf(cat), 114);
  widgets.resetMascots(); advance(220);
  assert.equal(xOf(clawd), 686); assert.equal(xOf(cat), 746); assert.equal(cat.dataset.stackedOn, '');
  pointer(clawd, 'pointerdown', 500, 480); pointer(clawd, 'pointermove', 560, 480); pointer(clawd, 'pointerup', 560, 480);
  assert.ok(Math.abs(xOf(clawd) - xOf(cat)) >= 40, 'grounded mascots dropped at nearly the same x are gently separated');
  cat.dispatchEvent(Object.assign(new Event('dblclick'), { detail: 2 }));
  assert.equal(cat.dataset.pose, 'loaf', 'purple cat double-click enters its cozy loaf pose');
  cat.dispatchEvent(Object.assign(new Event('dblclick'), { detail: 2 }));
  assert.notEqual(cat.dataset.pose, 'loaf', 'a second double-click leaves manual loaf mode');
  widgets.celebrate(); advance(1);
  assert.ok(yOf(clawd) < 0 && yOf(cat) < 0, 'celebration makes both mascots hop together');
  advance(60);
  pill.dispatchEvent(new Event('click'));
  assert.equal(host.shadow.querySelector('#popover').hidden, false);
  pill.dispatchEvent(new Event('click'));
  assert.equal(host.shadow.querySelector('#popover').hidden, true, 'second pill click closes the popover');
  pill.dispatchEvent(new Event('click'));
  assert.equal(host.shadow.querySelector('#popover').hidden, false);
  document.dispatchEvent(new Event('pointerdown'));
  assert.equal(host.shadow.querySelector('#popover').hidden, true, 'outside pointerdown closes the popover');
  pill.dispatchEvent(new Event('click'));
  assert.equal(host.shadow.querySelector('#popover').hidden, false);
  document.dispatchEvent(new Event('click'));
  assert.equal(host.shadow.querySelector('#popover').hidden, true, 'outside click closes the popover');
  pill.dispatchEvent(new Event('click'));
  assert.equal(host.shadow.querySelector('#popover').hidden, false);
  document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(host.shadow.querySelector('#popover').hidden, true, 'Escape closes the popover');
  pill.dispatchEvent(new Event('click'));
  assert.equal(host.shadow.querySelector('#popover').hidden, false);
  const compact = host.shadow.querySelector('#compact-btn');
  compact.dispatchEvent(new Event('click'));
  assert.equal(editor.value, 'draft/compact');
  assert.equal(editor.focused, true);
  assert.equal(editor.inputEvents, 1);
  assert.equal(compact.textContent, '✓ 已填入');
  assert.equal(sandbox.clipboardValue, '/compact');
  const feedbackTimer = [...timers].find(([, fn]) => String(fn).includes('button.textContent'));
  assert.ok(feedbackTimer, 'compact feedback reset is scheduled');
  timers.delete(feedbackTimer[0]);
  feedbackTimer[1]();
  assert.equal(compact.textContent, '/compact');
  assert.match(host.shadow.innerHTML, /context-track/);
  assert.doesNotMatch(host.shadow.innerHTML, /class="vial"|id="liquid"/);
  playing = false; widgets.syncPower();
  assert.equal(scrollBottom.hidden, true, 'pause hides conversation navigation');
  assert.equal(getEventListeners(scroller, 'scroll').length, 0);
  assert.equal(key('ArrowUp').defaultPrevented, false);
  assert.equal(timers.size, 0, 'paused wallpaper has no scheduled frames or polls');
  assert.equal(observers.filter(o => o.connected).length, 1, 'only wallpaper replacement observer remains active');
  playing = true; widgets.syncPower();
  assert.equal(scrollBottom.hidden, false, 'resume restores navigation');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(timers.size > 0);
  document.visibilityState = 'hidden'; document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.size, 0, 'hidden document has no scheduled frames or polls');
  widgets.destroy();
  assert.equal(scrollBottom.removed, true);
  assert.equal(getEventListeners(scroller, 'scroll').length, 0);
  assert.equal(getEventListeners(scrollBottom, 'click').length, 0);
  assert.equal(getEventListeners(document, 'keydown').length, 0);
  assert.equal(composer.classList.contains('ag-wp-composer-aura'), false, 'destroy removes aura class');
  assert.equal(host.removed, true); assert.equal(inlineHost.removed, true); assert.equal(observers.some(o => o.connected), false);
  assert.equal(document.documentElement.style.getPropertyValue('--ag-wp-accent'), '');
  assert.ok(elements.filter(el => el.tagName === 'CANVAS').every(el => el.width === 0));
  document.visibilityState = 'visible'; document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.size, 0, 'destroy removes the visibility listener');
});

test('Steam 多库路径解析', () => {
  assert.deepEqual(libraryPaths(String.raw`"libraryfolders" { "0" { "path" "D:\\Steam" } "1" { "path" "E:\\SteamLibrary" } }`), ['D:\\Steam', 'E:\\SteamLibrary']);
});

test('视频 Range：完整、开放、分片上限、后缀和越界', () => {
  assert.deepEqual(parseRange('bytes=2-5', 10), { start: 2, end: 5 });
  assert.deepEqual(parseRange('bytes=8-', 10), { start: 8, end: 9 });
  assert.deepEqual(parseRange('bytes=0-', 20 * 1024 * 1024), { start: 0, end: 4 * 1024 * 1024 - 1 });
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 });
  assert.deepEqual(parseRange('bytes=8-100', 10), { start: 8, end: 9 });
  for (const header of ['bytes=10-', 'bytes=5-2', 'bytes=-0', 'bytes=-', 'bytes=1-2,4-5']) assert.equal(parseRange(header, 10), null);
});

test('识别 Antigravity 2 Hub / IDE，排除其他页面', () => {
  const page = { type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1/test', title: 'Antigravity' };
  assert.ok(isWorkbench({ ...page, url: 'https://127.0.0.1:54321/' }));
  assert.ok(isWorkbench({ ...page, url: 'https://127.0.0.1:54321/c/conversation-id' }));
  assert.ok(isWorkbench({ ...page, title: 'New Conversation', url: 'https://127.0.0.1:54321/c/conversation-id' }));
  assert.ok(isWorkbench({ ...page, url: 'vscode-file://vscode-app/out/vs/code/electron-browser/workbench/workbench.html' }));
  assert.equal(isWorkbench({ ...page, url: 'https://example.com' }), false);
  assert.equal(isWorkbench({ ...page, title: 'Preview', url: 'https://127.0.0.1:54321/preview' }), false);
  assert.ok(isWorkbench({ ...page, url: 'http://localhost/test' }, 'Antigravity'));
  assert.doesNotThrow(() => new Function(injectionSource('', { baseUrl: 'http://127.0.0.1:32190', wallpapers: [] })));
});

test('扫描、本地文件服务、视频分片、Web 相对资源与路径隔离', async (t) => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'ag-wallpaper-test-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const workshop = path.join(temp, 'steamapps', 'workshop', 'content', '431960');
  for (const [id, project, files] of [
    ['101', { title: 'Video', type: 'Video', file: '视频 clip.mp4' }, { '视频 clip.mp4': '0123456789' }],
    ['102', { title: 'Web', type: 'web', file: 'index.html' }, { 'index.html': '<script src="app.js"></script>', 'app.js': 'window.ready=true' }],
    ['103', { title: 'Scene No Preview', type: 'scene', file: 'scene.pkg' }, {}],
    ['104', { title: 'Missing', type: 'video', file: 'missing.mp4' }, {}],
    ['105', { title: 'Scene With Preview', type: 'scene', file: 'scene.pkg', preview: 'preview.gif' }, { 'preview.gif': 'GIF89a' }],
  ]) {
    const directory = path.join(workshop, id);
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'project.json'), JSON.stringify(project));
    for (const [name, data] of Object.entries(files)) await writeFile(path.join(directory, name), data);
  }
  const roots = await discoverWorkshopRoots({ steam: temp });
  assert.equal(roots.length, 1);
  const customDir = path.join(temp, 'custom');
  await mkdir(customDir, { recursive: true });
  await writeFile(path.join(customDir, 'bg.png'), 'PNGDATA');
  const library = await scanLibrary(roots, { customDirs: [customDir] });
  assert.equal(library.wallpapers.length, 3);
  assert.deepEqual(library.counts, { video: 2, web: 1, scene: 2, image: 1 });
  assert.equal(library.warnings.length, 1);
  let openedDir = null;
  const settingsFile = path.join(temp, 'settings.json');
  const { server, baseUrl } = await createWallpaperServer(library, { port: 0, customDir, settingsFile, onOpenDir: (dir) => { openedDir = dir; } });
  t.after(() => { server.closeAllConnections(); server.close(); });
  assert.deepEqual(await (await fetch(`${baseUrl}/api/status`)).json(), { app: 'antigravity-wallpaper', mode: 'preview', connection: {} });
  const savedSettingsRes = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'test-id', darkness: 0.42, convOverlay: 0.9, composerAura: false, muted: false, volume: 0.75, showProgress: false }),
  });
  assert.equal(savedSettingsRes.status, 200);
  const savedExpected = { id: 'test-id', darkness: 0.42, convOverlay: 0.85, composerAura: false, muted: false, volume: 0.75, showProgress: false, showUsage: true, showMascots: true, adaptiveTint: true, opticalComposer: true, facetedSurfaces: true, codeEnhance: true, mascotAnchor: 'composer-right', mascotPosition: null, habitatProp: 'auto' };
  assert.deepEqual(await savedSettingsRes.json(), savedExpected);
  assert.deepEqual(await (await fetch(`${baseUrl}/api/settings`)).json(), savedExpected);
  const zeroOverlay = await fetch(`${baseUrl}/api/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ convOverlay: -1, composerAura: true }) });
  assert.equal((await zeroOverlay.json()).convOverlay, 0);
  assert.equal((await (await fetch(`${baseUrl}/api/settings`)).json()).composerAura, true);
  const catalogWithSettings = await (await fetch(`${baseUrl}/api/wallpapers`)).json();
  assert.equal(catalogWithSettings.settings.id, 'test-id');
  // 模拟服务重启后从 settings.json 自动恢复上次配置
  const { server: server2, baseUrl: baseUrl2 } = await createWallpaperServer(library, { port: 0, customDir, settingsFile });
  t.after(() => { server2.closeAllConnections(); server2.close(); });
  assert.equal((await (await fetch(`${baseUrl2}/api/settings`)).json()).id, 'test-id');
  const openDirRes = await fetch(`${baseUrl}/api/open-dir`, { method: 'POST' });
  assert.equal(openDirRes.status, 200);
  assert.equal(openedDir, customDir);
  const catalog = await (await fetch(`${baseUrl}/api/wallpapers`)).json();
  assert.equal(catalog.wallpapers.length, 3);
  assert.equal(catalog.wallpapers.some((item) => item.type === 'scene'), false);
  const img = catalog.wallpapers.find((item) => item.type === 'image');
  assert.equal(img?.source, 'custom');
  assert.equal(await (await fetch(`${baseUrl}/wallpapers/${img.id}/${img.file}`)).text(), 'PNGDATA');

  // 导入自定义视频与图片，并校验删除权限
  const importedRes = await fetch(`${baseUrl}/api/import?name=${encodeURIComponent('风景.mp4')}`, { method: 'POST', body: 'MP4DATA' });
  assert.equal(importedRes.status, 201);
  const imported = await importedRes.json();
  assert.equal(imported.wallpaper.source, 'custom');
  assert.equal(imported.wallpaper.type, 'video');
  assert.equal(imported.wallpapers.length, 4);
  assert.equal(await (await fetch(`${baseUrl}/wallpapers/${imported.wallpaper.id}/${encodeURIComponent(imported.wallpaper.file)}`)).text(), 'MP4DATA');

  const badImport = await fetch(`${baseUrl}/api/import?name=notes.txt`, { method: 'POST', body: 'nope' });
  assert.equal(badImport.status, 400);

  const workshopItem = catalog.wallpapers.find((item) => item.source === 'workshop');
  assert.equal((await fetch(`${baseUrl}/api/wallpapers/${workshopItem.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'x' }) })).status, 403);
  const renameRes = await fetch(`${baseUrl}/api/wallpapers/${imported.wallpaper.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '我的雪景' }),
  });
  assert.equal(renameRes.status, 200);
  const renamed = await renameRes.json();
  assert.equal(renamed.wallpaper.title, '我的雪景');
  assert.equal(renamed.wallpaper.file, '我的雪景.mp4');
  assert.equal(await (await fetch(`${baseUrl}/wallpapers/${renamed.wallpaper.id}/${encodeURIComponent(renamed.wallpaper.file)}`)).text(), 'MP4DATA');

  assert.equal((await fetch(`${baseUrl}/api/wallpapers/${workshopItem.id}`, { method: 'DELETE' })).status, 403);
  const delRes = await fetch(`${baseUrl}/api/wallpapers/${renamed.wallpaper.id}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  assert.equal((await delRes.json()).wallpapers.length, 3);

  // 外部直接从目录删除文件后，/api/wallpapers 应实时同步移除
  await rm(path.join(customDir, 'bg.png'));
  const synced = await (await fetch(`${baseUrl}/api/wallpapers`)).json();
  assert.equal(synced.wallpapers.length, 2);
  assert.equal(synced.wallpapers.some((item) => item.file === 'bg.png'), false);
  assert.equal(catalog.wallpapers[0].directory, undefined);
  const video = catalog.wallpapers.find((item) => item.type === 'video');
  const url = `${baseUrl}/wallpapers/${video.id}/${encodeURIComponent(video.file)}`;
  const partial = await fetch(url, { headers: { Range: 'bytes=2-5' } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(partial.headers.get('content-type'), 'video/mp4');
  assert.equal(await partial.text(), '2345');
  const head = await fetch(url, { method: 'HEAD' });
  assert.equal(head.headers.get('content-length'), '10');
  assert.ok(head.headers.get('etag'));
  assert.equal(head.headers.get('cache-control'), 'private, max-age=86400');
  assert.equal(await head.text(), '');
  const notModified = await fetch(url, { headers: { 'If-None-Match': head.headers.get('etag') } });
  assert.equal(notModified.status, 304);
  const badRange = await fetch(url, { headers: { Range: 'bytes=99-' } });
  assert.equal(badRange.status, 416);
  const web = catalog.wallpapers.find((item) => item.type === 'web');
  assert.equal(await (await fetch(`${baseUrl}/wallpapers/${web.id}/app.js`)).text(), 'window.ready=true');
  assert.equal((await fetch(`${baseUrl}/wallpapers/${web.id}/..%5C101%5Cproject.json`)).status, 403);
  assert.equal((await fetch(`${baseUrl}/wallpapers/${web.id}/missing.js`)).status, 404);
  const options = await fetch(url, { method: 'OPTIONS' });
  assert.equal(options.headers.get('access-control-allow-private-network'), 'true');
  assert.ok((await (await fetch(baseUrl)).text()).includes('壁纸预览'));
});

test('客户端视频进度条、声音控制与暂停恢复逻辑', async () => {
  const clientCode = await readFile(new URL('../src/client.js', import.meta.url), 'utf8');
  assert.doesNotThrow(() => new Function(injectionSource(clientCode, { baseUrl: 'http://127.0.0.1:32190', wallpapers: [] })));

  class FakeElement extends EventTarget {
    constructor(tagName) {
      super();
      this.tagName = tagName.toUpperCase();
      this.id = '';
      this.style = { cssText: '', opacity: '', display: '', setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; }, getPropertyValue(key) { return this[key] || ''; } };
      this.attributes = new Map();
      this.children = [];
      this.classList = {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); },
        toggle(c, force) { const enabled = force === undefined ? !this._set.has(c) : force; if (enabled) this._set.add(c); else this._set.delete(c); return enabled; },
      };
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = '';
      this.textContent = '';
      this.innerHTML = '';
      this.max = '0';
      this.muted = false;
      this.volume = 1;
      this.loop = false;
      this.autoplay = false;
      this.playsInline = false;
      this.paused = true;
      this.currentTime = 0;
      this.duration = NaN;
      this.src = '';
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k); }
    removeAttribute(k) { this.attributes.delete(k); if (k === 'src') this.src = ''; }
    append(...nodes) { this.children.push(...nodes); for (const node of nodes) node.parentElement = this; }
    insertBefore(node, before) { const index = this.children.indexOf(before); this.children.splice(index < 0 ? this.children.length : index, 0, node); node.parentElement = this; }
    prepend(...nodes) { this.children.unshift(...nodes); }
    remove() { this.removed = true; if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this); }
    get parentNode() { return this.parentElement; }
    querySelector() { return null; }
    querySelectorAll(selector) { return selector === 'pre' && this.codeBlocks ? this.codeBlocks : []; }
    closest() { return null; }
    getBoundingClientRect() { return { width: 0, height: 0 }; }
    click() { this.dispatchEvent(new Event('click')); }
    focus() {}
    select() {}
    load() {}
    pause() { this.paused = true; }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    attachShadow() {
      const elements = new Map();
      const make = (id, tag = 'div') => {
        const el = new FakeElement(tag);
        el.id = id;
        elements.set(`#${id}`, el);
        return el;
      };
      for (const [id, tag] of [
        ['wallpapers', 'select'], ['darkness', 'input'], ['value', 'output'],
        ['conv-overlay', 'input'], ['conv-overlay-value', 'output'],
        ['status', 'p'], ['panel', 'section'], ['toggle', 'button'],
        ['enabled', 'button'], ['remove', 'button'], ['import', 'button'],
        ['open-dir', 'button'], ['custom-actions', 'div'], ['rename', 'button'],
        ['delete', 'button'], ['rename-row', 'div'], ['rename-input', 'input'],
        ['rename-save', 'button'], ['rename-cancel', 'button'], ['file-input', 'input'],
        ['video-controls', 'div'], ['show-progress', 'input'], ['progress-wrap', 'div'],
        ['progress', 'input'], ['time-current', 'span'], ['time-duration', 'span'],
        ['mute', 'button'], ['volume', 'input'], ['volume-value', 'output'],
        ['showUsage', 'input'], ['showMascots', 'input'], ['adaptiveTint', 'input'], ['composerAura', 'input'], ['codeEnhance', 'input'], ['opticalComposer', 'input'], ['facetedSurfaces', 'input'], ['mascotAnchor', 'select'], ['mascot-reset', 'button'],
      ]) make(id, tag);
      this._shadowElements = elements;
      return {
        innerHTML: '',
        querySelector: (selector) => elements.get(selector) || null,
      };
    }
  }

  const storage = new Map();
  const createdVideos = [];
  const docTarget = new EventTarget();
  let conversation = null;
  const document = {
    head: new FakeElement('head'),
    body: new FakeElement('body'),
    documentElement: new FakeElement('html'),
    visibilityState: 'visible',
    createElement(tag) {
      const el = new FakeElement(tag);
      if (tag === 'video') createdVideos.push(el);
      return el;
    },
    querySelector(selector) { return selector.includes('conversation-view') || selector === 'main' ? conversation : null; },
    addEventListener: docTarget.addEventListener.bind(docTarget),
  };
  const winTarget = new EventTarget();
  const sandbox = {
    window: null,
    document,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    fetch: () => Promise.reject(new Error('offline')),
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    AbortController,
    Event,
    innerWidth: 1280,
    innerHeight: 720,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: clearTimeout,
    getComputedStyle: () => ({ backgroundColor: 'transparent' }),
    addEventListener: winTarget.addEventListener.bind(winTarget),
  };
  sandbox.window = sandbox;
  vm.runInNewContext(clientCode, sandbox);

  const wallpapers = [
    { id: 'v1', source: 'custom', title: 'Demo Video', type: 'video', file: 'demo.mp4' },
    { id: 'i1', source: 'custom', title: 'Demo Image', type: 'image', file: 'demo.png' },
  ];
  const pre = new FakeElement('pre');
  pre.textContent = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join('\n');
  const originalStyle = 'color: red'; pre.setAttribute('style', originalStyle);
  conversation = new FakeElement('main'); conversation.codeBlocks = [pre]; conversation.append(pre);
  await sandbox.__agWallpaperInstall({ baseUrl: 'http://127.0.0.1:32190', wallpapers });

  const host = document.body.children.find((el) => el.id === 'ag-wallpaper-controls');
  const ui = host._shadowElements;
  assert.equal(ui.get('#opticalComposer').checked, true);
  assert.equal(sandbox.__agWallpaper.getState().opticalComposer, true);
  assert.equal(document.documentElement.classList.contains('ag-wp-optical-composer'), true);
  assert.equal(ui.get('#facetedSurfaces').checked, true);
  assert.equal(sandbox.__agWallpaper.getState().facetedSurfaces, true);
  assert.equal(document.documentElement.classList.contains('ag-wp-faceted-surfaces'), true);
  assert.ok([...document.head.children].some(style => style.textContent.includes('ag-wp-optical-composer') && style.textContent.includes('radial-gradient(240px circle')));
  ui.get('#opticalComposer').checked = false;
  ui.get('#opticalComposer').dispatchEvent(new Event('change'));
  assert.equal(JSON.parse(storage.get('ag-wallpaper-settings')).opticalComposer, false);
  assert.equal(sandbox.__agWallpaper.getState().opticalComposer, false);
  assert.equal(document.documentElement.classList.contains('ag-wp-optical-composer'), false);
  ui.get('#opticalComposer').checked = true;
  ui.get('#opticalComposer').dispatchEvent(new Event('change'));
  assert.equal(document.documentElement.classList.contains('ag-wp-optical-composer'), true);
  ui.get('#facetedSurfaces').checked = false;
  ui.get('#facetedSurfaces').dispatchEvent(new Event('change'));
  assert.equal(JSON.parse(storage.get('ag-wallpaper-settings')).facetedSurfaces, false);
  assert.equal(sandbox.__agWallpaper.getState().facetedSurfaces, false);
  assert.equal(document.documentElement.classList.contains('ag-wp-faceted-surfaces'), false);
  ui.get('#facetedSurfaces').checked = true;
  ui.get('#facetedSurfaces').dispatchEvent(new Event('change'));
  assert.equal(document.documentElement.classList.contains('ag-wp-faceted-surfaces'), true);
  const video = createdVideos[0];
  assert.ok(video);
  assert.equal(ui.get('#video-controls').hidden, false);
  assert.equal(ui.get('#progress-wrap').hidden, false);
  assert.equal(video.muted, true);
  let fold = pre.parentElement.children.find(node => node.getAttribute('data-ag-wp-code-fold') === '1');
  assert.ok(fold, 'long completed code blocks receive a manual fold control');
  assert.match(fold.textContent, /折叠.*30 行/);
  fold.click();
  assert.equal(pre.style.maxHeight, '168px');
  assert.match(fold.textContent, /展开.*30 行/);
  fold.click();
  assert.equal(pre.style.maxHeight, '');

  // 元数据加载后，进度条启用并同步时长与当前进度
  video.duration = 125;
  video.currentTime = 12;
  video.dispatchEvent(new Event('loadedmetadata'));
  assert.equal(ui.get('#progress').disabled, false);
  assert.equal(ui.get('#time-duration').textContent, '02:05');
  assert.equal(ui.get('#time-current').textContent, '00:12');

  // 拖动进度条时仅预览时间，松手（pointerup -> change）后才跳转并保持播放
  ui.get('#progress').dispatchEvent(new Event('pointerdown'));
  ui.get('#progress').value = '65';
  ui.get('#progress').dispatchEvent(new Event('input'));
  assert.equal(video.currentTime, 12);
  assert.equal(ui.get('#time-current').textContent, '01:05');
  winTarget.dispatchEvent(new Event('pointerup'));
  assert.equal(ui.get('#progress').value, '65');
  video.paused = true;
  ui.get('#progress').dispatchEvent(new Event('change'));
  assert.equal(video.currentTime, 65);
  assert.equal(video.paused, false);
  video.dispatchEvent(new Event('seeked'));
  assert.equal(ui.get('#time-current').textContent, '01:05');

  // 取消勾选「显示进度条」可隐藏进度栏并持久化
  ui.get('#show-progress').checked = false;
  ui.get('#show-progress').dispatchEvent(new Event('change'));
  assert.equal(ui.get('#progress-wrap').hidden, true);
  assert.equal(JSON.parse(storage.get('ag-wallpaper-settings')).showProgress, false);
  for (const key of ['showUsage', 'showMascots', 'adaptiveTint']) {
    assert.equal(ui.get(`#${key}`).checked, true);
    ui.get(`#${key}`).checked = false;
    ui.get(`#${key}`).dispatchEvent(new Event('change'));
    assert.equal(JSON.parse(storage.get('ag-wallpaper-settings'))[key], false);
    assert.equal(sandbox.__agWallpaper.getState()[key], false);
  }
  assert.equal(ui.get('#codeEnhance').checked, true);
  ui.get('#codeEnhance').checked = false;
  ui.get('#codeEnhance').dispatchEvent(new Event('change'));
  assert.equal(fold.removed, true, 'disabling code enhancement removes fold controls');
  assert.equal(pre.getAttribute('style'), originalStyle, 'disabling restores the original pre style');
  assert.equal(JSON.parse(storage.get('ag-wallpaper-settings')).codeEnhance, false);
  assert.equal(sandbox.__agWallpaper.getState().codeEnhance, false);
  ui.get('#codeEnhance').checked = true;
  ui.get('#codeEnhance').dispatchEvent(new Event('change'));
  fold = pre.parentElement.children.find(node => node.getAttribute('data-ag-wp-code-fold') === '1');
  fold.click();

  // 点击静音按钮开启声音，并调节音量
  ui.get('#mute').click();
  assert.equal(video.muted, false);
  assert.equal(video.volume, 0.6);
  ui.get('#volume').value = '35';
  ui.get('#volume').dispatchEvent(new Event('input'));
  assert.equal(video.muted, false);
  assert.equal(video.volume, 0.35);
  assert.equal(ui.get('#volume-value').textContent, '35%');

  // 暂停与继续视频保留当前播放进度，不重建 video 元素
  ui.get('#enabled').click();
  assert.equal(video.paused, true);
  assert.equal(document.documentElement.classList.contains('ag-wp-faceted-surfaces'), false, 'pausing removes faceted surfaces class');
  assert.equal(video.currentTime, 65);
  assert.equal(createdVideos.length, 1);
  ui.get('#enabled').click();
  assert.equal(video.paused, false);
  assert.equal(document.documentElement.classList.contains('ag-wp-faceted-surfaces'), true, 'resuming restores enabled faceted surfaces');
  assert.equal(createdVideos.length, 1);

  // 切换到图片壁纸时隐藏视频控制区
  ui.get('#wallpapers').value = 'i1';
  ui.get('#wallpapers').dispatchEvent(new Event('change'));
  assert.equal(ui.get('#video-controls').hidden, true);

  ui.get('#remove').click();
  assert.equal(document.documentElement.classList.contains('ag-wp-optical-composer'), false, 'pausing wallpaper removes optical composer skin');
  assert.equal(document.documentElement.classList.contains('ag-wp-faceted-surfaces'), false, 'removing wallpaper removes faceted surfaces class');
  ui.get('#remove').click();
  assert.equal(document.documentElement.classList.contains('ag-wp-optical-composer'), true, 'resuming wallpaper restores enabled optical composer skin');
  assert.equal(document.documentElement.classList.contains('ag-wp-faceted-surfaces'), true, 'restoring wallpaper restores enabled faceted surfaces');

  sandbox.__agWallpaper.destroy();
  assert.equal(document.documentElement.classList.contains('ag-wp-optical-composer'), false, 'destroy removes optical composer class');
  assert.equal(document.documentElement.classList.contains('ag-wp-faceted-surfaces'), false, 'destroy removes faceted surfaces class');
  assert.equal(fold.removed, true, 'destroy removes code fold controls');
  assert.equal(pre.getAttribute('style'), originalStyle, 'destroy restores original pre styles');
});

test('Antigravity CDP 端口关闭后自动触发退出回调', async (t) => {
  const mockCdp = http.createServer((req, res) => {
    if (req.url === '/json/list') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('[]');
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => mockCdp.listen(0, '127.0.0.1', resolve));
  const { port } = mockCdp.address();
  let disconnected = false;
  let resolveDisconnect;
  const disconnectedPromise = new Promise((resolve) => { resolveDisconnect = resolve; });
  let resolveConnected;
  const connectedPromise = new Promise((resolve) => { resolveConnected = resolve; });

  const stop = await watchWorkbenches({
    endpoint: `http://127.0.0.1:${port}`,
    source: '',
    pollIntervalMs: 30,
    disconnectThreshold: 2,
    onStatus(message) {
      if (message.includes('调试端口可用')) resolveConnected();
    },
    onDisconnect() {
      disconnected = true;
      resolveDisconnect();
    },
  });
  t.after(async () => {
    mockCdp.closeAllConnections();
    mockCdp.close();
    await stop();
  });

  await connectedPromise;
  assert.equal(disconnected, false);
  mockCdp.closeAllConnections();
  await new Promise((resolve) => mockCdp.close(resolve));
  await disconnectedPromise;
  assert.equal(disconnected, true);
});
