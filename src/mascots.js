(() => {
  const PX = 3;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const ids = ['clawd', 'cat'];
  // Coordinates are foot centres: the composer top border is always y = 0.
  window.__agWallpaperMascots = function (container, { signal, settings, onActivity, onChange }) {
    let ledge = { width: 600 }, paused = true, frame = null, lastFrame = 0, tick = 0;
    let input = { tps: 0, pressure: false, dozing: false, still: false }, pointer = null;
    let propMode = settings.habitatProp || 'auto', clickTimer = null;
    const pixels = (ctx, rows, palette, x, y) => rows.forEach((row, dy) => [...row].forEach((ch, dx) => {
      if (palette[ch]) { ctx.fillStyle = palette[ch]; ctx.fillRect(x + dx * PX, y + dy * PX, PX, PX); }
    }));
    const symbols = {
      heart: ['.r.r.', 'rrrrr', '.rrr.', '..r..'], spark: ['..y..', '..y..', 'yyyyy', '..y..', '..y..'],
      sweat: ['.b.', 'bBb', 'bBb', '.b.'], zzz: ['zzzz', '..z.', '.z..', 'zzzz'],
    };
    const accents = { r: '#ef9aa6', y: '#e8b64a', b: '#cfe3ee', B: '#6a8fd6', z: '#b6a7e6' };
    const actors = ids.map((id, i) => {
      const button = document.createElement('button'), canvas = document.createElement('canvas'), shadow = document.createElement('i');
      button.className = 'pet'; button.type = 'button'; button.dataset.actor = id;
      // Keep the interactive box around the feet/body; the sprite and effects may overflow above it.
      button.style.height = '40px';
      canvas.style.position = 'absolute'; canvas.style.bottom = '0';
      button.setAttribute('aria-label', i ? '紫猫：拖动，点击跳跃，放到伙伴头上叠放' : 'Clawd：拖动，点击跳跃，放到伙伴头上叠放');
      button.title = i ? 'Lavender · 拖动 / 摸摸我' : 'Clawd · 拖动 / 摸摸我';
      canvas.width = 72; canvas.height = 78; shadow.className = 'pet-shadow';
      button.append(canvas); container.append(shadow); container.append(button);
      return { id, button, canvas, ctx: canvas.getContext('2d'), shadow,
        palette: { '#': i ? '#947fd6' : '#d97757', s: i ? '#735eb5' : '#bf684c', o: '#282227' },
        x: 0, y: 0, ratio: 0, vy: 0, stackedOn: null, target: null, drag: null, tilt: 0,
        landing: -Infinity, reaction: 0, awakeUntil: 0, pose: 'idle', suppressClick: false, loafing: false, cheerUntil: 0 };
    });
    const prop = document.createElement('canvas'); prop.className = 'habitat'; prop.width = 30; prop.height = 36;
    prop.title = '点击切换桌面小摆件'; prop.setAttribute('aria-label', prop.title); container.append(prop);
    const span = () => Math.max(1, ledge.width - 48);
    const bound = x => clamp(x, 24, Math.max(24, ledge.width - 24));
    const ratioOf = x => clamp((x - 24) / span(), 0, 1);
    const byId = id => actors.find(a => a.id === id);
    const headHeight = a => a.id === 'cat' ? 33 : 30;
    const snapshot = () => Object.fromEntries(actors.map(a => [a.id, { x: ratioOf(a.x), stackedOn: a.stackedOn }]));
    function persist() { onChange({ mascotAnchor: 'custom', mascotPosition: snapshot() }); }
    function syncRiders() {
      for (const a of actors) if (a.stackedOn) {
        const base = byId(a.stackedOn);
        a.x = base.x; a.y = base.y - headHeight(base); a.ratio = ratioOf(a.x);
        a.tilt = base.tilt * .55 + (input.still ? 0 : Math.sin(tick / 3) * 2);
      }
    }
    function place(a) {
      a.button.style.left = `${a.x - 36}px`; a.button.style.bottom = `${-a.y}px`; a.button.style.top = '';
      a.button.style.transform = `rotate(${a.tilt.toFixed(2)}deg)`;
      a.button.dataset.pose = a.pose;
      a.button.dataset.stackedOn = a.stackedOn || '';
      a.button.style.zIndex = a.drag ? '30' : a.stackedOn ? '20' : '10';
      a.shadow.style.left = `${a.x - 21}px`; a.shadow.style.opacity = a.stackedOn ? '0' : String(clamp(1 + a.y / 180, .12, 1));
    }
    function drawActor(a, i, now) {
      const ctx = a.ctx, cat = i === 1, phase = tick + i * 17;
      const relaxed = !input.tps && !input.pressure && now > a.awakeUntil;
      const asleep = input.dozing && relaxed;
      const loaf = cat && (a.loafing || relaxed && !asleep && phase % 220 >= 155);
      const elapsed = now - a.landing;
      const pose = a.drag ? 'dangle' : now < a.cheerUntil ? 'happy' : cat && a.loafing ? 'loaf' : a.y < 0 && !a.stackedOn ? 'dangle' : elapsed < 65 ? 'flat' : elapsed < 155 ? 'squash'
        : elapsed < 235 ? 'stretch' : a.target != null ? 'walk' : now < a.reaction ? 'happy'
          : input.tps > 0 ? 'write' : asleep ? 'sleep' : loaf ? 'loaf' : 'idle';
      a.pose = pose; ctx.clearRect(0, 0, 72, 78);
      // The standing frame matches the reference's 16 columns and four separate legs.
      let top = cat ? 51 : 48, bottom = 72, left = 2, width = 12;
      if (pose === 'flat') { top = 69; bottom = 78; }
      else if (pose === 'dangle') { top = cat ? 48 : 45; bottom = 69; }
      else if (pose === 'squash') { top = 60; bottom = 75; left = 1; width = 14; }
      else if (pose === 'stretch') top -= 3;
      else if (pose === 'loaf') { top = 60; bottom = 78; left = 1; width = 14; }
      const breathing = !input.still && ['idle', 'sleep'].includes(pose) && phase % 38 < 8;
      if (breathing) top -= 3;
      const block = (x, y, w, h, color = '#') => { ctx.fillStyle = a.palette[color]; ctx.fillRect(12 + x * PX, y, w * PX, h); };
      if (cat) {
        const tail = pose === 'loaf' ? ['.#', '.#', 's#'] : [['.s', '.#', '.#', '##'], ['.#', '.#', 's#', '#.'], ['##', '.#', 's#']][Math.floor(phase / 5) % 3];
        pixels(ctx, tail, a.palette, 54, Math.min(66, top + 6));
        const twitch = !input.still && phase % 83 < 3;
        pixels(ctx, [twitch ? '...........#' : '#..........#', '##........##'], a.palette, 18, top - 6);
      }
      block(left, top, width, bottom - top);
      block(left, bottom - 3, width, 3, 's');
      if (!cat) {
        const typing = pose === 'write' && phase % Math.max(2, 8 - Math.floor(input.tps / 18)) < 2;
        block(0, pose === 'dangle' || pose === 'happy' ? top - 3 : top + 15, 2, 6);
        block(14, typing || pose === 'happy' ? top - 3 : top + 15, 2, 6, typing ? 's' : '#');
      } else if (['write', 'happy'].includes(pose)) {
        block(0, top + (phase % 4 < 2 ? 0 : 6), 1, 6); block(15, top, 1, 6);
      }
      if (bottom < 78) {
        let legs = ['.#.#....#.#.', '.#.#....#.#.'];
        if (pose === 'dangle') legs = phase % 4 < 2 ? ['.#.#....#.#.', '.#.#........', '.#.#........'] : ['.#.#....#.#.', '........#.#.', '........#.#.'];
        if (pose === 'walk') legs = phase % 4 < 2 ? ['.#.s....#.s.', '.#......#...'] : ['.s.#....s.#.', '...#......#.'];
        pixels(ctx, legs, a.palette, 18, bottom);
      }
      const eyeY = Math.min(bottom - 6, top + (cat ? 6 : 6));
      const shut = ['sleep', 'loaf'].includes(pose) || !input.still && phase % 59 < 2;
      const happy = pose === 'happy' || pose === 'write' && cat;
      let gazeX = 0, gazeY = 0;
      if (!a.drag && pose === 'idle' && pointer && Math.hypot(pointer.x - (ledge.left + a.x), pointer.y - (ledge.top - 24)) < 260) {
        const dx = pointer.x - (ledge.left + a.x), dy = pointer.y - (ledge.top - 24);
        if (Math.abs(dx) > Math.abs(dy) * 1.2) gazeX = dx < 0 ? -3 : 3;
        else if (dy < -10) gazeY = -3;
      }
      pixels(ctx, shut ? ['oo......oo'] : happy ? ['.o......o.', 'o.o....o.o'] : ['o......o', 'o......o'], a.palette, (shut || happy ? 21 : 24) + gazeX, eyeY + gazeY);
      const symbol = now < a.cheerUntil ? (phase % 4 < 2 ? 'spark' : 'heart') : now < a.reaction ? (phase % 6 < 4 ? 'heart' : 'spark') : input.pressure ? 'sweat' : asleep ? 'zzz' : pose === 'write' ? 'spark' : null;
      if (symbol) pixels(ctx, symbols[symbol], accents, symbol === 'sweat' ? 54 : 42, Math.max(0, top - 24 - (asleep && !input.still ? Math.floor(phase / 4) % 3 * 3 : 0)));
      if (pose === 'write' && !cat) pixels(ctx, phase % 4 < 2 ? ['..b', '.b.', 's..'] : ['..b', '.b.', '..s'], { b: '#cfe3ee', s: '#9c958c' }, 60, top + 6);
      place(a);
    }
    function drawProp() {
      const hour = new Date().getHours(), night = hour >= 17 || hour < 6;
      const ctx = prop.getContext('2d'); ctx.clearRect(0, 0, 30, 36);
      const mode = propMode === 'auto' ? (night ? 'lamp' : 'coffee') : propMode;
      const props = {
        lamp: ['...yy...', '..yYYy..', '.yYVVYy.', '.yVVVVy.', '..yVVy..', '...s....', '...s....', '..ssss..'],
        candle: ['........', '...y....', '..yYy...', '..yYy...', '..yYy...', '..sss...', '..sss...', '.sssss..'],
        starjar: ['........', '.y...y..', '..yyyy..', '..wVw...', '..wVw...', '.wwwww..', '.wwwww..', '..sss...'],
        coffee: ['..m.m...', '...m.m..', '.wwwww..', '.wccwc..', '.wccwc..', '.wccwc..', '.gwwwg..', '..gg....'],
        cactus: ['...g....', '..ggg...', '..g.g...', '.ggggg..', '..g.g...', '..g.g...', '.sssss..', '.sssss..'],
        books: ['........', '.rrrrr..', '.r...r..', '.rrrrr..', '..bbbbb.', '..b...b.', '..bbbbb.', '.ssssss.'],
        vinyl: ['........', '..ssss..', '.s####s.', '.s#yy#s.', '.s####s.', '..ssss..', '...s....', '..sss...'],
      };
      const palette = { y: '#c99751', Y: '#e8b64a', V: '#fff1dc', s: '#8b7765', w: '#fbf8f1', c: '#ded6cc', g: '#a8a194', m: '#b0a6a0', r: '#ce6574', b: '#7099bd', '#': '#282227' };
      const rows = props[mode] || props.lamp;
      pixels(ctx, rows, palette, 3, 36 - rows.length * PX);
      prop.dataset.night = String(night);
      prop.dataset.prop = mode;
      const side = actors[0].x + actors[1].x > ledge.width ? -1 : 1;
      prop.style.left = `${bound(side < 0 ? Math.min(...actors.map(a => a.x)) - 57 : Math.max(...actors.map(a => a.x)) + 42) - 15}px`;
    }
    function paint() { syncRiders(); const now = Date.now(); actors.forEach((a, i) => drawActor(a, i, now)); drawProp(); }
    function moving() { return actors.some(a => !a.drag && !a.stackedOn && (a.y < 0 || a.vy !== 0 || a.target != null) || Date.now() - a.landing < 240); }
    function land(a, surface) { a.y = surface; a.vy = 0; a.landing = Date.now(); }
    function separateGrounded(a, other) {
      if (a.y === 0 && other.y === 0 && !a.stackedOn && !other.stackedOn && Math.abs(a.x - other.x) < 40) {
        a.x = bound(other.x + (a.x <= other.x ? -40 : 40));
      }
    }
    function step() {
      frame = null;
      if (paused) return;
      const now = Date.now(), dt = clamp((now - lastFrame) / 1000, .001, .032); lastFrame = now;
      for (const a of actors) {
        if (a.drag || a.stackedOn) continue;
        if (a.target != null) {
          const delta = a.target - a.x, amount = 230 * dt;
          a.x += clamp(delta, -amount, amount); a.ratio = ratioOf(a.x);
          a.tilt = clamp(delta / 18, -4, 4);
          if (Math.abs(delta) <= amount) { a.x = a.target; a.target = null; a.tilt = 0; }
        } else a.tilt *= .8;
        if (a.y < 0 || a.vy !== 0) {
          const previousY = a.y; a.vy += 1550 * dt; a.y += a.vy * dt;
          const other = actors.find(b => b !== a);
          const surface = other.y - headHeight(other);
          if (a.vy > 0 && !other.drag && !other.stackedOn && Math.abs(a.x - other.x) < 23 && previousY <= surface && a.y >= surface) {
            a.stackedOn = other.id; a.x = other.x; land(a, surface); persist();
          } else if (a.y >= 0) { land(a, 0); separateGrounded(a, other); }
        }
      }
      paint();
      if (moving()) frame = setTimeout(step, 16);
    }
    function animate() {
      paint();
      if (!paused && !frame && moving()) { lastFrame = Date.now(); frame = setTimeout(step, 16); }
    }
    function react(a) {
      onActivity(); a.awakeUntil = Date.now() + 7000; a.reaction = Date.now() + 1200;
      if (a.id === 'cat') a.loafing = false;
      if (!a.stackedOn && !a.drag) { a.vy = -290; a.y = Math.min(a.y, -.1); }
      a.tilt = a.id === 'cat' ? -5 : 5; animate();
    }
    for (const a of actors) {
      a.button.addEventListener('pointerdown', event => {
        if (event.button !== 0 || paused) return;
        a.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: a.x, startY: a.y, moved: false, stackedOn: a.stackedOn };
        a.target = null; a.vy = 0; a.awakeUntil = Date.now() + 7000; if (a.id === 'cat') a.loafing = false;
        a.button.setPointerCapture(event.pointerId); a.button.dataset.dragging = ''; onActivity(); animate();
      }, { signal });
      a.button.addEventListener('pointermove', event => {
        const drag = a.drag;
        if (!drag || event.pointerId !== drag.id) return;
        const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 5) return;
        drag.moved = true; a.stackedOn = null;
        a.x = bound(drag.startX + dx); a.y = Math.min(0, drag.startY + dy);
        a.ratio = ratioOf(a.x); a.tilt = input.still ? 0 : clamp(dx / 16, -12, 12); animate();
      }, { signal });
      const finish = (event, cancelled = false) => {
        const drag = a.drag;
        if (!drag || drag.id !== event.pointerId) return;
        a.drag = null; delete a.button.dataset.dragging; a.suppressClick = drag.moved;
        if (a.button.hasPointerCapture?.(drag.id)) a.button.releasePointerCapture(drag.id);
        if (!drag.moved && !cancelled) { a.stackedOn = drag.stackedOn; }
        else {
          a.vy = 0; a.x = bound(a.x);
          const other = actors.find(b => b !== a);
          if (!other.stackedOn && !other.drag && Math.abs(a.x - other.x) < 20 && a.y <= other.y - 16) {
            a.stackedOn = other.id; a.x = other.x; land(a, other.y - headHeight(other));
          } else {
            a.stackedOn = null;
            land(a, 0); separateGrounded(a, other);
          }
          persist(); animate();
        }
      };
      a.button.addEventListener('pointerup', event => finish(event), { signal });
      a.button.addEventListener('pointercancel', event => finish(event, true), { signal });
      a.button.addEventListener('lostpointercapture', event => finish(event, true), { signal });
      a.button.addEventListener('contextmenu', event => {
        event.preventDefault();
        if (!a.stackedOn) return;
        const base = byId(a.stackedOn);
        a.stackedOn = null; a.x = bound(base.x + (a.x <= base.x ? -40 : 40)); a.target = null;
        land(a, 0); persist(); animate();
      }, { signal });
      a.button.addEventListener('click', event => {
        if (a.suppressClick && event.detail !== 0) { a.suppressClick = false; return; }
        a.suppressClick = false; if (paused) return;
        if (event.detail > 1) return;
        clearTimeout(clickTimer); clickTimer = setTimeout(() => { clickTimer = null; if (!paused) react(a); }, 250);
      }, { signal });
      a.button.addEventListener('dblclick', () => {
        if (paused) return;
        clearTimeout(clickTimer); clickTimer = null;
        if (a.id === 'cat') { a.loafing = !a.loafing; a.awakeUntil = Date.now() + 7000; a.reaction = Date.now() + 500; onActivity(); animate(); }
        else { a.cheerUntil = Date.now() + 1100; a.awakeUntil = Date.now() + 7000; a.reaction = a.cheerUntil; if (!a.stackedOn && !a.drag) { a.vy = -250; a.y = Math.min(a.y, -.1); } onActivity(); animate(); }
      }, { signal });
    }
    addEventListener('pointermove', event => { if (!paused) pointer = { x: event.clientX, y: event.clientY }; }, { signal, passive: true });
    prop.addEventListener('click', () => {
      if (paused) return;
      const modes = ['auto', 'lamp', 'candle', 'starjar', 'coffee', 'cactus', 'books', 'vinyl'];
      propMode = modes[(modes.indexOf(propMode) + 1) % modes.length];
        drawProp(); onChange({ habitatProp: propMode });
    }, { signal });
    function restore(position) {
      const modern = ids.every(id => Number.isFinite(position?.[id]?.x));
      actors.forEach((a, i) => {
        a.ratio = modern ? clamp(position[a.id].x, 0, 1) : clamp((position?.x ?? .84) + (i ? .06 : -.06), 0, 1);
        a.stackedOn = modern && position[a.id].stackedOn === ids[1 - i] ? ids[1 - i] : null;
        a.x = 24 + a.ratio * span(); a.y = 0; a.vy = 0; a.target = null;
      });
      if (actors.every(a => a.stackedOn)) actors.forEach(a => { a.stackedOn = null; });
    }
    let anchor = settings.mascotAnchor || 'composer-right', laidOut = false;
    restore(settings.mascotPosition);
    function preset(side, smooth) {
      actors.forEach((a, i) => {
        a.stackedOn = null;
        const x = bound(side === 'composer-left' ? 54 + i * 60 : ledge.width - 114 + i * 60);
        if (smooth) a.target = x;
        else { a.x = x; a.ratio = ratioOf(x); a.target = null; }
      });
      animate();
    }
    return {
      layout(rect) {
        const changed = !laidOut || rect.width !== ledge.width; ledge = rect; laidOut = true;
        container.style.left = `${rect.left}px`; container.style.top = `${rect.top}px`; container.style.width = `${rect.width}px`; container.style.height = '0px';
        if (changed) {
          if (anchor !== 'custom') preset(anchor, false);
          else for (const a of actors) if (!a.drag) { a.x = 24 + a.ratio * span(); if (a.target != null) a.target = bound(a.target); }
        }
        animate();
      },
      update(next) {
        if (next.habitatProp) propMode = next.habitatProp;
        const previous = anchor; anchor = next.mascotAnchor || anchor;
        if (anchor !== previous && anchor !== 'custom') preset(anchor, true);
      },
      reset() {
        anchor = 'composer-right';
        for (const a of actors) { a.y = 0; a.vy = 0; }
        preset(anchor, true);
        onChange({ mascotAnchor: anchor, mascotPosition: Object.fromEntries(actors.map(a => [a.id, { x: ratioOf(a.target ?? a.x), stackedOn: null }])) });
      },
      draw(next) { input = next; if (!next.still) tick++; if (!paused) animate(); },
      celebrate() { if (paused) return; const now = Date.now(); for (const a of actors) { a.awakeUntil = now + 5000; a.cheerUntil = now + 950; a.reaction = now + 950; if (!a.drag && !a.stackedOn) { a.vy = -260; a.y = Math.min(a.y, -.1); } } animate(); },
      setPaused(value) {
        paused = value; clearTimeout(frame); frame = null;
        if (paused) {
          let changed = false;
          for (const a of actors) if (a.drag) {
            const id = a.drag.id; a.drag = null; delete a.button.dataset.dragging;
            if (a.button.hasPointerCapture?.(id)) a.button.releasePointerCapture(id);
            changed = true;
          }
          if (changed) persist();
        } else animate();
      },
      destroy() { paused = true; clearTimeout(frame); clearTimeout(clickTimer); pointer = null; for (const a of actors) { a.canvas.width = a.canvas.height = 0; a.button.remove(); a.shadow.remove(); } prop.width = prop.height = 0; prop.remove(); },
    };
  };
})();
