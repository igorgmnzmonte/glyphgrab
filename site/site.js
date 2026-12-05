/* GlyphGrab site: the live capture demo, the hero's one run, and download links that follow the
   latest release. Strings come from data attributes, so the English and Portuguese pages share it. */

const REPO = 'igorgmnzmonte/glyphgrab';
const RELEASES = `https://github.com/${REPO}/releases/latest`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ hero: one run, again on hover */
function hero() {
  const el = document.querySelector('[data-gg-hero]');
  if (!el || reduced()) return;
  const run = () => {
    el.classList.remove('is-play');
    void el.offsetWidth; // restart the CSS animation
    el.classList.add('is-play');
  };
  run();
  let last = performance.now();
  el.addEventListener('pointerenter', () => {
    if (performance.now() - last < 3400) return;
    last = performance.now();
    run();
  });
}

/* ------------------------------------------------------------------ the live demo */
function demo() {
  const root = document.querySelector('[data-gg-demo]');
  if (!root) return;
  const screen = root.querySelector('[data-gg-screen]');
  const ov = root.querySelector('[data-gg-ov]');
  const sel = root.querySelector('[data-gg-sel]');
  const badge = root.querySelector('[data-gg-badge]');
  const toast = root.querySelector('[data-gg-toast]');
  const toastBody = root.querySelector('[data-gg-toast-body]');
  const toastTitle = toast.querySelector('b');
  const status = root.querySelector('[data-gg-status]');
  const lines = [...screen.querySelectorAll('.gg-ln')];
  const t = {
    copied: root.dataset.copied || 'Text copied!',
    blocked: root.dataset.blocked || 'Text read; the browser blocked the clipboard',
    empty: root.dataset.empty || 'No text in the selected area.',
  };
  const MIN = 10;
  let drag = null;
  let toastTimer = 0;

  // one monospace cell, measured in the console's own font
  const cell = () => {
    const probe = document.createElement('span');
    probe.textContent = 'M'.repeat(40);
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
    lines[0].appendChild(probe);
    const w = probe.getBoundingClientRect().width / 40;
    probe.remove();
    return w;
  };

  const local = (e) => {
    const r = screen.getBoundingClientRect();
    return { x: Math.min(Math.max(e.clientX - r.left, 0), r.width), y: Math.min(Math.max(e.clientY - r.top, 0), r.height) };
  };
  const rect = () => ({
    x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1),
    w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0),
  });

  function draw() {
    const r = rect();
    sel.hidden = false;
    Object.assign(sel.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    const k = window.devicePixelRatio || 1;
    badge.textContent = `${Math.round(r.w * k)} x ${Math.round(r.h * k)} px`;
  }

  function open(p) {
    hideToast();
    drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    ov.hidden = false;
    sel.hidden = true;
  }
  function close() {
    drag = null;
    ov.hidden = true;
    sel.hidden = true;
  }

  // the text under the box: every line it crosses, cut to the columns it covers
  function read(r) {
    const s = screen.getBoundingClientRect();
    const cw = cell();
    const out = [];
    for (const ln of lines) {
      const b = ln.getBoundingClientRect();
      const top = b.top - s.top;
      const mid = top + b.height / 2;
      if (mid < r.y || mid > r.y + r.h) continue;
      const left = b.left - s.left;
      const c0 = Math.max(0, Math.round((r.x - left) / cw));
      const c1 = Math.max(c0, Math.round((r.x + r.w - left) / cw));
      out.push(ln.textContent.slice(c0, c1).replace(/\s+$/, ''));
    }
    while (out.length && !out[0].trim()) out.shift();
    while (out.length && !out[out.length - 1].trim()) out.pop();
    return out.join('\n');
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toast.hidden = true;
  }
  function showToast(title, body) {
    toastTitle.textContent = title;
    toastBody.textContent = body;
    toast.hidden = false;
    status.textContent = body ? `${title} ${body}` : title;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
  }

  async function finish() {
    const r = rect();
    close();
    if (r.w < MIN || r.h < MIN) return; // a click, not a selection
    const text = read(r);
    if (!text.trim()) {
      showToast(t.empty, '');
      return;
    }
    const preview = text.replace(/\s+/g, ' ').trim().slice(0, 90);
    try {
      await navigator.clipboard.writeText(text);
      showToast(t.copied, preview);
    } catch {
      showToast(t.blocked, preview);
    }
  }

  screen.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return;
    if (e.button !== 0 || drag) return;
    e.preventDefault();
    screen.setPointerCapture(e.pointerId);
    open(local(e));
    drag.id = e.pointerId;
  });
  screen.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const p = local(e);
    drag.x1 = p.x;
    drag.y1 = p.y;
    draw();
  });
  screen.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    finish();
  });
  screen.addEventListener('pointercancel', close);
  screen.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (drag) close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) {
      e.preventDefault();
      close();
    }
  });

  // played capture: the box grows over the HTTP 403 lines, then copies (from a click or Ctrl+Shift+X)
  let playing = false;
  async function play() {
    if (playing) return;
    playing = true;
    const s = screen.getBoundingClientRect();
    const a = lines[2].getBoundingClientRect();
    const b = lines[3].getBoundingClientRect();
    const cw = cell();
    const x0 = a.left - s.left - 4;
    const y0 = a.top - s.top - 3;
    const x1 = a.left - s.left + cw * 25 + 6;
    const y1 = b.bottom - s.top + 3;
    open({ x: x0, y: y0 });
    const dur = reduced() ? 0 : 900;
    const t0 = performance.now();
    await new Promise((done) => {
      const step = (now) => {
        const k = dur ? Math.min(1, (now - t0) / dur) : 1;
        const e = 1 - Math.pow(1 - k, 3);
        drag.x1 = x0 + (x1 - x0) * e;
        drag.y1 = y0 + (y1 - y0) * e;
        draw();
        if (k < 1) requestAnimationFrame(step);
        else setTimeout(done, dur ? 250 : 0);
      };
      requestAnimationFrame(step);
    });
    await finish();
    playing = false;
  }

  document.querySelector('[data-gg-play]')?.addEventListener('click', play);
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'X' || e.key === 'x')) {
      e.preventDefault();
      root.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' });
      play();
    }
  });
}

