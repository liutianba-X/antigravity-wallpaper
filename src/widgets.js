(() => {
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
  const percent = n => n == null ? '—' : `${Math.round(n * 100)}%`;
  const precisePercent = n => n == null ? '—' : `${(n * 100).toFixed(1)}%`;
  const tokens = n => n == null ? '—' : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n);
  const rate = n => n == null ? '—' : n.toFixed(1);

  window.__agWallpaperWidgets = function ({ baseUrl, layer, dock, getMedia, isPlaying, settings, usageDemo = false, onSettingsChange }) {
    const controller = new AbortController();
    const { signal } = controller;
    const host = document.createElement('div');
    host.id = 'ag-wallpaper-widgets';
    host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host{font:12px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:#ecedf5;color-scheme:dark}
        *{box-sizing:border-box} [hidden]{display:none!important} button{font:inherit;color:inherit;cursor:pointer}
        .mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-variant-numeric:tabular-nums}
        .context{display:flex;align-items:center;gap:5px}.separator{opacity:.45}#speed.live{color:#ffffffe6}
        .ring{width:16px;height:16px;flex:none;transform:rotate(-90deg)}.ring circle{fill:none;stroke-width:2.2}.ring-track{stroke:#ffffff1a}#ring-progress{stroke:url(#ring-gradient);stroke-linecap:round;transition:stroke-dasharray .8s ease}#ring-start{stop-color:var(--vial-color)}#ring-end{stop-color:var(--vial-light)}
        #popover{position:absolute;display:block;width:328px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);overflow:auto;pointer-events:auto;background:rgba(16,17,22,.84);backdrop-filter:blur(22px) saturate(150%);-webkit-backdrop-filter:blur(22px) saturate(150%);border:1px solid rgba(255,255,255,.11);border-radius:14px;box-shadow:0 16px 50px #0007,inset 0 1px #ffffff08}
        #popover:not([hidden]){animation:popover-in 160ms cubic-bezier(.22,1,.36,1) both}@keyframes popover-in{from{opacity:0;transform:translateY(6px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}
        .readout{padding:13px;min-width:0}.row{display:flex;align-items:center;justify-content:space-between;gap:7px}.telemetry{background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.07);border-radius:8px;padding:9px 10px}.telemetry header{font-size:10px;color:#ffffff90}#mode{font:9px ui-monospace,Consolas,monospace;letter-spacing:.6px;border-radius:999px;padding:2px 6px;background:#94a3b818;color:#a6afbe}#mode[data-mode="LIVE"]{color:#8fddba;background:#60d6a318}#mode[data-mode="DEMO"]{color:#e9c68a;background:#edba6418}
        #model{margin:8px 0;font-size:12px;font-weight:600;overflow-wrap:anywhere;color:#f0f1f7}.sub{font-size:10px;color:#ffffff68;flex-wrap:wrap;gap:4px}#rates{color:var(--ag-wp-accent,#60a5fa)}
        .group{margin-top:13px}.section-header{font-size:11px;color:#ffffff88;margin-bottom:8px;flex-wrap:wrap}.section-header .mono{font-size:10px;color:#ffffffb3}.breakdown{font-size:10px;color:#c3c5d1;line-height:1.8}.breakdown .label{display:flex;align-items:center;gap:5px}.dot{width:5px;height:5px;border-radius:50%;background:#60a5fa}.dot.output{background:#a78bfa}.dot.cached{background:#5bc6cd}.context-track{height:6px;position:relative;display:flex;overflow:visible;border-radius:5px;background:#ffffff12;margin:8px 0 4px}.context-track:after{content:"";position:absolute;left:85%;top:-3px;height:12px;width:1px;background:#ffffffa0;pointer-events:none}.context-track i{height:100%;min-width:0;transition:filter .16s ease,opacity .16s ease;cursor:crosshair}.context-track[data-hover] i{filter:brightness(.72)}.context-track[data-hover] i[data-active="true"]{filter:brightness(1.25)}.slice-readout{min-height:16px;margin-bottom:4px;color:#ffffffad;font-size:10px;letter-spacing:.1px;transition:color .16s ease}.legend{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}
        #quota-pace{margin-left:auto;font-size:9px;line-height:1.5;letter-spacing:.1px;border-radius:999px;padding:2px 7px;color:#a6afbe;background:#94a3b818}#quota-pace[data-state="healthy"]{color:#9ee0bd;background:#60d6a318}#quota-pace[data-state="tight"]{color:#efc77e;background:#edba6418}#quota-pace[data-state="low"]{color:#f39b91;background:#f174641c}
        .pool{margin-top:10px}.pool .row{font-size:10px;color:#ffffffa6}.pool-name{display:flex;align-items:center;gap:5px;min-width:0}.pool-icon{font-size:11px;color:#ffffff65}.pool .mono{white-space:nowrap;color:#ffffffb8;font-variant-numeric:tabular-nums}.meter{height:3.5px;border-radius:4px;background:#ffffff0e;margin-top:7px;overflow:hidden}.meter i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--ag-wp-accent,#3b82f6),#98baff);box-shadow:0 0 7px rgba(var(--ag-wp-accent-rgb,59,130,246),.42);transition:width .9s ease,background .2s ease,box-shadow .2s ease}.meter i[data-health="tight"]{background:linear-gradient(90deg,#d9a747,#f1cc7a);box-shadow:0 0 7px #edba6455}.meter i[data-health="low"]{background:linear-gradient(90deg,#d9665e,#f39b91);box-shadow:0 0 7px #f1746455}
        .actions{margin-top:16px;padding-top:10px;border-top:1px solid #ffffff12}#source{font-size:10px;color:#ffffff60}.action-buttons{display:flex;align-items:center;gap:6px}#refresh,#compact-btn{border:1px solid #ffffff1c;background:#ffffff04;border-radius:999px;padding:3px 10px;font-size:10px}#refresh:hover,#compact-btn:hover{background:#ffffff0e}#refresh:disabled{cursor:default;color:#ffffff60}#compact-btn[data-warning="true"]{color:#f4c56e;border-color:#d99a3b66;background:#d99a3b18}#compact-btn[data-filled="true"]{color:#9ee0bd}#reason{font-size:10px;color:#c6bca9;margin:8px 0 0;overflow-wrap:anywhere}
        #pets{position:absolute;height:0;pointer-events:none;isolation:isolate;user-select:none}
        #scroll-bottom{position:absolute;z-index:1;display:grid;place-items:center;width:32px;height:32px;padding:0;border-radius:999px;pointer-events:auto;background:rgba(20,22,30,.78);backdrop-filter:blur(18px) saturate(150%);-webkit-backdrop-filter:blur(18px) saturate(150%);border:1px solid #ffffff26;box-shadow:0 3px 12px #0003,inset 0 1px #ffffff08;transition:opacity .16s ease,transform .16s ease,background .16s ease,box-shadow .16s ease,display .16s allow-discrete}
        #scroll-bottom:hover,#scroll-bottom:focus-visible{background:rgba(28,30,40,.88);border-color:rgba(var(--ag-wp-accent-rgb,59,130,246),.5);box-shadow:0 0 12px rgba(var(--ag-wp-accent-rgb,59,130,246),.22);outline:none}#scroll-bottom svg{width:16px;height:16px}#scroll-bottom[hidden]{opacity:0;transform:translateY(4px)}
        @starting-style{#scroll-bottom:not([hidden]){opacity:0;transform:translateY(4px)}}
        .pet{position:absolute;width:72px;height:78px;pointer-events:auto;background:none;border:0;padding:0;touch-action:none;cursor:grab;transform-origin:50% 100%;filter:drop-shadow(0 0 5px rgba(var(--ag-wp-accent-rgb,59,130,246),.22))}.pet[data-dragging]{cursor:grabbing}.pet:focus-visible{outline:1px dashed var(--ag-wp-accent);border-radius:6px}.pet canvas{display:block;width:72px;height:78px;image-rendering:pixelated;pointer-events:none}
        .pet-shadow{position:absolute;top:-2px;width:42px;height:4px;border-radius:50%;background:radial-gradient(ellipse,#28222750,rgba(var(--ag-wp-accent-rgb,59,130,246),.16) 50%,transparent 75%);pointer-events:none}
        .habitat{position:absolute;bottom:0;width:30px;height:36px;image-rendering:pixelated;pointer-events:auto;cursor:pointer;filter:drop-shadow(0 0 9px rgba(var(--ag-wp-accent-rgb,59,130,246),.25));transition:filter .2s}.habitat:hover{filter:drop-shadow(0 0 7px rgba(var(--ag-wp-accent-rgb,59,130,246),.5)) drop-shadow(0 0 17px #edba6438)}.habitat[data-night="true"]{filter:drop-shadow(0 0 6px #edba6470) drop-shadow(0 0 17px #edba6438)}
        #popover[hidden] *,#popover[data-idle] *,:host([data-paused]) *{animation-play-state:paused!important}:host([data-paused]) *{transition:none!important}
        :host([data-paused]) #popover:not([hidden]){animation:none}
        @media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
        @media(max-width:420px){.readout{padding:11px}.telemetry{padding:8px}.sub{font-size:9px}}
      </style>
      <section id="popover" role="dialog" aria-label="Antigravity 用量明细" hidden>
        <div class="readout">
          <div class="telemetry"><header class="row"><span>实时用量</span><span id="mode">OFFLINE</span></header><div id="model" class="mono">Antigravity</div><div class="row sub mono"><span>TPS <span id="rates">— tok/s</span></span><span>缓存命中 <span id="cache">—</span></span></div></div>
          <div class="group"><div class="row section-header"><span id="capacity">512K 上下文</span><span id="context-used" class="mono">— / 512k · —</span></div><div id="context-track" class="context-track" aria-label="上下文使用量"><i id="segment-system"></i><i id="segment-conversation"></i><i id="segment-tools"></i></div><div id="slice-readout" class="slice-readout mono" aria-live="polite">输入 / 输出 / 缓存</div><div class="legend breakdown"><div class="label"><i class="dot"></i>输入 <span id="input" class="mono">—</span></div><div class="label"><i class="dot output"></i>输出 <span id="output" class="mono">—</span></div><div class="label"><i class="dot cached"></i>缓存 <span id="cached" class="mono">—</span></div></div></div>
          <div class="group"><div class="row section-header"><span>配额池</span><span id="quota-pace" data-state="unknown">待命</span></div>
            <div class="pool"><div class="row"><span class="pool-name"><span class="pool-icon" aria-hidden="true">◷</span>5h 配额池</span><span class="mono"><span id="five-pct">—</span> · <span id="five-reset">—</span></span></div><div class="meter"><i id="five-bar"></i></div></div>
            <div class="pool"><div class="row"><span class="pool-name"><span class="pool-icon" aria-hidden="true">◇</span>每周配额池</span><span class="mono"><span id="week-pct">—</span> · <span id="week-reset">—</span></span></div><div class="meter"><i id="week-bar"></i></div></div><div id="model-pools"></div>
          </div>
          <div class="row actions"><span id="source">本地 RPC</span><span class="action-buttons"><button id="compact-btn" type="button">/compact</button><button id="refresh" type="button">刷新</button></span></div><p id="reason" role="status" hidden></p>
        </div>
      </section><div id="pets" aria-label="像素小桌宠" title="拖拽移动 · 点击互动"></div>
      <button id="scroll-bottom" type="button" aria-label="回到底部" title="回到底部" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14m-6-6 6 6 6-6"/></svg></button>`;
    document.body.append(host);
    const inlineHost = document.createElement('span');
    inlineHost.setAttribute('data-ag-wallpaper-telemetry', '1');
    inlineHost.style.cssText = 'display:inline-flex;align-items:center;flex:0 0 auto;margin-left:auto;margin-right:6px;';
    const inlineRoot = inlineHost.attachShadow({ mode: 'open' });
    inlineRoot.innerHTML = `<style>:host{font:12px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:#ecedf5;color-scheme:dark}*{box-sizing:border-box}button{font:inherit;color:inherit;cursor:pointer}#pill{display:flex;align-items:center;gap:8px;height:28px;padding:3px 7px;border:1px solid transparent;background:transparent;border-radius:6px;pointer-events:auto;white-space:nowrap;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,"Microsoft YaHei",monospace;font-variant-numeric:tabular-nums;color:rgba(255,255,255,.68);transition:color .2s,background .2s,border-color .2s,box-shadow .2s}#pill:hover,#pill:focus-visible,#pill[aria-expanded="true"]{background:rgba(255,255,255,.045);border-color:rgba(var(--ag-wp-accent-rgb, 96,165,250), .24);box-shadow:0 0 10px rgba(var(--ag-wp-accent-rgb, 96,165,250), .10);color:rgba(255,255,255,.92);outline:none}#pill:focus-visible{box-shadow:0 0 0 1px #ffffff40,0 0 10px rgba(var(--ag-wp-accent-rgb, 96,165,250), .10)}.context{display:flex;align-items:center;gap:5px}.separator{opacity:.4;margin:0 1px}.ring{width:16px;height:16px;flex:none;transform:rotate(-90deg)}.ring circle{fill:none;stroke-width:2.2}.ring-track{stroke:#ffffff1a}#ring-progress{stroke:url(#ring-gradient);stroke-linecap:round;transition:stroke-dasharray .8s ease}#ring-start{stop-color:#60a5fa}#ring-end{stop-color:#d9e9ff}#speed.live{color:#ffffffe6}#pill[data-compact="true"] [data-cache],#pill[data-compact="true"] [data-cache-separator],#pill[data-minimal="true"] [data-speed],#pill[data-minimal="true"] [data-speed-separator],#pill[data-minimal="true"] [data-cache],#pill[data-minimal="true"] [data-cache-separator]{display:none}</style><button id="pill" type="button" aria-label="用量与 TPS，展开明细" aria-expanded="false" aria-controls="popover"><span data-speed id="speed"><span id="tps">IDLE</span></span><span class="separator" data-speed-separator>·</span><span data-cache>缓存命中 <span id="inline-cache">—</span></span><span class="separator" data-cache-separator>·</span><span class="context"><svg class="ring" viewBox="0 0 16 16" aria-hidden="true"><defs><linearGradient id="ring-gradient"><stop id="ring-start"/><stop id="ring-end" offset="1"/></linearGradient></defs><circle class="ring-track" cx="8" cy="8" r="6"/><circle id="ring-progress" cx="8" cy="8" r="6" pathLength="100" stroke-dasharray="0 100"/></svg><span id="context-pct">—</span></span></button>`;
    document.body.append(inlineHost);
    const $ = id => root.querySelector(`#${id}`);
    const $inline = id => inlineRoot.querySelector(`#${id}`);
    const pill = $inline('pill'), popover = $('popover'), pets = $('pets');
    const contextTrack = $('context-track');
    const contextSlices = [
      { id: 'segment-system', label: '系统与规则', pattern: /system|prompt/i },
      { id: 'segment-conversation', label: '对话轮次', pattern: /conversation/i },
      { id: 'segment-tools', label: '工具与子代理', pattern: /tool/i },
    ];
    function showSlice(index) {
      if (index == null) {
        const context = data?.context;
        $('slice-readout').textContent = `输入 ${tokens(context?.inputTokens)} / 输出 ${tokens(context?.outputTokens)} / 缓存 ${tokens(context?.cachedTokens)}`;
        contextTrack.removeAttribute('data-hover');
        contextSlices.forEach(({ id }) => $(`${id}`).removeAttribute('data-active'));
        return;
      }
      const slice = contextSlices[index], context = data?.context, groups = context?.breakdown || [];
      const count = groups.length ? groups.filter(group => slice.pattern.test(String(group.name || ''))).reduce((sum, group) => sum + Math.max(0, Number(group.numTokens) || 0), 0)
        : [context?.inputTokens, context?.outputTokens, context?.cachedTokens][index];
      $('slice-readout').textContent = `${slice.label} · ${tokens(count).toLowerCase()} (${precisePercent(count == null || !context?.capacity ? null : count / context.capacity)})`;
      contextTrack.setAttribute('data-hover', 'true');
      contextSlices.forEach(({ id }, i) => i === index ? $(`${id}`).setAttribute('data-active', 'true') : $(`${id}`).removeAttribute('data-active'));
    }
    contextSlices.forEach(({ id }, index) => {
      $(`${id}`).addEventListener('pointerenter', () => showSlice(index), { signal });
      $(`${id}`).addEventListener('pointerleave', () => showSlice(null), { signal });
    });
    let config = { mascotAnchor: 'composer-right', ...settings }, demo = usageDemo, data = null, composer = null, disposed = false;
    let pollTimer, tickTimer, tintTimer, layoutTimer, request = null, requestEpoch = 0, busy = false;
    let lastActivity = Date.now(), lastStream = 0, textTps = 0, lastTextAt = 0, textTokens = 0, streamNode = null;
    let prismCard = null, prismFrame = 0, prismPoint = null;
    let cooldownUntil = 0, nextTint = 0, tint = [59, 130, 246];
    const auraSelector = '.surface-composer, [data-testid="agent-input-box"], [data-ag-composer]';
    let auraComposer = null;
    const previousAccent = ['--ag-wp-accent', '--ag-wp-accent-rgb'].map(key => document.documentElement.style.getPropertyValue(key));
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 16;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const activity = () => { lastActivity = Date.now(); };
    const rig = window.__agWallpaperMascots(pets, { signal, settings: config, onActivity: activity, onChange(patch) {
      config = { ...config, ...patch }; onSettingsChange?.(patch);
    } });
    const awake = () => !disposed && document.visibilityState !== 'hidden' && isPlaying();
    const effectiveTps = () => data?.tps?.generating ? data.tps.live : Date.now() - lastStream < 2500 ? textTps : 0;
    function syncComposerAura() {
      const candidates = [...document.querySelectorAll(auraSelector)];
      const target = candidates.find(node => !host.contains(node) && !dock.contains(node)) || composer;
      if (auraComposer && auraComposer !== target) {
        auraComposer.classList.remove('ag-wp-composer-aura');
        auraComposer.removeAttribute('data-ag-aura-active');
        auraComposer.removeAttribute('data-ag-aura-paused');
      }
      auraComposer = target || null;
      if (!auraComposer) return;
      const generating = Boolean(document.querySelector('[data-testid="stop-button"], [data-testid="cancel-button"], [data-testid="input-cancel-button"], [data-is-streaming="true"], [data-streaming="true"], [data-ag-streaming], .is-streaming')) || effectiveTps() > 0;
      const enabled = config.composerAura !== false && generating;
      auraComposer.classList.toggle('ag-wp-composer-aura', enabled);
      if (enabled) auraComposer.setAttribute('data-ag-aura-active', 'true');
      else auraComposer.removeAttribute('data-ag-aura-active');
      if (enabled) auraComposer.setAttribute('data-ag-aura-paused', String(document.visibilityState === 'hidden' || !isPlaying()));
      else auraComposer.removeAttribute('data-ag-aura-paused');
    }
    function detachPrismTracker() {
      if (!prismCard) return;
      prismCard.removeEventListener('pointermove', trackPrismPointer);
      prismCard.removeEventListener('pointerleave', clearPrismPointer);
      prismCard.style.removeProperty('--ag-px'); prismCard.style.removeProperty('--ag-py');
      prismCard = null; prismPoint = null;
      if (prismFrame) cancelAnimationFrame(prismFrame);
      prismFrame = 0;
    }
    function clearPrismPointer() {
      prismPoint = null;
      if (prismFrame) cancelAnimationFrame(prismFrame);
      prismFrame = 0;
      prismCard?.style.removeProperty('--ag-px'); prismCard?.style.removeProperty('--ag-py');
    }
    function trackPrismPointer(event) {
      if (!awake() || document.documentElement.classList.contains('ag-wp-optical-composer') === false) return;
      const rect = prismCard.getBoundingClientRect();
      prismPoint = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      if (prismFrame) return;
      prismFrame = requestAnimationFrame(() => {
        prismFrame = 0;
        if (!awake() || !prismCard || !prismPoint) return;
        prismCard.style.setProperty('--ag-px', `${prismPoint.x}px`);
        prismCard.style.setProperty('--ag-py', `${prismPoint.y}px`);
      });
    }
    function syncPrismTracker() {
      const enabled = config.opticalComposer !== false && awake();
      const next = enabled ? composer?.matches?.('.surface-composer-card, [data-ag-composer]') ? composer : composer?.querySelector?.('.surface-composer-card, [data-ag-composer]') : null;
      if (prismCard === next) return;
      detachPrismTracker();
      prismCard = next;
      if (!prismCard) return;
      prismCard.addEventListener('pointermove', trackPrismPointer, { passive: true });
      prismCard.addEventListener('pointerleave', clearPrismPointer, { passive: true });
    }
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const scrollBottom = $('scroll-bottom');
    const turnSelector = '[data-testid="user-message"], [data-message-author="user"], .surface-user-message';
    let conversationScroller = null;

    function findConversationScroller() {
      for (const selector of ['[data-testid="user-message"]', '[data-testid="conversation-view"]', '[data-cascade-id]', 'main']) {
        for (const marker of document.querySelectorAll(selector)) {
          for (let node = marker; node; node = node.parentElement) {
            if (node.scrollHeight > node.clientHeight + 80
              && (node === document.scrollingElement || /^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY))) return node;
          }
        }
      }
      return null;
    }
    function updateScrollBottom() {
      const rect = composer?.getBoundingClientRect();
      scrollBottom.hidden = !awake() || !conversationScroller || !rect || rect.width <= 100 || rect.height <= 20
        || rect.bottom <= 0 || rect.top >= innerHeight
        || conversationScroller.scrollHeight - conversationScroller.scrollTop - conversationScroller.clientHeight < 140;
      if (scrollBottom.hidden) return;
      scrollBottom.style.left = `${rect.left + rect.width / 2 - 16}px`;
      scrollBottom.style.top = `${rect.top - 44}px`;
    }
    function setConversationScroller(next) {
      if (conversationScroller === next) return;
      if (conversationScroller) {
        conversationScroller.removeEventListener('scroll', updateScrollBottom);
        resize.unobserve(conversationScroller);
      }
      conversationScroller = next;
      if (next) {
        next.addEventListener('scroll', updateScrollBottom, { passive: true, signal });
        resize.observe(next);
      }
    }
    function navigateTurn(event) {
      if (!awake() || !event.altKey || event.ctrlKey || event.metaKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      setConversationScroller(findConversationScroller());
      const turns = [...document.querySelectorAll(turnSelector)].filter(turn => (!conversationScroller || conversationScroller.contains(turn))
        && !turn.parentElement?.closest?.(turnSelector));
      const top = conversationScroller && conversationScroller !== document.scrollingElement
        ? conversationScroller.getBoundingClientRect().top + conversationScroller.clientTop : 0;
      const target = event.key === 'ArrowUp'
        ? turns.filter(turn => turn.getBoundingClientRect().top < top - 2).at(-1)
        : turns.find(turn => turn.getBoundingClientRect().top > top + 2);
      if (!target) return;
      target.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
      event.preventDefault();
    }
    scrollBottom.addEventListener('click', () => {
      if (awake() && conversationScroller) conversationScroller.scrollTo({ top: conversationScroller.scrollHeight, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    }, { signal });

    function setAccent(rgb) {
      tint = rgb;
      document.documentElement.style.setProperty('--ag-wp-accent', `rgb(${rgb.join(',')})`);
      document.documentElement.style.setProperty('--ag-wp-accent-rgb', rgb.join(','));
    }
    function sampleTint() {
      let target = [59, 130, 246];
      const media = getMedia();
      if (config.adaptiveTint && ctx && media && ['VIDEO', 'IMG'].includes(media.tagName)) {
        try {
          ctx.drawImage(media, 0, 0, 16, 16);
          const pixels = ctx.getImageData(0, 0, 16, 16).data;
          // Pick the most colorful hue family, avoiding dark/grey averages.
          const bins = Array.from({ length: 12 }, () => ({ sum: [0, 0, 0], weight: 0 }));
          for (let i = 0; i < pixels.length; i += 4) {
            const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]], max = Math.max(...rgb), min = Math.min(...rgb), delta = max - min;
            if (max < 48 || min > 232 || delta < 22) continue;
            let hue = max === rgb[0] ? (rgb[1] - rgb[2]) / delta : max === rgb[1] ? 2 + (rgb[2] - rgb[0]) / delta : 4 + (rgb[0] - rgb[1]) / delta;
            hue = (hue * 60 + 360) % 360;
            const bin = bins[Math.floor(hue / 30)], weight = delta / 255;
            bin.weight += weight; rgb.forEach((v, j) => { bin.sum[j] += v * weight; });
          }
          const best = bins.sort((a, b) => b.weight - a.weight)[0];
          if (best.weight) {
            target = best.sum.map(n => n / best.weight);
            const max = Math.max(...target), min = Math.min(...target);
            target = target.map(n => Math.round(105 + (n - min) / Math.max(1, max - min) * 140));
          }
        } catch { /* Tainted canvas / unloaded media use the same calm blue fallback. */ }
      }
      setAccent(tint.map((n, i) => Math.abs(target[i] - n) <= 2 ? target[i] : Math.round(n + (target[i] - n) * 0.45)));
      clearTimeout(tintTimer); tintTimer = null;
      if (awake()) {
        const settling = Math.max(...target.map((n, i) => Math.abs(n - tint[i]))) > 2;
        if (settling || media?.tagName === 'VIDEO') tintTimer = setTimeout(sampleTint, settling ? 180 : 4000);
      }
    }
    const countdown = at => {
      if (!at) return '—';
      const s = Math.max(0, Math.ceil((Date.parse(at) - Date.now()) / 1000));
      return s ? `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m` : 'READY';
    };
    function updateCountdowns() {
      $('five-reset').textContent = countdown(data?.quota?.fiveHour?.resetAt);
      $('week-reset').textContent = countdown(data?.quota?.weekly?.resetAt);
      const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      $('refresh').disabled = busy || remaining > 0;
      $('refresh').textContent = busy ? '正在读取…' : remaining ? `冷却 ${remaining}s` : '刷新';
    }
    let poolRows = [];
    function renderModelPools(groups) {
      const pools = groups.flatMap(group => [['fiveHour', '5h'], ['weekly', '每周']]
        .filter(([key]) => group[key]?.available)
        .map(([key, label]) => ({ name: `${group.name} · ${label}`, window: group[key] })));
      const container = $('model-pools');
      while (poolRows.length > pools.length) poolRows.pop().element.remove();
      pools.forEach((pool, index) => {
        if (!poolRows[index]) {
          const element = document.createElement('div'); element.className = 'pool';
          const row = document.createElement('div'); row.className = 'row';
          const name = document.createElement('span'); name.className = 'pool-name';
          const value = document.createElement('span'); value.className = 'mono';
          const track = document.createElement('div'); track.className = 'meter';
          const bar = document.createElement('i');
          row.append(name, value); track.append(bar); element.append(row, track); container.append(element);
          poolRows.push({ element, name, value, bar });
        }
        const row = poolRows[index];
        row.name.textContent = `◇ ${pool.name}`;
        row.value.textContent = `${percent(pool.window.remaining)} · ${countdown(pool.window.resetAt)}`;
        row.bar.style.width = `${(pool.window.remaining ?? 0) * 100}%`;
      });
    }
    function render() {
      pill.hidden = !config.showUsage; pets.hidden = !config.showMascots;
      if (!config.showUsage) openPopover(false);
      const context = data?.context, quota = data?.quota, live = effectiveTps();
      const ratio = context?.ratio;
      $('compact-btn').dataset.warning = String(Number(ratio) >= 0.75);
      // Blend into warning hues near the thresholds instead of jumping between colors.
      const mix = (a, b, t) => a.map((n, i) => Math.round(n + (b[i] - n) * t));
      const amber = [239, 181, 93], coral = [241, 124, 112];
      const rgb = ratio >= .85 ? mix(amber, coral, clamp((ratio - .85) / .03, 0, 1))
        : mix(tint, amber, clamp(((ratio ?? 0) - .72) / .03, 0, 1));
      $inline('ring-progress').setAttribute('stroke-dasharray', `${(ratio ?? 0) * 100} 100`);
      $inline('context-pct').textContent = percent(ratio);
      $('capacity').textContent = `${(context?.capacity ?? 512000) / 1000}K 上下文`;
      const groups = context?.breakdown || [];
      const named = groups.map(group => [String(group.name || '').toLowerCase(), Math.max(0, Number(group.numTokens) || 0)]);
      const sumMatching = pattern => named.filter(([name]) => pattern.test(name)).reduce((sum, [, value]) => sum + value, 0);
      const parts = groups.length ? [sumMatching(/system|prompt/), sumMatching(/conversation/), sumMatching(/tool/)]
        : [context?.inputTokens || 0, context?.outputTokens || 0, context?.cachedTokens || 0];
      const total = parts.reduce((sum, value) => sum + value, 0) || 1;
      contextSlices.forEach(({ id }, index) => { $(`${id}`).style.width = `${parts[index] / total * Math.min(100, (ratio ?? 0) * 100)}%`; });
      if (!contextTrack.hasAttribute('data-hover')) showSlice(null);
      const speed = live > 0 ? live : data?.tps?.recent ?? data?.tps?.average;
      $inline('tps').textContent = speed > 0 ? `${rate(speed)} tok/s` : 'IDLE';
      $inline('tps').title = live > 0 ? '实时生成速度' : '最近 / 平均生成速度';
      $inline('speed').classList.toggle('live', live > 0);
      popover.toggleAttribute('data-idle', live <= 0);
      for (const [key, window] of [['five', quota?.fiveHour], ['week', quota?.weekly]]) {
        $(`${key}-pct`).textContent = percent(window?.remaining);
        $(`${key}-bar`).style.width = `${(window?.remaining ?? 0) * 100}%`;
        const remaining = window?.remaining;
        $(`${key}-bar`).dataset.health = remaining == null ? 'unknown' : remaining <= .15 ? 'low' : remaining < .35 ? 'tight' : 'healthy';
      }
      const remainingValues = [quota?.fiveHour?.remaining, quota?.weekly?.remaining, ...(quota?.groups || []).flatMap(group => [group.fiveHour, group.weekly].filter(pool => pool?.available).map(pool => pool.remaining))];
      const knownRemaining = remainingValues.filter(value => Number.isFinite(value));
      const pace = $('quota-pace');
      const paceState = !data?.available || !knownRemaining.length ? 'unknown' : Math.min(...knownRemaining) <= .15 ? 'low' : Math.min(...knownRemaining) <= .35 ? 'tight' : 'healthy';
      pace.dataset.state = paceState;
      pace.textContent = ({ healthy: '充裕', tight: '余量偏紧', low: '额度偏低', unknown: '待命' })[paceState];
      renderModelPools(quota?.groups || []);
      $('context-used').textContent = `${tokens(context?.used).toLowerCase()} / ${tokens(context?.capacity ?? 512000).toLowerCase()} · ${precisePercent(ratio)}`;
      $('input').textContent = tokens(context?.inputTokens); $('output').textContent = tokens(context?.outputTokens);
      $('cache').textContent = $inline('inline-cache').textContent = precisePercent(context?.cacheHitRate);
      $('cached').textContent = tokens(context?.cachedTokens);
      $('rates').textContent = `${rate(speed)} tok/s`;
      $('rates').title = `平均 ${rate(data?.tps?.average)} tok/s`;
      $('model').textContent = data?.modelName || data?.model || 'Antigravity Session';
      $('source').textContent = demo ? 'Demo 预览' : data?.source === 'renderer' ? 'Renderer RPC' : live > 0 && !data?.tps?.generating ? '页面流式估算' : data?.available ? '本地 RPC' : 'RPC 离线';
      const mode = demo ? 'DEMO' : data?.available ? 'LIVE' : 'OFFLINE';
      $('mode').textContent = mode; $('mode').setAttribute('data-mode', mode);
      $('reason').textContent = !data ? '正在连接本地 Antigravity…' : data.reason ? `本地数据暂不可用 · ${data.reason}` : '';
      $('reason').hidden = data != null && !data.reason;
      updateCountdowns();
    }
    async function poll(force = false) {
      clearTimeout(pollTimer);
      if (!awake() || busy || !config.showUsage && !config.showMascots) return;
      busy = true; render();
      request = new AbortController();
      const epoch = requestEpoch;
      try {
        const query = new URLSearchParams({ demo: demo ? '1' : '0', force: force ? '1' : '0' });
        const response = await fetch(`${baseUrl}/api/usage?${query}`, { signal: AbortSignal.any([signal, request.signal, AbortSignal.timeout(12000)]) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        let next = await response.json();
        if (!next.available && !demo && typeof window.__agWallpaperRendererUsage === 'function') {
          next = await window.__agWallpaperRendererUsage({ force }) || next;
        }
        if (epoch !== requestEpoch || disposed) return;
        data = next;
      cooldownUntil = Date.now() + (data.refresh?.remainingMs || 0);
      } catch (error) {
        if (signal.aborted || request.signal.aborted) return;
        data = { available: false, reason: error.message };
      } finally {
        busy = false;
        if (!disposed) { render(); if (awake()) pollTimer = setTimeout(poll, 2500); }
      }
    }
    function openPopover(open) {
      popover.hidden = !open; pill.setAttribute('aria-expanded', String(open));
      if (open) { updateCountdowns(); position(); }
    }
    let lastInlineStyle = inlineHost.style.cssText;
    function setInlineStyle(value) {
      if (lastInlineStyle !== value) {
        inlineHost.style.cssText = value;
        lastInlineStyle = value;
      }
    }
    function writeDataset(element, key, value) {
      if (element.dataset[key] !== value) element.dataset[key] = value;
    }
    function position() {
      const rect = composer?.getBoundingClientRect();
      const hasComposer = rect && rect.width > 100 && rect.height > 20 && rect.bottom > 0 && rect.top < innerHeight;
      const dockRect = dock.getBoundingClientRect();
      const width = pill.getBoundingClientRect().width || 280;
      const footer = composer?.matches?.('.agy-composer-footer') ? composer : composer?.querySelector?.('.agy-composer-footer')
        || composer?.querySelector?.('.agy-composer-footer, [data-ag-composer] .toolbar');
      const previewToolbar = composer?.matches?.('[data-ag-composer]') ? composer.querySelector('.toolbar') : null;
      const targetFooter = footer || previewToolbar;
      let inline = false;
      if (hasComposer && targetFooter) {
        if (targetFooter.classList?.contains('agy-composer-footer') && targetFooter.children.length >= 2) {
          const refNode = targetFooter.lastElementChild;
          if (inlineHost.parentElement !== targetFooter || inlineHost.nextElementSibling !== refNode) targetFooter.insertBefore(inlineHost, refNode);
          inline = true;
        } else {
          const send = targetFooter.querySelector?.('.send');
          if (send) {
            if (inlineHost.parentElement !== targetFooter || inlineHost.nextElementSibling !== send) targetFooter.insertBefore(inlineHost, send);
            inline = true;
          }
        }
      }
      if (!inline) {
        if (inlineHost.parentElement !== document.body) document.body.append(inlineHost);
        setInlineStyle(`position:fixed;right:${Math.max(8, innerWidth - dockRect.left + 10)}px;bottom:${Math.max(8, innerHeight - dockRect.bottom + 3)}px;display:inline-flex;align-items:center;flex:0 0 auto;margin:0;`);
      } else {
        setInlineStyle('display:inline-flex;align-items:center;flex:0 0 auto;margin-left:auto;margin-right:6px;');
      }
      const availableWidth = targetFooter?.getBoundingClientRect?.().width || inlineHost.getBoundingClientRect().width || innerWidth;
      writeDataset(pill, 'compact', String(availableWidth < 640));
      writeDataset(pill, 'minimal', String(availableWidth < 460));
      const pillRect = inlineHost.getBoundingClientRect();
      pets.hidden = !config.showMascots || !hasComposer;
      if (hasComposer) rig.layout({ left: rect.left, top: rect.top, width: rect.width });
      setConversationScroller(awake() ? findConversationScroller() : null);
      updateScrollBottom();
      if (popover.hidden) return;
      const popWidth = Math.min(328, innerWidth - 24);
      const popHeight = Math.min(popover.scrollHeight || 450, innerHeight - 24);
      popover.style.left = `${clamp(pillRect.right - popWidth, 12, innerWidth - popWidth - 12)}px`;
      popover.style.top = `${clamp(pillRect.top - popHeight - 10, 12, innerHeight - popHeight - 12)}px`;
    }
    const resize = new ResizeObserver(position);
    function findComposer() {
      clearTimeout(layoutTimer); layoutTimer = null;
      const outer = [...document.querySelectorAll('.surface-composer, [data-testid="agent-input-box"], [data-ag-composer]')];
      const candidates = [...outer, ...document.querySelectorAll('.agy-composer-footer, textarea, [contenteditable="true"]')];
      const next = candidates.find(node => !host.contains(node) && !dock.contains(node) && node.getBoundingClientRect().width > 100);
      const container = outer.includes(next) ? next : next?.closest('.surface-composer, [data-testid="agent-input-box"], [data-ag-composer], form, [class*="composer"], [class*="input-box"], [class*="inputBox"]') || next?.parentElement || null;
      if (composer !== container) { if (composer) resize.unobserve(composer); composer = container; if (composer) resize.observe(composer); }
      syncComposerAura();
      if (awake()) syncPrismTracker(); else detachPrismTracker();
      position();
    }
    const scheduleLayout = () => { if (!layoutTimer && awake()) layoutTimer = setTimeout(findComposer, 180); };
    function inlinePlacementIsValid() {
      const footer = composer?.matches?.('.agy-composer-footer') ? composer : composer?.querySelector?.('.agy-composer-footer')
        || composer?.querySelector?.('.agy-composer-footer, [data-ag-composer] .toolbar');
      const previewToolbar = composer?.matches?.('[data-ag-composer]') ? composer.querySelector('.toolbar') : null;
      const targetFooter = footer || previewToolbar;
      if (!targetFooter) return inlineHost.parentElement === document.body;
      if (targetFooter.classList?.contains('agy-composer-footer') && targetFooter.children.length >= 2) {
        return inlineHost.parentElement === targetFooter && inlineHost.nextElementSibling === targetFooter.lastElementChild;
      }
      const send = targetFooter.querySelector?.('.send');
      return send ? inlineHost.parentElement === targetFooter && inlineHost.nextElementSibling === send : inlineHost.parentElement === document.body;
    }
    const mutation = new MutationObserver(records => {
      syncComposerAura();
      if (!awake()) { detachPrismTracker(); return; }
      syncPrismTracker();
      updateScrollBottom();
      const relevant = records.filter(record => !host.contains(record.target) && !inlineHost.contains(record.target));
      if (!composer?.isConnected || !inlineHost.isConnected || !inlinePlacementIsValid()
        || relevant.some(record => record.type === 'childList' || record.type === 'attributes' && record.attributeName === 'class')) scheduleLayout();
      // Observe only marked assistant streaming nodes. Composer edits never count as output.
      const streaming = new Set();
      for (const record of relevant) {
        const node = record.target.nodeType === 3 ? record.target.parentElement : record.target;
        const target = node.closest?.('[data-is-streaming="true"], [data-streaming="true"], [data-ag-streaming], .is-streaming');
        if (target && !composer?.contains(target)) streaming.add(target);
      }
      if (!streaming.size) return;
      const target = [...streaming].at(-1);
      if (streamNode !== target) { streamNode = target; lastTextAt = 0; textTps = 0; }
      const total = (target.textContent?.length || 0) / 4;
      const now = Date.now(), elapsed = (now - lastTextAt) / 1000;
      if (lastTextAt && elapsed >= 0.25 && total >= textTokens) {
        const measured = (total - textTokens) / elapsed;
        if (measured > 0) { textTps = textTps ? textTps * 0.35 + measured * 0.65 : measured; lastStream = now; activity(); }
      }
      if (!lastTextAt || elapsed >= 0.25 || total < textTokens) { textTokens = total; lastTextAt = now; }
    });
    function tick() {
      if (!awake()) return;
      const live = effectiveTps();
      syncComposerAura();
      if (live > 0) activity();
      if (config.showMascots) rig.draw({ tps: live, pressure: (data?.context?.ratio ?? 0) >= 0.8 || [data?.quota?.fiveHour?.remaining, data?.quota?.weekly?.remaining].some(n => n != null && n <= 0.2),
        dozing: Date.now() - lastActivity > 45_000, still: reducedMotion.matches });
      // Countdown text and the client streaming estimate only need 1 Hz updates.
      if (Date.now() - nextTint > 1000) { nextTint = Date.now(); render(); }
      tickTimer = setTimeout(tick, config.showMascots && !reducedMotion.matches ? 100 : 1000);
    }
    function syncPower() {
      clearTimeout(tickTimer); clearTimeout(tintTimer); clearTimeout(pollTimer); clearTimeout(layoutTimer);
      layoutTimer = null;
      mutation.disconnect(); resize.disconnect();
      setConversationScroller(null); updateScrollBottom();
      document.documentElement.classList.toggle('ag-wp-optical-paused', !awake() || reducedMotion.matches);
      host.toggleAttribute('data-paused', !awake());
      syncComposerAura();
      if (awake()) syncPrismTracker(); else detachPrismTracker();
      rig.setPaused(!awake() || !config.showMascots);
      if (!awake()) { request?.abort(); return; }
      mutation.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-streaming', 'data-is-streaming', 'class'] });
      resize.observe(dock); resize.observe(inlineHost); composer = null; findComposer();
      sampleTint(); tick(); void poll();
    }
    let mediaController;
    function wallpaperChanged() {
      mediaController?.abort(); mediaController = new AbortController();
      const media = getMedia();
      const mediaSignal = AbortSignal.any([signal, mediaController.signal]);
      for (const name of ['loadeddata', 'load']) media?.addEventListener(name, () => { clearTimeout(tintTimer); sampleTint(); }, { signal: mediaSignal });
      for (const name of ['pause', 'playing']) media?.addEventListener(name, syncPower, { signal: mediaSignal });
      // Restart with a new canvas backing store after a cross-origin taint.
      canvas.width = 16;
      syncPower();
    }
    const mediaObserver = new MutationObserver(wallpaperChanged);
    mediaObserver.observe(layer, { childList: true });
    pill.addEventListener('click', event => { event.stopPropagation(); openPopover(popover.hidden); }, { signal });
    let compactFeedbackTimer;
    $('compact-btn').addEventListener('click', () => {
      const targetComposer = composer || document.querySelector(auraSelector);
      const editor = targetComposer?.querySelector?.('[data-lexical-editor="true"], [contenteditable="true"], textarea')
        || document.querySelector('[data-lexical-editor="true"], [contenteditable="true"], textarea');
      if (editor) {
        editor.focus();
        if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
          const start = editor.selectionStart ?? editor.value.length;
          const end = editor.selectionEnd ?? start;
          editor.value = `${editor.value.slice(0, start)}/compact${editor.value.slice(end)}`;
          editor.setSelectionRange?.(start + 8, start + 8);
          editor.dispatchEvent(new Event('input', { bubbles: true }));
        } else if (!document.execCommand?.('insertText', false, '/compact')) {
          const selection = window.getSelection?.();
          if (selection?.rangeCount && editor.contains(selection.anchorNode)) selection.getRangeAt(0).insertNode(document.createTextNode('/compact'));
          else editor.append(document.createTextNode('/compact'));
          editor.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
      try { void navigator.clipboard?.writeText('/compact'); } catch {}
      const button = $('compact-btn');
      button.textContent = '✓ 已填入'; button.dataset.filled = 'true';
      clearTimeout(compactFeedbackTimer);
      compactFeedbackTimer = setTimeout(() => { button.textContent = '/compact'; delete button.dataset.filled; }, 1400);
    }, { signal });
    $('refresh').addEventListener('click', () => void poll(true), { signal });
    const closeOutside = event => {
      const path = event.composedPath?.() || [event.target];
      if (![inlineHost, pill, host, popover].some(node => path.includes(node))) openPopover(false);
    };
    document.addEventListener('pointerdown', event => { closeOutside(event); activity(); }, { signal });
    document.addEventListener('click', closeOutside, { signal });
    document.addEventListener('keydown', event => { activity(); if (event.key === 'Escape') { openPopover(false); } navigateTurn(event); }, { signal });
    document.addEventListener('visibilitychange', syncPower, { signal });
    addEventListener('resize', scheduleLayout, { signal });
    addEventListener('scroll', scheduleLayout, { signal, capture: true, passive: true });
    reducedMotion.addEventListener('change', syncPower, { signal });
    setAccent(tint); render(); wallpaperChanged();
    return {
      updateSettings(next) { config = { ...config, ...next }; rig.update(config); render(); position(); syncPrismTracker(); syncPower(); },
      resetMascots() { rig.reset(); render(); position(); },
      celebrate() { rig.celebrate(); sampleTint(); },
      wallpaperChanged,
      syncPower,
      setDemo(value) { demo = Boolean(value); requestEpoch++; request?.abort(); data = null; cooldownUntil = 0; render(); if (!busy) void poll(); },
      destroy() {
        disposed = true; requestEpoch++; controller.abort(); request?.abort(); mediaController?.abort();
        setConversationScroller(null); scrollBottom.remove();
        auraComposer?.classList.remove('ag-wp-composer-aura'); auraComposer?.removeAttribute('data-ag-aura-active'); auraComposer?.removeAttribute('data-ag-aura-paused'); auraComposer = null;
        for (const timer of [pollTimer, tickTimer, tintTimer, layoutTimer, compactFeedbackTimer]) clearTimeout(timer);
        detachPrismTracker(); document.documentElement.classList.remove('ag-wp-optical-paused'); mutation.disconnect(); resize.disconnect(); mediaObserver.disconnect(); rig.destroy(); host.remove(); inlineHost.remove(); canvas.width = canvas.height = 0;
        ['--ag-wp-accent', '--ag-wp-accent-rgb'].forEach((key, i) => { if (previousAccent[i]) document.documentElement.style.setProperty(key, previousAccent[i]); else document.documentElement.style.removeProperty(key); });
      },
    };
  };
})();
