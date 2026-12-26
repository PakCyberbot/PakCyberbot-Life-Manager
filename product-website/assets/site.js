// Everything that moves. Without this file the pages still read top to bottom.
(() => {
  const REPO = 'PakCyberbot/PakCyberbot-Life-Manager';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const part = (p, a, b) => clamp((p - a) / (b - a));
  const ease = (t) => t * t * (3 - 2 * t);

  /* Characters */
  // A pose changes only when its sheet is decoded, or the character would blink out for a moment.
  const sheets = {};
  const fetchSheet = (name) => (sheets[name] ??= (() => { const s = { img: new Image(), ok: false }; s.img.src = `assets/chars/${name}.webp`; s.wait = s.img.decode().then(() => { s.ok = true; }, () => {}); return s; })());
  const act = (el, sheet, once, then) => {
    if (!el || el.dataset.sheet === sheet) return;
    const s = fetchSheet(sheet); if (!s.ok) { el.dataset.next = sheet; s.wait.then(() => { if (s.ok && el.dataset.next === sheet) act(el, sheet, once, then); }); return; }
    el.dataset.next = '';
    el.classList.remove(el.dataset.sheet, 'once', 'driven');
    el.dataset.sheet = sheet; el.classList.add(sheet);
    const pic = el.firstElementChild; pic.style.backgroundPosition = '';
    if (once) { el.classList.add('once'); pic.onanimationend = () => then && act(el, then); }
  };
  const frame = (el, sheet, i) => { if (el.dataset.sheet !== sheet) return; el.classList.add('driven'); el.firstElementChild.style.backgroundPosition = `${(clamp(i, 0, 7) / 7) * 100}% 0`; };
  const seen = new IntersectionObserver((list) => list.forEach(({ target: el, isIntersecting: on }) => {
    el.classList.toggle('rest', !on);
    if (on && el.dataset.play && !still) { const [sheet, then] = el.dataset.play.split(' '); el.dataset.play = ''; act(el, sheet, true, then); }
  }), { rootMargin: '-8% 0px' });
  $$('.spr').forEach((el) => { el.dataset.sheet = [...el.classList].find((c) => /^(pak|rift)-/.test(c)); seen.observe(el); });

  /* Buy me a coffee: the link itself still works without the popup */
  const coffee = $('.coffee');
  if (coffee?.showModal) {
    const cup = $('.spr i', coffee);
    $$('[data-coffee]').forEach((a) => a.addEventListener('click', (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); coffee.showModal(); }));
    // A sip, then a pause, for as long as the popup is open.
    const pak = cup.parentElement; pak.classList.add('once'); let sip;
    cup.addEventListener('animationend', () => { clearTimeout(sip); sip = setTimeout(() => { if (!coffee.open) return; pak.classList.remove('once', 'pak-drink'); void cup.offsetWidth; pak.classList.add('once', 'pak-drink'); }, 2600); });
    coffee.addEventListener('click', (e) => { if (e.target === coffee || e.target.closest('button')) coffee.close(); });
  }

  /* Videos: fetched when close, playing only while on screen */
  const load = (v) => { if (v.dataset.src) { v.src = v.dataset.src; delete v.dataset.src; } };
  const play = (v) => { load(v); if (!still) v.play().catch(() => {}); };
  if (still) $$('video').forEach((v) => { v.controls = true; });
  const films = new IntersectionObserver((list) => list.forEach(({ target: v, isIntersecting: on }) => (on ? play(v) : v.pause())), { rootMargin: '120px' });
  $$('video[data-src]').filter((v) => !v.closest('.shots')).forEach((v) => films.observe(v));

  /* Top bar */
  const top = $('.top'); const bar = () => top?.classList.toggle('solid', scrollY > 30 || top.dataset.solid === '1');

  /* Scenes */
  const on = []; const size = [];
  const progress = (el) => { const r = el.getBoundingClientRect(); return [clamp(-r.top / Math.max(1, r.height - innerHeight)), r.bottom > -50 && r.top < innerHeight + 50]; };

  // The desk: the camera moves into the monitor until the app is all you see.
  const desk = $('.desk');
  if (desk) {
    const room = $('.room', desk), app = $('.app', desk), hello = $('.hello', desk), cap = $('.cap', desk), dark = $('.dark', desk), shade = $('.shade', desk);
    const MON = { x: 754, y: 402, w: 637, h: 283 }; const W = 1672, H = 941; let g;
    size.push(() => {
      const vw = root.clientWidth, vh = $('.stage', desk).clientHeight; const tall = vw <= 860;
      const w = tall ? Math.max(vw * 1.75, vh * .62) : Math.max(vw, (vh * W) / H); const k = w / W; const h = H * k;
      const x = tall ? vw / 2 - (MON.x + MON.w / 2) * k : (vw - w) / 2; const y = tall ? vh - h : (vh - h) / 2;
      const fw = Math.min(vw * .92, ((vh - 190) * 16) / 9, 1280), fh = (fw * 9) / 16;
      g = { x, y, k, m: { x: x + MON.x * k, y: y + MON.y * k, w: MON.w * k, h: MON.h * k }, f: { x: (vw - fw) / 2, y: Math.max(130, (vh - fh) / 2 + 26), w: fw, h: fh } };
      room.style.width = `${w}px`; room.style.height = `${h}px`; app.style.width = `${fw}px`; app.style.height = `${fh}px`;
      $$('.spr', room).forEach((s) => { s.style.left = `${s.dataset.x * k}px`; s.style.top = `${s.dataset.y * k}px`; s.style.setProperty('--s', s.dataset.s * k); });
    });
    const draw = (p) => {
      const t = ease(part(p, .04, .72)); const s0 = g.m.w / g.f.w; const s = lerp(s0, 1, t); const x = lerp(g.m.x, g.f.x, t), y = lerp(g.m.y, g.f.y, t);
      app.style.transform = `translate(${x}px,${y}px) scale(${s})`; app.style.clipPath = `inset(0 0 ${lerp(1 - g.m.h / (g.f.h * s0), 0, part(t, .45, .95)) * 100}% 0 round ${lerp(2, 10, t)}px)`;
      app.style.boxShadow = t > .98 ? '0 0 0 1px #2b3f35' : 'none';
      const z = s / s0; room.style.transform = `translate(${x - (g.m.x - g.x) * z}px,${y - (g.m.y - g.y) * z}px) scale(${z})`;
      const out = 1 - part(p, .06, .26); hello.style.opacity = out; hello.style.visibility = out ? 'visible' : 'hidden'; shade.style.opacity = out;
      dark.style.opacity = part(p, .34, .62) * .93; cap.style.opacity = part(p, .7, .8);
    };
    on.push(() => { if (still) return draw(0); const [p, vis] = progress(desk); if (vis) draw(p); });
  }

  // The run: scrolling is what makes Rift run. PakCyberBot's shield stops the pile.
  const run = $('.run');
  if (run && !still) {
    const rift = $('.rift', run), pak = $('.pak', run), city = $('.city', run), stage = $('.stage', run), a = $('.said.a', run), b = $('.said.b', run), nags = $$('.nag', run); let q, last = 0, idle;
    addEventListener('load', () => ['rift-sprint', 'rift-panic', 'pak-shield', 'rift-cheer', 'pak-idle'].forEach(fetchSheet));
    size.push(() => { const vw = root.clientWidth, vh = stage.clientHeight; const small = vw <= 860; q = { vw, vh, small, s: small ? .5 : clamp(vh / 1050, .55, .95), ground: vh - 78, nw: nags[0].offsetWidth, cw: city.offsetWidth }; [rift, pak].forEach((e) => { e.style.setProperty('--s', q.s); e.style.top = `${q.ground}px`; }); });
    on.push(() => {
      const [p, vis] = progress(run); if (!vis) return; const { vw, vh, small, s, ground, nw, cw } = q;
      city.style.transform = `translateX(${lerp(vw - cw, 0, part(p, 0, .6))}px)`; stage.style.setProperty('--roof', `${lerp(0, 2400, part(p, 0, .6))}px`);
      const pakX = lerp(-220, small ? vw * .3 : vw * .27, ease(part(p, .36, .6))); const riftX = lerp(vw * (small ? .3 : .42), small ? vw * .1 : vw * .11, ease(part(p, .38, .6)));
      pak.style.left = `${pakX}px`; rift.style.left = `${riftX}px`; pak.style.zIndex = 5;
      const moving = p > 0 && p < .6;
      if (moving) { act(rift, 'rift-sprint'); rift.classList.toggle('flip', rift.dataset.sheet === 'rift-sprint'); frame(rift, 'rift-sprint', Math.floor(scrollY / 46) % 8); clearTimeout(idle); idle = setTimeout(() => { if (rift.dataset.sheet === 'rift-sprint') { act(rift, 'rift-panic'); rift.classList.toggle('flip', rift.dataset.sheet === 'rift-sprint'); } }, 260); }
      else if (p >= .6) { clearTimeout(idle); if (rift.dataset.sheet !== 'rift-sprint') rift.classList.remove('flip'); act(rift, p > .84 ? 'rift-cheer' : 'rift-panic', p > .84, 'rift-idle'); }
      if (p < .5) act(pak, 'pak-idle'); else if (p < .86) { act(pak, 'pak-shield'); frame(pak, 'pak-shield', Math.floor(part(p, .5, .62) * 5.99)); } else act(pak, 'pak-idle');
      nags.forEach((n, i) => {
        const come = part(p, .02 + i * .05, .16 + i * .05); const row = Math.floor(i / 2), col = i % 2;
        const cx = lerp(vw + 80, Math.max(riftX + (small ? 60 : 170), pakX + 190 * s) + row * (nw * .78) + col * 60, ease(come)); const cy = ground - (small ? 60 : 95) - col * (small ? 72 : 100) - row * 26 + Math.sin(p * 40 + i * 1.9) * 9;
        const t = ease(part(p, .6 + i * .03, .72 + i * .03)); const lx = small ? (vw - nw) / 2 : vw * .56, gap = small ? 58 : 66; const ly = (small ? vh * .3 : vh * .37) + i * gap;
        n.style.transform = `translate(${lerp(cx, lx, t)}px,${lerp(cy, ly, t)}px) rotate(${lerp((i % 3 - 1) * 4, 0, t)}deg)`; n.classList.toggle('calm', p > .74 + i * .025);
      });
      a.style.opacity = 1 - part(p, .5, .58); b.style.opacity = part(p, .6, .68); last = p;
    });
  }

  // One day: the step nearest the middle picks the recording, and the clock follows your scroll.
  const hours = $$('.hour');
  if (hours.length) {
    const films = $$('.shots video'), hand = $('.dial .hand'), box = $('.hours'); let now = -1;
    const at = hours.map((h) => { const [a, b] = $('time', h).textContent.split(':'); return +a + b / 60; });
    on.push(() => {
      const r = box.getBoundingClientRect(); const near = r.top < innerHeight * 1.5 && r.bottom > 0; if (!near) { if (now >= 0) films[now].pause(); now = -1; return; }
      const mid = innerHeight * (root.clientWidth <= 860 ? .75 : .5); const c = hours.map((h) => { const k = h.getBoundingClientRect(); return k.top + k.height / 2 - mid; });
      let i = c.findIndex((v) => v > 0); if (i < 0) i = c.length; const t = i === 0 ? at[0] : i === c.length ? at[i - 1] : lerp(at[i - 1], at[i], -c[i - 1] / (c[i] - c[i - 1]));
      hand.style.transform = `rotate(${t * 30}deg)`;
      const best = c.reduce((b, v, j) => (Math.abs(v) < Math.abs(c[b]) ? j : b), 0);
      if (best !== now) { films.forEach((v, j) => { v.classList.toggle('on', j === best); if (j !== best) v.pause(); }); films[best].currentTime = 0; play(films[best]); if (films[best + 1]) load(films[best + 1]); now = best; }
    });
  }

  // The map: a camera tour. x and y are the middle of the view inside the picture, z its width in screens.
  const map = $('.map');
  if (map && !still) {
    const plan = $('.plan', map), title = $('.title', map), notes = $$('.notes li', map); let d;
    const STOPS = [[.5, .46, 1.5], [.19, .3, 1.75], [.82, .3, 1.75], [.19, .82, 1.75], [.8, .82, 1.75], [.5, .5, 0]];
    size.push(() => { const vw = root.clientWidth, vh = $('.stage', map).clientHeight; const ratio = 2492 / 4193; d = { vw, vh, ratio, small: vw <= 860, fit: Math.min(vw * .94, (vh * (vw <= 860 ? .5 : .74)) / ratio) }; plan.style.width = `${d.fit}px`; });
    on.push(() => {
      const [p, vis] = progress(map); if (!vis) return; const f = p * (STOPS.length - 1); const i = Math.min(STOPS.length - 2, Math.floor(f)); const t = ease(part(f - i, .3, .95));
      const wide = (z) => (z ? Math.max(d.vw * z * (d.small ? 1.55 : 1), d.vh * 1.15 / d.ratio * (d.small ? .75 : 1)) : d.fit); const [A, B] = [STOPS[i], STOPS[i + 1]];
      const w = Math.exp(lerp(Math.log(wide(A[2])), Math.log(wide(B[2])), t)); const x = lerp(A[0], B[0], t), y = lerp(A[1], B[1], t);
      const cy = d.vh * (d.small ? .42 : lerp(i === 0 ? .62 : .5, i === 4 ? .42 : .5, t)); const cx = d.vw * (d.small || (i === 4 && t > 0) ? lerp(d.small ? .5 : .67, .5, t) : lerp(i === 0 ? .5 : .67, .67, t));
      plan.style.transform = `translate(${cx - x * w}px,${cy - y * w * d.ratio}px) scale(${w / d.fit})`;
      title.style.opacity = 1 - part(p, .05, .1); const n = p < .1 ? -1 : Math.min(notes.length - 1, Math.round(f) - 1); notes.forEach((e, j) => e.classList.toggle('on', j === n));
    });
  }

  /* One listener for all of it */
  let due = false; const tick = () => { due = false; bar(); on.forEach((f) => f()); };
  const ask = () => { if (!due) { due = true; requestAnimationFrame(tick); } };
  const resize = () => { size.forEach((f) => f()); ask(); };
  addEventListener('scroll', ask, { passive: true }); addEventListener('resize', resize); addEventListener('load', resize); document.fonts?.ready.then(resize); resize();

  /* The tutorial: YouTube is asked for nothing until someone presses play. Without this file it's a plain link. */
  const tour = $('.watch a[data-yt]');
  tour?.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const f = document.createElement('iframe');
    f.src = `https://www.youtube-nocookie.com/embed/${tour.dataset.yt}?autoplay=1&rel=0`;
    f.title = 'Life Manager tutorial'; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.referrerPolicy = 'strict-origin-when-cross-origin';
    tour.replaceWith(f); f.focus();
  });

  /* Download page: point at the visitor's own system, and at the newest release when GitHub answers */
  const picks = $('.picks');
  if (picks) {
    const mine = /android/i.test(navigator.userAgent) ? 'android' : /windows/i.test(navigator.userAgent) ? 'windows' : ''; $(`.pick[data-os="${mine}"]`)?.classList.add('mine');
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`).then((r) => (r.ok ? r.json() : null)).then((r) => {
      if (!r || !/^v\d+\.\d+\.\d+$/.test(r.tag_name)) return;
      for (const [os, end] of [['windows', '.exe'], ['android', '.apk']]) {
        const file = r.assets.find((f) => f.name.endsWith(end)); const card = $(`.pick[data-os="${os}"]`); const btn = $('.btn', card);
        if (!file || !file.browser_download_url.startsWith(`https://github.com/${REPO}/`) || btn.href === file.browser_download_url) continue;
        btn.href = file.browser_download_url; $('.v', card).textContent = r.tag_name.slice(1); $('.mb', card).textContent = `${Math.round(file.size / 1e6)} MB`; $('.hash', card).hidden = true;
      }
    }).catch(() => {});
  }
})();
