import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
export const MIN_QUOTA_FORCE_REFRESH_COOLDOWN_MS = 60_000;
export const CONTEXT_CAPACITY = 512_000;

export class QuotaForceRefreshGuard {
  constructor({ now = Date.now, cooldownMs = MIN_QUOTA_FORCE_REFRESH_COOLDOWN_MS } = {}) {
    this.now = now;
    this.cooldownMs = Math.max(MIN_QUOTA_FORCE_REFRESH_COOLDOWN_MS, Number(cooldownMs) || 0);
    this.lastForceAt = -Infinity;
    this.cached = null;
    this.cachedAt = -Infinity;
  }
  get remainingMs() { return Math.max(0, this.cooldownMs - (this.now() - this.lastForceAt)); }
  prepare(body = {}) {
    if (body.forceRefresh !== true) return { action: 'forward', body: { ...body, forceRefresh: false }, downgraded: false };
    if (this.remainingMs > 0) {
      const status = { remainingMs: this.remainingMs, downgraded: true };
      if (this.cached !== null && this.now() - this.cachedAt < this.cooldownMs) return { ...status, action: 'cached', result: this.cached };
      return { ...status, action: 'forward', body: { ...body, forceRefresh: false } };
    }
    // Reserve before any asynchronous work, including a failed RPC.
    this.lastForceAt = this.now();
    return { action: 'forward', body: { ...body, forceRefresh: true }, downgraded: false };
  }
  recordSuccess(result) { this.cached = result; this.cachedAt = this.now(); }
}

// One guard shared by every HTTP client and server instance in this Node process.
const quotaGuard = new QuotaForceRefreshGuard();
const flag = (command, name) => command.match(new RegExp(`--${name}(?:=|\\s+)["']?([^\\s"']+)`))?.[1];

export async function discoverAntigravity({ platform = process.platform, run = exec } = {}) {
  let rows = [], sockets = '';
  const options = { windowsHide: true, timeout: 5000, maxBuffer: 4 * 1024 * 1024 };
  if (platform === 'win32') {
    // Command lines supply the CSRF credential; netstat binds listeners to those PIDs.
    const results = await Promise.all([
      run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        "Get-CimInstance Win32_Process -Filter \"Name LIKE 'language_server%' OR Name = 'agy.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"], options),
      run('netstat.exe', ['-ano', '-p', 'tcp'], options),
    ]);
    const parsed = JSON.parse(results[0].stdout.trim() || '[]');
    rows = Array.isArray(parsed) ? parsed : [parsed];
    sockets = results[1].stdout;
  } else if (platform === 'linux' || platform === 'darwin') {
    const { stdout } = await run('ps', ['-ww', '-axo', 'pid=,args='], options);
    rows = stdout.split(/\r?\n/).flatMap(line => {
      const m = line.match(/^\s*(\d+)\s+(.+)$/);
      return m && /(?:language_server|\bagy\b.*--hub)/.test(m[2]) ? [{ ProcessId: Number(m[1]), CommandLine: m[2] }] : [];
    });
    // lsof may be absent on Linux; explicit --hub-port still works in that case.
    sockets = (await run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'], options).catch(() => ({ stdout: '' }))).stdout;
  }
  const ports = new Map();
  let pid;
  for (const line of sockets.split(/\r?\n/)) {
    const m = line.match(/^\s*TCP\s+(?:127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)\s+(?:0\.0\.0\.0:0|\[::\]:0)\s+\S+\s+(\d+)\s*$/);
    if (m) { if (!ports.has(Number(m[2]))) ports.set(Number(m[2]), new Set()); ports.get(Number(m[2])).add(Number(m[1])); }
    if (/^p\d+$/.test(line)) pid = Number(line.slice(1));
    const local = line.match(/^n(?:127\.0\.0\.1|\*|\[::1\]):(\d+)$/);
    if (pid && local) { if (!ports.has(pid)) ports.set(pid, new Set()); ports.get(pid).add(Number(local[1])); }
  }
  return rows.flatMap(row => {
    const command = row.CommandLine || '';
    const csrf = flag(command, 'csrf_token');
    if (!csrf) return [];
    const explicit = Number(flag(command, 'hub-port'));
    return [...new Set([explicit, ...(ports.get(Number(row.ProcessId)) || [])])]
      .filter(port => Number.isInteger(port) && port > 0 && port <= 65535)
      .map(port => ({ port, csrf }));
  });
}

