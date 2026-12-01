(() => {
  window.__agWallpaperInstall = async function ({ baseUrl, wallpapers: initialWallpapers, darkness = 0.55, usageDemo = false }) {
    window.__agWallpaper?.destroy();
    const controller = new AbortController();
    const { signal } = controller;
    let wallpapers = [...initialWallpapers];
    let serverSettings = {};
    try {
      const response = await fetch(`${baseUrl}/api/wallpapers`, { signal });
      if (response.ok) {
        const latest = await response.json();
        if (Array.isArray(latest.wallpapers)) wallpapers = latest.wallpapers;
        if (latest.settings && typeof latest.settings === 'object') serverSettings = latest.settings;
      }
    } catch { /* 回退到注入时的初始列表 */ }
    let localSaved = {};
    try { localSaved = JSON.parse(localStorage.getItem('ag-wallpaper-settings') || '{}'); } catch {}
    const saved = { ...localSaved, ...serverSettings };
    let current = wallpapers.find((item) => item.id === saved.id) || wallpapers.find((item) => item.type === 'video') || wallpapers[0];
    let dim = typeof saved.darkness === 'number' ? Math.min(0.95, Math.max(0, saved.darkness)) : darkness;
    let convOverlay = typeof saved.convOverlay === 'number' && Number.isFinite(saved.convOverlay) ? Math.min(0.85, Math.max(0, saved.convOverlay)) : 0.22;
    let muted = typeof saved.muted === 'boolean' ? saved.muted : true;
    let volume = typeof saved.volume === 'number' && Number.isFinite(saved.volume) ? Math.min(1, Math.max(0, saved.volume)) : 0.6;
    let showProgress = typeof saved.showProgress === 'boolean' ? saved.showProgress : true;
    const widgetSettings = Object.fromEntries(['showUsage', 'showMascots', 'adaptiveTint'].map(key => [key, typeof saved[key] === 'boolean' ? saved[key] : true]));
    widgetSettings.opticalComposer = typeof saved.opticalComposer === 'boolean' ? saved.opticalComposer : true;
    widgetSettings.facetedSurfaces = typeof saved.facetedSurfaces === 'boolean' ? saved.facetedSurfaces : true;
    widgetSettings.codeEnhance = typeof saved.codeEnhance === 'boolean' ? saved.codeEnhance : true;
    widgetSettings.composerAura = typeof saved.composerAura === 'boolean' ? saved.composerAura : true;
    widgetSettings.mascotAnchor = ['composer-left', 'composer-right', 'custom'].includes(saved.mascotAnchor) ? saved.mascotAnchor : 'composer-right';
    widgetSettings.habitatProp = ['auto', 'lamp', 'candle', 'starjar', 'coffee', 'cactus', 'books', 'vinyl'].includes(saved.habitatProp) ? saved.habitatProp : 'auto';
    // The rig migrates legacy viewport x/y to independent ledge ratios.
    widgetSettings.mascotPosition = saved.mascotPosition || null;
    let widgets;
    let media;
    let enabled = true;
    let active = true;
    let seeking = false;

    const style = document.createElement('style');
    style.id = 'ag-wallpaper-style';
    style.textContent = `
      html.ag-wallpaper-active, html.ag-wallpaper-active body { background: transparent !important; }
      html.ag-wallpaper-active body > .monaco-workbench { position: relative !important; z-index: 1 !important; }
      html.ag-wallpaper-active body > #root,
      html.ag-wallpaper-active body > #app { position: relative; z-index: 1; isolation:isolate; }
      html.ag-wallpaper-active #root,
      html.ag-wallpaper-active #app,
      html.ag-wallpaper-active .agy-shell,
      html.ag-wallpaper-active .agy-inset-shell,
      html.ag-wallpaper-active .agy-sheet,
      html.ag-wallpaper-active .agy-shell .bg-sidebar:not([role="dialog"]):not([role="menu"]),
      html.ag-wallpaper-active .ag-wallpaper-shell { background-color: transparent !important; }
      html.ag-wallpaper-active .monaco-workbench,
      html.ag-wallpaper-active .monaco-workbench .part,
      html.ag-wallpaper-active .monaco-workbench .editor-container,
      html.ag-wallpaper-active .monaco-workbench .editor-instance,
      html.ag-wallpaper-active .monaco-workbench .monaco-editor,
      html.ag-wallpaper-active .monaco-workbench .monaco-editor-background,
      html.ag-wallpaper-active .monaco-workbench .margin,
      html.ag-wallpaper-active .monaco-workbench .monaco-scrollable-element > .monaco-list-rows,
      html.ag-wallpaper-active .monaco-workbench .terminal-wrapper,
      html.ag-wallpaper-active .monaco-workbench .xterm-viewport,
      html.ag-wallpaper-active .monaco-workbench .pane-body { background-color: transparent !important; }
      html.ag-wallpaper-active .monaco-workbench {
        --vscode-editor-background: transparent !important;
        --vscode-sideBar-background: transparent !important;
        --vscode-panel-background: transparent !important;
        --vscode-terminal-background: transparent !important;
      }
      html.ag-wallpaper-active [data-testid="conversation-view"],
      html.ag-wallpaper-active [data-cascade-id] {
        background-color: rgba(12, 14, 20, var(--ag-wp-conv-overlay, 0.22));
      }
      .ag-wp-composer-aura[data-ag-aura-active="true"] {
        position: relative;
        box-shadow: 0 0 0 1px rgba(var(--ag-wp-accent-rgb, 59, 130, 246), .22),
          0 0 18px rgba(var(--ag-wp-accent-rgb, 59, 130, 246), .14),
          inset 0 1px rgba(255,255,255,.32) !important;
        transition: box-shadow .35s ease, opacity .35s ease;
        animation: ag-wp-composer-breathe 2.8s ease-in-out infinite alternate;
      }
      html.ag-wallpaper-active .ag-wp-composer-aura[data-ag-aura-active="true"][data-ag-aura-paused="true"] { animation-play-state: paused; }
      @keyframes ag-wp-composer-breathe {
        from { box-shadow: 0 0 0 1px rgba(var(--ag-wp-accent-rgb, 59, 130, 246), .16), 0 0 12px rgba(var(--ag-wp-accent-rgb, 59, 130, 246), .08), inset 0 1px rgba(255,255,255,.22); }
        to { box-shadow: 0 0 0 1px rgba(var(--ag-wp-accent-rgb, 59, 130, 246), .3), 0 0 22px rgba(var(--ag-wp-accent-rgb, 59, 130, 246), .18), inset 0 1px rgba(255,255,255,.38); }
      }
      html.ag-wallpaper-active.ag-wp-optical-composer [data-testid="agent-input-box"],
      html.ag-wallpaper-active.ag-wp-optical-composer .surface-composer {
        background: transparent !important; border: 0 !important; outline: none !important; box-shadow: none !important;
      }
      html.ag-wallpaper-active.ag-wp-optical-composer .surface-composer-card,
      html.ag-wallpaper-active.ag-wp-optical-composer [data-ag-composer] {
        position: relative !important; isolation: isolate; overflow: visible !important;
        background: linear-gradient(180deg, rgba(24,26,34,.74), rgba(15,17,23,.82)) !important;
        backdrop-filter: blur(22px) saturate(155%) !important; -webkit-backdrop-filter: blur(22px) saturate(155%) !important;
        border: 1px solid rgba(255,255,255,.13) !important; border-radius: 18px !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,.12), 0 12px 34px rgba(0,0,0,.42), 0 2px 8px rgba(0,0,0,.24) !important;
        transition: border-color .32s ease, box-shadow .32s ease;
      }
      html.ag-wallpaper-active.ag-wp-optical-composer .surface-composer-card:focus-within,
      html.ag-wallpaper-active.ag-wp-optical-composer [data-ag-composer]:focus-within {
        border-color: rgba(var(--ag-wp-accent-rgb, 96, 165, 250), .46) !important;
        box-shadow: inset 0 1px 0 rgba(var(--ag-wp-accent-rgb, 96, 165, 250), .28), 0 12px 34px rgba(0,0,0,.42), 0 2px 8px rgba(0,0,0,.24) !important;
      }
      html.ag-wallpaper-active.ag-wp-optical-composer .surface-composer-card::before {
        content: ""; position: absolute; inset: 0; z-index: 3; padding: 1px; border-radius: inherit; pointer-events: none;
        background: radial-gradient(240px circle at var(--ag-px, -9999px) var(--ag-py, -9999px), rgba(var(--ag-wp-accent-rgb, 122, 162, 255), .62), rgba(255,255,255,.18) 38%, transparent 72%);
        -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0); -webkit-mask-composite: xor;
        mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0); mask-composite: exclude;
      }
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer [data-testid="model-selector-trigger"],
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer > div:first-child button:not([data-testid="permissions-selector-trigger"]):not([data-testid="send-button"]):not([data-testid="input-cancel-button"]) {
        height: 28px !important; min-height: 28px !important; border-radius: 999px !important;
        background: rgba(255,255,255,.055) !important; border: 1px solid rgba(255,255,255,.11) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,.08) !important; transition: background .2s ease, transform .28s cubic-bezier(.2,.8,.2,1), border-color .2s ease;
      }
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer [data-testid="model-selector-trigger"]:hover,
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer > div:first-child button:not([data-testid="permissions-selector-trigger"]):not([data-testid="send-button"]):not([data-testid="input-cancel-button"]):hover { background: rgba(255,255,255,.105) !important; border-color: rgba(255,255,255,.2) !important; }
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer > div:first-child button:active { transform: scale(.95); }
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer > div:not([data-ag-wallpaper-telemetry="1"]) [data-testid="permissions-selector-trigger"] {
        border: 1px solid transparent !important; border-radius: 999px !important; background: transparent !important; transition: background .2s ease, border-color .2s ease;
      }
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer > div:not([data-ag-wallpaper-telemetry="1"]) [data-testid="permissions-selector-trigger"]:hover { background: rgba(186,210,255,.09) !important; border-color: rgba(255,255,255,.1) !important; }
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer > div:not([data-ag-wallpaper-telemetry="1"]) [data-testid="send-button"]:not(:disabled) {
        border: 1px solid rgba(255,255,255,.2) !important; background: linear-gradient(180deg, rgba(255,255,255,.22), rgba(255,255,255,.09)) !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,.24), 0 4px 12px rgba(0,0,0,.24) !important; transition: transform .25s cubic-bezier(.2,.8,.2,1), box-shadow .2s ease, filter .2s ease;
      }
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer > div:not([data-ag-wallpaper-telemetry="1"]) [data-testid="send-button"]:not(:disabled):hover { transform: translateY(-1px); filter: brightness(1.12); }
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer > div:not([data-ag-wallpaper-telemetry="1"]) [data-testid="send-button"]:not(:disabled):active { transform: scale(.92); }
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer > div:not([data-ag-wallpaper-telemetry="1"]) [data-testid="input-cancel-button"] { position: relative; isolation: isolate; }
      html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer > div:not([data-ag-wallpaper-telemetry="1"]) [data-testid="input-cancel-button"]::before {
        content: ""; position: absolute; inset: -4px; border-radius: 50%; border: 1px solid transparent;
        background: conic-gradient(from 0deg, transparent 0 68%, rgba(var(--ag-wp-accent-rgb, 96,165,250),.78) 84%, rgba(255,255,255,.36) 91%, transparent 100%) border-box;
        -webkit-mask: linear-gradient(#fff 0 0) padding-box, linear-gradient(#fff 0 0); -webkit-mask-composite: xor; mask-composite: exclude;
        animation: ag-wp-orbit-spin 2.6s linear infinite;
      }
      @keyframes ag-wp-orbit-spin { to { transform: rotate(360deg); } }
      html.ag-wallpaper-active.ag-wp-optical-composer.ag-wp-optical-paused .agy-composer-footer > div:not([data-ag-wallpaper-telemetry="1"]) [data-testid="input-cancel-button"]::before { animation-play-state: paused; }
      @media (prefers-reduced-motion: reduce) { html.ag-wallpaper-active.ag-wp-optical-composer .agy-composer-footer > div:not([data-ag-wallpaper-telemetry="1"]) [data-testid="input-cancel-button"]::before { animation: none; } }
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid="user-message"],
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-message-author="user"],
      html.ag-wallpaper-active.ag-wp-faceted-surfaces .surface-user-message {
        background: linear-gradient(180deg, rgba(30,33,44,.72), rgba(20,22,30,.78)) !important;
        backdrop-filter: blur(16px) saturate(145%) !important; -webkit-backdrop-filter: blur(16px) saturate(145%) !important;
        border: 1px solid rgba(255,255,255,.11) !important; box-shadow: inset 0 1px 0 rgba(255,255,255,.09) !important;
        transition: border-color .24s ease;
      }
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid="user-message"]:hover,
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-message-author="user"]:hover,
      html.ag-wallpaper-active.ag-wp-faceted-surfaces .surface-user-message:hover { border-color: rgba(var(--ag-wp-accent-rgb, 96,165,250), .28) !important; }
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid="conversation-view"] pre,
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-cascade-id] pre {
        background: rgba(11,13,19,.78) !important; border: 1px solid rgba(255,255,255,.09) !important; border-radius: 12px !important;
        box-shadow: inset 0 1px 0 rgba(255,255,255,.05), 0 6px 20px rgba(0,0,0,.28) !important;
      }
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid*="artifact"],
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid*="file-change"],
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid*="tool-call"],
      html.ag-wallpaper-active.ag-wp-faceted-surfaces .surface-card {
        background: rgba(18,20,27,.74) !important; backdrop-filter: blur(14px) saturate(140%) !important; -webkit-backdrop-filter: blur(14px) saturate(140%) !important;
        border: 1px solid rgba(255,255,255,.10) !important; box-shadow: inset 0 1px 0 rgba(255,255,255,.07) !important;
        transition: border-color .24s ease;
      }
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid*="artifact"]:hover,
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid*="file-change"]:hover,
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid*="tool-call"]:hover,
      html.ag-wallpaper-active.ag-wp-faceted-surfaces .surface-card:hover { border-color: rgba(var(--ag-wp-accent-rgb, 96,165,250), .32) !important; }
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid="conversation-view"]::-webkit-scrollbar,
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-cascade-id]::-webkit-scrollbar { width: 6px; height: 6px; }
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid="conversation-view"]::-webkit-scrollbar-thumb,
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-cascade-id]::-webkit-scrollbar-thumb { background: rgba(255,255,255,.16); border-radius: 999px; }
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid="conversation-view"]::-webkit-scrollbar-thumb:hover,
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-cascade-id]::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,.30); }
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-testid="conversation-view"],
      html.ag-wallpaper-active.ag-wp-faceted-surfaces [data-cascade-id] { scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.16) transparent; }
    `;
    document.head.append(style);

    const layer = document.createElement('div');
    layer.id = 'ag-wallpaper-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;background:#10131b;';
    const shade = document.createElement('div');
    shade.style.cssText = 'position:absolute;inset:0;background:#000;pointer-events:none;';
    shade.style.opacity = String(dim);
    layer.append(shade);
    document.body.prepend(layer);
    document.documentElement.classList.add('ag-wallpaper-active');
    // Antigravity 2 的 Hub 使用网页布局；将主体和侧栏的布局祖先设为透明，并在 React 重写 className 后自动恢复。
    const shells = new Set();
    const markShell = (node) => {
      if (!node || node.nodeType !== 1) return;
      if (!node.classList.contains('ag-wallpaper-shell')) node.classList.add('ag-wallpaper-shell');
      shells.add(node);
    };
    const makeShellsTransparent = () => {
      if (!active) return;
      if (!document.documentElement.classList.contains('ag-wallpaper-active')) {
        document.documentElement.classList.add('ag-wallpaper-active');
        setConvOverlay();
      }
      const root = document.querySelector('#root, #app');
      if (!root) return;
      for (const node of root.querySelectorAll('main, aside, [role="main"], [role="navigation"]')) {
        let ancestor = node;
        while (ancestor && root.contains(ancestor)) {
          markShell(ancestor);
          if (ancestor === root) break;
          ancestor = ancestor.parentElement;
        }
      }
      // Hub 的部分布局使用无语义 div，覆盖占据大面积的底色容器。
      const minWidth = Math.min(200, innerWidth * 0.2);
      const minHeight = innerHeight * 0.5;
      for (const node of root.querySelectorAll('div')) {
        if (node.classList.contains('ag-wallpaper-shell')) continue;
        const rect = node.getBoundingClientRect();
        if (rect.width < minWidth || rect.height < minHeight || node.closest('[role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"]')) continue;
        const background = getComputedStyle(node).backgroundColor;
        if (background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') {
          markShell(node);
        }
      }
      observer.takeRecords();
    };
    let layoutTimer;
    let layoutFrame;
    const scheduleShellScan = () => {
      if (layoutTimer || layoutFrame) return;
      layoutTimer = setTimeout(() => {
        layoutTimer = null;
        layoutFrame = requestAnimationFrame(() => { layoutFrame = null; makeShellsTransparent(); });
      }, 400);
    };
    const observer = new MutationObserver((mutations) => {
      if (!active) return;
      let needsScan = false;
      for (const mutation of mutations) {
        if (mutation.type === 'attributes') {
          const target = mutation.target;
          if (target === document.documentElement) {
            if (!target.classList.contains('ag-wallpaper-active')) target.classList.add('ag-wallpaper-active');
            target.classList.toggle('ag-wp-optical-composer', active && widgetSettings.opticalComposer);
            target.classList.toggle('ag-wp-faceted-surfaces', active && enabled && widgetSettings.facetedSurfaces);
          } else if (shells.has(target) && !target.classList.contains('ag-wallpaper-shell')) {
            target.classList.add('ag-wallpaper-shell');
          } else if (target.nodeType === 1 && !target.classList.contains('ag-wallpaper-shell')) {
            needsScan = true;
          }
        } else if (mutation.type === 'childList') {
          needsScan = true;
        }
      }
      observer.takeRecords();
      if (needsScan) { scheduleShellScan(); scheduleCodeScan(); }
    });
    makeShellsTransparent();
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    const enhancedBlocks = new Map();
    const removeCodeEnhancements = () => {
      for (const [pre, state] of enhancedBlocks) {
        state.control.remove();
        if (state.style == null) pre.removeAttribute('style'); else pre.setAttribute('style', state.style);
      }
      enhancedBlocks.clear();
    };
    const scanCodeBlocks = () => {
      if (!widgetSettings.codeEnhance) { removeCodeEnhancements(); return; }
      const conversation = document.querySelector('[data-testid="conversation-view"], [data-testid="conversation"], main');
      if (!conversation) return;
      for (const [pre, state] of enhancedBlocks) {
        if (!pre.isConnected || !conversation.contains(pre)) { state.control.remove(); enhancedBlocks.delete(pre); }
      }
      for (const pre of conversation.querySelectorAll('pre')) {
        if (pre.closest('[data-is-streaming="true"], [data-streaming="true"], [data-ag-streaming], .is-streaming, #ag-wallpaper-controls, #ag-wallpaper-widgets')) continue;
        const lines = (pre.innerText || pre.textContent || '').split('\n').length;
        if (lines < 28 || enhancedBlocks.has(pre)) continue;
        const control = document.createElement('button');
        control.type = 'button'; control.setAttribute('data-ag-wp-code-fold', '1'); control.setAttribute('aria-expanded', 'true');
        control.textContent = `折叠 · ${lines} 行`;
        control.style.cssText = 'position:sticky;top:4px;z-index:2;display:block;margin:0 8px 4px auto;padding:3px 9px;border:1px solid rgba(255,255,255,.16);border-radius:999px;background:rgba(30,32,38,.72);backdrop-filter:blur(12px);color:inherit;font:11px/1.4 system-ui,sans-serif;cursor:pointer;';
        const state = { control, style: pre.getAttribute('style'), collapsed: false, lines };
        control.addEventListener('click', () => {
          state.collapsed = !state.collapsed;
          control.setAttribute('aria-expanded', String(!state.collapsed));
          control.textContent = `${state.collapsed ? '展开' : '折叠'} · ${lines} 行`;
          pre.style.maxHeight = state.collapsed ? '168px' : '';
          pre.style.overflow = state.collapsed ? 'hidden' : '';
          pre.style.maskImage = state.collapsed ? 'linear-gradient(to bottom, black 78%, transparent)' : '';
          pre.style.webkitMaskImage = state.collapsed ? 'linear-gradient(to bottom, black 78%, transparent)' : '';
        }, { signal });
        pre.parentNode.insertBefore(control, pre);
        enhancedBlocks.set(pre, state);
      }
    };
    const scheduleCodeScan = () => { if (widgetSettings.codeEnhance) scanCodeBlocks(); };
    observer.takeRecords();
    scanCodeBlocks();
    addEventListener('resize', scheduleShellScan, { signal });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        scheduleShellScan();
        if (enabled && media?.tagName === 'VIDEO' && media.paused) media.play().catch(() => {});
      } else if (media?.tagName === 'VIDEO' && !media.paused) {
        media.pause();
      }
    }, { signal });

    const host = document.createElement('div');
    host.id = 'ag-wallpaper-controls';
    host.style.cssText = 'position:fixed;right:18px;bottom:28px;z-index:2147483647;';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host { color-scheme:dark; font:13px/1.5 system-ui,"Microsoft YaHei",sans-serif; color:#f1f2f6; display:flex; flex-direction:column; align-items:flex-end; }
        * { box-sizing:border-box; } button,select,input { font:inherit; }
        button,select { color:inherit;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:7px 11px;transition:background-color .16s ease,border-color .16s ease,color .16s ease; }
        select option { background:#1c1c21; color:#f1f2f6; }
        button { cursor:pointer; } button:hover { background:rgba(255,255,255,.14); border-color:rgba(255,255,255,.2); }
        #toggle {
          width:34px; height:34px; padding:0; border-radius:999px;
          display:inline-flex; align-items:center; justify-content:center;
          background:rgba(24,24,28,.42);
          backdrop-filter:blur(12px) saturate(140%); -webkit-backdrop-filter:blur(12px) saturate(140%);
          border:1px solid rgba(255,255,255,.14);
          color:rgba(255,255,255,.88);
          box-shadow:0 4px 16px rgba(0,0,0,.24);
          opacity:.28;
          transition:opacity .2s ease,transform .2s ease,background-color .2s ease,border-color .2s ease,box-shadow .2s ease;
        }
        #toggle svg { width:16px; height:16px; display:block; }
        #toggle:hover, #toggle:focus-visible, #toggle[aria-expanded="true"] {
          opacity:1;
          background:rgba(32,32,38,.74);
          border-color:rgba(255,255,255,.26);
          color:#fff;
          box-shadow:0 6px 20px rgba(0,0,0,.36);
          outline:none;
        }
        #toggle:hover { transform:translateY(-1px) scale(1.04); }
        #toggle:active { transform:scale(.96); }
        #panel {
          width:320px; padding:18px; margin-bottom:10px;
          max-height:calc(100vh - 110px);overflow:auto;
          border:1px solid rgba(255,255,255,.12); border-radius:14px;
          background:rgba(20,20,24,.78);
          backdrop-filter:blur(20px) saturate(150%); -webkit-backdrop-filter:blur(20px) saturate(150%);
          box-shadow:0 16px 40px rgba(0,0,0,.45);
        }
        [hidden] { display:none !important; } h3 { font-size:14px; font-weight:600; margin:0 0 14px; letter-spacing:.01em; }
        label { display:block; margin:12px 0 6px; color:rgba(255,255,255,.82); } select,input[type=range] { width:100%; }
        input[type=range] { accent-color:#e4e4e7; }
        #status { color:rgba(255,255,255,.56); font-size:12px; margin:12px 0; overflow-wrap:anywhere; }
        .row { display:flex; justify-content:space-between; align-items:center; gap:8px; }
        .actions { display:flex; gap:8px; margin-top:8px; }
        .actions button { flex:1; padding:6px 10px; }
        #open-dir { flex:0 0 auto; }
        #rename-row { display:flex; gap:6px; margin-top:8px; }
        #rename-input { flex:1; min-width:0; color:inherit; background:rgba(0,0,0,.28); border:1px solid rgba(255,255,255,.14); border-radius:8px; padding:6px 10px; }
        #rename-row button { padding:6px 10px; }
        #delete { color:#fca5a5; border-color:rgba(248,113,113,.28); background:rgba(239,68,68,.12); }
        #delete:hover { background:rgba(239,68,68,.22); border-color:rgba(248,113,113,.4); }
        #remove { border:0; background:transparent; color:rgba(255,255,255,.62); }
        #remove:hover { background:rgba(255,255,255,.08); color:#fff; }
        #video-controls { margin-top:12px; padding-top:12px; border-top:1px solid rgba(255,255,255,.1); }
        .video-header { margin-bottom:8px; }
        .section-title { font-size:12px; font-weight:600; color:rgba(255,255,255,.82); }
        .checkbox-label { display:inline-flex; align-items:center; gap:6px; margin:0; font-size:12px; color:rgba(255,255,255,.72); cursor:pointer; user-select:none; }
        .checkbox-label input { margin:0; accent-color:#e4e4e7; cursor:pointer; }
        #widget-settings{margin-top:14px;padding-top:12px;border-top:1px solid #ffffff1a;display:grid;gap:9px}
        #widget-settings .checkbox-label{display:flex}
        .position-row{display:flex;align-items:center;gap:8px}.position-row select{flex:1;min-width:0;padding:5px 8px;font-size:12px}.position-row button{padding:5px 9px;font-size:12px}
        #widget-settings label[for="mascotAnchor"]{margin:2px 0 0;font-size:12px;color:#ffffffb8}
        #progress-wrap { margin-bottom:10px; }
        .progress-meta { font-size:11px; color:rgba(255,255,255,.62); font-variant-numeric:tabular-nums; margin-bottom:4px; }
        #progress:disabled { opacity:.4; cursor:not-allowed; }
        .audio-row { display:flex; align-items:center; gap:8px; }
        #mute { width:32px; height:30px; padding:0; flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; }
        #mute svg { width:15px; height:15px; display:block; }
        #mute[aria-pressed="false"] { background:rgba(255,255,255,.16); border-color:rgba(255,255,255,.28); color:#fff; }
        #volume { flex:1; min-width:0; }
        #volume-value { width:34px; text-align:right; font-size:12px; color:rgba(255,255,255,.72); font-variant-numeric:tabular-nums; flex:0 0 auto; }
      </style>
      <section id="panel" hidden aria-label="壁纸设置">
        <h3>Wallpaper Engine · 本地壁纸</h3>
        <label for="wallpapers">选择壁纸</label><select id="wallpapers"></select>
        <div class="actions">
          <button id="import" type="button">+ 导入视频 / 图片</button>
          <button id="open-dir" type="button">打开目录</button>
        </div>
        <div id="custom-actions" class="actions" hidden>
          <button id="rename" type="button">重命名</button>
          <button id="delete" type="button">删除</button>
        </div>
        <div id="rename-row" hidden>
          <input id="rename-input" type="text" placeholder="输入新名称">
          <button id="rename-save" type="button">保存</button>
          <button id="rename-cancel" type="button">取消</button>
        </div>
        <input id="file-input" type="file" hidden multiple accept=".mp4,.webm,.m4v,.mov,.jpg,.jpeg,.png,.webp,.gif,.bmp">
        <label for="darkness" class="row"><span>暗色遮罩</span><output id="value"></output></label>
        <input id="darkness" type="range" min="0" max="95" step="1">
        <label for="conv-overlay" class="row"><span>对话区底衬</span><output id="conv-overlay-value"></output></label>
        <input id="conv-overlay" type="range" min="0" max="85" step="1">
        <div id="video-controls" hidden>
          <div class="row video-header">
            <span class="section-title">视频控制</span>
            <label class="checkbox-label">
              <input id="show-progress" type="checkbox">
              <span>显示进度条</span>
            </label>
          </div>
          <div id="progress-wrap">
            <div class="row progress-meta">
              <span id="time-current">00:00</span>
              <span id="time-duration">--:--</span>
            </div>
            <input id="progress" type="range" min="0" max="0" step="0.1" value="0" disabled aria-label="视频进度">
          </div>
          <div class="audio-row">
            <button id="mute" type="button" aria-pressed="true" aria-label="开启声音" title="开启声音"></button>
            <input id="volume" type="range" min="0" max="100" step="1" aria-label="音量">
            <output id="volume-value">60%</output>
          </div>
        </div>
        <div id="widget-settings">
          <span class="section-title">桌面挂件</span>
          <label class="checkbox-label"><input id="showUsage" type="checkbox">显示用量与 TPS</label>
          <label class="checkbox-label"><input id="showMascots" type="checkbox">显示像素小桌宠</label>
          <label for="mascotAnchor">桌宠位置</label>
          <div class="position-row"><select id="mascotAnchor"><option value="composer-right">输入框右</option><option value="composer-left">输入框左</option><option value="custom">自由排布</option></select><button id="mascot-reset" type="button">重置</button></div>
          <label class="checkbox-label"><input id="adaptiveTint" type="checkbox">挂件跟随壁纸色调</label>
          <label class="checkbox-label"><input id="composerAura" type="checkbox">生成边界微光</label>
          <label class="checkbox-label"><input id="codeEnhance" type="checkbox">长代码块折叠与吸顶</label>
          <label class="checkbox-label"><input id="opticalComposer" type="checkbox">光学磨砂输入框</label>
          <label class="checkbox-label"><input id="facetedSurfaces" type="checkbox">磨砂消息气泡与卡片</label>
        </div>
        <p id="status" role="status"></p>
        <div class="row"><button id="enabled" type="button">暂停壁纸</button><button id="remove" type="button">移除背景</button></div>
      </section>
      <button id="toggle" type="button" aria-expanded="false" aria-label="壁纸设置" title="壁纸设置">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="3"/>
          <circle cx="9" cy="10" r="1.5"/>
          <path d="M21 15l-4.5-4.5a1.5 1.5 0 0 0-2.1 0L6 19"/>
        </svg>
      </button>
    `;
    document.body.append(host);
    const select = shadow.querySelector('#wallpapers');
    const slider = shadow.querySelector('#darkness');
    const overlaySlider = shadow.querySelector('#conv-overlay');
    const overlayOutput = shadow.querySelector('#conv-overlay-value');
    const output = shadow.querySelector('#value');
    const status = shadow.querySelector('#status');
    const panel = shadow.querySelector('#panel');
    const toggle = shadow.querySelector('#toggle');
    const enabledButton = shadow.querySelector('#enabled');
    const removeButton = shadow.querySelector('#remove');
    const importButton = shadow.querySelector('#import');
    const openDirButton = shadow.querySelector('#open-dir');
    const customActions = shadow.querySelector('#custom-actions');
    const renameButton = shadow.querySelector('#rename');
    const deleteButton = shadow.querySelector('#delete');
    const renameRow = shadow.querySelector('#rename-row');
    const renameInput = shadow.querySelector('#rename-input');
    const renameSave = shadow.querySelector('#rename-save');
    const renameCancel = shadow.querySelector('#rename-cancel');
    const fileInput = shadow.querySelector('#file-input');
    const videoControls = shadow.querySelector('#video-controls');
    const showProgressInput = shadow.querySelector('#show-progress');
    const progressWrap = shadow.querySelector('#progress-wrap');
    const progressSlider = shadow.querySelector('#progress');
    const timeCurrent = shadow.querySelector('#time-current');
    const timeDuration = shadow.querySelector('#time-duration');
    const muteButton = shadow.querySelector('#mute');
    const volumeSlider = shadow.querySelector('#volume');
    const volumeValue = shadow.querySelector('#volume-value');
    const iconMuted = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';
    const iconSound = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
    const formatTime = (seconds) => {
      if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
      const total = Math.floor(seconds);
      const h = Math.floor(total / 3600);
      const m = Math.floor((total % 3600) / 60);
      const s = total % 60;
      const pad = (n) => String(n).padStart(2, '0');
      return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
    };
    const videoStatusText = (item) => {
      if (!enabled) return `视频已暂停 · ${item.title}`;
      return muted ? `视频 · 静音循环 · ${item.title}` : `视频 · 有声循环 (${Math.round(volume * 100)}%) · ${item.title}`;
    };
    const syncAudioUi = () => {
      const effectiveMuted = muted || volume === 0;
      muteButton.innerHTML = effectiveMuted ? iconMuted : iconSound;
      muteButton.setAttribute('aria-pressed', String(effectiveMuted));
      const label = effectiveMuted ? '开启声音' : '静音';
      muteButton.setAttribute('aria-label', label);
      muteButton.title = label;
      const pct = Math.round(volume * 100);
      volumeSlider.value = String(effectiveMuted ? 0 : pct);
      volumeValue.textContent = effectiveMuted ? '静音' : `${pct}%`;
    };
    const applyAudio = () => {
      if (media?.tagName === 'VIDEO') {
        media.muted = muted || volume === 0;
        media.volume = volume;
      }
      syncAudioUi();
    };
    const syncProgressUi = () => {
      const video = media?.tagName === 'VIDEO' ? media : null;
      const duration = video && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      progressSlider.max = String(duration);
      progressSlider.disabled = !duration;
      timeDuration.textContent = duration ? formatTime(duration) : '--:--';
      if (!seeking) {
        const currentTime = video && duration ? Math.min(duration, Math.max(0, video.currentTime || 0)) : 0;
        progressSlider.value = String(currentTime);
        timeCurrent.textContent = duration ? formatTime(currentTime) : '00:00';
      }
    };
    const syncVideoControlsVisibility = () => {
      const isVideo = active && current?.type === 'video';
      videoControls.hidden = !isVideo;
      showProgressInput.checked = showProgress;
      progressWrap.hidden = !showProgress;
      if (isVideo) {
        syncAudioUi();
        syncProgressUi();
      }
    };
    const closeRename = () => { renameRow.hidden = true; renameInput.value = ''; };
    const syncSelect = () => {
      select.textContent = '';
      for (const wallpaper of wallpapers) {
        const option = document.createElement('option');
        option.value = wallpaper.id;
        const label = wallpaper.type === 'image' ? 'img' : wallpaper.type;
        option.textContent = `[${label}] ${wallpaper.title}`;
        select.append(option);
      }
      if (current) select.value = current.id;
      customActions.hidden = current?.source !== 'custom';
      if (customActions.hidden) closeRename();
    };
    const refreshWallpapers = async () => {
      try {
        const response = await fetch(`${baseUrl}/api/wallpapers`, { signal });
        if (!response.ok) return;
        const latest = await response.json();
        if (!Array.isArray(latest.wallpapers)) return;
        const prevIds = wallpapers.map((item) => `${item.id}:${item.title}`).join('|');
        const nextIds = latest.wallpapers.map((item) => `${item.id}:${item.title}`).join('|');
        if (prevIds === nextIds) return;
        wallpapers = latest.wallpapers;
        const stillExists = current && wallpapers.find((item) => item.id === current.id);
        if (stillExists) {
          current = stillExists;
          syncSelect();
        } else {
          current = wallpapers.find((item) => item.type === 'video') || wallpapers[0];
          syncSelect(); render(); persist();
        }
      } catch { /* 忽略临时网络错误 */ }
    };
    syncSelect();
    let persistTimer;
    const syncSettingsToServer = (payload) => {
      fetch(`${baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal,
      }).catch(() => {});
    };
    const persist = (immediate = false) => {
      const payload = {
        id: current?.id,
        darkness: dim,
        convOverlay,
        muted,
        volume,
        showProgress,
        ...widgetSettings,
      };
      try { localStorage.setItem('ag-wallpaper-settings', JSON.stringify(payload)); } catch {}
      clearTimeout(persistTimer);
      if (immediate) syncSettingsToServer(payload);
      else persistTimer = setTimeout(() => syncSettingsToServer(payload), 150);
    };
    const setDarkness = () => {
      shade.style.opacity = String(dim);
      slider.value = String(Math.round(dim * 100));
      output.textContent = `${Math.round(dim * 100)}%`;
    };
    const setConvOverlay = () => {
      document.documentElement.style.setProperty('--ag-wp-conv-overlay', String(convOverlay));
      overlaySlider.value = String(Math.round(convOverlay * 100));
      overlayOutput.textContent = `${Math.round(convOverlay * 100)}%`;
    };
    const setOpticalComposer = () => {
      document.documentElement.classList.toggle('ag-wp-optical-composer', active && widgetSettings.opticalComposer);
    };
    const setFacetedSurfaces = () => {
      document.documentElement.classList.toggle('ag-wp-faceted-surfaces', active && enabled && widgetSettings.facetedSurfaces);
    };
    const assetUrl = (wallpaper) => `${baseUrl}/wallpapers/${encodeURIComponent(wallpaper.id)}/${wallpaper.file.split('/').map(encodeURIComponent).join('/')}`;
    function releaseMedia() {
      seeking = false;
      if (!media) return;
      if (media.tagName === 'VIDEO') { media.pause(); media.removeAttribute('src'); media.load(); }
      media.remove();
      media = null;
      syncProgressUi();
    }
    const applyActiveState = (nextActive) => {
      active = nextActive;
      setOpticalComposer();
      setFacetedSurfaces();
      if (active) {
        layer.style.display = '';
        document.documentElement.classList.add('ag-wallpaper-active');
        makeShellsTransparent();
        removeButton.textContent = '移除背景';
        enabledButton.disabled = false;
        render();
      } else {
        releaseMedia();
        layer.style.display = 'none';
        for (const node of shells) node.classList.remove('ag-wallpaper-shell');
        document.documentElement.classList.remove('ag-wallpaper-active');
        document.documentElement.classList.remove('ag-wp-optical-composer');
        document.documentElement.classList.remove('ag-wp-faceted-surfaces');
        document.documentElement.style.setProperty('--ag-wp-conv-overlay', '0');
        removeButton.textContent = '恢复背景';
        enabledButton.disabled = true;
        syncVideoControlsVisibility();
        status.textContent = '已移除背景（点「恢复背景」或切换壁纸即可恢复）';
      }
      widgets?.wallpaperChanged();
    };
    function render() {
      releaseMedia();
      customActions.hidden = current?.source !== 'custom';
      if (customActions.hidden) closeRename();
      syncVideoControlsVisibility();
      if (!active || !current || !enabled) return;
      const item = current;
      select.value = item.id;
      status.textContent = item.type === 'video'
        ? videoStatusText(item)
        : item.type === 'image'
          ? `图片壁纸 · ${item.title}`
          : `网页壁纸 · ${item.title}`;
      const tag = item.type === 'video' ? 'video' : item.type === 'image' ? 'img' : 'iframe';
      media = document.createElement(tag);
      if (tag === 'video' || tag === 'img') media.crossOrigin = 'anonymous';
      media.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border:0;pointer-events:none;';
      if (item.type === 'video') {
        const video = media;
        video.muted = muted || volume === 0;
        video.volume = volume;
        video.loop = true;
        video.autoplay = true;
        video.playsInline = true;
        video.addEventListener('error', () => {
          if (media === video) status.textContent = '视频加载失败，请确认本地壁纸服务正在运行或更换视频。';
        }, { signal });
        video.addEventListener('loadedmetadata', () => { if (media === video) syncProgressUi(); }, { signal });
        video.addEventListener('durationchange', () => { if (media === video) syncProgressUi(); }, { signal });
        video.addEventListener('timeupdate', () => { if (media === video) syncProgressUi(); }, { signal });
        video.addEventListener('seeking', () => {
          if (media === video && enabled) status.textContent = `正在跳转至 ${formatTime(video.currentTime)}…`;
        }, { signal });
        video.addEventListener('waiting', () => {
          if (media === video && enabled) status.textContent = `正在缓冲 ${formatTime(video.currentTime)}…`;
        }, { signal });
        video.addEventListener('seeked', () => {
          if (media !== video) return;
          syncProgressUi();
          if (enabled && video.paused) video.play().catch(() => {});
          status.textContent = videoStatusText(item);
        }, { signal });
        video.addEventListener('playing', () => {
          if (media === video) status.textContent = videoStatusText(item);
        }, { signal });
        video.addEventListener('loadeddata', () => {
          if (media === video) {
            syncProgressUi();
            status.textContent = videoStatusText(item);
          }
        }, { signal });
        video.src = assetUrl(item);
        video.play().catch((error) => {
          if (media !== video || error.name === 'AbortError') return;
          if (error.name === 'NotAllowedError' && !video.muted) {
            video.muted = true;
            muted = true;
            syncAudioUi();
            video.play().then(() => {
              if (media === video) status.textContent = '浏览器限制自动播放声音，已暂静音（点击音量图标开启）';
            }).catch((retryError) => {
              if (media === video && retryError.name !== 'AbortError') status.textContent = `播放失败：${retryError.message}`;
            });
            return;
          }
          status.textContent = `播放失败：${error.message}`;
        });
      } else if (item.type === 'image') {
        media.alt = item.title;
        media.decoding = 'async';
        media.addEventListener('error', () => { status.textContent = '图片加载失败，请确认本地壁纸服务正在运行。'; }, { signal });
        media.src = assetUrl(item);
      } else {
        media.title = item.title;
        media.setAttribute('sandbox', 'allow-scripts');
        media.setAttribute('allow', 'autoplay');
        media.src = assetUrl(item);
      }
      layer.prepend(media);
      syncVideoControlsVisibility();
      widgets?.wallpaperChanged();
    }
    const setPanelOpen = (open) => {
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (open) void refreshWallpapers();
    };
    toggle.addEventListener('click', () => setPanelOpen(panel.hidden), { signal });
    document.addEventListener('pointerdown', (event) => {
      if (!panel.hidden && !event.composedPath().includes(host)) setPanelOpen(false);
    }, { signal });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !panel.hidden && renameRow.hidden) setPanelOpen(false);
    }, { signal });
    addEventListener('focus', () => { void refreshWallpapers(); }, { signal });
    select.addEventListener('change', () => {
      closeRename();
      const previousId = current?.id;
      current = wallpapers.find((item) => item.id === select.value);
      enabled = true;
      enabledButton.textContent = '暂停壁纸';
      if (!active) applyActiveState(true);
      else render();
      if (current?.id !== previousId) widgets?.celebrate?.();
      persist(true);
    }, { signal });
    importButton.addEventListener('click', () => fileInput.click(), { signal });
    openDirButton.addEventListener('click', async () => {
      try {
        const response = await fetch(`${baseUrl}/api/open-dir`, { method: 'POST', signal });
        if (!response.ok) throw new Error((await response.text()) || `HTTP ${response.status}`);
        const data = await response.json();
        status.textContent = `已打开壁纸目录：${data.directory}`;
      } catch (error) {
        status.textContent = `打开目录失败：${error.message}`;
      }
    }, { signal });
    renameButton.addEventListener('click', () => {
      if (current?.source !== 'custom') return;
      renameRow.hidden = false;
      renameInput.value = current.title;
      renameInput.focus();
      renameInput.select();
    }, { signal });
    renameCancel.addEventListener('click', closeRename, { signal });
    const submitRename = async () => {
      if (current?.source !== 'custom') return;
      const nextTitle = renameInput.value.trim();
      if (!nextTitle) { status.textContent = '名称不能为空'; return; }
      const target = current;
      renameSave.disabled = true;
      releaseMedia();
      try {
        const response = await fetch(`${baseUrl}/api/wallpapers/${encodeURIComponent(target.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: nextTitle }),
          signal,
        });
        if (!response.ok) throw new Error((await response.text()) || `HTTP ${response.status}`);
        const data = await response.json();
        wallpapers = data.wallpapers;
        current = wallpapers.find((item) => item.id === data.wallpaper.id) || data.wallpaper;
        closeRename(); syncSelect(); render(); persist();
        status.textContent = `已重命名为：${current.title}`;
      } catch (error) {
        render();
        status.textContent = `重命名失败：${error.message}`;
      } finally {
        renameSave.disabled = false;
      }
    };
    renameSave.addEventListener('click', submitRename, { signal });
    renameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); void submitRename(); }
      else if (event.key === 'Escape') { event.preventDefault(); closeRename(); }
    }, { signal });
    fileInput.addEventListener('change', async () => {
      const files = [...(fileInput.files || [])];
      fileInput.value = '';
      if (!files.length) return;
      importButton.disabled = true;
      let imported;
      try {
        for (const file of files) {
          status.textContent = `正在导入：${file.name}…`;
          const response = await fetch(`${baseUrl}/api/import?name=${encodeURIComponent(file.name)}`, {
            method: 'POST',
            body: file,
            signal,
          });
          if (!response.ok) throw new Error((await response.text()) || `HTTP ${response.status}`);
          const data = await response.json();
          wallpapers = data.wallpapers;
          imported = data.wallpaper;
        }
        if (imported) {
          const previousId = current?.id;
          current = wallpapers.find((item) => item.id === imported.id) || imported;
          enabled = true;
          enabledButton.textContent = '暂停壁纸';
          syncSelect();
          if (!active) applyActiveState(true);
          else render();
          if (current?.id !== previousId) widgets?.celebrate?.();
          persist();
        }
      } catch (error) {
        status.textContent = `导入失败：${error.message}`;
      } finally {
        importButton.disabled = false;
      }
    }, { signal });
    deleteButton.addEventListener('click', async () => {
      if (current?.source !== 'custom') return;
      const target = current;
      deleteButton.disabled = true;
      releaseMedia();
      try {
        const response = await fetch(`${baseUrl}/api/wallpapers/${encodeURIComponent(target.id)}`, { method: 'DELETE', signal });
        if (!response.ok) throw new Error((await response.text()) || `HTTP ${response.status}`);
        const data = await response.json();
        wallpapers = data.wallpapers;
        current = wallpapers.find((item) => item.type === 'video') || wallpapers[0];
        syncSelect(); render(); persist();
        if (!current) status.textContent = '已删除，当前没有可播放壁纸，可点击上方按钮导入。';
      } catch (error) {
        render();
        status.textContent = `删除失败：${error.message}`;
      } finally {
        deleteButton.disabled = false;
      }
    }, { signal });
    slider.addEventListener('input', () => { dim = Number(slider.value) / 100; setDarkness(); persist(); }, { signal });
    overlaySlider.addEventListener('input', () => { convOverlay = Math.min(0.85, Math.max(0, Number(overlaySlider.value) / 100)); setConvOverlay(); persist(); }, { signal });
    showProgressInput.addEventListener('change', () => {
      showProgress = showProgressInput.checked;
      progressWrap.hidden = !showProgress;
      if (showProgress) syncProgressUi();
      persist();
    }, { signal });
    for (const key of ['showUsage', 'showMascots', 'adaptiveTint', 'composerAura', 'codeEnhance', 'opticalComposer', 'facetedSurfaces']) {
      const input = shadow.querySelector(`#${key}`);
      input.checked = widgetSettings[key];
      input.addEventListener('change', () => {
        widgetSettings[key] = input.checked;
        if (key === 'opticalComposer') setOpticalComposer();
        if (key === 'facetedSurfaces') setFacetedSurfaces();
        widgets?.updateSettings(widgetSettings);
        if (key === 'codeEnhance') { if (input.checked) scanCodeBlocks(); else removeCodeEnhancements(); }
        persist();
      }, { signal });
    }
    const anchorSelect = shadow.querySelector('#mascotAnchor');
    anchorSelect.value = widgetSettings.mascotAnchor;
    anchorSelect.addEventListener('change', () => {
      widgetSettings.mascotAnchor = anchorSelect.value;
      widgets?.updateSettings(widgetSettings);
      persist(true);
    }, { signal });
    shadow.querySelector('#mascot-reset').addEventListener('click', () => {
      widgetSettings.mascotAnchor = 'composer-right';
      widgetSettings.mascotPosition = null;
      anchorSelect.value = widgetSettings.mascotAnchor;
      widgets?.resetMascots();
      persist(true);
    }, { signal });
    const seekTo = (value) => {
      if (media?.tagName !== 'VIDEO' || !Number.isFinite(media.duration) || media.duration <= 0) return;
      const target = Math.min(media.duration, Math.max(0, Number(value)));
      if (!Number.isFinite(target)) return;
      media.currentTime = target;
      timeCurrent.textContent = formatTime(target);
      if (enabled && media.paused) media.play().catch(() => {});
    };
    progressSlider.addEventListener('pointerdown', () => { seeking = true; }, { signal });
    progressSlider.addEventListener('input', () => {
      seeking = true;
      timeCurrent.textContent = formatTime(Number(progressSlider.value));
    }, { signal });
    progressSlider.addEventListener('change', () => {
      const target = progressSlider.value;
      seeking = false;
      seekTo(target);
    }, { signal });
    const endSeek = () => {
      if (!seeking) return;
      setTimeout(() => {
        if (!seeking) return;
        seeking = false;
        syncProgressUi();
      }, 0);
    };
    addEventListener('pointerup', endSeek, { signal });
    addEventListener('pointercancel', endSeek, { signal });
    muteButton.addEventListener('click', () => {
      const effectiveMuted = muted || volume === 0;
      if (effectiveMuted) {
        muted = false;
        if (volume === 0) volume = 0.6;
      } else {
        muted = true;
      }
      applyAudio();
      if (media?.tagName === 'VIDEO' && enabled && media.paused) {
        media.play().catch(() => {});
      }
      if (current?.type === 'video') status.textContent = videoStatusText(current);
      persist();
    }, { signal });
    volumeSlider.addEventListener('input', () => {
      volume = Math.min(1, Math.max(0, Number(volumeSlider.value) / 100));
      muted = volume === 0;
      applyAudio();
      if (media?.tagName === 'VIDEO' && !muted && enabled && media.paused) {
        media.play().catch(() => {});
      }
      if (current?.type === 'video') status.textContent = videoStatusText(current);
      persist();
    }, { signal });
    enabledButton.addEventListener('click', () => {
      enabled = !enabled;
      setFacetedSurfaces();
      enabledButton.textContent = enabled ? '暂停壁纸' : '继续播放';
      if (current?.type === 'video' && media?.tagName === 'VIDEO') {
        if (enabled) {
          media.play().catch((error) => {
            if (error.name !== 'AbortError') status.textContent = `播放失败：${error.message}`;
          });
        } else {
          media.pause();
        }
        status.textContent = videoStatusText(current);
        widgets?.syncPower();
        return;
      }
      render();
      widgets?.syncPower();
      if (!enabled) status.textContent = '壁纸已暂停';
    }, { signal });
    const api = {
      destroy() {
        removeCodeEnhancements();
        widgets?.destroy();
        observer.disconnect(); clearTimeout(layoutTimer); clearTimeout(persistTimer); cancelAnimationFrame(layoutFrame);
        for (const node of shells) node.classList.remove('ag-wallpaper-shell');
        controller.abort(); releaseMedia(); layer.remove(); host.remove(); style.remove();
        document.documentElement.classList.remove('ag-wallpaper-active');
        document.documentElement.classList.remove('ag-wp-optical-composer');
        document.documentElement.classList.remove('ag-wp-faceted-surfaces');
        document.documentElement.style.removeProperty('--ag-wp-conv-overlay');
        if (window.__agWallpaper === api) delete window.__agWallpaper;
      },
      getState() {
        return {
          id: current?.id,
          darkness: dim,
          convOverlay,
          enabled,
          type: current?.type,
          muted,
          volume,
          showProgress,
          ...widgetSettings,
          currentTime: media?.tagName === 'VIDEO' ? media.currentTime : null,
          duration: media?.tagName === 'VIDEO' && Number.isFinite(media.duration) ? media.duration : null,
        };
      },
      setUsageDemo(value) { widgets?.setDemo(value); },
    };
    window.__agWallpaper = api;
    removeButton.addEventListener('click', () => applyActiveState(!active), { signal });
    setDarkness(); setConvOverlay(); setOpticalComposer(); setFacetedSurfaces(); render();
    widgets = window.__agWallpaperWidgets?.({ baseUrl, layer, dock: toggle, getMedia: () => media,
      isPlaying: () => active && enabled && (media?.tagName !== 'VIDEO' || !media.paused), settings: widgetSettings, usageDemo,
      onSettingsChange(next) {
        Object.assign(widgetSettings, next);
        anchorSelect.value = widgetSettings.mascotAnchor;
        persist(true);
      } });
    if (!current) status.textContent = '没有找到 Video / Web 壁纸，请先订阅并下载对应类型。';
    return { count: wallpapers.length, selected: current?.title };
  };
})();
