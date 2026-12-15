/* Labs for module 03 NLP & Transformers. Lesson text lives in content/nlp.json (served by the API). */
/* Module 03 — NLP & Transformers */
(function () {
  'use strict';

  /* ---------- shared tiny helpers (module-private) ---------- */
  function rgba(hex, a) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  function chip(H, text, i, extra) {
    const col = H.colors.series[i % H.colors.series.length];
    return H.el('span', {
      style: Object.assign({
        display: 'inline-block', padding: '3px 8px', margin: '3px', borderRadius: '6px',
        fontFamily: 'var(--font-mono)', fontSize: '13px', lineHeight: '1.4',
        background: rgba(col, 0.16), border: `1px solid ${rgba(col, 0.7)}`, color: 'var(--text)',
        whiteSpace: 'pre',
      }, extra || {}),
    }, text);
  }
  function softmax(arr) {
    const m = Math.max(...arr);
    const e = arr.map((v) => Math.exp(v - m));
    const s = e.reduce((a, b) => a + b, 0);
    return e.map((v) => v / s);
  }
  const words = (t) => (String(t).toLowerCase().match(/[a-z0-9']+/g) || []);

  /* =====================================================================
     LESSON 1 — Tokenization
     ===================================================================== */
  const WP_VOCAB = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'i', 'you', 'we', 'it', 'of', 'to', 'and', 'in', 'on', 'for', 'with', 'my', 'this', 'that',
    'love', 'like', 'learn', 'play', 'read', 'walk', 'talk', 'work', 'help', 'jump', 'run', 'token', 'happy', 'happi', 'kind', 'machine',
    'deep', 'model', 'language', 'word', 'new', 'old', 'cat', 'dog', 'un', 're', 'pre', 'transform', 'chat', 'bot', 'super', 'fast',
    'ai', 'data', 'text', 'nlp', 'great', 'good', 'bad', 'movie', 'book', 'friend', 'school', 'teach', 'smart', 'phone', 'play',
    '##ing', '##ed', '##er', '##ers', '##s', '##es', '##ly', '##ness', '##ful', '##less', '##ization', '##ize', '##ion', '##tion',
    '##able', '##est', '##ment', '##happi', '##kind', '##believ', '##ship', '##ist', '##al', '##ity', '##y', '##en', '##ish',
    '##former', '##formers', '##bot', '##s', '##gpt', '##ai',
  ]);
  'abcdefghijklmnopqrstuvwxyz0123456789'.split('').forEach((c) => { WP_VOCAB.add(c); WP_VOCAB.add('##' + c); });

  function wordPiece(word) {
    const out = [];
    let start = 0;
    while (start < word.length) {
      let end = word.length, piece = null;
      while (end > start) {
        const sub = (start > 0 ? '##' : '') + word.slice(start, end);
        if (WP_VOCAB.has(sub)) { piece = sub; break; }
        end--;
      }
      if (!piece) { out.push(start > 0 ? '##' + word[start] : word[start]); start++; }
      else { out.push(piece); start = end; }
    }
    return out;
  }
  function tokenize(text, mode) {
    if (mode === 'char') return Array.from(text).filter((c) => c !== '\n').map((c) => (c === ' ' ? '␣' : c));
    const raw = String(text).match(/[A-Za-z0-9']+|[^\sA-Za-z0-9]/g) || [];
    if (mode === 'word') return raw;
    const out = [];
    raw.forEach((w) => {
      const lw = w.toLowerCase().replace(/'/g, '');
      if (!/^[a-z0-9]+$/.test(lw)) { out.push(w); return; }
      out.push(...wordPiece(lw));
    });
    return out;
  }

  const L1 = {
    id: 'nlp-tokenization',
    title: 'Text Representation & Tokenization',
    widget: {
      title: 'Interactive Lab: Tokenizer & TF-IDF Explorer',
      description: 'Type any text and switch tokenizers; then edit the 3 documents to see Bag-of-Words and TF-IDF update live.',
      render(root, H) {
        /* ---- Panel A: tokenizer ---- */
        let mode = 'subword';
        const input = H.input({ multiline: true, rows: 3, label: 'Your text', value: 'Unhappiness is learning tokenization while playing with chatbots!', onInput: () => updateTok() });
        const seg = H.segmented({
          label: 'Tokenizer',
          options: [{ value: 'word', label: 'Word' }, { value: 'char', label: 'Character' }, { value: 'subword', label: 'Subword (WordPiece)' }],
          value: mode, onChange: (v) => { mode = v; updateTok(); },
        });
        const stats = H.stats([{ key: 'n', label: 'Tokens' }, { key: 'chars', label: 'Characters' }, { key: 'ratio', label: 'Chars / token' }]);
        const chipBox = H.el('div', { style: { minHeight: '48px', padding: '8px', borderRadius: '8px', background: 'var(--surface-3)', display: 'flex', flexWrap: 'wrap', alignItems: 'center' } });
        const tokNote = H.output('');
        function updateTok() {
          const text = input.getValue();
          const toks = tokenize(text, mode);
          chipBox.innerHTML = '';
          if (!toks.length) chipBox.appendChild(H.el('span', { style: { color: 'var(--text-faint)', fontSize: '13px' } }, 'Type something above…'));
          toks.slice(0, 400).forEach((t, i) => chipBox.appendChild(chip(H, t, i)));
          if (toks.length > 400) chipBox.appendChild(H.el('span', { style: { color: 'var(--text-faint)' } }, ` … +${toks.length - 400} more`));
          stats.set('n', String(toks.length));
          stats.set('chars', String(text.length));
          stats.set('ratio', toks.length ? H.fmt(text.length / toks.length, 1) : '—');
          const msg = {
            word: '<b>Word tokens</b>: simple, but the vocabulary explodes (play, plays, played, playing are all different) and unseen words become <code>[UNK]</code>.',
            char: '<b>Character tokens</b>: tiny vocabulary and nothing is ever unknown, but sequences get very long, which is slow for transformers.',
            subword: '<b>Subword tokens</b> (WordPiece-style, greedy longest match): common words stay whole, rare words split into known pieces. <code>##</code> = continues the previous piece. This is the sweet spot used by BERT, GPT and T5.',
          }[mode];
          tokNote.set(msg);
        }
        root.appendChild(H.panel('1 · Tokenizer', H.controls(seg), input, chipBox, stats, tokNote));

        /* ---- Panel B: BoW + TF-IDF ---- */
        const defaults = ['the cat sat on the mat', 'the dog chased the cat', 'the dog ate pizza and more pizza'];
        const docInputs = defaults.map((d, i) => H.input({ label: `Doc ${i + 1}`, value: d, onInput: () => updateTfidf() }));
        const tbl = H.table(['word'], []);
        const tfNote = H.output('');
        function updateTfidf() {
          const docs = docInputs.map((d) => words(d.getValue()));
          const N = docs.length;
          const vocab = Array.from(new Set(docs.flat())).sort();
          if (!vocab.length) { tbl.update([['(type some words)', '', '', '', '']], ['word', 'IDF', 'Doc 1', 'Doc 2', 'Doc 3']); tfNote.set(''); return; }
          const counts = docs.map((d) => { const m = {}; d.forEach((w) => (m[w] = (m[w] || 0) + 1)); return m; });
          const idf = {};
          vocab.forEach((w) => { const df = counts.filter((c) => c[w]).length; idf[w] = Math.log(N / df); });
          const scores = docs.map((d, j) => { const s = {}; vocab.forEach((w) => (s[w] = d.length ? ((counts[j][w] || 0) / d.length) * idf[w] : 0)); return s; });
          const best = scores.map((s) => { let bw = null, bv = 0; vocab.forEach((w) => { if (s[w] > bv + 1e-12) { bv = s[w]; bw = w; } }); return bw; });
          const rows = vocab.slice(0, 40).map((w) => [
            `<code>${H.escape(w)}</code>`, H.fmt(idf[w], 2),
            ...[0, 1, 2].map((j) => {
              const c = counts[j][w] || 0;
              const cell = `${c} <span style="color:var(--text-faint)">·</span> ${H.fmt(scores[j][w], 3)}`;
              return best[j] === w ? `<b style="color:var(--accent-2)">${cell} ★</b>` : c ? cell : `<span style="color:var(--text-faint)">${cell}</span>`;
            }),
          ]);
          tbl.update(rows, ['word', 'IDF', 'Doc 1<br><small>count · tf-idf</small>', 'Doc 2<br><small>count · tf-idf</small>', 'Doc 3<br><small>count · tf-idf</small>']);
          const zero = vocab.filter((w) => idf[w] === 0);
          tfNote.set(`★ = most distinctive word per document: ${best.map((b, j) => `Doc ${j + 1}: <b>${b ? H.escape(b) : '—'}</b>`).join(', ')}.` +
            (zero.length ? `<br>Words in <b>every</b> doc get IDF = ln(3/3) = 0, so TF-IDF ignores them: <code>${zero.map(H.escape).join(', ')}</code>.` : '') +
            (vocab.length > 40 ? `<br>(showing first 40 of ${vocab.length} words)` : ''));
        }
        root.appendChild(H.panel('2 · Bag-of-Words & TF-IDF', ...docInputs, tbl, tfNote,
          H.note('The count columns are the Bag-of-Words vectors. TF = count ÷ words in doc, IDF = ln(N ÷ docs containing word).')));
        updateTok();
        updateTfidf();
      },
    },
  };

  /* =====================================================================
     LESSON 2 — Embeddings
     ===================================================================== */
  const EMB = {
    man: [-2.4, 1.2], woman: [-1.6, 2.2], boy: [-1.8, 0.8], girl: [-1.2, 1.6],
    king: [-4.0, 1.8], queen: [-3.2, 2.9], prince: [-3.0, 1.3], princess: [-2.4, 2.3],
    apple: [2.2, 2.6], banana: [1.8, 3.0], mango: [2.6, 3.3], orange: [2.9, 2.4],
    car: [3.2, -1.6], truck: [3.8, -2.2], bus: [3.0, -2.5], bike: [2.2, -1.0],
    dog: [-2.2, -2.0], cat: [-1.8, -2.6], puppy: [-1.4, -1.4], kitten: [-1.1, -1.9],
  };
  const cos2 = (a, b) => (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1]) || 1);

  const L2 = {
    id: 'nlp-embeddings',
    title: 'Embeddings & Vector Space',
    widget: {
      title: 'Interactive Lab: Vector Playground & Word Map',
      description: 'Drag the vector tips to see dot product and cosine change; then click words on the map to find their nearest neighbors and try analogies.',
      render(root, H) {
        /* ---- Panel A: draggable vectors ---- */
        const vecs = [{ v: [3, 2], name: 'A', col: H.colors.accent }, { v: [1, 3.5], name: 'B', col: H.colors.accent2 }];
        const RANGE = 5;
        const stats = H.stats([
          { key: 'dot', label: 'A · B' }, { key: 'ma', label: '‖A‖' }, { key: 'mb', label: '‖B‖' },
          { key: 'ang', label: 'Angle' }, { key: 'cos', label: 'Cosine' },
        ]);
        const expl = H.output('');
        const panelA = H.panel('1 · Drag the vectors (A = teal, B = amber)');
        root.appendChild(panelA);
        const c = H.canvas(panelA, { height: 300 });
        c.canvas.style.touchAction = 'none';
        panelA.appendChild(stats);
        panelA.appendChild(expl);
        panelA.appendChild(H.controls(
          H.button('Similar', () => setV([3, 2], [2.5, 2.4])),
          H.button('Unrelated (90°)', () => setV([3, 1], [-1, 3])),
          H.button('Opposite', () => setV([3, 2], [-2.4, -1.6])),
        ));
        const map = (w, h) => {
          const s = (Math.min(w, h) / 2 - 18) / RANGE;
          return { s, ox: w / 2, oy: h / 2, px: (p) => [w / 2 + p[0] * s, h / 2 - p[1] * s], inv: (x, y) => [(x - w / 2) / s, (h / 2 - y) / s] };
        };
        function arrow(ctx, from, to, col) {
          H.line(ctx, [from, to], col, 3);
          const a = Math.atan2(to[1] - from[1], to[0] - from[0]);
          ctx.beginPath();
          ctx.moveTo(to[0], to[1]);
          ctx.lineTo(to[0] - 11 * Math.cos(a - 0.4), to[1] - 11 * Math.sin(a - 0.4));
          ctx.lineTo(to[0] - 11 * Math.cos(a + 0.4), to[1] - 11 * Math.sin(a + 0.4));
          ctx.closePath(); ctx.fillStyle = col; ctx.fill();
        }
        c.onDraw = (ctx, w, h) => {
          const m = map(w, h);
          ctx.strokeStyle = H.colors.grid; ctx.lineWidth = 1;
          for (let i = -RANGE; i <= RANGE; i++) {
            const [gx] = m.px([i, 0]); const [, gy] = m.px([0, i]);
            ctx.beginPath(); ctx.moveTo(gx, m.oy - RANGE * m.s); ctx.lineTo(gx, m.oy + RANGE * m.s); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(m.ox - RANGE * m.s, gy); ctx.lineTo(m.ox + RANGE * m.s, gy); ctx.stroke();
          }
          H.line(ctx, [[m.ox - RANGE * m.s, m.oy], [m.ox + RANGE * m.s, m.oy]], 'rgba(255,255,255,0.25)', 1);
          H.line(ctx, [[m.ox, m.oy - RANGE * m.s], [m.ox, m.oy + RANGE * m.s]], 'rgba(255,255,255,0.25)', 1);
          const [A, B] = vecs.map((o) => o.v);
          const aa = Math.atan2(A[1], A[0]), ab = Math.atan2(B[1], B[0]);
          let d = ab - aa; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
          ctx.beginPath(); ctx.strokeStyle = H.colors.muted; ctx.lineWidth = 1.5;
          ctx.arc(m.ox, m.oy, 28, -aa, -(aa + d), d > 0); ctx.stroke();
          vecs.forEach((o) => {
            const tip = m.px(o.v);
            arrow(ctx, [m.ox, m.oy], tip, o.col);
            H.dot(ctx, tip[0], tip[1], 7, o.col, H.colors.bg);
            H.text(ctx, `${o.name} (${H.fmt(o.v[0], 1)}, ${H.fmt(o.v[1], 1)})`, tip[0] + 10, tip[1] - 10, { color: o.col, size: 12, mono: true });
          });
        };
        function update() {
          const [A, B] = vecs.map((o) => o.v);
          const dot = A[0] * B[0] + A[1] * B[1], ma = Math.hypot(...A), mb = Math.hypot(...B);
          const cs = ma && mb ? dot / (ma * mb) : 0;
          const ang = Math.acos(H.clamp(cs, -1, 1)) * 180 / Math.PI;
          stats.set('dot', H.fmt(dot, 2)); stats.set('ma', H.fmt(ma, 2)); stats.set('mb', H.fmt(mb, 2));
          stats.set('ang', `${H.fmt(ang, 0)}°`); stats.set('cos', H.fmt(cs, 3));
          stats.setTone('cos', cs > 0.7 ? 'good' : cs < -0.3 ? 'bad' : 'warn');
          let msg;
          if (cs > 0.9) msg = '<b>Very similar</b> — the vectors point almost the same way (think "car" and "truck").';
          else if (cs > 0.5) msg = '<b>Related</b> — same general direction (think "car" and "bike").';
          else if (cs > -0.2) msg = '<b>Unrelated</b> — close to 90°, so the dot product is near 0 (think "banana" and "truck").';
          else msg = '<b>Opposite</b> — pointing away from each other; cosine is negative (think "hot" vs "cold" on a temperature axis).';
          expl.set(`${msg}<br><small>Dot = ${H.fmt(A[0], 1)}×${H.fmt(B[0], 1)} + ${H.fmt(A[1], 1)}×${H.fmt(B[1], 1)} = ${H.fmt(dot, 2)}. Cosine = dot ÷ (‖A‖·‖B‖). Try making A longer: the dot product grows, the cosine does not.</small>`);
          c.redraw();
        }
        function setV(a, b) { vecs[0].v = a; vecs[1].v = b; update(); }
        let drag = null;
        const pick = (e) => {
          const p = c.pos(e), m = map(c.width, c.height);
          let best = null, bd = 30;
          vecs.forEach((o) => { const t = m.px(o.v); const d = Math.hypot(t[0] - p.x, t[1] - p.y); if (d < bd) { bd = d; best = o; } });
          return best;
        };
        c.canvas.addEventListener('pointerdown', (e) => {
          drag = pick(e);
          if (drag) { c.canvas.setPointerCapture(e.pointerId); e.preventDefault(); }
        });
        c.canvas.addEventListener('pointermove', (e) => {
          if (!drag) { c.canvas.style.cursor = pick(e) ? 'grab' : 'default'; return; }
          const p = c.pos(e), m = map(c.width, c.height);
          const v = m.inv(p.x, p.y).map((q) => Math.round(H.clamp(q, -RANGE, RANGE) * 10) / 10);
          if (v[0] === 0 && v[1] === 0) v[0] = 0.1;
          drag.v = v; update();
        });
        const end = () => { drag = null; };
        c.canvas.addEventListener('pointerup', end);
        c.canvas.addEventListener('pointercancel', end);
        update();

        /* ---- Panel B: toy word map ---- */
        let selected = 'king', analogy = null;
        const names = Object.keys(EMB);
        const panelB = H.panel('2 · Toy word-embedding map (click a word)');
        root.appendChild(panelB);
        const anaSel = H.select({
          label: 'Analogy', value: 'king-man+woman',
          options: [
            { value: 'king-man+woman', label: 'king − man + woman' },
            { value: 'puppy-dog+cat', label: 'puppy − dog + cat' },
            { value: 'prince-boy+girl', label: 'prince − boy + girl' },
          ],
        });
        panelB.appendChild(H.controls(anaSel, H.button('Solve analogy', () => solve(anaSel.getValue()), { variant: 'primary' }), H.button('Clear', () => { analogy = null; draw2(); })));
        const c2 = H.canvas(panelB, { height: 320 });
        const nn = H.bars([]);
        const out2 = H.output('');
        panelB.appendChild(H.grid2(H.el('div', null, H.el('div', { class: 'lab-label' }, 'Nearest neighbors (cosine)'), nn), out2));
        c2.onDraw = (ctx, w, h) => {
          const ax = H.axes(ctx, w, h, { xmin: -5, xmax: 5, ymin: -4, ymax: 4, ticks: 4, labels: false, pad: 18 });
          const ox = ax.x(0), oy = ax.y(0);
          H.line(ctx, [[ax.x(-5), oy], [ax.x(5), oy]], 'rgba(255,255,255,0.2)', 1, [4, 4]);
          H.line(ctx, [[ox, ax.y(-4)], [ox, ax.y(4)]], 'rgba(255,255,255,0.2)', 1, [4, 4]);
          const sv = EMB[selected];
          if (sv) H.line(ctx, [[ox, oy], [ax.x(sv[0]), ax.y(sv[1])]], rgba(H.colors.accent, 0.5), 2);
          names.forEach((n) => {
            const p = EMB[n], isSel = n === selected;
            const sim = sv ? cos2(p, sv) : 0;
            const col = isSel ? H.colors.accent : sim > 0.97 ? H.colors.good : H.colors.muted;
            H.dot(ctx, ax.x(p[0]), ax.y(p[1]), isSel ? 6 : 4, col);
            H.text(ctx, n, ax.x(p[0]) + 7, ax.y(p[1]) + 4, { size: w < 420 ? 10 : 12, color: isSel ? H.colors.accent : H.colors.text });
          });
          if (analogy) {
            const { a, b, cw, res, target } = analogy;
            const P = (v) => [ax.x(v[0]), ax.y(v[1])];
            H.line(ctx, [P(EMB[a]), P(target)], H.colors.accent2, 2, [5, 4]);
            H.line(ctx, [P(EMB[b]), P(EMB[cw])], rgba(H.colors.accent2, 0.5), 1.5, [3, 3]);
            H.dot(ctx, P(target)[0], P(target)[1], 7, 'transparent', H.colors.accent2);
            H.text(ctx, '★ result', P(target)[0] - 8, P(target)[1] - 10, { color: H.colors.accent2, size: 11, align: 'right' });
            H.dot(ctx, P(EMB[res])[0], P(EMB[res])[1], 6, H.colors.accent2);
          }
        };
        function draw2() {
          const sv = EMB[selected];
          const list = names.filter((n) => n !== selected).map((n) => ({ n, s: cos2(EMB[n], sv) })).sort((x, y) => y.s - x.s).slice(0, 5);
          nn.update(list.map((it) => ({ label: it.n, value: (it.s + 1) / 2, display: H.fmt(it.s, 3) })));
          if (!analogy) out2.set(`Selected <b>${selected}</b> = [${EMB[selected].join(', ')}]. Its closest words by angle are listed. Words of the same kind (people, fruit, vehicles, animals) point in similar directions, so their cosine is near 1.`);
          c2.redraw();
        }
        function solve(key) {
          const [a, rest] = key.split('-'); const [b, cw] = rest.split('+');
          const target = [EMB[a][0] - EMB[b][0] + EMB[cw][0], EMB[a][1] - EMB[b][1] + EMB[cw][1]];
          const res = names.filter((n) => ![a, b, cw].includes(n)).sort((x, y) => Math.hypot(EMB[x][0] - target[0], EMB[x][1] - target[1]) - Math.hypot(EMB[y][0] - target[0], EMB[y][1] - target[1]))[0];
          analogy = { a, b, cw, res, target };
          selected = res;
          draw2();
          out2.set(`<b>${a}</b> [${EMB[a]}] − <b>${b}</b> [${EMB[b]}] + <b>${cw}</b> [${EMB[cw]}] = [${target.map((v) => H.fmt(v, 1)).join(', ')}]<br>Nearest word: <b style="color:var(--accent-2)">${res}</b>. The "${b} → ${cw}" arrow is the same shift as "${a} → ${res}" — meaning differences become directions!`);
        }
        c2.canvas.addEventListener('click', (e) => {
          const p = c2.pos(e);
          const ax = H.axes(null, c2.width, c2.height, { xmin: -5, xmax: 5, ymin: -4, ymax: 4, pad: 18, draw: false });
          let best = null, bd = 22;
          names.forEach((n) => { const d = Math.hypot(ax.x(EMB[n][0]) - p.x, ax.y(EMB[n][1]) - p.y); if (d < bd) { bd = d; best = n; } });
          if (best) { selected = best; analogy = null; draw2(); }
        });
        panelB.appendChild(H.note('Real embeddings have 100–4096 dimensions and are learned from billions of words; these 2-D points are hand-made to show the idea.'));
        draw2();
      },
    },
  };

  /* =====================================================================
     LESSON 3 — Transformer
     ===================================================================== */
  const PRON = new Set(['it', 'he', 'she', 'they', 'him', 'her', 'them', 'its', 'his', 'their']);
  const NOUNS = new Set(['animal', 'street', 'cat', 'mat', 'dog', 'ball', 'girl', 'boy', 'trophy', 'suitcase', 'man', 'woman', 'city', 'car', 'road', 'teacher', 'student', 'book', 'robot', 'river', 'bank', 'money', 'chicken', 'bridge', 'bag', 'table', 'park', 'food', 'house', 'team', 'game', 'phone', 'baby', 'bird', 'tree']);
  const ANIMATE = new Set(['animal', 'cat', 'dog', 'girl', 'boy', 'man', 'woman', 'teacher', 'student', 'robot', 'chicken', 'baby', 'bird', 'team']);
  const ANIM_ADJ = new Set(['tired', 'hungry', 'happy', 'sad', 'scared', 'angry', 'sleepy', 'excited', 'afraid', 'busy']);
  const STOP = new Set(['the', 'a', 'an', 'was', 'is', 'are', 'too', 'to', 'of', 'on', 'in', 'and', 'because', 'it', 'didn\'t', 'didnt', 'not', 'so', 'very', 'at', 'by', 'with', 'for']);

  function attnScores(toks, head) {
    const lw = toks.map((t) => t.toLowerCase());
    const animCtx = lw.some((w) => ANIM_ADJ.has(w));
    return lw.map((wi, i) => lw.map((wj, j) => {
      if (head === 0) return j === i - 1 ? 4 : j === i ? (i === 0 ? 4 : 1.2) : -0.7 * Math.abs(i - j);
      if (head === 1) {
        if (PRON.has(wi)) {
          if (!NOUNS.has(wj)) return j === i ? 0.5 : -1;
          const fem = ['she', 'her'].includes(wi) && ['girl', 'woman'].includes(wj);
          const masc = ['he', 'him', 'his'].includes(wi) && ['boy', 'man'].includes(wj);
          return 2.5 + (ANIMATE.has(wj) === animCtx ? 2 : 0) + (fem || masc ? 1.5 : 0);
        }
        if (STOP.has(wi)) return j === i ? 2 : 0;
        if (j === i) return 2;
        return STOP.has(wj) ? -1 : 1;
      }
      return j === i ? 3.5 : Math.abs(i - j) === 1 ? 1 : -0.5;
    }));
  }

  const L3 = {
    id: 'nlp-transformer',
    title: 'Transformer Architecture',
    widget: {
      title: 'Interactive Lab: Attention Visualizer',
      description: 'Pick a sentence and a head, then hover or tap a word to see where it pays attention. Below, explore positional encodings.',
      render(root, H) {
        const presets = [
          'The animal didn\'t cross the street because it was too tired',
          'The animal didn\'t cross the street because it was too wide',
          'The girl gave the dog a ball because she was happy',
          'The robot read the book in the park',
        ];
        let toks = [], head = 1, sel = 0, A = [];
        const heads = ['Head 1 · previous word', 'Head 2 · meaning / coreference', 'Head 3 · self & neighbors'];
        const headInfo = [
          'This head mostly looks at the <b>word just before</b> — useful for learning local phrases like "the street".',
          'This head links words by <b>meaning</b>. Pronouns look for the noun they refer to: compare "too <b>tired</b>" (→ animal) with "too <b>wide</b>" (→ street)!',
          'This head mostly keeps <b>its own information</b> plus a little from neighbors — a common pattern in real models.',
        ];
        const presetSel = H.select({ label: 'Sentence', options: presets.map((p, i) => ({ value: String(i), label: p.length > 44 ? p.slice(0, 42) + '…' : p })), value: '0', onChange: (v) => { custom.setValue(presets[+v]); setSentence(presets[+v]); } });
        const custom = H.input({ label: 'Or type your own (max 12 words)', value: presets[0], onInput: (v) => setSentence(v) });
        const headSeg = H.segmented({ label: 'Attention head', options: heads.map((h, i) => ({ value: i, label: `Head ${i + 1}` })), value: head, onChange: (v) => { head = +v; compute(); } });
        const info = H.output('');
        const panel = H.panel('1 · Self-attention');
        root.appendChild(panel);
        panel.appendChild(H.controls(presetSel, headSeg));
        panel.appendChild(custom);
        const cv = H.canvas(panel, { height: 320 });
        panel.appendChild(info);
        const hm = H.canvas(panel, { height: 300 });
        panel.appendChild(H.note('Weights come from tiny hand-made rules standing in for Q·K scores, then softmax (each row sums to 100%). Real heads learn these patterns from data.'));

        const rowY = (i, h) => 38 + i * ((h - 50) / Math.max(1, toks.length - 1 || 1));
        cv.onDraw = (ctx, w, h) => {
          if (!toks.length) { H.text(ctx, 'Type a sentence above', w / 2, h / 2, { align: 'center', color: H.colors.faint }); return; }
          const lx = w * 0.34, rx = w * 0.66, fs = w < 420 ? 11 : 13;
          H.text(ctx, 'query (from)', lx, 13, { align: 'right', size: 10, color: H.colors.faint });
          H.text(ctx, 'keys (attends to)', rx, 13, { size: 10, color: H.colors.faint });
          A[sel].forEach((wt, j) => {
            const y1 = rowY(sel, h) - 4, y2 = rowY(j, h) - 4;
            ctx.save(); ctx.globalAlpha = 0.15 + 0.85 * wt;
            H.line(ctx, [[lx + 6, y1], [rx - 6, y2]], H.colors.accent, Math.max(0.5, wt * 14));
            ctx.restore();
          });
          toks.forEach((t, i) => {
            const y = rowY(i, h);
            H.text(ctx, t, lx, y, { align: 'right', size: fs, color: i === sel ? H.colors.accent2 : H.colors.text, font: i === sel ? `bold ${fs}px Inter, sans-serif` : undefined });
            const wt = A[sel][i];
            H.text(ctx, t, rx, y, { size: fs, color: wt > 0.25 ? H.colors.accent : wt > 0.08 ? H.colors.text : H.colors.muted });
            H.text(ctx, `${Math.round(wt * 100)}%`, w - 6, y, { align: 'right', size: 10, mono: true, color: H.colors.faint });
          });
        };
        hm.onDraw = (ctx, w, h) => {
          const n = toks.length; if (!n) return;
          const ml = w < 420 ? 58 : 80, mt = 58;
          const cs = Math.max(6, Math.min((w - ml - 8) / n, (h - mt - 6) / n));
          const fs = cs < 18 ? 9 : 11;
          const cut = (s) => (s.length > 8 ? s.slice(0, 7) + '…' : s);
          for (let i = 0; i < n; i++) {
            H.text(ctx, cut(toks[i]), ml - 4, mt + i * cs + cs / 2 + 3, { align: 'right', size: fs, color: i === sel ? H.colors.accent2 : H.colors.muted });
            ctx.save(); ctx.translate(ml + i * cs + cs / 2 + 3, mt - 4); ctx.rotate(-Math.PI / 3);
            H.text(ctx, cut(toks[i]), 0, 0, { size: fs, color: H.colors.muted }); ctx.restore();
            for (let j = 0; j < n; j++) {
              ctx.fillStyle = H.heat(Math.sqrt(A[i][j]));
              ctx.fillRect(ml + j * cs, mt + i * cs, cs - 1, cs - 1);
            }
          }
          ctx.strokeStyle = H.colors.accent2; ctx.lineWidth = 2;
          ctx.strokeRect(ml - 1, mt + sel * cs - 1, n * cs + 1, cs + 1);
        };
        function hit(c, e, withRight) {
          const p = c.pos(e);
          if (c === cv) {
            let best = -1, bd = 1e9;
            toks.forEach((t, i) => { const d = Math.abs(rowY(i, c.height) - 4 - p.y); if (d < bd) { bd = d; best = i; } });
            return best;
          }
          const n = toks.length, ml = c.width < 420 ? 58 : 80, mt = 58;
          const cs = Math.max(6, Math.min((c.width - ml - 8) / n, (c.height - mt - 6) / n));
          const i = Math.floor((p.y - mt) / cs);
          return i >= 0 && i < n ? i : -1;
        }
        [cv, hm].forEach((c) => {
          const go = (e) => { const i = hit(c, e); if (i >= 0 && i !== sel) { sel = i; draw(); } };
          c.canvas.addEventListener('pointermove', go);
          c.canvas.addEventListener('pointerdown', go);
        });
        function draw() {
          if (toks.length) {
            const top = A[sel].map((v, j) => [v, j]).filter(([, j]) => j !== sel).sort((a, b) => b[0] - a[0])[0];
            info.set(`<b>${heads[head]}</b>: ${headInfo[head]}<br>"<b style="color:var(--accent-2)">${H.escape(toks[sel])}</b>" keeps ${Math.round(A[sel][sel] * 100)}% for itself` +
              (top ? ` and attends most to "<b style="color:var(--accent)">${H.escape(toks[top[1]])}</b>" (${Math.round(top[0] * 100)}%).` : '.'));
          } else info.set('');
          cv.redraw(); hm.redraw();
        }
        function compute() {
          A = toks.length ? attnScores(toks, head).map(softmax) : [];
          if (sel >= toks.length) sel = 0;
          draw();
        }
        function setSentence(s) {
          toks = (String(s).match(/[A-Za-z0-9']+/g) || []).slice(0, 12);
          const pi = toks.findIndex((t) => PRON.has(t.toLowerCase()));
          sel = pi >= 0 ? pi : 0;
          compute();
        }
        setSentence(presets[0]);

        /* ---- Panel B: positional encoding ---- */
        let d = 64, pos = 10;
        const P = 50;
        const pe = (p, k) => { const i = Math.floor(k / 2); const ang = p / Math.pow(10000, (2 * i) / d); return k % 2 ? Math.cos(ang) : Math.sin(ang); };
        const panelB = H.panel('2 · Positional encoding (sin / cos waves)');
        root.appendChild(panelB);
        const vecOut = H.output('');
        panelB.appendChild(H.controls(
          H.slider({ label: 'd_model (vector size)', min: 8, max: 128, step: 8, value: d, onInput: (v) => { d = v; drawPE(); } }),
          H.slider({ label: 'Highlight position', min: 0, max: P - 1, step: 1, value: pos, onInput: (v) => { pos = v; drawPE(); } }),
        ));
        const pc = H.canvas(panelB, { height: 260 });
        panelB.appendChild(vecOut);
        pc.onDraw = (ctx, w, h) => {
          const ml = 34, mt = 8, mb = 22;
          const cw = (w - ml - 6) / d, ch = (h - mt - mb) / P;
          for (let p = 0; p < P; p++) for (let k = 0; k < d; k++) {
            const v = pe(p, k);
            ctx.fillStyle = v >= 0 ? rgba(H.colors.accent, Math.abs(v)) : rgba(H.colors.accent2, Math.abs(v));
            ctx.fillRect(ml + k * cw, mt + p * ch, Math.ceil(cw), Math.ceil(ch));
          }
          ctx.strokeStyle = H.colors.text; ctx.lineWidth = 1.5;
          ctx.strokeRect(ml, mt + pos * ch, d * cw, ch);
          for (let p = 0; p < P; p += 10) H.text(ctx, String(p), ml - 4, mt + p * ch + 8, { align: 'right', size: 9, mono: true, color: H.colors.faint });
          H.text(ctx, 'dimension → (left = fast waves, right = slow waves)', ml, h - 6, { size: 10, color: H.colors.muted });
          ctx.save(); ctx.translate(10, mt + (h - mt - mb) / 2); ctx.rotate(-Math.PI / 2);
          H.text(ctx, 'position ↓', 0, 0, { size: 10, align: 'center', color: H.colors.muted }); ctx.restore();
        };
        function drawPE() {
          const first = Array.from({ length: Math.min(8, d) }, (_, k) => H.fmt(pe(pos, k), 2));
          vecOut.set(`Position <b>${pos}</b> → [${first.join(', ')}, …] (${d} numbers). <span style="color:var(--accent)">Teal = positive</span>, <span style="color:var(--accent-2)">amber = negative</span>. Every row is a unique pattern, and nearby positions look alike — so the model can tell "first word" from "tenth word".`);
          pc.redraw();
        }
        drawPE();
      },
    },
  };

  /* =====================================================================
     LESSON 4 — Transformer Variants
     ===================================================================== */
  const BERT_EX = [
    { s: 'The capital of France is [MASK] .', c: [['Paris', 0.86], ['Lyon', 0.04], ['Marseille', 0.03], ['Nice', 0.02], ['Toulouse', 0.01]] },
    { s: 'I drank a cup of [MASK] this morning .', c: [['coffee', 0.52], ['tea', 0.31], ['water', 0.07], ['milk', 0.05], ['juice', 0.02]] },
    { s: 'She opened the [MASK] to let fresh air in .', c: [['window', 0.78], ['door', 0.15], ['curtains', 0.03], ['gate', 0.01], ['box', 0.01]] },
  ];
  const GPT_EX = [
    { p: 'Once upon a time', steps: [[[' there', 0.62], [' a', 0.18], [' in', 0.11]], [[' was', 0.71], [' lived', 0.2], [' were', 0.05]], [[' a', 0.68], [' an', 0.15], [' one', 0.1]], [[' little', 0.34], [' young', 0.28], [' brave', 0.2]], [[' dragon', 0.41], [' girl', 0.33], [' robot', 0.12]], [[' who', 0.55], [' named', 0.3], ['.', 0.1]], [[' loved', 0.47], [' lived', 0.3], [' could', 0.15]], [[' books', 0.38], [' to', 0.31], [' music', 0.2]], [['.', 0.72], [' and', 0.2], ['!', 0.05]]] },
    { p: 'The best way to learn AI is', steps: [[[' to', 0.58], [' by', 0.3], [' with', 0.05]], [[' build', 0.4], [' start', 0.3], [' practice', 0.2]], [[' small', 0.45], [' real', 0.3], [' simple', 0.15]], [[' projects', 0.7], [' models', 0.15], [' apps', 0.1]], [[' every', 0.35], [' and', 0.3], ['.', 0.25]], [[' day', 0.8], [' week', 0.15], [' weekend', 0.03]], [['.', 0.85], ['!', 0.1], [',', 0.03]]] },
  ];
  const T5_EX = [
    { i: 'translate English to French: The house is wonderful.', o: 'La maison est merveilleuse.' },
    { i: 'translate English to German: Thank you very much.', o: 'Vielen Dank.' },
    { i: 'summarize: The city council met on Monday and voted to build a new public library downtown. It will open in 2026 and include a children\'s reading room.', o: 'Council approves new downtown library opening in 2026.' },
    { i: 'sst2 sentence: This movie was a total joy to watch!', o: 'positive' },
  ];

  function drawStack(H, ctx, o) {
    const { x0, x1, yT, yB, ins, outs, label, kind, t, col } = o;
    const n = ins.length, fs = (x1 - x0) / n < 52 ? 9 : 11;
    const xs = ins.map((_, i) => x0 + ((i + 0.5) * (x1 - x0)) / n);
    const bT = yT + 26, bB = yB - 26;
    ctx.fillStyle = rgba(col, 0.1); ctx.strokeStyle = rgba(col, 0.7); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x0, bT, x1 - x0, bB - bT, 10) : ctx.rect(x0, bT, x1 - x0, bB - bT); ctx.fill(); ctx.stroke();
    H.text(ctx, label, (x0 + x1) / 2, bB - 7, { align: 'center', size: 10, color: col });
    const cy = (bT + bB) / 2 + 4;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const mx = (xs[i] + xs[j]) / 2, my = cy - 10 - (j - i) * 7;
      ctx.beginPath(); ctx.moveTo(xs[i], cy); ctx.quadraticCurveTo(mx, my, xs[j], cy);
      ctx.strokeStyle = rgba(col, 0.25); ctx.lineWidth = 1; ctx.stroke();
      let u = (t * 0.6 + (i + j) * 0.13) % 1;
      if (kind === 'bi' && (i + j) % 2) u = 1 - u;
      const px = (1 - u) * (1 - u) * xs[i] + 2 * u * (1 - u) * mx + u * u * xs[j];
      const py = (1 - u) * (1 - u) * cy + 2 * u * (1 - u) * my + u * u * cy;
      H.dot(ctx, px, py, 2, col);
    }
    xs.forEach((x, i) => {
      H.dot(ctx, x, cy, 3.5, col);
      H.line(ctx, [[x, yB - 18], [x, bB]], H.colors.faint, 1);
      H.line(ctx, [[x, bT], [x, yT + 16]], H.colors.faint, 1);
      const u = (t + i * 0.17) % 1;
      H.dot(ctx, x, H.lerp(yB - 18, yT + 16, u), 2.5, H.colors.text);
      const cut = (s) => (s.length > 9 ? s.slice(0, 8) + '…' : s);
      H.text(ctx, cut(ins[i]), x, yB - 4, { align: 'center', size: fs, mono: true, color: ins[i].startsWith('[') ? H.colors.accent2 : H.colors.text });
      if (outs[i]) H.text(ctx, cut(outs[i]), x, yT + 10, { align: 'center', size: fs, mono: true, color: outs[i] === '·' ? H.colors.faint : H.colors.accent2 });
    });
    return xs;
  }

  const L4 = {
    id: 'nlp-variants',
    title: 'Transformer Variants',
    widget: {
      title: 'Interactive Lab: BERT vs GPT vs T5',
      description: 'Switch between the three architectures, watch the data flow, and run each model\'s signature task.',
      render(root, H) {
        let mode = 'bert', t = 0, stops = [];
        const stopAll = () => { stops.forEach((s) => s()); stops = []; };
        const seg = H.segmented({ label: 'Architecture', options: [{ value: 'bert', label: 'BERT (encoder)' }, { value: 'gpt', label: 'GPT (decoder)' }, { value: 't5', label: 'T5 (enc-dec)' }], value: mode, onChange: (v) => { mode = v; build(); } });
        const top = H.panel('Architecture & attention mask', H.controls(seg));
        root.appendChild(top);
        const arch = H.canvas(top, { height: 220 });
        const maskWrap = H.el('div');
        top.appendChild(maskWrap);
        const mc = H.canvas(maskWrap, { height: 150 });
        const archNote = H.output('');
        top.appendChild(archNote);
        const taskBox = H.el('div');
        root.appendChild(taskBox);

        arch.onDraw = (ctx, w, h) => {
          if (mode === 'bert') {
            drawStack(H, ctx, { x0: 12, x1: w - 12, yT: 6, yB: h - 6, ins: ['The', 'cat', '[MASK]', 'on', 'mat'], outs: ['·', '·', 'sat', '·', '·'], label: 'Encoder × 12 · bidirectional attention', kind: 'bi', t, col: H.colors.accent });
          } else if (mode === 'gpt') {
            const xs = drawStack(H, ctx, { x0: 12, x1: w - 46, yT: 6, yB: h - 6, ins: ['Once', 'upon', 'a', 'time'], outs: ['upon', 'a', 'time', 'there'], label: 'Decoder × N · causal (left→right) attention', kind: 'causal', t, col: H.colors.blue });
            const lx = xs[xs.length - 1];
            ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = H.colors.accent2; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(lx + 22, 12); ctx.bezierCurveTo(w - 4, 12, w - 4, h - 10, lx + 26, h - 10); ctx.stroke(); ctx.restore();
            H.text(ctx, 'append', w - 6, h / 2, { align: 'right', size: 9, color: H.colors.accent2 });
            H.text(ctx, '& repeat', w - 6, h / 2 + 11, { align: 'right', size: 9, color: H.colors.accent2 });
          } else {
            const mid = w / 2;
            drawStack(H, ctx, { x0: 8, x1: mid - 14, yT: 6, yB: h - 6, ins: ['translate', 'to Fr:', 'Hello'], outs: ['', '', ''], label: 'Encoder (reads all)', kind: 'bi', t, col: H.colors.accent });
            drawStack(H, ctx, { x0: mid + 14, x1: w - 8, yT: 6, yB: h - 6, ins: ['<s>', 'Bon'], outs: ['Bon', 'jour'], label: 'Decoder (writes)', kind: 'causal', t, col: H.colors.blue });
            const y = h / 2 - 4, u = t % 1;
            H.line(ctx, [[mid - 14, y], [mid + 14, y]], H.colors.accent2, 2);
            H.dot(ctx, H.lerp(mid - 14, mid + 14, u), y, 3, H.colors.accent2);
            H.text(ctx, 'cross-attn', mid, y - 8, { align: 'center', size: 9, color: H.colors.accent2 });
          }
        };
        function grid(ctx, x0, y0, sz, n, allow, title, col) {
          const cs = sz / n;
          H.text(ctx, title, x0 + sz / 2, y0 - 6, { align: 'center', size: 10, color: H.colors.muted });
          for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
            ctx.fillStyle = allow(i, j) ? rgba(col, 0.75) : 'rgba(255,255,255,0.05)';
            ctx.fillRect(x0 + j * cs, y0 + i * cs, cs - 2, cs - 2);
          }
        }
        mc.onDraw = (ctx, w, h) => {
          const sz = Math.min(110, h - 30), y0 = 22;
          if (mode === 't5') {
            const gap = Math.max(16, (w - 2 * sz) / 3);
            grid(ctx, gap, y0, sz, 6, () => true, 'encoder: all ↔ all', H.colors.accent);
            grid(ctx, gap * 2 + sz, y0, sz, 6, (i, j) => j <= i, 'decoder: causal', H.colors.blue);
          } else {
            const bi = mode === 'bert';
            grid(ctx, 16, y0, sz, 6, bi ? () => true : (i, j) => j <= i, bi ? 'bidirectional mask' : 'causal mask', bi ? H.colors.accent : H.colors.blue);
            const tx = 32 + sz;
            const lines = bi
              ? ['Row = token looking,', 'column = token seen.', 'Every token sees', 'every other token.']
              : ['Row = token looking,', 'column = token seen.', 'Token 3 sees 1–3 only:', 'no peeking at the future!'];
            lines.forEach((l, k) => H.text(ctx, l, tx, y0 + 18 + k * 18, { size: w < 360 ? 10 : 12, color: H.colors.text }));
          }
        };
        stops.length = 0;
        H.raf((dt) => { t += dt * 0.5; arch.redraw(); });

        function build() {
          stopAll();
          taskBox.innerHTML = '';
          mc.redraw();
          archNote.set({
            bert: '<b>Encoder-only.</b> Sees the whole sentence in both directions — perfect for <em>understanding</em> (classification, search, filling blanks). Used in Google Search.',
            gpt: '<b>Decoder-only.</b> Each token only sees earlier tokens (causal mask). Predicts the next token, appends it, repeats — perfect for <em>generation</em> (ChatGPT, Llama, Smart Compose).',
            t5: '<b>Encoder-decoder.</b> Encoder reads the full input; decoder writes the output while looking back via cross-attention — perfect for <em>transforming</em> text (translation, summarization, DeepL).',
          }[mode]);
          if (mode === 'bert') buildBert(); else if (mode === 'gpt') buildGpt(); else buildT5();
        }
        function buildBert() {
          let ex = 0;
          const sentOut = H.output('');
          const bars = H.bars([]);
          const show = (k) => {
            const e = BERT_EX[ex];
            const html = H.escape(e.s).replace('[MASK]', k == null ? '<b style="color:var(--accent-2)">[MASK]</b>' : `<b style="color:var(--good)">${e.c[0][0]}</b>`);
            sentOut.set(html);
          };
          const run = () => {
            stopAll(); show(null);
            const e = BERT_EX[ex]; let p = 0;
            stops.push(H.raf((dt) => {
              p = Math.min(1, p + dt * 1.6);
              bars.update(e.c.map(([wd, pr], i) => ({ label: wd, value: pr * p, display: `${Math.round(pr * p * 100)}%`, color: i === 0 ? 'var(--good)' : '' })));
              if (p >= 1) { show(1); return false; }
            }));
          };
          const sel = H.select({ label: 'Sentence', options: BERT_EX.map((e, i) => ({ value: String(i), label: e.s })), value: '0', onChange: (v) => { ex = +v; bars.update([]); show(null); } });
          taskBox.appendChild(H.panel('BERT task: fill in the [MASK]', H.controls(sel, H.button('Predict [MASK]', run, { variant: 'primary' })), sentOut, bars,
            H.note('BERT uses words on <b>both sides</b> of the blank. Probabilities are illustrative.')));
          show(null); run();
        }
        function buildGpt() {
          let ex = 0;
          const textOut = H.output('');
          const bars = H.bars([]);
          const stepInfo = H.el('div', { class: 'lab-label', style: { marginTop: '6px' } }, 'Next-token probabilities');
          const reset = () => { stopAll(); textOut.set(`<b>${H.escape(GPT_EX[ex].p)}</b><span style="color:var(--accent)">▌</span>`); bars.update([]); };
          const run = () => {
            reset();
            const e = GPT_EX[ex]; let k = 0, gen = '';
            const tick = () => {
              if (k >= e.steps.length) { stopAll(); textOut.set(`<b>${H.escape(e.p)}</b><span style="color:var(--accent)">${H.escape(gen)}</span>`); return; }
              const st = e.steps[k];
              bars.update(st.map(([tk, pr], i) => ({ label: `<code>${H.escape(tk.replace(' ', '␣'))}</code>`, value: pr, display: `${Math.round(pr * 100)}%`, color: i === 0 ? 'var(--accent)' : '' })));
              gen += st[0][0]; k++;
              textOut.set(`<b>${H.escape(e.p)}</b><span style="color:var(--accent)">${H.escape(gen)}</span><span style="color:var(--accent)">▌</span>`);
            };
            tick();
            stops.push(H.interval(tick, 750));
          };
          const sel = H.select({ label: 'Prompt', options: GPT_EX.map((e, i) => ({ value: String(i), label: e.p })), value: '0', onChange: (v) => { ex = +v; reset(); } });
          taskBox.appendChild(H.panel('GPT task: generate token by token', H.controls(sel, H.button('Generate', run, { variant: 'primary' }), H.button('Reset', reset)), textOut, stepInfo, bars,
            H.note('Here we always pick the most likely token (<b>greedy decoding</b>). Real chatbots often <em>sample</em> with a temperature for variety. Probabilities are illustrative.')));
          run();
        }
        function buildT5() {
          let ex = 0;
          const inOut = H.output('');
          const outOut = H.output('');
          const run = () => {
            stopAll();
            const e = T5_EX[ex];
            const colon = e.i.indexOf(':');
            inOut.set(`<span style="color:var(--accent-2)">${H.escape(e.i.slice(0, colon + 1))}</span>${H.escape(e.i.slice(colon + 1))}`);
            const parts = e.o.split(' '); let k = 0;
            outOut.set('<span style="color:var(--text-faint)">decoding…</span>');
            stops.push(H.interval(() => {
              k++;
              outOut.set(`<b style="color:var(--good)">${H.escape(parts.slice(0, k).join(' '))}</b>${k < parts.length ? '<span style="color:var(--accent)">▌</span>' : ''}`);
              if (k >= parts.length) stopAll();
            }, 420));
          };
          const sel = H.select({ label: 'Task', options: T5_EX.map((e, i) => ({ value: String(i), label: e.i.slice(0, e.i.indexOf(':')) })), value: '0', onChange: (v) => { ex = +v; run(); } });
          taskBox.appendChild(H.panel('T5 task: text-to-text', H.controls(sel, H.button('Run T5', run, { variant: 'primary' })),
            H.el('div', { class: 'lab-label' }, 'Input (prefix in amber tells T5 which task)'), inOut,
            H.el('div', { class: 'lab-label', style: { marginTop: '6px' } }, 'Output'), outOut,
            H.note('One model, many tasks — only the text prefix changes. Outputs shown are example results.')));
          run();
        }
        build();
      },
    },
  };

  Tutor.registerModule({
    id: 'nlp',
    num: '03',
    title: 'NLP & Transformers',
    short: 'NLP',
    tagline: 'Learn how machines read text — from tokens and embeddings to the Transformers behind ChatGPT, BERT and Google Translate.',
    hue: 38,
    lessons: [L1, L2, L3, L4],
  });
})();
