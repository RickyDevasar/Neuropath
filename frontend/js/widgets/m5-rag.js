/* Labs for module 05 RAG & AI Agents. Lesson text lives in content/rag.json (served by the API). */
/* ==========================================================================
   Module 05 — RAG & AI Agents
   Lessons: chunking, retrieval, evaluation, agents, multi-agent orchestration
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------
     Shared utilities (private to this module)
     ------------------------------------------------------------------ */
  const SERIES = ['#2ee6c5', '#ffb547', '#5aa9ff', '#ff6b6b', '#4ade80', '#f472b6'];

  function rgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  /* deterministic random numbers so demos look the same every time */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const STOP = new Set(('a an the and or of to in on for with is are was were be been it its this that these those how what ' +
    'my your i you we us our can could do does did at by from as into about when which who whom will would not no if then so ' +
    'than too very just get got any all their me there here t s am has have had should may might also').split(' '));

  /* tiny stemmer: good enough to match charge/charging/charges */
  function stem(w) {
    if (w.length <= 3) return w;
    if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
    if (w.endsWith('ing') && w.length > 5) w = w.slice(0, -3);
    else if (w.endsWith('ed') && w.length > 4) w = w.slice(0, -2);
    else if (w.endsWith('es') && w.length > 4) w = w.slice(0, -2);
    else if (w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
    if (w.endsWith('e') && w.length > 3) w = w.slice(0, -1);
    return w;
  }

  function tokenize(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\u20b9]+/g, ' ')
      .split(' ')
      .filter((t) => t && !STOP.has(t) && (t.length > 1 || /\d/.test(t)))
      .map(stem);
  }

  function cosine(a, b) {
    let dot = 0, na = 0, nb = 0;
    for (const k in a) { na += a[k] * a[k]; if (b[k]) dot += a[k] * b[k]; }
    for (const k in b) nb += b[k] * b[k];
    if (!na || !nb) return 0;
    return dot / Math.sqrt(na * nb);
  }

  function addVec(t, s, w = 1) { for (const k in s) t[k] = (t[k] || 0) + s[k] * w; return t; }

  /* inline mini bar used inside table cells */
  function miniBar(v, color, label) {
    const p = Math.round(Math.max(0, Math.min(1, v)) * 100);
    return `<div style="display:flex;align-items:center;gap:6px;min-width:84px"><div style="flex:0 0 40px;height:6px;border-radius:3px;background:var(--surface-3);overflow:hidden"><div style="width:${p}%;height:100%;background:${color}"></div></div><span style="font-family:var(--font-mono);font-size:12px">${label}</span></div>`;
  }

  function pill(text, color) {
    return `<span style="display:inline-block;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:600;background:${rgba(color, 0.16)};color:${color};border:1px solid ${rgba(color, 0.4)}">${text}</span>`;
  }

  /* ==================================================================
     LESSON 1 WIDGET — Chunking Lab
     ================================================================== */
  const SAMPLE_DOC = [
    '# ShopKart Help Center',
    '',
    '## Returns & Refunds',
    'You can return any product within 30 days of delivery. Items must be unused and in the original packaging. Refunds go back to your original payment method within 5-7 business days.',
    '',
    '## Shipping',
    'We ship to more than 40 countries. Standard delivery takes 3-5 days. Express delivery takes 1-2 days and costs \u20b9199 extra.',
    '',
    '## Payment Options',
    '- UPI and debit cards',
    '- Credit cards with no-cost EMI',
    '- Cash on delivery for orders under \u20b910,000',
    '',
    '## Support',
    'Our support team is available 24/7 on chat. You can also email help@shopkart.in with any question.',
  ].join('\n');

  function fixedChunks(text, size, ov) {
    const res = [];
    const step = Math.max(1, size - ov);
    for (let start = 0; start < text.length; start += step) {
      const end = Math.min(text.length, start + size);
      res.push({ text: text.slice(start, end), ov: start === 0 ? 0 : Math.min(ov, end - start) });
      if (end >= text.length) break;
    }
    return res;
  }

  function splitKeep(text, sep) {
    if (sep === '') return text.split('');
    const parts = text.split(sep);
    const out = [];
    parts.forEach((p, i) => {
      const s = i < parts.length - 1 ? p + sep : p;
      if (s) out.push(s);
    });
    return out;
  }

  /* break text into pieces no bigger than size, preferring big separators first */
  function recursiveAtoms(text, size, seps) {
    if (text.length <= size) return [text];
    const i = seps.findIndex((s) => s === '' || text.includes(s));
    const sep = i < 0 ? '' : seps[i];
    const rest = i < 0 ? [''] : seps.slice(i + 1);
    const out = [];
    for (const p of splitKeep(text, sep)) {
      if (p.length <= size) out.push(p);
      else out.push(...recursiveAtoms(p, size, rest.length ? rest : ['']));
    }
    return out;
  }

  /* greedily merge pieces into chunks; carry trailing pieces as overlap */
  function mergePieces(pieces, size, ov) {
    const chunks = [];
    let cur = [], len = 0, ovLen = 0;
    for (const p of pieces) {
      if (len + p.length > size && cur.length) {
        chunks.push({ text: cur.join(''), ov: ovLen });
        while (cur.length && (len > ov || len + p.length > size)) { len -= cur[0].length; cur.shift(); }
        ovLen = len;
      }
      cur.push(p);
      len += p.length;
    }
    if (cur.length) chunks.push({ text: cur.join(''), ov: ovLen });
    return chunks
      .map((c) => {
        const lead = (c.text.match(/^\s*/) || [''])[0].length;
        const t = c.text.slice(lead).replace(/\s+$/, '');
        return { text: t, ov: Math.max(0, Math.min(c.ov - lead, t.length)) };
      })
      .filter((c) => c.text.trim().length);
  }

  const TOPIC_WORDS = {
    returns: 'return returns returned refund refunds unused packaging exchange damaged',
    shipping: 'ship ships shipping delivery deliver delivered countries express courier dispatch',
    payment: 'payment payments pay upi card cards credit debit emi cash wallet',
    support: 'support chat email team contact agent call',
  };
  const TOPIC = {};
  Object.entries(TOPIC_WORDS).forEach(([t, words]) => words.split(' ').forEach((w) => { TOPIC[stem(w)] = t; }));

  function topicVec(text) {
    const v = {};
    tokenize(text).forEach((s) => {
      if (TOPIC[s]) v['t:' + TOPIC[s]] = (v['t:' + TOPIC[s]] || 0) + 1;
      else v['w:' + s] = (v['w:' + s] || 0) + 0.35;
    });
    return v;
  }

  function semanticUnits(text) {
    const units = [];
    text.split('\n').forEach((line) => {
      const l = line.trim();
      if (!l) return;
      if (/^(#{1,6}\s|[-*]\s|\d+[.)]\s)/.test(l)) { units.push({ text: l, nl: true, heading: /^#{1,6}\s/.test(l) }); return; }
      const sents = l.replace(/([.!?])\s+/g, '$1\u0000').split('\u0000');
      sents.forEach((s, i) => { if (s.trim()) units.push({ text: s.trim(), nl: i === 0, heading: false }); });
    });
    return units;
  }

  function semanticChunks(text, thresh) {
    const units = semanticUnits(text);
    const chunks = [];
    let cur = null;
    units.forEach((u) => {
      const v = topicVec(u.text);
      if (!cur) { cur = { units: [u], vecs: [v], splitSim: null }; return; }
      const windowVec = {};
      cur.vecs.slice(-3).forEach((x) => addVec(windowVec, x));
      const hasA = Object.keys(windowVec).length, hasB = Object.keys(v).length;
      const sim = hasA && hasB ? cosine(windowVec, v) : 1;
      const endsWithHeading = cur.units[cur.units.length - 1].heading; /* a heading belongs to what follows it */
      if (sim < thresh && !endsWithHeading) {
        chunks.push(cur);
        cur = { units: [u], vecs: [v], splitSim: sim };
      } else {
        cur.units.push(u);
        cur.vecs.push(v);
      }
    });
    if (cur) chunks.push(cur);
    return chunks.map((c) => ({
      text: c.units.map((u, i) => (i ? (u.nl ? '\n' : ' ') : '') + u.text).join(''),
      ov: 0,
      splitSim: c.splitSim,
    }));
  }

  function layoutChunks(text) {
    const lines = text.split('\n');
    const hasHeading = lines.some((l) => /^#{1,6}\s+\S/.test(l.trim()));
    if (!hasHeading) {
      return {
        fallback: true,
        chunks: text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => ({ text: p, ov: 0, meta: 'paragraph' })),
      };
    }
    const stack = [];
    const sections = [];
    let cur = null;
    const flush = () => { if (cur && cur.body.some((l) => l.trim())) sections.push(cur); cur = null; };
    lines.forEach((line) => {
      const m = line.trim().match(/^(#{1,6})\s+(.*)$/);
      if (m) {
        flush();
        const level = m[1].length;
        while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
        stack.push({ level, title: m[2].trim() });
        cur = { path: stack.map((s) => s.title), heading: line.trim(), body: [] };
      } else {
        if (!cur) cur = { path: ['(intro)'], heading: '', body: [] };
        cur.body.push(line);
      }
    });
    flush();
    return {
      fallback: false,
      chunks: sections.map((s) => {
        const body = s.body.join('\n').trim();
        const isList = s.body.some((l) => /^\s*([-*]|\d+[.)])\s/.test(l));
        return {
          text: (s.heading ? s.heading + '\n' : '') + body,
          ov: 0,
          meta: 'section: ' + s.path.join(' \u203a ') + (isList ? '  \u00b7  list kept intact' : ''),
        };
      }),
    };
  }

  function chunkingLab(root, H) {
    const state = { mode: 'fixed', size: 160, overlap: 30, thresh: 0.3 };

    const modeSeg = H.segmented({
      label: 'Chunking strategy',
      options: [
        { value: 'fixed', label: 'Fixed' },
        { value: 'recursive', label: 'Recursive' },
        { value: 'semantic', label: 'Semantic' },
        { value: 'layout', label: 'Layout-aware' },
      ],
      value: state.mode,
      onChange: (v) => { state.mode = v; syncControls(); update(); },
    });
    const sizeS = H.slider({ label: 'Chunk size (chars)', min: 60, max: 400, step: 10, value: state.size, onInput: (v) => { state.size = v; update(); } });
    const ovS = H.slider({ label: 'Overlap (chars)', min: 0, max: 120, step: 5, value: state.overlap, onInput: (v) => { state.overlap = v; update(); } });
    const thS = H.slider({
      label: 'Topic-shift threshold', min: 0.05, max: 0.9, step: 0.05, value: state.thresh,
      format: (v) => Number(v).toFixed(2), onInput: (v) => { state.thresh = v; update(); },
    });

    const doc = H.input({ value: SAMPLE_DOC, multiline: true, rows: 12, label: 'Your document (edit it!)', onInput: () => update() });
    doc.field.style.fontFamily = 'var(--font-mono)';
    doc.field.style.fontSize = '12px';
    const resetBtn = H.button('Reset sample', () => { doc.setValue(SAMPLE_DOC); update(); });
    const clearBtn = H.button('Clear', () => { doc.setValue(''); update(); });

    const stats = H.stats([
      { key: 'n', label: 'Chunks' },
      { key: 'avg', label: 'Avg size' },
      { key: 'mm', label: 'Min / Max' },
      { key: 'ov', label: 'Overlap chars' },
      { key: 'cut', label: 'Mid-word cuts' },
    ]);
    const explain = H.note('');
    const list = H.el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '520px', overflowY: 'auto', paddingRight: '4px' } });

    root.appendChild(H.controls(modeSeg, sizeS, ovS, thS));
    root.appendChild(stats);
    root.appendChild(H.grid2(
      H.panel('1 · Source document', doc, H.row(resetBtn, clearBtn),
        H.note('Tip: headings start with <code>#</code>, list items with <code>-</code>. Blank lines separate paragraphs.')),
      H.panel('2 · Chunks that go into the vector database', list)
    ));
    root.appendChild(explain);

    function syncControls() {
      const sized = state.mode === 'fixed' || state.mode === 'recursive';
      sizeS.style.display = sized ? '' : 'none';
      ovS.style.display = sized ? '' : 'none';
      thS.style.display = state.mode === 'semantic' ? '' : 'none';
    }

    function card(ch, i) {
      const col = SERIES[i % SERIES.length];
      const t = ch.text;
      const ov = ch.ov || 0;
      const body = ov > 0
        ? `<span title="overlap repeated from previous chunk" style="background:rgba(255,181,71,0.28);border-radius:3px;box-shadow:inset 0 -2px 0 rgba(255,181,71,0.9)">${esc(t.slice(0, ov))}</span>${esc(t.slice(ov))}`
        : esc(t);
      const nodes = [];
      if (ch.splitSim !== null && ch.splitSim !== undefined) {
        nodes.push(H.el('div', {
          style: { fontSize: '11px', color: 'var(--text-faint)', textAlign: 'center', fontFamily: 'var(--font-mono)' },
          text: `\u2702 topic similarity ${ch.splitSim.toFixed(2)} < ${state.thresh.toFixed(2)} \u2192 new chunk`,
        }));
      }
      nodes.push(H.el('div', {
        style: { borderLeft: `4px solid ${col}`, background: rgba(col, 0.07), borderRadius: '8px', padding: '8px 10px', minWidth: 0 },
      },
      H.el('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' } },
        H.el('b', { style: { color: col } }, `Chunk ${i + 1}`),
        H.el('span', { style: { fontFamily: 'var(--font-mono)' } }, `${t.length} chars${ov ? ` \u00b7 ${ov} overlap` : ''}`)),
      ch.meta ? H.el('div', { style: { fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--blue)', marginBottom: '4px', wordBreak: 'break-word' } }, ch.meta) : null,
      H.el('div', { style: { fontFamily: 'var(--font-mono)', fontSize: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: '1.55', color: 'var(--text)' }, html: body })));
      return nodes;
    }

    function update() {
      const text = doc.getValue();
      list.innerHTML = '';
      const ovEff = Math.min(state.overlap, Math.floor(state.size / 2));
      let chunks = [];
      let msg = '';
      if (!text.trim()) {
        list.appendChild(H.el('div', { style: { color: 'var(--text-faint)', fontSize: '13px', padding: '12px' } }, 'Type or paste some text on the left to see it chunked.'));
        ['n', 'avg', 'mm', 'ov', 'cut'].forEach((k) => stats.set(k, '—'));
        explain.innerHTML = '';
        return;
      }
      if (state.mode === 'fixed') {
        chunks = fixedChunks(text, state.size, ovEff);
        msg = `<b>Fixed-size:</b> cut every ${state.size} characters, stepping forward ${state.size - ovEff} chars so each chunk repeats the last ${ovEff} chars of the previous one (amber). Fast and simple — but look at the cuts: words and sentences get chopped in half.`;
      } else if (state.mode === 'recursive') {
        const atoms = recursiveAtoms(text, state.size, ['\n\n', '\n', '. ', ' ', '']);
        chunks = mergePieces(atoms, state.size, ovEff);
        msg = `<b>Recursive:</b> try to split on paragraphs (<code>\\n\\n</code>) first, then lines, then sentences (<code>. </code>), then words — only going finer when a piece is still bigger than ${state.size} chars. Pieces are then packed together up to the size limit. Overlap only carries <em>whole</em> pieces that fit in ${ovEff} chars.`;
      } else if (state.mode === 'semantic') {
        chunks = semanticChunks(text, state.thresh);
        msg = `<b>Semantic (simulated):</b> each sentence gets a tiny "topic vector" (returns, shipping, payment, support words). When the next sentence's similarity to the current chunk drops below <b>${state.thresh.toFixed(2)}</b>, the topic has changed, so a new chunk starts. Real systems use embedding models for this. Slide the threshold up to split more often.`;
      } else {
        const r = layoutChunks(text);
        chunks = r.chunks;
        msg = r.fallback
          ? '<b>Layout-aware:</b> no headings found, so it fell back to one chunk per paragraph. Add <code># Heading</code> lines to see section-based chunks.'
          : '<b>Layout-aware:</b> uses the document\'s own structure — one chunk per heading section, lists kept whole, and the heading path saved as <em>metadata</em> (blue). Great for manuals, policies and PDFs with clear sections.';
      }
      chunks.forEach((c, i) => card(c, i).forEach((n) => list.appendChild(n)));

      const sizes = chunks.map((c) => c.text.length);
      const totalOv = chunks.reduce((s, c) => s + (c.ov || 0), 0);
      let cuts = 0;
      if (state.mode === 'fixed') {
        let pos = 0;
        const step = Math.max(1, state.size - ovEff);
        chunks.forEach((c, i) => {
          const end = pos + c.text.length;
          if (i < chunks.length - 1 && /\w/.test(text[end - 1] || '') && /\w/.test(text[end] || '')) cuts++;
          pos += step;
        });
      }
      stats.set('n', String(chunks.length));
      stats.set('avg', sizes.length ? `${Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length)} ch` : '—');
      stats.set('mm', sizes.length ? `${Math.min(...sizes)} / ${Math.max(...sizes)}` : '—');
      stats.set('ov', String(totalOv));
      stats.set('cut', String(cuts));
      stats.setTone('cut', cuts > 0 ? 'bad' : 'good');
      if (state.overlap > ovEff && (state.mode === 'fixed' || state.mode === 'recursive')) {
        msg += ` <em>(Overlap capped at half the chunk size: ${ovEff}.)</em>`;
      }
      explain.innerHTML = msg;
    }

    syncControls();
    update();
  }

  /* ==================================================================
     LESSON 2 WIDGET — Hybrid Search Lab (+ HNSW demo)
     ================================================================== */
  const SEARCH_DOCS = [
    { id: 'D1', title: 'Car oil change at home', text: 'Change your car engine oil every 10,000 km. Drain the old oil, replace the oil filter and refill with fresh oil.' },
    { id: 'D2', title: 'EV charging basics', text: 'An electric vehicle can charge overnight from a home socket or in about 40 minutes at a fast charger. Battery range drops in cold weather.' },
    { id: 'D3', title: 'Top budget automobiles', text: 'Affordable hatchbacks give excellent mileage and low running costs. Great value for first-time buyers.' },
    { id: 'D4', title: 'Train travel tips', text: 'Book railway tickets early on IRCTC, carry an ID card, and check the platform number before boarding.' },
    { id: 'D5', title: 'Fixing a bicycle puncture', text: 'Remove the wheel, find the hole in the tube, patch it and pump the tyre back up.' },
    { id: 'D6', title: 'WashPro 3000 error E42', text: 'Error E42 means the washing machine door lock failed. Unplug it for 5 minutes, then close the door firmly.' },
    { id: 'D7', title: 'Healthy breakfast ideas', text: 'Oats with fruit, boiled eggs or poha give steady energy for the morning.' },
    { id: 'D8', title: 'Reset your account password', text: 'Forgot your password? Open Settings, tap Security, choose Reset password and follow the link sent to your email.' },
    { id: 'D9', title: 'Car insurance claims', text: 'After an accident, file a claim within 7 days with photos of the vehicle damage and a copy of the police report.' },
  ];

  /* the "embedding model" stand-in: words that mean similar things share a concept */
  const CONCEPT_WORDS = {
    vehicle: 'car cars vehicle vehicles automobile automobiles auto hatchback hatchbacks sedan suv ev motor',
    upkeep: 'maintenance maintain service servicing repair fix fixing change replace refill',
    engine: 'oil engine filter coolant',
    electric: 'electric ev battery charge charging charger plug socket',
    cheap: 'cheap budget affordable inexpensive value price low-cost economical',
    fuel: 'mileage fuel petrol diesel efficiency efficient',
    rail: 'train railway rail irctc ticket tickets platform boarding',
    bike: 'bicycle bike cycle tyre tire puncture tube wheel pump',
    account: 'account login log sign signin password credential forgot forgotten reset security profile locked',
    appliance: 'washing machine washer appliance door unplug',
    problem: 'error code fault problem issue broken failed stuck',
    food: 'breakfast food meal oats eggs fruit healthy diet poha energy',
    insurance: 'insurance claim claims policy accident damage police',
  };
  const CMAP = {};
  Object.entries(CONCEPT_WORDS).forEach(([c, words]) => words.split(' ').forEach((w) => {
    const s = stem(w);
    (CMAP[s] = CMAP[s] || []).includes(c) || CMAP[s].push(c);
  }));

  function denseVec(tokens) {
    const v = {};
    tokens.forEach((t) => {
      (CMAP[t] || []).forEach((c) => { v['c:' + c] = (v['c:' + c] || 0) + 1; });
      v['w:' + t] = (v['w:' + t] || 0) + 0.3;
    });
    return v;
  }

  const SEARCH_INDEX = SEARCH_DOCS.map((d) => {
    const toks = tokenize(d.title + ' ' + d.text);
    const tf = {};
    toks.forEach((t) => { tf[t] = (tf[t] || 0) + 1; });
    return { ...d, toks, tf, len: toks.length, vec: denseVec(toks), titleToks: new Set(tokenize(d.title)) };
  });
  const AVGDL = SEARCH_INDEX.reduce((s, d) => s + d.len, 0) / SEARCH_INDEX.length;
  const DF = {};
  SEARCH_INDEX.forEach((d) => Object.keys(d.tf).forEach((t) => { DF[t] = (DF[t] || 0) + 1; }));

  function idf(t) {
    const N = SEARCH_INDEX.length, df = DF[t] || 0;
    return Math.log(1 + (N - df + 0.5) / (df + 0.5));
  }

  function bm25(qToks, d, k1 = 1.2, b = 0.75) {
    let s = 0;
    new Set(qToks).forEach((t) => {
      const f = d.tf[t] || 0;
      if (!f) return;
      s += idf(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / AVGDL));
    });
    return s;
  }

  function crossEncoder(qToks, d, dense) {
    const q = [...new Set(qToks)];
    if (!q.length) return 0;
    const dConcepts = new Set();
    d.toks.forEach((t) => (CMAP[t] || []).forEach((c) => dConcepts.add(c)));
    let cover = 0, title = 0;
    q.forEach((t) => {
      if (d.tf[t]) cover += 1;
      else if ((CMAP[t] || []).some((c) => dConcepts.has(c))) cover += 0.75;
      if (d.titleToks.has(t) || (CMAP[t] || []).some((c) => [...d.titleToks].some((tt) => (CMAP[tt] || []).includes(c)))) title += 1;
    });
    cover /= q.length;
    title /= q.length;
    return 0.7 * cover + 0.15 * title + 0.15 * dense;
  }

  function hybridSearchLab(root, H) {
    const PRESETS = [
      'car maintenance',
      'error E42',
      'can\'t log in to my profile',
      'cheap vehicle with good mileage',
      'how to charge an electric car',
      'fix my car',
    ];
    const state = { q: PRESETS[0], alpha: 0.5, fusion: 'weighted', rerank: false };

    const qIn = H.input({ value: state.q, placeholder: 'Type a search query…', label: 'Search query', onInput: (v) => { state.q = v; update(); } });
    const presetSel = H.select({
      label: 'Try a preset',
      options: PRESETS.map((p) => ({ value: p, label: p })),
      value: PRESETS[0],
      onChange: (v) => { state.q = v; qIn.setValue(v); update(); },
    });
    const alphaS = H.slider({
      label: '\u03b1 (0 = keyword only, 1 = semantic only)', min: 0, max: 1, step: 0.05, value: state.alpha,
      format: (v) => Number(v).toFixed(2), onInput: (v) => { state.alpha = v; update(); },
    });
    const fusionSeg = H.segmented({
      label: 'Fusion method',
      options: [{ value: 'weighted', label: 'Weighted \u03b1' }, { value: 'rrf', label: 'RRF (k=60)' }],
      value: state.fusion,
      onChange: (v) => { state.fusion = v; update(); },
    });
    const rerankT = H.toggle({ label: 'Rerank top 5 with cross-encoder', value: false, onChange: (v) => { state.rerank = v; update(); } });

    const qInfo = H.output('');
    const table = H.table(['#', 'Document', 'BM25', 'Dense', 'Hybrid'], []);
    const verdict = H.note('');

    root.appendChild(H.controls(qIn, presetSel));
    root.appendChild(H.controls(alphaS, fusionSeg, rerankT));
    root.appendChild(qInfo);
    root.appendChild(table);
    root.appendChild(verdict);

    function update() {
      const qToks = tokenize(state.q);
      const qVec = denseVec(qToks);
      if (!qToks.length) {
        qInfo.set('<span style="color:var(--text-faint)">Type a query with at least one meaningful word (common words like "the", "how" are ignored).</span>');
        table.update([['—', 'No query yet', '—', '—', '—']]);
        verdict.innerHTML = '';
        return;
      }
      const chips = [...new Set(qToks)].map((t) => {
        const cs = CMAP[t] || [];
        const df = DF[t] || 0;
        return `<span style="display:inline-block;margin:2px 6px 2px 0;padding:2px 8px;border-radius:6px;background:var(--surface-3);font-family:var(--font-mono);font-size:12px">${esc(t)} <span style="color:var(--text-faint)">idf ${idf(t).toFixed(2)}${df ? '' : ' · in 0 docs'}</span>${cs.length ? ` <span style="color:var(--blue)">\u2192 ${cs.join(', ')}</span>` : ''}</span>`;
      }).join('');
      qInfo.set(`<div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">Query terms after stop-word removal + stemming (<span style="color:var(--blue)">blue = concept the "embedding" understands</span>)</div>${chips}`);

      let rows = SEARCH_INDEX.map((d) => ({ d, bm: bm25(qToks, d), dense: cosine(qVec, d.vec) }));
      const maxBm = Math.max(...rows.map((r) => r.bm), 0);
      rows.forEach((r) => { r.bmN = maxBm > 0 ? r.bm / maxBm : 0; });

      const rankBy = (key) => {
        const sorted = rows.filter((r) => r[key] > 0.0001).sort((a, b) => b[key] - a[key]);
        const m = new Map();
        sorted.forEach((r, i) => m.set(r.d.id, i + 1));
        return m;
      };
      const rBm = rankBy('bm'), rDe = rankBy('dense');
      rows.forEach((r) => {
        if (state.fusion === 'weighted') {
          r.hy = state.alpha * r.dense + (1 - state.alpha) * r.bmN;
        } else {
          const a = rBm.has(r.d.id) ? 1 / (60 + rBm.get(r.d.id)) : 0;
          const b = rDe.has(r.d.id) ? 1 / (60 + rDe.get(r.d.id)) : 0;
          r.hy = 2 * ((1 - state.alpha) * a + state.alpha * b);
        }
      });
      rows.sort((a, b) => b.hy - a.hy || b.dense - a.dense);
      rows.forEach((r, i) => { r.before = i + 1; });
      const maxHy = Math.max(...rows.map((r) => r.hy), 1e-9);

      if (state.rerank) {
        const top = rows.slice(0, 5);
        top.forEach((r) => { r.ce = crossEncoder(qToks, r.d, r.dense); });
        top.sort((a, b) => b.ce - a.ce);
        rows = top.concat(rows.slice(5));
      }

      const headers = ['#', 'Document', 'BM25 (keyword)', 'Dense (meaning)', state.fusion === 'rrf' ? 'RRF score' : 'Hybrid'];
      if (state.rerank) headers.push('Cross-enc.');
      const out = rows.map((r, i) => {
        const rank = i + 1;
        let move = '';
        if (state.rerank && i < 5 && r.before !== rank) {
          const dlt = r.before - rank;
          move = dlt > 0 ? ` <span style="color:var(--good);font-size:11px">\u25b2${dlt}</span>` : ` <span style="color:var(--danger);font-size:11px">\u25bc${-dlt}</span>`;
        }
        const relevant = r.hy > 0.0001 || (r.ce || 0) > 0;
        const rankCell = `<b style="color:${rank <= 3 && relevant ? 'var(--accent)' : 'var(--text-faint)'}">${rank}</b>${move}`;
        const docCell = `<div style="min-width:170px;max-width:340px"><div style="font-weight:600;color:${relevant ? 'var(--text)' : 'var(--text-faint)'}">${esc(r.d.title)}</div><div style="font-size:11px;color:var(--text-faint);line-height:1.35">${esc(r.d.text)}</div></div>`;
        const cells = [
          rankCell,
          docCell,
          miniBar(r.bmN, 'var(--accent-2)', r.bm.toFixed(2)),
          miniBar(r.dense, 'var(--blue)', r.dense.toFixed(2)),
          miniBar(r.hy / maxHy, 'var(--accent)', state.fusion === 'rrf' ? r.hy.toFixed(4) : r.hy.toFixed(2)),
        ];
        if (state.rerank) cells.push(i < 5 ? miniBar(r.ce, 'var(--good)', r.ce.toFixed(2)) : '<span style="color:var(--text-faint);font-size:11px">not reranked</span>');
        return cells;
      });
      table.update(out, headers);

      const bmTop = [...rows].sort((a, b) => b.bm - a.bm)[0];
      const deTop = [...rows].sort((a, b) => b.dense - a.dense)[0];
      let v = `<b>Keyword winner:</b> ${bmTop.bm > 0 ? esc(bmTop.d.title) : '<em>none — no exact word matches!</em>'} &nbsp;\u00b7&nbsp; <b>Semantic winner:</b> ${deTop.dense > 0 ? esc(deTop.d.title) : '<em>none</em>'}. `;
      if (state.fusion === 'weighted') {
        v += state.alpha <= 0.15 ? 'With \u03b1 near 0 you are basically doing classic keyword search (BM25). ' :
          state.alpha >= 0.85 ? 'With \u03b1 near 1 you rely only on meaning — rare codes and exact names can slip. ' :
            'A middle \u03b1 combines exact-word precision with meaning-based recall. ';
      } else {
        v += 'RRF ignores raw scores and only uses <em>rank positions</em>: score = \u03a3 1/(60 + rank). \u03b1 = 0.5 gives the classic equal-weight RRF. ';
      }
      if (state.rerank) v += 'The cross-encoder reads the query and each top document <em>together</em> and checks how fully the document answers it — watch the \u25b2/\u25bc arrows.';
      verdict.innerHTML = v;
    }

    update();

    /* ---- HNSW mini demo ---- */
    root.appendChild(H.el('div', { style: { height: '14px' } }));
    hnswDemo(root, H);
  }

  function hnswDemo(root, H) {
    const rng = mulberry32(7);
    const N = 64;
    const mL = 1 / Math.log(4);
    const nodes = Array.from({ length: N }, () => ({
      x: 0.03 + rng() * 0.94,
      y: 0.1 + rng() * 0.8,
      level: Math.min(2, Math.floor(-Math.log(1 - rng()) * mL)),
    }));
    if (!nodes.some((n) => n.level === 2)) nodes[0].level = 2;
    const entry = nodes.findIndex((n) => n.level === 2);
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const Ms = [5, 3, 2];
    const adj = [0, 1, 2].map((L) => {
      const ids = nodes.map((n, i) => i).filter((i) => nodes[i].level >= L);
      const m = new Map(ids.map((i) => [i, new Set()]));
      ids.forEach((i) => {
        ids.filter((j) => j !== i)
          .sort((a, b) => dist(nodes[i], nodes[a]) - dist(nodes[i], nodes[b]))
          .slice(0, Ms[L])
          .forEach((j) => { m.get(i).add(j); m.get(j).add(i); });
      });
      return m;
    });

    let q = { x: 0.86, y: 0.78 };
    let steps = [], shown = 0, result = null, stopAnim = null;

    function search() {
      const st = [];
      let cur = entry, evals = 1;
      for (let L = 2; L >= 0; L--) {
        st.push({ L, node: cur, type: 'enter' });
        for (;;) {
          let best = cur, bd = dist(nodes[cur], q);
          adj[L].get(cur).forEach((nb) => {
            evals++;
            const d = dist(nodes[nb], q);
            if (d < bd) { bd = d; best = nb; }
          });
          if (best === cur) break;
          st.push({ L, from: cur, node: best, type: 'move' });
          cur = best;
        }
      }
      let exact = 0;
      nodes.forEach((n, i) => { if (dist(n, q) < dist(nodes[exact], q)) exact = i; });
      return { steps: st, found: cur, exact, evals, hops: st.filter((s) => s.type === 'move').length };
    }

    const stats = H.stats([
      { key: 'hops', label: 'Hops' },
      { key: 'evals', label: 'Distances computed' },
      { key: 'brute', label: 'Brute force would do' },
      { key: 'res', label: 'Result' },
    ]);
    const runBtn = H.button('\u25b6 Search', () => run(), { variant: 'primary' });
    const rndBtn = H.button('Random query', () => { q = { x: 0.05 + Math.random() * 0.9, y: 0.12 + Math.random() * 0.76 }; run(); });

    const panel = H.panel('Under the hood: HNSW index (click any layer to drop a query \u2605)');
    root.appendChild(panel);
    panel.appendChild(H.row(runBtn, rndBtn));
    const c = H.canvas(panel, { height: 340 });
    panel.appendChild(stats);
    panel.appendChild(H.note('Search starts at the single entry point on the sparse top layer, greedily hops to whichever neighbour is closer to the query, and drops down a layer when no neighbour is closer. Long hops on top, fine steps at the bottom — that is why HNSW finds neighbours among millions of vectors in milliseconds. It is <em>approximate</em>: it can occasionally miss the true nearest (green ring).'));

    const geo = (w, h) => {
      const padX = 14, top = 6, gap = 10;
      const bandH = (h - top - gap * 2 - 6) / 3;
      const band = (L) => top + (2 - L) * (bandH + gap);
      const px = (n) => padX + n.x * (w - padX * 2);
      const py = (n, L) => band(L) + n.y * bandH;
      return { padX, bandH, band, px, py };
    };

    c.onDraw = (ctx, w, h) => {
      const g = geo(w, h);
      const C = H.colors;
      const labels = ['Layer 0 \u00b7 every vector', 'Layer 1 \u00b7 fewer nodes', 'Layer 2 \u00b7 express lane'];
      for (let L = 2; L >= 0; L--) {
        const y0 = g.band(L);
        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,0.025)';
        ctx.strokeStyle = C.grid;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(4, y0, w - 8, g.bandH, 8); else ctx.rect(4, y0, w - 8, g.bandH);
        ctx.fill(); ctx.stroke();
        ctx.restore();
        H.text(ctx, labels[L], 12, y0 + 13, { size: 10, color: C.faint, mono: true });
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.09)';
        ctx.lineWidth = 1;
        adj[L].forEach((set, i) => set.forEach((j) => {
          if (j < i) return;
          ctx.beginPath(); ctx.moveTo(g.px(nodes[i]), g.py(nodes[i], L)); ctx.lineTo(g.px(nodes[j]), g.py(nodes[j], L)); ctx.stroke();
        }));
        ctx.restore();
        adj[L].forEach((set, i) => H.dot(ctx, g.px(nodes[i]), g.py(nodes[i], L), L === 0 ? 2.6 : 3.4, L === 2 ? C.blue : 'rgba(230,237,243,0.55)'));
        // query star
        const qx = g.padX + q.x * (w - g.padX * 2), qy = g.band(L) + q.y * g.bandH;
        star(ctx, qx, qy, 6, C.accent2);
      }
      // entry label
      const e = nodes[entry];
      H.text(ctx, 'entry', g.px(e) + 6, g.py(e, 2) - 5, { size: 10, color: C.blue, mono: true });
      // path
      const vis = steps.slice(0, shown);
      vis.forEach((s, k) => {
        if (s.type === 'move') {
          const a = nodes[s.from], b = nodes[s.node];
          H.line(ctx, [[g.px(a), g.py(a, s.L)], [g.px(b), g.py(b, s.L)]], C.accent, 2.5);
        } else if (s.type === 'enter' && s.L < 2) {
          const n = nodes[s.node];
          H.line(ctx, [[g.px(n), g.py(n, s.L + 1)], [g.px(n), g.py(n, s.L)]], C.accent, 1.5, [4, 4]);
        }
        if (k === vis.length - 1) {
          const n = nodes[s.node];
          H.dot(ctx, g.px(n), g.py(n, s.L), 6, C.accent, '#0b0f14');
        }
      });
      if (result && shown >= steps.length) {
        const ex = nodes[result.exact];
        ctx.save(); ctx.strokeStyle = C.good; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(g.px(ex), g.py(ex, 0), 9, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      }
    };

    function star(ctx, x, y, r, color) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? r * 0.45 : r;
        ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    }

    function run() {
      if (stopAnim) stopAnim();
      result = search();
      steps = result.steps;
      shown = 1;
      stats.set('hops', '…'); stats.set('evals', '…'); stats.set('brute', String(N)); stats.set('res', 'searching');
      stats.setTone('res', null);
      c.redraw();
      stopAnim = H.interval(() => {
        shown++;
        c.redraw();
        if (shown >= steps.length) {
          stopAnim();
          stopAnim = null;
          stats.set('hops', String(result.hops));
          stats.set('evals', String(result.evals));
          const ok = result.found === result.exact;
          stats.set('res', ok ? 'exact \u2713' : 'near (approx)');
          stats.setTone('res', ok ? 'good' : 'warn');
          c.redraw();
        }
      }, 420);
    }

    c.canvas.addEventListener('click', (evt) => {
      const p = c.pos(evt);
      const g = geo(c.width, c.height);
      let L = 0;
      for (let k = 2; k >= 0; k--) if (p.y >= g.band(k) && p.y <= g.band(k) + g.bandH) L = k;
      q = {
        x: Math.max(0.01, Math.min(0.99, (p.x - g.padX) / (c.width - g.padX * 2))),
        y: Math.max(0.03, Math.min(0.97, (p.y - g.band(L)) / g.bandH)),
      };
      run();
    });

    H.timeout(() => run(), 400);
  }

  /* ==================================================================
     LESSON 3 WIDGET — RAG Triad Inspector
     ================================================================== */
  const TRIAD_Q = 'How long do I have to return a product, and how will I get my refund?';
  const TRIAD_CHUNKS = [
    { id: 'C1', text: 'Customers can return products within 30 days of delivery.' },
    { id: 'C2', text: 'Refunds are sent to the original payment method within 5-7 business days.' },
    { id: 'C3', text: 'We ship to more than 40 countries. Express delivery costs \u20b9199 extra.' },
    { id: 'C4', text: 'Our Mumbai office is closed on national holidays.' },
    { id: 'C5', text: 'Items must be unused and in their original packaging to be returned.' },
    { id: 'C6', text: 'Credit cards with no-cost EMI are accepted on orders above \u20b93,000.' },
  ];
  /* the two things the question asks about: primary word + supporting detail words */
  const TRIAD_ASPECTS = [
    { name: 'return time limit', primary: ['return'], detail: ['day', 'week', 'month'] },
    { name: 'how the refund is paid', primary: ['refund'], detail: ['payment', 'method', 'cash', 'card', 'account', 'paid', 'wallet', 'voucher'] },
  ].map((a) => ({ ...a, primary: a.primary.map(stem), detail: a.detail.map(stem) }));

  const TRIAD_ANSWERS = [
    {
      key: 'A',
      claims: [
        { text: 'You can return a product within 30 days of delivery,', facts: ['30 days', 'delivery'] },
        { text: 'as long as it is unused and in its original packaging.', facts: ['unused', 'original packaging'] },
        { text: 'Your refund goes back to your original payment method', facts: ['original payment method'] },
        { text: 'within 5-7 business days.', facts: ['5-7 business days'] },
      ],
    },
    {
      key: 'B',
      claims: [
        { text: 'You can return a product within 90 days, no questions asked.', facts: ['90 days'] },
        { text: 'Refunds go to your original payment method,', facts: ['original payment method'] },
        { text: 'and you also get a \u20b9500 store voucher as an apology.', facts: ['\u20b9500', 'voucher'] },
      ],
    },
    {
      key: 'C',
      claims: [
        { text: 'We ship to more than 40 countries.', facts: ['40 countries'] },
        { text: 'Express delivery costs \u20b9199 extra.', facts: ['express delivery', '\u20b9199'] },
      ],
    },
    {
      key: 'D',
      claims: [
        { text: 'You can return a product within 30 days of delivery.', facts: ['30 days', 'delivery'] },
      ],
    },
  ];

  function aspectCoverage(text) {
    const toks = new Set(tokenize(text));
    return TRIAD_ASPECTS.map((a) => {
      const p = a.primary.some((t) => toks.has(t));
      const d = a.detail.some((t) => toks.has(t));
      return p ? (d ? 1 : 0.6) : 0;
    });
  }

  function triadLab(root, H) {
    const state = { on: { C1: true, C2: true, C3: true, C4: false, C5: false, C6: false }, ans: 'A' };
    const chunkRel = {};
    TRIAD_CHUNKS.forEach((c) => { chunkRel[c.id] = Math.max(...aspectCoverage(c.text)); });
    const KB = TRIAD_CHUNKS.map((c) => c.text.toLowerCase()).join(' \n ');

    root.appendChild(H.output(`<div style="font-size:12px;color:var(--text-muted)">User question</div><div style="font-size:15px;font-weight:600;margin-top:2px">\u201c${esc(TRIAD_Q)}\u201d</div>`));

    /* retrieved chunk toggles */
    const toggles = {};
    const chunkList = H.el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
    TRIAD_CHUNKS.forEach((c) => {
      const t = H.toggle({ label: c.id, value: state.on[c.id], onChange: (v) => { state.on[c.id] = v; update(); } });
      toggles[c.id] = t;
      const rel = chunkRel[c.id];
      const badge = H.el('span', { html: rel >= 0.99 ? pill('relevant', '#4ade80') : rel > 0 ? pill('partly', '#ffb547') : pill('off-topic', '#ff6b6b') });
      chunkList.appendChild(H.el('div', {
        style: { display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '6px 8px', borderRadius: '8px', background: 'var(--surface-3)', flexWrap: 'wrap' },
      }, t, H.el('div', { style: { flex: '1 1 160px', fontSize: '13px', lineHeight: '1.4', minWidth: 0 } }, c.text, ' ', badge)));
    });
    const presetRow = H.row(
      H.button('Perfect retrieval', () => setOn(['C1', 'C2', 'C5'])),
      H.button('Bad retriever', () => setOn(['C3', 'C4', 'C6'])),
      H.button('Retrieve all', () => setOn(TRIAD_CHUNKS.map((c) => c.id))),
      H.button('None', () => setOn([]))
    );
    function setOn(ids) {
      TRIAD_CHUNKS.forEach((c) => { state.on[c.id] = ids.includes(c.id); toggles[c.id].setValue(state.on[c.id]); });
      update();
    }

    /* answer picker */
    const ansSeg = H.segmented({
      label: 'Generated answer',
      options: TRIAD_ANSWERS.map((a) => ({ value: a.key, label: 'Answer ' + a.key })),
      value: state.ans,
      onChange: (v) => { state.ans = v; update(); },
    });
    const ansBox = H.output('');

    root.appendChild(H.grid2(
      H.panel('Retrieved context (toggle what the retriever returned)', chunkList, presetRow),
      H.panel('LLM answer (claims checked against the retrieved context)', ansSeg, ansBox,
        H.note('<span style="color:var(--good)">\u2713 supported</span> · <span style="color:var(--accent-2)">\u26a0 true in the knowledge base but NOT in retrieved context</span> · <span style="color:var(--danger)">\u2717 not in any source (hallucination)</span>'))
    ));

    const scorePanel = H.panel('RAG Triad scores');
    const c = H.canvas(scorePanel, { height: 270 });
    const bars = H.bars([]);
    scorePanel.appendChild(bars);
    const diag = H.output('');
    root.appendChild(H.grid2(scorePanel, H.panel('Diagnosis', diag)));

    let scores = { cr: 0, g: 0, ar: 0 };

    c.onDraw = (ctx, w, h) => {
      const C = H.colors;
      const cx = w / 2, cy = h / 2 + 18;
      const R = Math.max(40, Math.min(w * 0.3, h * 0.4));
      const ang = [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6];
      const names = ['Context relevance', 'Groundedness', 'Answer relevance'];
      const vals = [scores.cr, scores.g, scores.ar];
      const pt = (i, r) => [cx + Math.cos(ang[i]) * R * r, cy + Math.sin(ang[i]) * R * r];
      ctx.save();
      ctx.strokeStyle = C.grid;
      ctx.lineWidth = 1;
      [0.25, 0.5, 0.75, 1].forEach((lv) => {
        ctx.beginPath();
        [0, 1, 2].forEach((i) => { const p = pt(i, lv); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
        ctx.closePath();
        ctx.stroke();
      });
      [0, 1, 2].forEach((i) => { const p = pt(i, 1); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(p[0], p[1]); ctx.stroke(); });
      const mn = Math.min(...vals);
      const col = mn >= 0.7 ? '#4ade80' : mn >= 0.4 ? '#ffb547' : '#ff6b6b';
      ctx.beginPath();
      [0, 1, 2].forEach((i) => { const p = pt(i, Math.max(0.02, vals[i])); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
      ctx.closePath();
      ctx.fillStyle = rgba(col, 0.28);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      [0, 1, 2].forEach((i) => {
        const p = pt(i, Math.max(0.02, vals[i]));
        H.dot(ctx, p[0], p[1], 4, col);
        const lp = pt(i, 1);
        const align = i === 0 ? 'center' : i === 1 ? 'right' : 'left';
        const ly = i === 0 ? lp[1] - 24 : lp[1] + 18;
        const lx = i === 0 ? lp[0] : i === 1 ? Math.min(w - 4, lp[0] + 10) : Math.max(4, lp[0] - 10);
        H.text(ctx, names[i], lx, ly, { size: 11, color: C.muted, align });
        H.text(ctx, vals[i].toFixed(2), lx, ly + 14, { size: 13, color: C.text, align, mono: true });
      });
    };

    function update() {
      const retrieved = TRIAD_CHUNKS.filter((ch) => state.on[ch.id]);
      const ctxText = retrieved.map((ch) => ch.text.toLowerCase()).join(' \n ');
      const ans = TRIAD_ANSWERS.find((a) => a.key === state.ans);

      /* 1. context relevance = avg relevance of retrieved chunks */
      const cr = retrieved.length ? retrieved.reduce((s, ch) => s + chunkRel[ch.id], 0) / retrieved.length : 0;

      /* 2. groundedness = share of answer claims whose facts appear in retrieved context */
      const judged = ans.claims.map((cl) => {
        const sup = cl.facts.every((f) => ctxText.includes(f.toLowerCase()));
        const inKB = cl.facts.every((f) => KB.includes(f.toLowerCase()));
        return { ...cl, status: sup ? 'ok' : inKB ? 'missing' : 'halluc' };
      });
      const g = judged.filter((j) => j.status === 'ok').length / judged.length;

      /* 3. answer relevance = how many parts of the question the answer addresses */
      const fullAns = ans.claims.map((cl) => cl.text).join(' ');
      const cov = aspectCoverage(fullAns);
      const ar = cov.reduce((s, v) => s + v, 0) / cov.length;
      scores = { cr, g, ar };

      ansBox.set(judged.map((j) => {
        const col = j.status === 'ok' ? 'var(--good)' : j.status === 'missing' ? 'var(--accent-2)' : 'var(--danger)';
        const icon = j.status === 'ok' ? '\u2713' : j.status === 'missing' ? '\u26a0' : '\u2717';
        return `<span style="border-bottom:2px solid ${col};padding-bottom:1px">${esc(j.text)}</span><sup style="color:${col};font-weight:700"> ${icon}</sup>`;
      }).join(' '));

      const tone = (v) => (v >= 0.7 ? 'var(--good)' : v >= 0.4 ? 'var(--accent-2)' : 'var(--danger)');
      bars.update([
        { label: 'Context relevance', value: cr, color: tone(cr), display: cr.toFixed(2) },
        { label: 'Groundedness', value: g, color: tone(g), display: g.toFixed(2) },
        { label: 'Answer relevance', value: ar, color: tone(ar), display: ar.toFixed(2) },
      ]);
      c.redraw();

      /* diagnosis */
      const items = [];
      const halluc = judged.filter((j) => j.status === 'halluc').length;
      const missing = judged.filter((j) => j.status === 'missing').length;
      const noisy = retrieved.filter((ch) => chunkRel[ch.id] === 0).length;
      if (!retrieved.length) {
        items.push(['#ff6b6b', 'Retriever problem', 'Nothing was retrieved, so the LLM had zero evidence. Every claim it makes is unsupported.']);
      } else if (cr < 0.5) {
        items.push(['#ff6b6b', 'Retriever problem', `${noisy} of ${retrieved.length} retrieved chunks are off-topic noise. Fix: better chunking, hybrid search, a reranker, or a better embedding model.`]);
      } else if (noisy) {
        items.push(['#ffb547', 'Some noise', `${noisy} retrieved chunk(s) are off-topic. Not fatal, but noise wastes context tokens and can distract the LLM.`]);
      }
      if (halluc) {
        items.push(['#ff6b6b', 'Generator hallucination', `${halluc} claim(s) appear in <b>no</b> source document — the LLM made them up. Fix: prompt "answer ONLY from the context", ask for citations, lower temperature.`]);
      }
      if (missing) {
        items.push(['#ffb547', 'Missing context (low recall)', `${missing} claim(s) are true in the knowledge base but the supporting chunk was not retrieved, so the answer is not grounded. Fix: retrieve more chunks (higher top-k) or improve retrieval.`]);
      }
      if (ar < 0.5) {
        items.push(['#ff6b6b', 'Answer misses the question', g >= 0.99 ? 'The answer is perfectly faithful to its context… but it answers a different question! Usually caused by off-topic context or a weak prompt.' : 'The answer does not address what the user asked.']);
      } else if (ar < 0.99) {
        items.push(['#ffb547', 'Incomplete answer', `The question has two parts (${TRIAD_ASPECTS.map((a) => a.name).join(' + ')}); the answer only covers part of it.`]);
      }
      if (!items.length || (cr >= 0.8 && g >= 0.99 && ar >= 0.99)) {
        items.unshift(['#4ade80', 'Healthy RAG \u2713', 'Relevant context in, faithful and on-point answer out. All three corners of the triad are high.']);
      }
      diag.set(items.map(([col, title, body]) =>
        `<div style="margin-bottom:10px">${pill(title, col)}<div style="font-size:13px;margin-top:4px;line-height:1.45">${body}</div></div>`).join('') +
        `<div style="font-size:11px;color:var(--text-faint);margin-top:6px">Scores here use simple keyword checks. Real tools (RAGAS, TruLens) use an LLM-as-judge to split answers into claims and verify each one.</div>`);
    }

    update();
  }

  /* ==================================================================
     LESSON 4 WIDGET — ReAct Agent Simulator
     ================================================================== */
  const AGENT_TOOLS = [
    { name: 'get_weather', description: 'Current weather for a city (temperature in \u00b0C).', parameters: { type: 'object', properties: { city: { type: 'string', description: 'City name' } }, required: ['city'] } },
    { name: 'calculator', description: 'Evaluate an arithmetic expression exactly.', parameters: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] } },
    { name: 'get_current_date', description: 'Returns today\u2019s date and weekday.', parameters: { type: 'object', properties: {} } },
    { name: 'search_web', description: 'Web search; returns the top snippet.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
    { name: 'days_between', description: 'Number of days between two dates.', parameters: { type: 'object', properties: { start: { type: 'string', format: 'date' }, end: { type: 'string', format: 'date' } }, required: ['start', 'end'] } },
    { name: 'memory_search', description: 'Search long-term memory about the user.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
    { name: 'check_calendar', description: 'Free/busy slots for a person on a date.', parameters: { type: 'object', properties: { person: { type: 'string' }, date: { type: 'string', format: 'date' } }, required: ['person', 'date'] } },
    { name: 'create_event', description: 'Create a calendar event and invite people.', parameters: { type: 'object', properties: { title: { type: 'string' }, attendees: { type: 'array', items: { type: 'string' } }, start: { type: 'string', format: 'date-time' }, duration_min: { type: 'integer' } }, required: ['title', 'attendees', 'start'] } },
    { name: 'memory_save', description: 'Store a fact in long-term memory.', parameters: { type: 'object', properties: { fact: { type: 'string' } }, required: ['fact'] } },
  ];

  const LTM_INIT = [
    { id: 'm1', text: 'User: Aarav, lives in Delhi, India' },
    { id: 'm2', text: 'Sara Khan \u2014 Product Manager, sara.khan@acme.com' },
    { id: 'm3', text: 'User prefers meetings after 2 PM' },
    { id: 'm4', text: 'User is vegetarian' },
  ];

  const AGENT_TASKS = [
    {
      id: 'weather',
      label: 'What is the weather in Delhi in Fahrenheit?',
      steps: [
        { thought: 'I need the current weather in Delhi. My weather tool returns Celsius, so I will convert afterwards.', tool: 'get_weather', args: { city: 'Delhi' }, obs: { city: 'Delhi', temp_c: 31, condition: 'Sunny', humidity: 40 } },
        { thought: 'The user wants Fahrenheit. F = C \u00d7 9/5 + 32. LLMs can slip on arithmetic, so I will use the calculator tool.', tool: 'calculator', args: { expression: '31 * 9 / 5 + 32' }, obs: { result: 87.8 } },
        { thought: 'Worth remembering this preference for next time.', tool: 'memory_save', args: { fact: 'User likes temperatures in \u00b0F' }, obs: { saved: true }, write: 'User likes temperatures in \u00b0F' },
        { thought: 'I have everything I need to answer.', final: 'It is about 87.8 \u00b0F (31 \u00b0C) and sunny in Delhi right now, with 40% humidity.' },
      ],
    },
    {
      id: 'meeting',
      label: 'Book a meeting with Sara tomorrow',
      steps: [
        { thought: 'Who is "Sara"? I should check long-term memory before asking the user.', tool: 'memory_search', args: { query: 'Sara' }, obs: { matches: ['Sara Khan \u2014 Product Manager, sara.khan@acme.com', 'User prefers meetings after 2 PM'] }, read: ['m2', 'm3'] },
        { thought: '"Tomorrow" depends on today\u2019s date. Let me get it.', tool: 'get_current_date', args: {}, obs: { today: '2026-10-01', weekday: 'Thursday' } },
        { thought: 'Tomorrow is Friday 2026-10-02. The user likes meetings after 2 PM, so check Sara\u2019s afternoon.', tool: 'check_calendar', args: { person: 'sara.khan@acme.com', date: '2026-10-02' }, obs: { busy: ['10:00-11:30', '14:00-15:00'], free: ['12:00-14:00', '15:00-17:00'] } },
        { thought: '15:00 is Sara\u2019s first free slot after 2 PM. Create a 30-minute meeting.', tool: 'create_event', args: { title: 'Sync with Sara', attendees: ['sara.khan@acme.com'], start: '2026-10-02T15:00', duration_min: 30 }, obs: { status: 'created', event_id: 'evt_481' } },
        { thought: 'Save this so I can answer "when do I meet Sara?" later.', tool: 'memory_save', args: { fact: 'Meeting with Sara: Fri 2 Oct 2026, 3:00 PM' }, obs: { saved: true }, write: 'Meeting with Sara: Fri 2 Oct 2026, 3:00 PM' },
        { thought: 'The meeting is booked and remembered. Time to reply.', final: 'Done! I booked \u201cSync with Sara\u201d for tomorrow (Fri, 2 Oct) at 3:00\u20133:30 PM \u2014 her first free slot after 2 PM, as you prefer. Invite sent to sara.khan@acme.com.' },
      ],
    },
    {
      id: 'diwali',
      label: 'How many days until Diwali?',
      steps: [
        { thought: 'Memory says the user lives in India, so they mean the Indian Diwali date. First I need today\u2019s date.', tool: 'get_current_date', args: {}, obs: { today: '2026-10-01', weekday: 'Thursday' }, read: ['m1'] },
        { thought: 'Diwali\u2019s date changes every year (lunar calendar). I should not guess \u2014 search it.', tool: 'search_web', args: { query: 'Diwali 2026 date India' }, obs: { top_result: 'Diwali (Lakshmi Puja) 2026 falls on Sunday, 8 November 2026.' } },
        { thought: 'Now count the days from 2026-10-01 to 2026-11-08 with a tool instead of mental math.', tool: 'days_between', args: { start: '2026-10-01', end: '2026-11-08' }, obs: { days: 38 } },
        { thought: 'I can answer now.', final: 'Diwali is on Sunday, 8 November 2026 \u2014 that is 38 days from today (Thu, 1 Oct 2026). \ud83e\ude94' },
      ],
    },
  ];

  function reactLab(root, H) {
    const state = { task: AGENT_TASKS[0], phase: 0, stopAuto: null };
    let phases = [];

    const taskSel = H.select({
      label: 'Task for the agent',
      options: AGENT_TASKS.map((t) => ({ value: t.id, label: t.label })),
      value: state.task.id,
      onChange: (v) => { state.task = AGENT_TASKS.find((t) => t.id === v); reset(); },
    });
    const stepBtn = H.button('Step \u25b8', () => { stopAuto(); next(); }, { variant: 'primary' });
    const autoBtn = H.button('Auto-run \u25b6', () => toggleAuto());
    const resetBtn = H.button('Reset', () => reset());
    root.appendChild(H.controls(taskSel, H.row(stepBtn, autoBtn, resetBtn)));

    const stats = H.stats([
      { key: 'llm', label: 'LLM calls' },
      { key: 'tools', label: 'Tool calls' },
      { key: 'ctx', label: 'Context tokens' },
      { key: 'status', label: 'Status' },
    ]);
    root.appendChild(stats);

    const trace = H.el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '520px', overflowY: 'auto', paddingRight: '4px' } });
    const toolsBox = H.el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
    const stmBox = H.el('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px', maxHeight: '170px', overflowY: 'auto' } });
    const ltmBox = H.el('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } });

    const right = H.el('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 } },
      H.panel('Available tools (function schemas sent to the LLM)', toolsBox),
      H.panel('Memory',
        H.el('div', { style: { fontSize: '12px', fontWeight: '600', color: 'var(--text-muted)', margin: '2px 0 4px' } }, 'Short-term \u00b7 scratchpad in the context window'),
        stmBox,
        H.el('div', { style: { fontSize: '12px', fontWeight: '600', color: 'var(--text-muted)', margin: '10px 0 4px' } }, 'Long-term \u00b7 persistent store (vector DB / profile)'),
        ltmBox));
    root.appendChild(H.grid2(H.panel('ReAct trace: Thought \u2192 Action \u2192 Observation \u2192 \u2026', trace), right));
    root.appendChild(H.note('Each <b>Thought + Action</b> is one LLM call. Your code (not the LLM!) runs the tool and pastes the <b>Observation</b> back into the context. The loop repeats until the LLM writes a <b>Final Answer</b>. Tool results here are simulated; "today" is fixed at 1 Oct 2026.'));

    function buildPhases() {
      phases = [];
      state.task.steps.forEach((s, i) => {
        phases.push({ kind: 'thought', step: i, s });
        if (s.final) phases.push({ kind: 'final', step: i, s });
        else { phases.push({ kind: 'action', step: i, s }); phases.push({ kind: 'obs', step: i, s }); }
      });
    }

    const KIND = {
      user: { label: 'User', color: '#e2e8f0' },
      thought: { label: 'Thought', color: '#5aa9ff' },
      action: { label: 'Action \u00b7 tool call', color: '#ffb547' },
      obs: { label: 'Observation \u00b7 tool result', color: '#4ade80' },
      final: { label: 'Final Answer', color: '#2ee6c5' },
    };

    function entry(kind, contentNode, stepNo) {
      const k = KIND[kind];
      return H.el('div', { style: { borderLeft: `3px solid ${k.color}`, background: rgba(k.color, 0.07), borderRadius: '8px', padding: '7px 10px', minWidth: 0 } },
        H.el('div', { style: { fontSize: '11px', fontWeight: '700', color: k.color, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '3px' } },
          k.label + (stepNo !== undefined ? `  \u00b7  step ${stepNo + 1}` : '')),
        contentNode);
    }

    function jsonNode(obj) {
      const pre = H.code(JSON.stringify(obj, null, 2));
      pre.style.margin = '0';
      pre.style.fontSize = '11.5px';
      pre.style.whiteSpace = 'pre-wrap';
      pre.style.wordBreak = 'break-word';
      return pre;
    }

    function render() {
      const shown = phases.slice(0, state.phase);
      trace.innerHTML = '';
      trace.appendChild(entry('user', H.el('div', { style: { fontSize: '14px' } }, state.task.label)));
      shown.forEach((p) => {
        if (p.kind === 'thought') trace.appendChild(entry('thought', H.el('div', { style: { fontSize: '13px', lineHeight: '1.45' } }, p.s.thought), p.step));
        else if (p.kind === 'action') trace.appendChild(entry('action', jsonNode({ name: p.s.tool, arguments: p.s.args }), p.step));
        else if (p.kind === 'obs') trace.appendChild(entry('obs', jsonNode(p.s.obs), p.step));
        else trace.appendChild(entry('final', H.el('div', { style: { fontSize: '14px', fontWeight: '600', lineHeight: '1.45' } }, p.s.final), p.step));
      });
      trace.scrollTop = trace.scrollHeight;

      const last = shown[shown.length - 1];
      const activeTool = last && (last.kind === 'action' || last.kind === 'obs') ? last.s.tool : null;
      const usedTools = new Set(shown.filter((p) => p.kind === 'action').map((p) => p.s.tool));

      toolsBox.innerHTML = '';
      AGENT_TOOLS.forEach((t) => {
        const on = t.name === activeTool;
        const used = usedTools.has(t.name);
        const box = H.el('div', {
          style: {
            border: `1px solid ${on ? 'var(--accent-2)' : 'var(--line)'}`, background: on ? 'rgba(255,181,71,0.10)' : 'var(--surface-3)',
            borderRadius: '8px', padding: '5px 8px', transition: 'all .25s', minWidth: 0,
          },
        },
        H.el('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
          H.el('code', { style: { fontSize: '12px', color: on ? 'var(--accent-2)' : 'var(--text)' } }, t.name + '()'),
          on ? H.el('span', { html: pill('calling\u2026', '#ffb547') }) : used ? H.el('span', { html: pill('used', '#4ade80') }) : null),
        H.el('div', { style: { fontSize: '11px', color: 'var(--text-muted)' } }, t.description));
        if (on) box.appendChild(jsonNode({ name: t.name, description: t.description, parameters: t.parameters }));
        toolsBox.appendChild(box);
      });

      /* short-term memory = everything currently in the prompt */
      stmBox.innerHTML = '';
      const lines = [['User', state.task.label]];
      shown.forEach((p) => {
        if (p.kind === 'thought') lines.push(['Thought', p.s.thought]);
        else if (p.kind === 'action') lines.push(['Action', `${p.s.tool}(${JSON.stringify(p.s.args)})`]);
        else if (p.kind === 'obs') lines.push(['Obs', JSON.stringify(p.s.obs)]);
        else lines.push(['Answer', p.s.final]);
      });
      let chars = 900; /* system prompt + tool schemas */
      lines.forEach(([k, v]) => {
        chars += v.length + k.length;
        stmBox.appendChild(H.el('div', { style: { fontFamily: 'var(--font-mono)', fontSize: '11px', lineHeight: '1.4', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } },
          H.el('b', { style: { color: 'var(--text)' } }, k + ': '), v));
      });

      /* long-term memory */
      const reads = new Set();
      const lastReads = new Set();
      const writes = [];
      shown.forEach((p) => {
        if (p.kind === 'thought' && p.s.read) p.s.read.forEach((id) => { reads.add(id); if (p === last || (last && last.step === p.step)) lastReads.add(id); });
        if (p.kind === 'obs' && p.s.write) writes.push({ text: p.s.write, fresh: last === p });
      });
      ltmBox.innerHTML = '';
      LTM_INIT.forEach((m) => {
        const hot = lastReads.has(m.id), was = reads.has(m.id);
        ltmBox.appendChild(H.el('div', {
          style: { fontSize: '12px', padding: '4px 8px', borderRadius: '6px', border: `1px solid ${hot ? 'var(--blue)' : 'var(--line)'}`, background: hot ? 'rgba(90,169,255,0.12)' : 'transparent', display: 'flex', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' },
        }, H.el('span', null, m.text), was ? H.el('span', { html: pill(hot ? 'reading' : 'read', '#5aa9ff') }) : null));
      });
      writes.forEach((wr) => {
        ltmBox.appendChild(H.el('div', {
          style: { fontSize: '12px', padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--good)', background: wr.fresh ? 'rgba(74,222,128,0.14)' : 'transparent', display: 'flex', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' },
        }, H.el('span', null, wr.text), H.el('span', { html: pill('written', '#4ade80') })));
      });

      const llm = shown.filter((p) => p.kind === 'thought').length;
      const tools = shown.filter((p) => p.kind === 'obs').length;
      const done = state.phase >= phases.length;
      stats.set('llm', String(llm));
      stats.set('tools', String(tools));
      stats.set('ctx', '~' + Math.round(chars / 4));
      stats.set('status', done ? 'answered' : !state.phase ? 'ready' : last.kind === 'action' ? 'running tool' : last.kind === 'obs' ? 'observing' : 'thinking');
      stats.setTone('status', done ? 'good' : state.phase ? 'warn' : null);
      stepBtn.disabled = done;
    }

    function next() {
      if (state.phase < phases.length) { state.phase++; render(); }
      if (state.phase >= phases.length) stopAuto();
    }
    function stopAuto() {
      if (state.stopAuto) { state.stopAuto(); state.stopAuto = null; }
      autoBtn.textContent = 'Auto-run \u25b6';
    }
    function toggleAuto() {
      if (state.stopAuto) { stopAuto(); return; }
      if (state.phase >= phases.length) { state.phase = 0; render(); }
      autoBtn.textContent = 'Pause \u23f8';
      state.stopAuto = H.interval(next, 1100);
    }
    function reset() {
      stopAuto();
      buildPhases();
      state.phase = 0;
      render();
    }

    reset();
  }

  /* ==================================================================
     LESSON 5 WIDGET — Multi-Agent Orchestration Simulator
     ================================================================== */
  const ORCH_AGENTS = {
    planner: { name: 'Planner', x: 0.5, y: 0.17, color: '#2ee6c5', model: 'large' },
    human: { name: 'Human', x: 0.86, y: 0.17, color: '#f472b6', model: null },
    researcher: { name: 'Researcher', x: 0.12, y: 0.75, color: '#5aa9ff', model: 'small' },
    writer: { name: 'Writer', x: 0.37, y: 0.75, color: '#ffb547', model: 'small' },
    reviewer: { name: 'Reviewer', x: 0.63, y: 0.75, color: '#4ade80', model: 'large' },
    executor: { name: 'Executor', x: 0.88, y: 0.75, color: '#ff6b6b', model: 'small' },
  };
  const PRICE_PER_M = { large: 10, small: 1.5 }; /* illustrative $ per 1M tokens */
  const inr = (n) => '\u20b9' + Number(n).toLocaleString('en-IN');

  function orchGoal(goal, amt) {
    if (goal === 'blog') {
      return {
        title: 'Write and publish a blog post about RAG',
        tasks: [
          { agent: 'researcher', name: 'Research RAG sources', tokens: 2400, sec: 3.2, result: '5 sources + notes' },
          { agent: 'writer', name: 'Draft 900-word post', tokens: 3800, sec: 6.5, result: 'draft_v1.md' },
          { agent: 'reviewer', name: 'Fact-check & edit', tokens: 1900, sec: 2.8, result: '3 fixes \u00b7 OK' },
          { agent: 'executor', name: 'Publish to company blog', tokens: 300, sec: 0.9, result: 'live: /blog/rag-101', risky: true, why: 'Publishing is public and hard to undo.' },
        ],
        okText: 'Blog post published \u2713 \u2014 researched, written, reviewed and approved by a human.',
        rejectText: 'Human rejected publishing. The reviewed draft is saved; nothing went public.',
      };
    }
    const big = amt > 5000;
    return {
      title: `Process a customer refund of ${inr(amt)}`,
      tasks: [
        { agent: 'researcher', name: 'Look up order #A1092', tokens: 900, sec: 1.1, result: `delivered 6 days ago \u00b7 ${inr(amt)}` },
        { agent: 'researcher', name: 'Check refund policy', tokens: 1200, sec: 1.4, result: '30-day window \u2192 eligible' },
        { agent: 'writer', name: 'Draft customer email', tokens: 1100, sec: 1.9, result: 'email draft' },
        { agent: 'reviewer', name: 'Verify policy compliance', tokens: 800, sec: 1.2, result: 'compliant \u2713' },
        { agent: 'executor', name: `Issue ${inr(amt)} refund via payments API`, tokens: 250, sec: 0.7, result: 'refund rf_7731 sent', risky: big, why: `Moves real money: ${inr(amt)} is above the ${inr(5000)} auto-approve limit.` },
      ],
      okText: `Refund of ${inr(amt)} issued \u2713 and the customer was emailed.`,
      rejectText: 'Human rejected the refund. No money moved; the case is escalated to a support manager.',
    };
  }

  function orchestrationLab(root, H) {
    const state = { goal: 'blog', pattern: 'supervisor', amount: 7500, speed: 1 };
    let queue = [], cur = null, curT = 0, simT = 0, spans = [], waiting = null, waitStart = 0;
    let stopRaf = null, outcome = null, nodeState = {}, logLines = [], frame = 0, running = false;

    const goalSel = H.select({
      label: 'Goal',
      options: [{ value: 'blog', label: 'Write & publish a blog post about RAG' }, { value: 'refund', label: 'Process a customer refund' }],
      value: state.goal,
      onChange: (v) => { state.goal = v; amountS.style.display = v === 'refund' ? '' : 'none'; resetRun(); },
    });
    const patternSeg = H.segmented({
      label: 'Collaboration pattern',
      options: [{ value: 'supervisor', label: 'Supervisor' }, { value: 'pipeline', label: 'Pipeline' }, { value: 'debate', label: 'Debate' }],
      value: state.pattern,
      onChange: (v) => { state.pattern = v; resetRun(); },
    });
    const amountS = H.slider({
      label: 'Refund amount', min: 500, max: 15000, step: 500, value: state.amount,
      format: (v) => inr(v) + (v > 5000 ? '  (needs approval)' : '  (auto-approved)'),
      onInput: (v) => { state.amount = v; resetRun(); },
    });
    amountS.style.display = 'none';
    const speedSeg = H.segmented({ label: 'Speed', options: [{ value: '1', label: '1\u00d7' }, { value: '2', label: '2\u00d7' }, { value: '4', label: '4\u00d7' }], value: '1', onChange: (v) => { state.speed = Number(v); } });
    const runBtn = H.button('\u25b6 Run agents', () => startRun(), { variant: 'primary' });

    root.appendChild(H.controls(goalSel, patternSeg, amountS, speedSeg));
    root.appendChild(H.row(runBtn, H.button('Reset', () => resetRun())));

    const status = H.output('');
    const flowPanel = H.panel('Agent team', status);
    root.appendChild(flowPanel);
    const c = H.canvas(flowPanel, { height: 300 });

    /* human approval panel */
    const apprMsg = H.el('div', { style: { fontSize: '13px', lineHeight: '1.5', minHeight: '54px' } });
    const approveBtn = H.button('\u2713 Approve', () => decide(true), { variant: 'primary' });
    const rejectBtn = H.button('\u2717 Reject', () => decide(false), { variant: 'danger' });
    const apprPanel = H.panel('Human-in-the-loop approval', apprMsg, H.row(approveBtn, rejectBtn));
    const logBox = H.el('div', { style: { fontFamily: 'var(--font-mono)', fontSize: '11.5px', lineHeight: '1.55', maxHeight: '190px', overflowY: 'auto', color: 'var(--text-muted)' } });
    root.appendChild(H.grid2(apprPanel, H.panel('Activity log', logBox)));

    /* tracing panel */
    const stats = H.stats([
      { key: 'spans', label: 'Spans' },
      { key: 'tok', label: 'Tokens' },
      { key: 'cost', label: 'Cost' },
      { key: 'lat', label: 'Latency' },
    ]);
    const waterfall = H.el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' } });
    root.appendChild(H.panel('Trace (observability): one span per step', stats, waterfall,
      H.note('Like LangSmith / Langfuse / OpenTelemetry: every agent step is a <b>span</b> with start time, duration, tokens and cost, nested under one <b>trace</b> for the whole run. Time and prices are simulated.')));

    function edgesFor() {
      if (state.pattern === 'pipeline') return [['planner', 'researcher'], ['researcher', 'writer'], ['writer', 'reviewer'], ['reviewer', 'executor'], ['executor', 'planner']];
      const e = [['planner', 'researcher'], ['planner', 'writer'], ['planner', 'reviewer'], ['planner', 'executor']];
      if (state.pattern === 'debate') e.push(['writer', 'reviewer']);
      return e;
    }

    function buildEvents() {
      const G = orchGoal(state.goal, state.amount);
      const ev = [];
      const P = state.pattern;
      ev.push({ type: 'log', text: `Goal: \u201c${G.title}\u201d (${P} pattern)` });
      ev.push({ type: 'work', agent: 'planner', name: 'Plan: decompose goal', tokens: 1200, sec: 1.6 });
      ev.push({ type: 'log', text: 'Plan \u2192 ' + G.tasks.map((t, i) => `${i + 1}) ${t.name} [${ORCH_AGENTS[t.agent].name}]`).join('  ') });
      const tail = [
        { type: 'work', agent: 'planner', name: 'Summarize results for user', tokens: 600, sec: 0.8 },
        { type: 'final', ok: true, text: G.okText },
      ];
      let prev = 'planner', gated = false;
      G.tasks.forEach((t, i) => {
        const isLast = i === G.tasks.length - 1;
        const from = P === 'pipeline' ? prev : 'planner';
        const label = P === 'pipeline' && i > 0 ? G.tasks[i - 1].result : t.name;
        const body = [];
        if (P === 'debate' && t.agent === 'reviewer') {
          body.push({ type: 'msg', from: 'writer', to: 'reviewer', label: 'draft for critique' });
          body.push({ type: 'work', agent: 'reviewer', name: 'Debate round 1: critique', tokens: t.tokens, sec: t.sec });
          body.push({ type: 'msg', from: 'reviewer', to: 'writer', label: '3 objections' });
          body.push({ type: 'work', agent: 'writer', name: 'Debate round 1: rebut & revise', tokens: 1500, sec: 2.2 });
          body.push({ type: 'msg', from: 'writer', to: 'reviewer', label: 'revised version' });
          body.push({ type: 'work', agent: 'reviewer', name: 'Debate round 2: agree', tokens: Math.round(t.tokens * 0.6), sec: t.sec * 0.6 });
          body.push({ type: 'msg', from: 'reviewer', to: 'planner', label: 'consensus reached' });
          body.push({ type: 'work', agent: 'planner', name: 'Judge: accept consensus', tokens: 400, sec: 0.5 });
        } else {
          body.push({ type: 'msg', from: t.risky ? 'human' : from, to: t.agent, label: t.risky ? 'approved \u2713' : label });
          body.push({ type: 'work', agent: t.agent, name: t.name, tokens: t.tokens, sec: t.sec });
          if (P !== 'pipeline' || isLast) body.push({ type: 'msg', from: t.agent, to: 'planner', label: t.result });
        }
        if (t.risky) {
          gated = true;
          ev.push({ type: 'msg', from: from, to: 'human', label: 'approval needed' });
          ev.push({
            type: 'approval', task: t,
            approve: body.concat(tail),
            reject: [
              { type: 'msg', from: 'human', to: 'planner', label: 'rejected \u2717' },
              { type: 'work', agent: 'planner', name: 'Handle rejection safely', tokens: 300, sec: 0.4 },
              { type: 'final', ok: false, text: G.rejectText },
            ],
          });
        } else {
          if (t.agent === 'executor') ev.push({ type: 'log', text: `Policy check: ${inr(state.amount)} \u2264 ${inr(5000)} \u2192 auto-approved, no human needed.` });
          ev.push(...body);
        }
        prev = t.agent;
      });
      if (!gated) ev.push(...tail);
      return { G, ev };
    }

    function log(text, color) {
      logLines.push({ text, color });
      logBox.innerHTML = logLines.map((l) => `<div style="color:${l.color || 'var(--text-muted)'}">\u2022 ${esc(l.text)}</div>`).join('');
      logBox.scrollTop = logBox.scrollHeight;
    }

    function setApproval() {
      if (waiting) {
        const t = waiting.task;
        apprMsg.innerHTML = `${pill('\u23f8 Paused for approval', '#ffb547')}<div style="margin-top:6px"><b>${esc(ORCH_AGENTS[t.agent].name)}</b> wants to: <b>${esc(t.name)}</b></div><div style="color:var(--text-muted)">${esc(t.why)}</div>`;
        approveBtn.disabled = false;
        rejectBtn.disabled = false;
      } else {
        apprMsg.innerHTML = outcome
          ? (outcome.ok ? pill('Run finished', '#4ade80') : pill('Stopped by human', '#ff6b6b')) + `<div style="margin-top:6px">${esc(outcome.text)}</div>`
          : '<span style="color:var(--text-muted)">No approval needed right now. Risky actions \u2014 <b>publishing</b> or <b>refunds above \u20b95,000</b> \u2014 will pause here and wait for you.</span>';
        approveBtn.disabled = true;
        rejectBtn.disabled = true;
      }
    }

    function renderTrace() {
      const done = spans.filter((s) => !s.root);
      const end = Math.max(0.001, ...spans.map((s) => s.start + s.dur));
      const rootSpan = spans.find((s) => s.root);
      if (rootSpan) rootSpan.dur = end;
      const tok = done.reduce((s, x) => s + x.tokens, 0);
      const cost = done.reduce((s, x) => s + x.cost, 0);
      stats.set('spans', String(done.length));
      stats.set('tok', tok.toLocaleString('en-IN'));
      stats.set('cost', '$' + cost.toFixed(4));
      stats.set('lat', (rootSpan ? rootSpan.dur : 0).toFixed(1) + ' s');
      waterfall.innerHTML = '';
      if (!spans.length) {
        waterfall.appendChild(H.el('div', { style: { color: 'var(--text-faint)', fontSize: '13px' } }, 'Press \u201cRun agents\u201d to record a trace.'));
        return;
      }
      spans.forEach((s) => {
        const col = s.root ? '#e2e8f0' : ORCH_AGENTS[s.agent].color;
        const left = (s.start / end) * 100, width = Math.max(0.8, (s.dur / end) * 100);
        const meta = s.root ? `${s.dur.toFixed(1)} s total` :
          s.agent === 'human' ? `${s.dur.toFixed(1)} s waiting` :
            `${s.dur.toFixed(1)} s \u00b7 ${s.tokens.toLocaleString('en-IN')} tok \u00b7 $${s.cost.toFixed(4)}`;
        waterfall.appendChild(H.el('div', { style: { minWidth: 0 } },
          H.el('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '11.5px', flexWrap: 'wrap', marginBottom: '2px' } },
            H.el('span', { style: { color: s.root ? 'var(--text)' : 'var(--text-muted)', fontWeight: s.root ? '700' : '500', paddingLeft: s.root ? '0' : '12px' } },
              H.el('span', { style: { color: col } }, s.root ? '\u25bc ' : '\u25cf '), (s.root ? '' : ORCH_AGENTS[s.agent].name + ' \u00b7 ') + s.name),
            H.el('span', { style: { fontFamily: 'var(--font-mono)', color: 'var(--text-faint)' } }, meta + (s.live ? ' \u2026' : ''))),
          H.el('div', { style: { position: 'relative', height: '9px', background: 'var(--surface-3)', borderRadius: '5px', overflow: 'hidden' } },
            H.el('div', { style: { position: 'absolute', left: left + '%', width: width + '%', top: '0', bottom: '0', background: col, opacity: s.live ? '0.6' : '0.9', borderRadius: '5px' } }))));
      });
    }

    function begin(e) {
      if (e.type === 'log') { log(e.text); return true; }
      if (e.type === 'msg') { e.ms = 650; log(`${ORCH_AGENTS[e.from].name} \u2192 ${ORCH_AGENTS[e.to].name}: ${e.label}`, 'var(--text-faint)'); return false; }
      if (e.type === 'work') {
        e.ms = 350 + e.sec * 170;
        nodeState[e.agent] = 'working';
        const m = ORCH_AGENTS[e.agent].model;
        e.span = { agent: e.agent, name: e.name, start: simT, dur: 0, tokens: 0, cost: 0, live: true };
        e.span.fullCost = (e.tokens / 1e6) * PRICE_PER_M[m];
        spans.push(e.span);
        log(`${ORCH_AGENTS[e.agent].name} working: ${e.name}`, ORCH_AGENTS[e.agent].color);
        renderTrace();
        return false;
      }
      if (e.type === 'approval') {
        waiting = e;
        waitStart = performance.now();
        nodeState.human = 'waiting';
        nodeState[e.task.agent] = 'waiting';
        log(`\u23f8 Waiting for human approval: ${e.task.name}`, 'var(--accent-2)');
        setApproval();
        return true;
      }
      if (e.type === 'final') {
        outcome = e;
        nodeState.planner = e.ok ? 'done' : 'rejected';
        log(e.text, e.ok ? 'var(--good)' : 'var(--danger)');
        return true;
      }
      return true;
    }

    function end(e) {
      if (e.type === 'msg') simT += 0.15;
      if (e.type === 'work') {
        e.span.dur = e.sec; e.span.tokens = e.tokens; e.span.cost = e.span.fullCost; e.span.live = false;
        simT += e.sec;
        nodeState[e.agent] = 'done';
        renderTrace();
      }
    }

    function tick(dt) {
      frame++;
      if (!cur) {
        if (waiting) { c.redraw(); return; }
        if (!queue.length) { finish(); return false; }
        cur = queue.shift();
        curT = 0;
        if (begin(cur)) { cur = null; c.redraw(); updateStatus(); return; }
        updateStatus();
      }
      curT += dt * 1000 * state.speed;
      if (cur.type === 'work') {
        const f = Math.min(1, curT / cur.ms);
        cur.span.dur = cur.sec * f;
        cur.span.tokens = Math.round(cur.tokens * f);
        cur.span.cost = cur.span.fullCost * f;
        if (frame % 8 === 0) renderTrace();
      }
      if (curT >= cur.ms) { end(cur); cur = null; updateStatus(); }
      c.redraw();
    }

    function updateStatus() {
      let html;
      if (waiting) html = `${pill('PAUSED', '#ffb547')} Waiting for a human to approve: <b>${esc(waiting.task.name)}</b>`;
      else if (outcome) html = `${pill(outcome.ok ? 'DONE' : 'STOPPED', outcome.ok ? '#4ade80' : '#ff6b6b')} ${esc(outcome.text)}`;
      else if (cur && cur.type === 'work') html = `${pill('WORKING', ORCH_AGENTS[cur.agent].color)} <b>${ORCH_AGENTS[cur.agent].name}</b>: ${esc(cur.name)}`;
      else if (cur && cur.type === 'msg') html = `${pill('MESSAGE', '#5aa9ff')} ${ORCH_AGENTS[cur.from].name} \u2192 ${ORCH_AGENTS[cur.to].name}: ${esc(cur.label)}`;
      else if (running) html = `${pill('RUNNING', '#2ee6c5')} \u2026`;
      else html = `<span style="color:var(--text-muted)">Goal: <b>${esc(orchGoal(state.goal, state.amount).title)}</b>. Press <b>Run agents</b> to watch the Planner break it down and delegate.</span>`;
      status.set(html);
    }

    function decide(ok) {
      if (!waiting) return;
      const waited = Math.max(0.1, (performance.now() - waitStart) / 1000);
      spans.push({ agent: 'human', name: ok ? 'Approval: approved' : 'Approval: rejected', start: simT, dur: waited, tokens: 0, cost: 0 });
      simT += waited;
      nodeState.human = ok ? 'done' : 'rejected';
      if (!ok) nodeState[waiting.task.agent] = 'rejected';
      else nodeState[waiting.task.agent] = 'idle';
      log(ok ? `Human approved: ${waiting.task.name}` : `Human rejected: ${waiting.task.name}`, ok ? 'var(--good)' : 'var(--danger)');
      queue.unshift(...(ok ? waiting.approve : waiting.reject));
      waiting = null;
      setApproval();
      renderTrace();
      updateStatus();
    }

    function finish() {
      running = false;
      stopRaf = null;
      runBtn.textContent = '\u21bb Run again';
      setApproval();
      renderTrace();
      updateStatus();
      c.redraw();
    }

    function resetRun() {
      if (stopRaf) { stopRaf(); stopRaf = null; }
      queue = []; cur = null; simT = 0; spans = []; waiting = null; outcome = null; logLines = []; running = false;
      nodeState = {};
      Object.keys(ORCH_AGENTS).forEach((k) => { nodeState[k] = 'idle'; });
      logBox.innerHTML = '<div style="color:var(--text-faint)">Nothing yet.</div>';
      runBtn.textContent = '\u25b6 Run agents';
      setApproval();
      renderTrace();
      updateStatus();
      c.redraw();
    }

    function startRun() {
      resetRun();
      const { G, ev } = buildEvents();
      queue = ev;
      spans.push({ root: true, agent: 'planner', name: 'trace: ' + G.title, start: 0, dur: 0, tokens: 0, cost: 0 });
      running = true;
      runBtn.textContent = '\u25b6 Running\u2026';
      stopRaf = H.raf(tick);
    }

    function roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
      else ctx.rect(x, y, w, h);
    }

    c.onDraw = (ctx, w, h) => {
      const C = H.colors;
      const R = Math.max(13, Math.min(24, w / 24));
      const P = (id) => [ORCH_AGENTS[id].x * w, ORCH_AGENTS[id].y * h];
      const now = performance.now() / 1000;
      const needsHuman = state.goal === 'blog' || state.amount > 5000;

      ctx.save();
      ctx.lineWidth = 1.5;
      edgesFor().forEach(([a, b]) => {
        const [x1, y1] = P(a), [x2, y2] = P(b);
        const debateEdge = state.pattern === 'debate' && a === 'writer' && b === 'reviewer';
        ctx.strokeStyle = debateEdge ? 'rgba(255,181,71,0.45)' : 'rgba(255,255,255,0.13)';
        ctx.setLineDash(debateEdge ? [5, 4] : []);
        ctx.beginPath();
        if (debateEdge) { ctx.moveTo(x1, y1); ctx.quadraticCurveTo((x1 + x2) / 2, y1 + 34, x2, y2); }
        else { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
        ctx.stroke();
      });
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = needsHuman ? 'rgba(244,114,182,0.35)' : 'rgba(255,255,255,0.06)';
      [[state.pattern === 'pipeline' ? 'reviewer' : 'planner', 'human'], ['human', 'executor']].forEach(([a, b]) => {
        const [x1, y1] = P(a), [x2, y2] = P(b);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      });
      ctx.restore();

      /* moving message */
      if (cur && cur.type === 'msg') {
        const t = Math.min(1, curT / cur.ms);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const [x1, y1] = P(cur.from), [x2, y2] = P(cur.to);
        const x = x1 + (x2 - x1) * e, y = y1 + (y2 - y1) * e;
        H.line(ctx, [[x1, y1], [x, y]], ORCH_AGENTS[cur.from].color, 2.5);
        H.dot(ctx, x, y, 6, ORCH_AGENTS[cur.from].color, '#0b0f14');
        ctx.save();
        ctx.font = '11px Inter, sans-serif';
        const txt = cur.label.length > 30 ? cur.label.slice(0, 29) + '\u2026' : cur.label;
        const tw = ctx.measureText(txt).width + 12;
        const bx = Math.max(2, Math.min(w - tw - 2, x - tw / 2)), by = y - 28;
        ctx.fillStyle = 'rgba(11,15,20,0.92)';
        ctx.strokeStyle = ORCH_AGENTS[cur.from].color;
        roundRect(ctx, bx, by, tw, 18, 6);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = C.text;
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, bx + 6, by + 9);
        ctx.restore();
      }

      /* nodes */
      Object.keys(ORCH_AGENTS).forEach((id) => {
        const a = ORCH_AGENTS[id];
        const [x, y] = P(id);
        const st = nodeState[id] || 'idle';
        const faded = id === 'human' && !needsHuman;
        ctx.save();
        ctx.globalAlpha = faded ? 0.35 : 1;
        if (st === 'working' || st === 'waiting') {
          const pulse = (Math.sin(now * 6) + 1) / 2;
          ctx.beginPath();
          ctx.arc(x, y, R + 4 + pulse * 6, 0, Math.PI * 2);
          ctx.fillStyle = rgba(st === 'waiting' ? '#ffb547' : a.color, 0.18 + pulse * 0.12);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(x, y, R, 0, Math.PI * 2);
        ctx.fillStyle = '#141b24';
        ctx.fill();
        ctx.lineWidth = st === 'idle' ? 1.5 : 3;
        ctx.strokeStyle = st === 'rejected' ? '#ff6b6b' : st === 'waiting' ? '#ffb547' : st === 'idle' ? rgba(a.color, 0.5) : a.color;
        ctx.stroke();
        const icon = st === 'done' ? '\u2713' : st === 'rejected' ? '\u2717' : st === 'waiting' ? '\u23f8' : st === 'working' ? '\u2026' : a.name[0];
        H.text(ctx, icon, x, y + 1, { size: Math.round(R * 0.75), color: st === 'idle' ? a.color : C.text, align: 'center', baseline: 'middle' });
        const below = y + R + 14;
        H.text(ctx, a.name, x, below, { size: w < 420 ? 10 : 12, color: C.text, align: 'center' });
        if (w >= 420) {
          const sub = id === 'planner' ? (state.pattern === 'debate' ? 'orchestrator \u00b7 judge' : 'orchestrator') : id === 'human' ? (needsHuman ? 'approver' : 'not needed') : (a.model + ' model');
          H.text(ctx, sub, x, below + 13, { size: 10, color: C.faint, align: 'center' });
        }
        ctx.restore();
      });
      H.text(ctx, state.pattern === 'supervisor' ? 'Supervisor: Planner assigns every task and collects every result' :
        state.pattern === 'pipeline' ? 'Pipeline: each agent hands its output straight to the next' :
          'Debate: Writer and Reviewer argue in rounds; Planner judges', 8, h - 8, { size: 10, color: C.faint });
    };

    resetRun();
  }

  /* ==================================================================
     MODULE CONTENT
     ================================================================== */
  Tutor.registerModule({
    id: 'rag',
    num: '05',
    title: 'RAG & AI Agents',
    short: 'RAG',
    tagline: 'Make LLMs answer from your own documents and take real actions with tools \u2014 from chunking and vector search to agents that plan, call APIs and work in teams.',
    hue: 210,
    lessons: [
      /* ------------------------------------------------------------ */
      {
        id: 'rag-chunking',
        title: 'Document Parsing & Chunking',
        widget: {
          title: 'Interactive Lab: Chunking Strategies Side by Side',
          description: 'Switch strategies, drag the size/overlap sliders and edit the text \u2014 watch where each method cuts.',
          render(root, H) { chunkingLab(root, H); },
        },
      },

      /* ------------------------------------------------------------ */
      {
        id: 'rag-retrieval',
        title: 'Vector Databases & Advanced Retrieval',
        widget: {
          title: 'Interactive Lab: Hybrid Search & Reranking',
          description: 'Search 9 mini documents. Compare real BM25 scores with semantic scores, blend them with \u03b1 or RRF, toggle the reranker, and watch HNSW search a layered graph.',
          render(root, H) { hybridSearchLab(root, H); },
        },
      },

      /* ------------------------------------------------------------ */
      {
        id: 'rag-evaluation',
        title: 'RAG Evaluation (The RAG Triad)',
        widget: {
          title: 'Interactive Lab: RAG Triad Inspector',
          description: 'Choose which chunks the retriever returned and which answer the LLM wrote \u2014 then read the triad scores and the diagnosis.',
          render(root, H) { triadLab(root, H); },
        },
      },

      /* ------------------------------------------------------------ */
      {
        id: 'rag-agents',
        title: 'AI Agents & Tool Calling',
        widget: {
          title: 'Interactive Lab: ReAct Agent Simulator',
          description: 'Pick a task and step through the Thought \u2192 Action \u2192 Observation loop. Watch which tool schema is called and how short- and long-term memory change.',
          render(root, H) { reactLab(root, H); },
        },
      },

      /* ------------------------------------------------------------ */
      {
        id: 'rag-multiagent',
        title: 'Multi-Agent Orchestration',
        widget: {
          title: 'Interactive Lab: Multi-Agent Orchestration Simulator',
          description: 'Pick a goal and collaboration pattern, run the team, approve or reject risky actions, and read the trace waterfall.',
          render(root, H) { orchestrationLab(root, H); },
        },
      },
    ],
  });
})();
