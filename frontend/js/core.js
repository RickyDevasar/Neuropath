/* ==========================================================================
   NeuralPath — core registry + widget helper toolkit
   Lab files (js/widgets/*.js) call Tutor.registerModule({...}) with their lab render functions.
   Lesson text comes from the API (/api/lessons/:id).
   Every lesson widget gets render(root, H) where H is created by Tutor.createHelpers().
   ========================================================================== */
(function () {
  'use strict';

  const Tutor = (window.Tutor = { widgetModules: {} });

  /* Called by js/widgets/*.js — registers the interactive labs of one module. */
  Tutor.registerModule = function (mod) {
    Tutor.widgetModules[mod.id] = mod;
  };

  /* Lazy-load a module's lab file once; resolves when its labs are registered. */
  const loading = {};
  Tutor.loadWidgets = function (file) {
    if (!loading[file]) {
      loading[file] = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = `js/widgets/${file}`;
        s.onload = resolve;
        s.onerror = () => { delete loading[file]; reject(new Error(`Could not load ${file}`)); };
        document.head.appendChild(s);
      });
    }
    return loading[file];
  };

  Tutor.findWidget = function (moduleId, lessonId) {
    const m = Tutor.widgetModules[moduleId];
    const l = m && m.lessons.find((x) => x.id === lessonId);
    return l ? l.widget : null;
  };

  /* ---------- tiny DOM builder ---------- */
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'text') node.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
        else node.setAttribute(k, v === true ? '' : v);
      }
    }
    appendChildren(node, children);
    return node;
  }
  function appendChildren(node, children) {
    for (const c of children.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      node.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    }
  }
  Tutor.el = el;

  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  Tutor.escapeHTML = escapeHTML;

  let uid = 0;
  const nextId = (p) => `${p}-${++uid}`;

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  /* ---------- helper factory (one per rendered lesson) ---------- */
  Tutor.createHelpers = function () {
    const cleanups = [];
    const H = {};

    H.el = el;
    H.escape = escapeHTML;
    H.onCleanup = (fn) => cleanups.push(fn);
    H.destroy = () => {
      while (cleanups.length) {
        try { cleanups.pop()(); } catch (e) { console.error(e); }
      }
    };

    /* colors pulled from the design system so canvases match the theme */
    H.colors = {
      bg: cssVar('--bg', '#0b0f14'),
      surface: cssVar('--surface-2', '#141b24'),
      text: cssVar('--text', '#e6edf3'),
      muted: cssVar('--text-muted', '#8b98a8'),
      faint: cssVar('--text-faint', '#5b6675'),
      grid: cssVar('--line', 'rgba(255,255,255,0.08)'),
      accent: cssVar('--accent', '#2ee6c5'),
      accent2: cssVar('--accent-2', '#ffb547'),
      danger: cssVar('--danger', '#ff6b6b'),
      good: cssVar('--good', '#4ade80'),
      blue: cssVar('--blue', '#5aa9ff'),
      series: ['#2ee6c5', '#ffb547', '#5aa9ff', '#ff6b6b', '#4ade80', '#f472b6', '#e2e8f0'],
    };

    H.fmt = (n, d = 2) => (Number.isFinite(n) ? Number(n).toFixed(d) : '—');
    H.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    H.lerp = (a, b, t) => a + (b - a) * t;
    H.rand = (a = 0, b = 1) => a + Math.random() * (b - a);
    H.randn = () => {
      let u = 0, v = 0;
      while (u === 0) u = Math.random();
      while (v === 0) v = Math.random();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };

    /* ---------- timing (auto-cancelled when lesson changes) ---------- */
    H.raf = (fn) => {
      let id, last = performance.now(), alive = true;
      const tick = (t) => {
        if (!alive) return;
        const dt = Math.min(0.05, (t - last) / 1000);
        last = t;
        if (fn(dt, t) === false) { alive = false; return; }
        id = requestAnimationFrame(tick);
      };
      id = requestAnimationFrame(tick);
      const stop = () => { alive = false; cancelAnimationFrame(id); };
      cleanups.push(stop);
      return stop;
    };
    H.interval = (fn, ms) => {
      const id = setInterval(fn, ms);
      const stop = () => clearInterval(id);
      cleanups.push(stop);
      return stop;
    };
    H.timeout = (fn, ms) => {
      const id = setTimeout(fn, ms);
      cleanups.push(() => clearTimeout(id));
      return id;
    };

    /* ---------- layout ---------- */
    H.controls = (...children) => el('div', { class: 'lab-controls' }, ...children);
    H.row = (...children) => el('div', { class: 'lab-row' }, ...children);
    H.grid2 = (a, b) => el('div', { class: 'lab-grid2' }, a, b);
    H.panel = (title, ...children) =>
      el('div', { class: 'lab-panel' }, title ? el('div', { class: 'lab-panel-title' }, title) : null, ...children);
    H.note = (html) => el('p', { class: 'lab-note', html });
    H.tag = (text, variant = '') => el('span', { class: `lab-tag ${variant}` }, text);

    /* ---------- controls ---------- */
    H.button = (label, onClick, opts = {}) =>
      el('button', {
        class: `btn ${opts.variant === 'primary' ? 'btn-primary' : opts.variant === 'danger' ? 'btn-danger' : 'btn-ghost'} btn-sm`,
        type: 'button',
        id: opts.id,
        onclick: onClick,
      }, label);

    H.slider = ({ label, min = 0, max = 100, step = 1, value = 50, format = (v) => v, onInput, id }) => {
      const inputId = id || nextId('slider');
      const out = el('output', { class: 'lab-slider-value', for: inputId }, format(value));
      const input = el('input', { type: 'range', id: inputId, min, max, step, value, class: 'lab-range' });
      const paint = () => {
        const p = ((input.value - min) / (max - min)) * 100;
        input.style.setProperty('--p', `${p}%`);
      };
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        out.textContent = format(v);
        paint();
        onInput && onInput(v);
      });
      paint();
      const wrap = el('div', { class: 'lab-slider' },
        el('div', { class: 'lab-slider-head' }, el('label', { for: inputId }, label), out),
        input);
      wrap.getValue = () => parseFloat(input.value);
      wrap.setValue = (v, fire = false) => {
        input.value = v;
        out.textContent = format(parseFloat(input.value));
        paint();
        if (fire && onInput) onInput(parseFloat(input.value));
      };
      wrap.input = input;
      return wrap;
    };

    H.segmented = ({ options, value, onChange, label }) => {
      const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
      let current = value !== undefined ? value : opts[0].value;
      const group = el('div', { class: 'lab-seg', role: 'radiogroup', 'aria-label': label || 'options' });
      const buttons = opts.map((o) => {
        const b = el('button', {
          type: 'button', role: 'radio', class: 'lab-seg-btn',
          onclick: () => { set(o.value); onChange && onChange(o.value); },
        }, o.label);
        b.dataset.value = String(o.value);
        group.appendChild(b);
        return b;
      });
      function set(v) {
        current = v;
        buttons.forEach((b) => {
          const on = b.dataset.value === String(v);
          b.classList.toggle('active', on);
          b.setAttribute('aria-checked', on ? 'true' : 'false');
        });
      }
      set(current);
      const wrap = label ? el('div', { class: 'lab-field' }, el('span', { class: 'lab-label' }, label), group) : group;
      wrap.getValue = () => current;
      wrap.setValue = set;
      return wrap;
    };

    H.select = ({ options, value, onChange, label }) => {
      const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
      const sel = el('select', { class: 'lab-select', onchange: () => onChange && onChange(sel.value) },
        ...opts.map((o) => el('option', { value: o.value }, o.label)));
      if (value !== undefined) sel.value = value;
      const wrap = el('div', { class: 'lab-field' }, label ? el('span', { class: 'lab-label' }, label) : null, sel);
      wrap.getValue = () => sel.value;
      wrap.setValue = (v) => (sel.value = v);
      return wrap;
    };

    H.input = ({ value = '', placeholder = '', onInput, multiline = false, rows = 4, label, id }) => {
      const field = el(multiline ? 'textarea' : 'input', {
        class: 'lab-input', placeholder, id: id || nextId('input'), rows: multiline ? rows : undefined,
        type: multiline ? undefined : 'text', spellcheck: 'false',
      });
      field.value = value;
      if (onInput) field.addEventListener('input', () => onInput(field.value));
      const wrap = el('div', { class: 'lab-field lab-field-grow' }, label ? el('label', { class: 'lab-label', for: field.id }, label) : null, field);
      wrap.getValue = () => field.value;
      wrap.setValue = (v) => (field.value = v);
      wrap.field = field;
      return wrap;
    };

    H.toggle = ({ label, value = false, onChange }) => {
      const id = nextId('toggle');
      const input = el('input', { type: 'checkbox', id, class: 'lab-toggle-input' });
      input.checked = value;
      input.addEventListener('change', () => onChange && onChange(input.checked));
      const wrap = el('label', { class: 'lab-toggle', for: id }, input, el('span', { class: 'lab-toggle-track' }), el('span', null, label));
      wrap.getValue = () => input.checked;
      wrap.setValue = (v) => (input.checked = v);
      return wrap;
    };

    /* ---------- outputs ---------- */
    H.stats = (items) => {
      const map = {};
      const wrap = el('div', { class: 'lab-stats' },
        ...items.map((it) => {
          const val = el('div', { class: 'lab-stat-value' }, it.value ?? '—');
          map[it.key] = val;
          return el('div', { class: 'lab-stat' }, el('div', { class: 'lab-stat-label' }, it.label), val);
        }));
      wrap.set = (key, v) => { if (map[key]) map[key].textContent = v; };
      wrap.setTone = (key, tone) => {
        if (!map[key]) return;
        map[key].classList.remove('good', 'bad', 'warn');
        if (tone) map[key].classList.add(tone);
      };
      return wrap;
    };

    H.output = (html = '') => {
      const o = el('div', { class: 'lab-output', 'aria-live': 'polite', html });
      o.set = (h) => (o.innerHTML = h);
      return o;
    };

    H.code = (text) => el('pre', { class: 'lab-code' }, el('code', null, text));

    H.table = (headers, rows) => {
      const t = el('table', { class: 'lab-table' });
      const render = (hs, rs) => {
        t.innerHTML = '';
        t.appendChild(el('thead', null, el('tr', null, ...hs.map((h) => el('th', { html: String(h) })))));
        t.appendChild(el('tbody', null, ...rs.map((r) => el('tr', null, ...r.map((c) => el('td', { html: String(c) }))))));
      };
      render(headers, rows);
      const wrap = el('div', { class: 'lab-table-wrap' }, t);
      wrap.update = (rows2, headers2) => render(headers2 || headers, rows2);
      return wrap;
    };

    /* horizontal bars: items [{label, value(0..1), display, color}] */
    H.bars = (items = []) => {
      const wrap = el('div', { class: 'lab-bars' });
      wrap.update = (list) => {
        wrap.innerHTML = '';
        list.forEach((it) => {
          const fill = el('div', { class: 'lab-bar-fill', style: { width: `${H.clamp(it.value, 0, 1) * 100}%`, background: it.color || '' } });
          wrap.appendChild(el('div', { class: 'lab-bar-row' },
            el('div', { class: 'lab-bar-label', html: it.label }),
            el('div', { class: 'lab-bar-track' }, fill),
            el('div', { class: 'lab-bar-val' }, it.display ?? H.fmt(it.value))));
        });
      };
      wrap.update(items);
      return wrap;
    };

    /* ---------- canvas with HiDPI + resize handling ---------- */
    H.canvas = (parent, opts = {}) => {
      const height = opts.height || 300;
      const canvas = el('canvas', { class: 'lab-canvas', style: { height: `${height}px` } });
      const holder = el('div', { class: 'lab-canvas-wrap' }, canvas);
      parent.appendChild(holder);
      const ctx = canvas.getContext('2d');
      const c = { canvas, ctx, width: 0, height, onDraw: null };
      c.resize = () => {
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(10, holder.clientWidth);
        c.width = w;
        c.height = height;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(height * dpr);
        canvas.style.width = `${w}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.redraw();
      };
      c.redraw = () => {
        ctx.clearRect(0, 0, c.width, c.height);
        if (c.onDraw) c.onDraw(ctx, c.width, c.height);
      };
      /* pointer position in CSS px relative to canvas */
      c.pos = (evt) => {
        const r = canvas.getBoundingClientRect();
        const p = evt.touches ? evt.touches[0] : evt;
        return { x: p.clientX - r.left, y: p.clientY - r.top };
      };
      const ro = new ResizeObserver(() => c.resize());
      ro.observe(holder);
      cleanups.push(() => ro.disconnect());
      requestAnimationFrame(() => c.resize());
      return c;
    };

    /* Draws light axes/grid; returns mapping fns between data and pixels. */
    H.axes = (ctx, w, h, o = {}) => {
      const pad = o.pad ?? 32;
      const xmin = o.xmin ?? 0, xmax = o.xmax ?? 1, ymin = o.ymin ?? 0, ymax = o.ymax ?? 1;
      const x = (v) => pad + ((v - xmin) / (xmax - xmin)) * (w - pad * 1.5);
      const y = (v) => h - pad - ((v - ymin) / (ymax - ymin)) * (h - pad * 1.6);
      const ix = (px) => xmin + ((px - pad) / (w - pad * 1.5)) * (xmax - xmin);
      const iy = (py) => ymin + ((h - pad - py) / (h - pad * 1.6)) * (ymax - ymin);
      if (o.draw !== false) {
        ctx.save();
        ctx.strokeStyle = H.colors.grid;
        ctx.lineWidth = 1;
        const ticks = o.ticks ?? 5;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillStyle = H.colors.faint;
        for (let i = 0; i <= ticks; i++) {
          const gx = xmin + ((xmax - xmin) * i) / ticks;
          const gy = ymin + ((ymax - ymin) * i) / ticks;
          ctx.beginPath(); ctx.moveTo(x(gx), y(ymin)); ctx.lineTo(x(gx), y(ymax)); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(x(xmin), y(gy)); ctx.lineTo(x(xmax), y(gy)); ctx.stroke();
          if (o.labels !== false) {
            ctx.textAlign = 'center';
            ctx.fillText(+gx.toFixed(2), x(gx), y(ymin) + 14);
            ctx.textAlign = 'right';
            ctx.fillText(+gy.toFixed(2), x(xmin) - 6, y(gy) + 3);
          }
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath(); ctx.moveTo(x(xmin), y(ymin)); ctx.lineTo(x(xmax), y(ymin)); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x(xmin), y(ymin)); ctx.lineTo(x(xmin), y(ymax)); ctx.stroke();
        if (o.xlabel) { ctx.textAlign = 'right'; ctx.fillStyle = H.colors.muted; ctx.fillText(o.xlabel, x(xmax), y(ymin) - 6); }
        if (o.ylabel) { ctx.textAlign = 'left'; ctx.fillStyle = H.colors.muted; ctx.fillText(o.ylabel, x(xmin) + 6, y(ymax) + 10); }
        ctx.restore();
      }
      return { x, y, ix, iy, pad };
    };

    H.dot = (ctx, x, y, r = 4, color = H.colors.accent, stroke) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
    };

    H.line = (ctx, pts, color = H.colors.accent, width = 2, dash) => {
      if (!pts.length) return;
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      if (dash) ctx.setLineDash(dash);
      pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.stroke();
      ctx.restore();
    };

    H.text = (ctx, str, x, y, o = {}) => {
      ctx.save();
      ctx.font = o.font || `${o.size || 12}px ${o.mono ? '"JetBrains Mono", monospace' : 'Inter, sans-serif'}`;
      ctx.fillStyle = o.color || H.colors.text;
      ctx.textAlign = o.align || 'left';
      ctx.textBaseline = o.baseline || 'alphabetic';
      ctx.fillText(str, x, y);
      ctx.restore();
    };

    /* heat color 0..1 -> dark->accent */
    H.heat = (t) => {
      t = H.clamp(t, 0, 1);
      const a = [20, 30, 40], b = [46, 230, 197];
      return `rgb(${Math.round(H.lerp(a[0], b[0], t))},${Math.round(H.lerp(a[1], b[1], t))},${Math.round(H.lerp(a[2], b[2], t))})`;
    };

    return H;
  };
})();
