(() => {
  const COOLDOWN = 60_000;
  const CAPACITY = 512_000;
  const emptyWindow = () => ({ available: false, remaining: null, resetAt: null });
  const emptyContext = () => ({ available: false, used: null, capacity: CAPACITY, ratio: null, inputTokens: null, outputTokens: null, cachedTokens: null, cacheHitRate: null, breakdown: [] });
  const emptyTps = () => ({ live: 0, recent: null, average: null, generating: false, source: 'renderer' });
  const number = value => (typeof value === 'number' || typeof value === 'string' || typeof value === 'bigint') && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
  const timestamp = value => {
    if (value && typeof value === 'object') return ((number(value.seconds) || 0) + (number(value.nanos) || 0) / 1e9) * 1000;
    if (typeof value === 'string' && /^\d+(?:\.\d+)?s$/.test(value)) return Number(value.slice(0, -1)) * 1000;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const durationSeconds = value => {
    if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : 0;
    if (typeof value === 'string' && /^\d+(?:\.\d+)?s$/.test(value)) return Number(value.slice(0, -1));
    if (value && typeof value === 'object') return (number(value.seconds) || 0) + (number(value.nanos) || 0) / 1e9;
    return 0;
  };
  const quota = raw => {
    const groups = (raw?.response?.groups || raw?.groups || []).map(group => {
      const windows = { fiveHour: emptyWindow(), weekly: emptyWindow() };
      for (const bucket of group.buckets || []) {
        const id = bucket.bucketId || bucket.window || '';
        const key = /weekly|week|1w|7d/i.test(id) ? 'weekly' : /5h|5hr|five[_ -]?hours?/i.test(id) ? 'fiveHour' : null;
        if (!key) continue;
        const remaining = number(bucket.remainingFraction ?? bucket.remaining?.value ?? bucket.remaining?.remainingFraction);
        const reset = timestamp(bucket.resetTime);
        windows[key] = { available: remaining !== null && remaining <= 1, remaining: remaining !== null && remaining <= 1 ? remaining : null, resetAt: reset ? new Date(reset).toISOString() : null };
      }
      return { name: group.displayName || group.name || 'Quota', ...windows };
    });
    const primary = groups.find(group => group.fiveHour.available && group.weekly.available) || groups.find(group => group.fiveHour.available || group.weekly.available);
    return { fiveHour: primary?.fiveHour || emptyWindow(), weekly: primary?.weekly || emptyWindow(), groups };
  };
  function findLsClient(document) {
    const root = document?.getElementById?.('root') || document?.body;
    if (!root) return null;
    const queue = [root], seen = new Set();
    while (queue.length && seen.size < 6000) {
      const node = queue.shift();
      if (!node || (typeof node !== 'object' && typeof node !== 'function') || seen.has(node)) continue;
      seen.add(node);
      const value = node.memoizedProps?.value;
      if (typeof value?.retrieveUserQuotaSummary === 'function') return value;
      for (const key of Object.keys(node)) if (/^__react(?:Container|Fiber)\$/.test(key) && node[key]) queue.push(node[key]);
      for (const key of ['child', 'sibling', 'alternate', 'return']) if (node[key]) queue.push(node[key]);
      if (node.props?.children) queue.push(...(Array.isArray(node.props.children) ? node.props.children : [node.props.children]));
    }
    return null;
  }

  window.__agWallpaperRendererUsage = async ({ force = false, now = Date.now, location = window.location, document = window.document } = {}) => {
    const prior = window.__agWallpaperRendererUsageState || { lastForceAt: -Infinity, previous: null, recent: null, conversationId: null, ls: null };
    if (force && now() - prior.lastForceAt < COOLDOWN) return { available: false, reason: 'Renderer quota refresh cooling down', refresh: { cooldownMs: COOLDOWN, remainingMs: COOLDOWN - (now() - prior.lastForceAt), throttled: true }, source: 'renderer' };
    const ls = prior.ls || findLsClient(document);
    const rpc = window.__agPrismRendererRpc;
    if (!ls && typeof rpc !== 'function') return null;
    if (ls) prior.ls = ls;
    if (force) prior.lastForceAt = now();
    window.__agWallpaperRendererUsageState = prior;
    const call = async (method, params = {}) => {
      const result = await rpc({ method, ...params });
      if (!result?.ok) throw new Error(result?.error || 'Renderer RPC unavailable');
      return result.data;
    };
    try {
      const rawQuota = ls ? await ls.retrieveUserQuotaSummary(force ? { forceRefresh: true } : {}) : await call('RetrieveUserQuotaSummary', { forceRefresh: Boolean(force) });
      const pathId = String(location?.pathname || '').match(/\/c\/([0-9a-f-]{36})/i)?.[1];
      const markedId = document?.querySelector?.('[data-cascade-id]')?.getAttribute?.('data-cascade-id');
      let trajectory;
      if (ls && (pathId || markedId)) trajectory = await ls.getCascadeTrajectory({ cascadeId: pathId || markedId });
      else if (ls) {
        const all = await ls.getAllCascadeTrajectories({ maxEntries: 64 });
        const rows = Object.entries(all?.trajectorySummaries || {});
        const selected = rows.sort((a, b) => timestamp(b[1].lastModifiedTime || b[1].createdTime) - timestamp(a[1].lastModifiedTime || a[1].createdTime))[0];
        if (selected) { trajectory = await ls.getCascadeTrajectory({ cascadeId: selected[0] }); trajectory.cascadeId = selected[0]; }
      }
      else {
        const all = await call('GetAllCascadeTrajectories', { maxEntries: 64 });
        const rows = Object.entries(all?.trajectorySummaries || {});
        const id = [pathId, markedId].find(candidate => rows.some(([key]) => key.toLowerCase() === candidate?.toLowerCase()));
        const selected = rows.find(([key]) => key.toLowerCase() === id?.toLowerCase()) || rows.sort((a, b) => timestamp(b[1].lastModifiedTime || b[1].createdTime) - timestamp(a[1].lastModifiedTime || a[1].createdTime))[0];
        if (selected) trajectory = await call('GetCascadeTrajectory', { cascadeId: selected[0] });
      }
      const cascadeId = pathId || markedId || trajectory?.cascadeId || Object.keys(trajectory?.trajectorySummaries || {})[0] || null;
      const traj = trajectory?.trajectory || trajectory || {};
      const chats = (traj.generatorMetadata || []).map(item => item?.metadata?.case === 'chatModel' ? item.metadata.value : item?.chatModel).filter(Boolean);
      const last = chats.at(-1);
      const modelName = document?.querySelector?.('[data-testid="model-selector-trigger"]')?.textContent?.trim() || last?.modelDisplayName || last?.responseModel || 'Antigravity';
      let input = 0, output = 0, cached = 0, duration = 0, timedOutput = 0;
      for (const [index, chat] of chats.entries()) {
        const usage = chat.usage;
        if (!usage) continue;
        const read = number(usage.cacheReadTokens) || 0;
        input += (number(usage.inputTokens) || 0) + read + (number(usage.cacheWriteTokens) || 0);
        cached += read; output += number(usage.outputTokens) || 0;
        const span = durationSeconds(chat.streamingDuration), tokens = number(usage.outputTokens);
        if (span >= 0.35 && tokens >= 15) { duration += span; timedOutput += tokens; }
      }
      const rawContext = last?.chatStartMetadata?.contextWindowMetadata || trajectory?.contextWindowUsage || traj.contextWindowUsage;
      const used = number(rawContext?.estimatedTokensUsed), capacity = number(rawContext?.maxContextTokens) || CAPACITY;
      const groups = rawContext?.tokenBreakdown?.groups || [];
      const at = now(), key = last?.usage?.responseId || String(chats.length), count = number(last?.usage?.outputTokens);
      const id = cascadeId || 'active';
      let live = 0;
      if (prior.conversationId !== id) { prior.previous = null; prior.recent = null; prior.conversationId = id; }
      const elapsed = prior.previous && (at - prior.previous.at) / 1000;
      if (prior.previous?.key === key && count !== null && prior.previous.count !== null && elapsed > 0 && count > prior.previous.count
        && durationSeconds(last?.streamingDuration) >= 0.35 && count >= 15) live = Math.min(400, (count - prior.previous.count) / elapsed);
      prior.previous = { key, count, at };
      if (live > 0) prior.recent = live;
      else if (last && durationSeconds(last.streamingDuration) >= 0.35 && count >= 15) prior.recent = Math.min(400, count / durationSeconds(last.streamingDuration));
      const context = { available: used !== null, used, capacity, ratio: used === null ? null : Math.min(1, used / capacity),
        inputTokens: chats.some(chat => chat.usage) ? input : null, outputTokens: chats.some(chat => chat.usage) ? output : null,
        cachedTokens: chats.some(chat => chat.usage) ? cached : null, cacheHitRate: input > 0 ? cached / input : null,
        breakdown: groups.map(group => ({ name: group.name, numTokens: number(group.numTokens) || 0 })) };
      const tps = { live, recent: prior.recent, average: duration > 0 ? Math.round(timedOutput / duration * 10) / 10 : null, generating: live > 0, source: 'renderer' };
      return { available: Boolean(rawQuota || trajectory), demo: false, reason: null, sampledAt: new Date(now()).toISOString(), quota: quota(rawQuota), context, tps, modelName,
        refresh: { cooldownMs: COOLDOWN, remainingMs: Math.max(0, COOLDOWN - (now() - prior.lastForceAt)), throttled: false }, source: 'renderer' };
    } catch (error) {
      return { available: false, demo: false, reason: error.message, quota: { fiveHour: emptyWindow(), weekly: emptyWindow(), groups: [] }, context: emptyContext(), tps: emptyTps(),
        refresh: { cooldownMs: COOLDOWN, remainingMs: Math.max(0, COOLDOWN - (now() - prior.lastForceAt)), throttled: false }, source: 'renderer' };
    }
  };
})();