export async function callAntigravity(endpoint, method, body) {
  const response = await fetch(`http://127.0.0.1:${endpoint.port}/exa.language_server_pb.LanguageServerService/${method}`, {
    method: 'POST', signal: AbortSignal.timeout(4000),
    headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-codeium-csrf-token': endpoint.csrf },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`RPC ${method}: HTTP ${response.status}`);
  return response.json();
}

const number = value => (typeof value === 'number' || typeof value === 'string' && value.trim() !== '') && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const round = value => Math.round(value * 10) / 10;
const seconds = value => typeof value === 'object' && value ? (number(value.seconds) || 0) + (number(value.nanos) || 0) / 1e9 : number(typeof value === 'string' ? value.replace(/s$/, '') : value);
const time = value => typeof value === 'object' && value ? (number(value.seconds) || 0) * 1000 : Date.parse(value) || 0;
const emptyWindow = () => ({ available: false, remaining: null, resetAt: null });
const emptyContext = () => ({ available: false, used: null, capacity: CONTEXT_CAPACITY, ratio: null, inputTokens: null, outputTokens: null, cachedTokens: null, cacheHitRate: null });
const emptyTps = () => ({ live: 0, recent: null, average: null, generating: false, source: 'rpc' });

export function normalizeQuota(raw) {
  const root = raw?.response || raw || {};
  const groups = root.groups || (root.buckets ? [{ displayName: 'Quota', buckets: root.buckets }] : []);
  const normalized = groups.map(group => {
    const windows = { fiveHour: emptyWindow(), weekly: emptyWindow() };
    for (const bucket of group.buckets || []) {
      const cadence = String(bucket.window ?? bucket.bucketId ?? '').toLowerCase().replace(/^quota[_-]?window[_-]?/, '');
      const key = /(?:^|[_-])(?:weekly|week|1w|7d|7[_-]?days?)$/.test(cadence) ? 'weekly'
        : /(?:^|[_-])(?:5h|5hr|5[_-]?hours?|five[_-]?hours?)$/.test(cadence) ? 'fiveHour' : null;
      if (!key) continue;
      const remaining = number(bucket.remainingFraction ?? bucket.remaining?.remainingFraction);
      const reset = time(bucket.resetTime);
      windows[key] = { available: remaining !== null && remaining <= 1, remaining: remaining !== null && remaining <= 1 ? remaining : null,
        resetAt: reset ? new Date(reset).toISOString() : null };
    }
    return { name: group.displayName || 'Quota', ...windows };
  });
  // Keep each model family's windows together. Prefer the first complete pool.
  const primary = normalized.find(g => g.fiveHour.available && g.weekly.available) || normalized.find(g => g.fiveHour.available || g.weekly.available);
  return { fiveHour: primary?.fiveHour || emptyWindow(), weekly: primary?.weekly || emptyWindow(), groups: normalized };
}

export function demoUsage(now = Date.now()) {
  const phase = now / 1000;
  const ratio = 0.38 + Math.sin(phase / 35) * 0.008;
  const live = round(62.4 + Math.sin(phase / 2.4) * 7 + Math.cos(phase / 6) * 2);
  return { available: true, demo: true, reason: null, sampledAt: new Date(now).toISOString(),
    quota: { fiveHour: { available: true, remaining: 0.72 + Math.sin(phase / 80) * 0.005, resetAt: new Date(Math.ceil(now / 18_000_000) * 18_000_000).toISOString() },
      weekly: { available: true, remaining: 0.81, resetAt: new Date(Math.ceil(now / 604_800_000) * 604_800_000).toISOString() }, groups: [] },
    context: { available: true, used: Math.round(CONTEXT_CAPACITY * ratio), capacity: CONTEXT_CAPACITY, ratio,
      inputTokens: 187_600, outputTokens: 6980 + Math.floor(phase % 120) * 62, cachedTokens: 157_584, cacheHitRate: 0.84 },
    tps: { live, recent: live, average: 59.8, generating: true, source: 'demo' }, refresh: { cooldownMs: 60_000, remainingMs: 0, throttled: false } };
}

export function createUsageService({ discover = discoverAntigravity, rpc = callAntigravity, now = Date.now, guard = quotaGuard } = {}) {
  let endpoint, nextDiscovery = 0, pending, lastResult, lastResultAt = -Infinity;
  let quota, quotaAt = -Infinity, previous, recent = null, conversationId;
  async function findEndpoint() {
    if (endpoint) return endpoint;
    if (now() < nextDiscovery) throw new Error('Antigravity RPC unreachable');
    nextDiscovery = now() + 15_000;
    for (const candidate of await discover()) {
      try { await rpc(candidate, 'GetUserStatus', {}); endpoint = candidate; return endpoint; } catch { /* Try the next local listener. */ }
    }
    throw new Error('Antigravity RPC unreachable');
  }
  async function readQuota(force) {
    const decision = guard.prepare({ forceRefresh: force });
    if (decision.action === 'cached') return decision.result;
    if (!force && quota && now() - quotaAt < 30_000) return quota;
    const result = await rpc(endpoint, 'RetrieveUserQuotaSummary', decision.body);
    guard.recordSuccess(result); quota = result; quotaAt = now();
    return result;
  }
  async function readContext() {
    const summaries = await rpc(endpoint, 'GetAllCascadeTrajectories', {});
    const raw = summaries.trajectorySummaries || {};
    const entries = Array.isArray(raw) ? raw.map(s => [s.cascadeId || s.id, s]) : Object.entries(raw);
    const modified = summary => time(summary.lastModifiedTime || summary.modifiedAt || summary.updatedAt || summary.lastUpdatedTime || summary.trajectoryMetadata?.lastModifiedTime || summary.createdTime);
    const latest = entries.sort((a, b) => modified(b[1]) - modified(a[1]))[0];
    if (!latest) { previous = null; recent = null; return { context: emptyContext(), tps: emptyTps(), conversationId: null }; }
    const [id, summary] = latest;
    if (conversationId !== id) { previous = null; recent = null; conversationId = id; }
    const generators = [];
    let page, liveContext;
    for (let pages = 0; pages < 100; pages++) {
      page = await rpc(endpoint, 'GetCascadeTrajectoryGeneratorMetadata', { cascadeId: id, generatorMetadataOffset: generators.length, includeMessages: false });
      if (page.contextWindowUsage) liveContext = page.contextWindowUsage;
      const chunk = page.generatorMetadata || page.generatorMetadatas || [];
      generators.push(...chunk);
      if (!chunk.length || page.numTotalGeneratorMetadata != null && generators.length >= Number(page.numTotalGeneratorMetadata)) break;
      if (pages === 99) throw new Error('Metadata pagination limit reached');
    }
    const chats = generators.map(g => g.chatModel).filter(Boolean);
    const last = chats.at(-1);
    const cw = liveContext || summary.contextWindowUsage || chats.findLast(chat => number(chat.chatStartMetadata?.contextWindowMetadata?.estimatedTokensUsed) !== null)?.chatStartMetadata.contextWindowMetadata;
    const used = number(cw?.estimatedTokensUsed);
    let input = 0, output = 0, cached = 0, duration = 0, timedOutput = 0, measured = false;
    const uniqueChats = new Map(chats.map((chat, i) => [chat.usage?.responseId ? `${chat.usage.apiProvider || ''}:${chat.usage.responseId}` : `index:${i}`, chat]));
    for (const chat of uniqueChats.values()) {
      const usage = chat.usage;
      if (!usage) continue;
      measured = true;
      const read = number(usage.cacheReadTokens) || 0;
      input += (number(usage.inputTokens) || 0) + read + (number(usage.cacheWriteTokens) || 0);
      cached += read; output += number(usage.outputTokens) || 0;
      const span = seconds(chat.streamingDuration);
      const tokens = number(usage.outputTokens);
      if (span >= 0.35 && tokens >= 15) { duration += span; timedOutput += tokens; }
    }
    const at = now();
    let live = 0;
    // A new request starts a fresh delta baseline; historical turns never become a live burst.
    const key = last?.usage?.responseId || JSON.stringify(last?.chatStartMetadata?.createdAt) || String(chats.length);
    const count = number(last?.usage?.outputTokens);
    const elapsed = previous && (at - previous.at) / 1000;
    if (previous?.key === key && previous.count !== null && count !== null && elapsed > 0 && count > previous.count && seconds(last?.streamingDuration) >= 0.35 && count >= 15) {
      live = Math.min(400, round((count - previous.count) / elapsed)); recent = live;
    }
    previous = { key, count, at };
    const lastDuration = seconds(last?.streamingDuration);
    if (!live && lastDuration >= 0.35 && count >= 15) recent = Math.min(400, round(count / lastDuration));
    return { conversationId: id,
      context: { available: used !== null, used, capacity: CONTEXT_CAPACITY, ratio: used === null ? null : Math.min(1, used / CONTEXT_CAPACITY),
        inputTokens: measured ? input : null, outputTokens: measured ? output : null, cachedTokens: measured ? cached : null, cacheHitRate: input > 0 ? cached / input : null },
      tps: { live, recent, average: duration > 0 ? round(timedOutput / duration) : null, generating: live > 0, source: 'rpc' } };
  }
  async function collect(force) {
    let result = { available: false, demo: false, reason: 'Antigravity RPC unreachable', sampledAt: new Date(now()).toISOString(),
      quota: { fiveHour: emptyWindow(), weekly: emptyWindow(), groups: [] }, context: emptyContext(), tps: emptyTps() };
    try {
      await findEndpoint();
      const [q, c] = await Promise.allSettled([readQuota(force), readContext()]);
      if (q.status === 'fulfilled') result.quota = normalizeQuota(q.value);
      if (c.status === 'fulfilled') Object.assign(result, c.value);
      result.available = q.status === 'fulfilled' || c.status === 'fulfilled';
      result.reason = q.status === 'rejected' && c.status === 'rejected' ? 'Antigravity RPC unreachable'
        : q.status === 'rejected' ? 'Quota RPC unavailable' : c.status === 'rejected' ? 'Conversation metadata unavailable' : null;
      if (!result.available) { endpoint = null; previous = null; quota = null; }
    } catch { endpoint = null; }
    lastResult = result; lastResultAt = now();
    return result;
  }
  return {
    async getUsage({ force = false, demo = false } = {}) {
      if (demo) return demoUsage(now());
      // Share regular polls across renderers; serialize force attempts through the same guard.
      if (pending) await pending;
      const throttled = force && guard.remainingMs > 0;
      if (force || !lastResult || now() - lastResultAt >= 2000) {
        pending = collect(force);
        try { await pending; } finally { pending = null; }
      }
      return { ...lastResult, refresh: { cooldownMs: guard.cooldownMs, remainingMs: guard.remainingMs, throttled } };
    },
  };
}

export const usageService = createUsageService();