/* ------------------------------------------------------------------ downloads */
const PATTERNS = {
  setup: /-Setup-.*\.exe$/i,
  portable: /-portable-.*\.exe$/i,
  appimage: /\.AppImage$/i,
  pacman: /\.pacman$/i,
};

async function latestRelease() {
  const KEY = 'gg-release';
  try {
    const hit = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.data;
  } catch { /* private mode */ }
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const json = await res.json();
  const data = { tag: json.tag_name, assets: (json.assets || []).map((a) => ({ name: a.name, url: a.browser_download_url })) };
  try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data })); } catch { /* ignore */ }
  return data;
}

async function downloads() {
  const links = document.querySelectorAll('[data-asset]');
  links.forEach((a) => { if (!a.getAttribute('href') || a.getAttribute('href').startsWith('#')) a.href = RELEASES; });
  try {
    const rel = await latestRelease();
    for (const a of links) {
      const re = PATTERNS[a.dataset.asset];
      const asset = re && rel.assets.find((x) => re.test(x.name));
      if (asset && /^https:\/\/github\.com\//.test(asset.url)) a.href = asset.url;
    }
    const v = String(rel.tag || '').replace(/^v/, '');
    if (/^\d+\.\d+\.\d+$/.test(v)) {
      document.querySelectorAll('[data-version]').forEach((el) => { el.textContent = v; });
      // a line that holds the version in its own text (the hero kicker): only its text nodes change
      document.querySelectorAll('[data-version-in]').forEach((el) => {
        for (const n of el.childNodes) if (n.nodeType === 3) n.textContent = n.textContent.replace(/\d+\.\d+\.\d+/, v);
      });
    }
  } catch {
    /* offline or rate-limited: the links keep pointing at the latest release page */
  }
}

hero();
demo();
downloads();
