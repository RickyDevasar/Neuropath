/* Labs for module 01 Machine Learning. Lesson text lives in content/ml.json (served by the API). */
/* ==========================================================================
   NeuralPath — Module 01: Machine Learning
   Lessons: preprocessing, supervised, unsupervised, evaluation.
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- small local utilities (kept inside this closure) ---------- */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(rng) {
    let u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  const SERIES_RGB = ['46,230,197', '255,181,71', '90,169,255', '255,107,107', '74,222,128', '244,114,182', '226,232,240'];
  const rgba = (i, a) => `rgba(${SERIES_RGB[i % SERIES_RGB.length]},${a})`;
  const stack = (H, ...children) => H.el('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px', minWidth: '0' } }, ...children);
  const sigmoid = (z) => 1 / (1 + Math.exp(-z));

  /* Gaussian elimination with partial pivoting. Returns null if singular. */
  function solveLinear(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      if (Math.abs(M[piv][col]) < 1e-14) return null;
      [M[col], M[piv]] = [M[piv], M[col]];
      for (let r = col + 1; r < n; r++) {
        const f = M[r][col] / M[col][col];
        for (let k = col; k <= n; k++) M[r][k] -= f * M[col][k];
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = M[r][n];
      for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
      x[r] = s / M[r][r];
    }
    return x;
  }

  /* =======================================================================
     LESSON 1 — Data Preprocessing & Feature Engineering
     ======================================================================= */
  const lessonPreprocessing = {
    id: 'ml-preprocessing',
    title: 'Data Preprocessing & Feature Engineering',
    widget: {
      title: 'Interactive Lab: Clean & Scale a Housing Dataset',
      description: 'Edit the numbers (leave blanks for missing), pick an imputation strategy and a scaler, and watch the table and number lines change.',
      render(root, H) {
        const C = H.colors;
        const DEFAULT_SIZE = '850, 1200, , 1500, 1650, ?, 2000, 4800';
        const DEFAULT_AGE = '5, 12, 30, , 8, 45, 20, 3';
        let impute = 'mean';
        let scale = 'none';
        let P = null; // last processed result

        const parseList = (s) => {
          if (!s || !s.trim()) return [];
          return s.split(',').map((t) => {
            t = t.trim();
            if (t === '' || t === '?' || /^(nan|na|null|none)$/i.test(t)) return null;
            const v = Number(t);
            return Number.isFinite(v) ? v : null;
          });
        };
        const known = (arr) => arr.filter((v) => v !== null);
        const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
        const median = (a) => {
          const s = [...a].sort((x, y) => x - y);
          const m = s.length >> 1;
          return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
        };
        const std = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };
        const fmtRaw = (v) => (Number.isFinite(v) ? Number(v.toFixed(1)).toLocaleString('en-US') : '—');
        const fmtOut = (v) => (scale === 'none' ? fmtRaw(v) : H.fmt(v, 2));

        const sizeIn = H.input({ label: 'House size (sq ft) — blank or ? = missing', value: DEFAULT_SIZE, onInput: () => update() });
        const ageIn = H.input({ label: 'House age (years)', value: DEFAULT_AGE, onInput: () => update() });
        const impSeg = H.segmented({
          label: 'Missing values',
          options: [{ value: 'drop', label: 'Drop rows' }, { value: 'mean', label: 'Mean' }, { value: 'median', label: 'Median' }],
          value: impute, onChange: (v) => { impute = v; update(); },
        });
        const scaleSeg = H.segmented({
          label: 'Scaling',
          options: [{ value: 'none', label: 'None' }, { value: 'standard', label: 'Standardize' }, { value: 'minmax', label: 'Min-Max' }],
          value: scale, onChange: (v) => { scale = v; update(); },
        });
        const resetBtn = H.button('Reset data', () => { sizeIn.setValue(DEFAULT_SIZE); ageIn.setValue(DEFAULT_AGE); update(); });

        const stats = H.stats([
          { key: 'rows', label: 'Rows used' },
          { key: 'sfill', label: 'Size fill' },
          { key: 'afill', label: 'Age fill' },
          { key: 'ratio', label: 'Range ratio' },
        ]);
        const table = H.table(['House', 'Size', 'Size → model', 'Age', 'Age → model'], []);
        const explain = H.output();

        const linePanel = H.panel('Both features on one number line');
        const legend = H.note(`<span style="color:var(--accent)">●</span> size &nbsp; <span style="color:var(--blue)">●</span> age &nbsp; <span style="color:var(--accent-2)">◯</span> = filled-in value`);
        linePanel.appendChild(legend);
        const c = H.canvas(linePanel, { height: 210 });

        root.appendChild(stack(H,
          H.controls(sizeIn, ageIn),
          H.controls(impSeg, scaleSeg, resetBtn),
          stats,
          H.grid2(H.panel('Transformed table', table), linePanel),
          explain,
          buildEncodingDemo(H),
        ));

        function process() {
          const s = parseList(sizeIn.getValue());
          const a = parseList(ageIn.getValue());
          const n = Math.max(s.length, a.length);
          const rows = [];
          for (let i = 0; i < n; i++) rows.push({ i, s: s[i] ?? null, a: a[i] ?? null });
          const kS = known(rows.map((r) => r.s));
          const kA = known(rows.map((r) => r.a));
          let fillS = null, fillA = null;
          if (impute !== 'drop') {
            fillS = kS.length ? (impute === 'mean' ? mean(kS) : median(kS)) : 0;
            fillA = kA.length ? (impute === 'mean' ? mean(kA) : median(kA)) : 0;
          }
          rows.forEach((r) => {
            r.dropped = impute === 'drop' && (r.s === null || r.a === null);
            r.sFilled = r.s === null && !r.dropped;
            r.aFilled = r.a === null && !r.dropped;
            r.s2 = r.s === null ? fillS : r.s;
            r.a2 = r.a === null ? fillA : r.a;
          });
          const kept = rows.filter((r) => !r.dropped);
          const makeScaler = (vals) => {
            if (!vals.length || scale === 'none') return { f: (v) => v, desc: '' };
            if (scale === 'standard') {
              const m = mean(vals), sd = std(vals);
              return { f: (v) => (sd > 0 ? (v - m) / sd : 0), desc: `μ = ${fmtRaw(m)}, σ = ${fmtRaw(sd)}` };
            }
            const lo = Math.min(...vals), hi = Math.max(...vals);
            return { f: (v) => (hi > lo ? (v - lo) / (hi - lo) : 0), desc: `min = ${fmtRaw(lo)}, max = ${fmtRaw(hi)}` };
          };
          const scS = makeScaler(kept.map((r) => r.s2));
          const scA = makeScaler(kept.map((r) => r.a2));
          kept.forEach((r) => { r.s3 = scS.f(r.s2); r.a3 = scA.f(r.a2); });
          return { rows, kept, kS, kA, fillS, fillA, scS, scA };
        }

        function update() {
          P = process();
          const { rows, kept, kS, kA, fillS, fillA, scS, scA } = P;
          const miss = '<span style="color:var(--danger)">missing</span>';
          const faint = (t) => `<span style="color:var(--text-faint);text-decoration:line-through">${t}</span>`;
          const hl = (t) => `<b style="color:var(--accent-2)">${t}</b>`;
          table.update(rows.length ? rows.map((r) => {
            if (r.dropped) {
              return [faint(`#${r.i + 1}`), r.s === null ? miss : faint(fmtRaw(r.s)), '<span style="color:var(--text-faint)">dropped</span>',
                r.a === null ? miss : faint(fmtRaw(r.a)), '<span style="color:var(--text-faint)">dropped</span>'];
            }
            return [`#${r.i + 1}`,
              r.s === null ? miss : fmtRaw(r.s), r.sFilled ? hl(fmtOut(r.s3)) : fmtOut(r.s3),
              r.a === null ? miss : fmtRaw(r.a), r.aFilled ? hl(fmtOut(r.a3)) : fmtOut(r.a3)];
          }) : [['—', 'Type some numbers above', '', '', '']]);

          stats.set('rows', `${kept.length} / ${rows.length}`);
          stats.setTone('rows', rows.length && kept.length < rows.length ? 'warn' : '');
          stats.set('sfill', impute === 'drop' ? '—' : fmtRaw(fillS));
          stats.set('afill', impute === 'drop' ? '—' : fmtRaw(fillA));
          const range = (vals) => (vals.length ? Math.max(...vals) - Math.min(...vals) : NaN);
          const rS = range(kept.map((r) => r.s3)), rA = range(kept.map((r) => r.a3));
          const ratio = rA > 0 ? rS / rA : NaN;
          stats.set('ratio', Number.isFinite(ratio) ? `${ratio >= 10 ? Math.round(ratio) : H.fmt(ratio, 1)}×` : '—');
          stats.setTone('ratio', !Number.isFinite(ratio) ? '' : ratio > 5 || ratio < 0.2 ? 'bad' : 'good');

          // explanation
          const parts = [];
          if (!rows.length) parts.push('Type comma-separated numbers into the boxes above.');
          else if (impute === 'drop') {
            const lost = rows.length - kept.length;
            parts.push(`<b>Drop rows:</b> removed ${lost} of ${rows.length} houses (${Math.round((lost / rows.length) * 100)}% of the data). Simple, but wasteful — each dropped row also threw away its <em>other</em> good values.`);
          } else if (kS.length) {
            const mS = mean(kS), mdS = median(kS);
            parts.push(`<b>${impute === 'mean' ? 'Mean' : 'Median'} imputation:</b> blanks in size become <b>${fmtRaw(fillS)}</b>, blanks in age become <b>${fmtRaw(fillA)}</b>. ` +
              (Math.abs(mS - mdS) > 0.1 * Math.abs(mdS || 1)
                ? `Note: size mean is ${fmtRaw(mS)} but median is ${fmtRaw(mdS)} — a big outlier pulls the mean. Median is more robust.`
                : `Mean (${fmtRaw(mS)}) and median (${fmtRaw(mdS)}) of size are close, so either is fine here.`));
          } else parts.push('A column has no known values — filled with 0 just so the demo keeps running.');
          if (kept.length) {
            if (scale === 'none') parts.push(`<b>No scaling:</b> size spans about ${Number.isFinite(ratio) ? Math.round(ratio) : '?'}× the range of age. A distance-based model (KNN, K-Means, SVM) would treat size as far more important just because its numbers are bigger.`);
            else if (scale === 'standard') parts.push(`<b>Standardize</b> z = (x − μ) / σ. Size: ${scS.desc}. Age: ${scA.desc}. Both columns now have mean 0 and spread 1 — a fair fight.`);
            else parts.push(`<b>Min-Max</b> x' = (x − min) / (max − min). Size: ${scS.desc}. Age: ${scA.desc}. Everything now sits in [0, 1] — but see how an outlier squeezes the other values toward 0.`);
          }
          parts.push('<span style="color:var(--text-faint)">In a real project, μ/σ/min/max and fill values are learned from the training set only.</span>');
          explain.set(parts.join('<br>'));
          c.redraw();
        }

        function track(ctx, w, y, title, sVals, aVals, scaled) {
          const all = [...sVals, ...aVals].map((o) => o.v).filter(Number.isFinite);
          if (!all.length) return;
          let lo = Math.min(...all), hi = Math.max(...all);
          if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
          const span = hi - lo;
          lo -= span * 0.04; hi += span * 0.04;
          const L = 14, R = w - 14;
          const X = (v) => L + ((v - lo) / (hi - lo)) * (R - L);
          H.text(ctx, title, L, y - 42, { size: 11, color: C.muted, mono: true });
          ctx.strokeStyle = 'rgba(255,255,255,0.25)';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke();
          const nt = w < 420 ? 3 : 5;
          for (let k = 0; k <= nt; k++) {
            const v = lo + ((hi - lo) * k) / nt;
            const px = X(v);
            ctx.beginPath(); ctx.moveTo(px, y - 3); ctx.lineTo(px, y + 3); ctx.stroke();
            const lab = scaled ? v.toFixed(2) : (Math.abs(hi - lo) >= 20 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1));
            H.text(ctx, lab, H.clamp(px, L + 12, R - 12), y + 16, { size: 10, color: C.faint, align: 'center', mono: true });
          }
          const drawSet = (vals, yy, color) => vals.forEach((o) => {
            if (!Number.isFinite(o.v)) return;
            ctx.globalAlpha = 0.9;
            H.dot(ctx, X(o.v), yy, 5, color, o.f ? C.accent2 : null);
            if (o.f) { ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(X(o.v), yy, 8, 0, Math.PI * 2); ctx.strokeStyle = C.accent2; ctx.lineWidth = 1.5; ctx.stroke(); }
            ctx.globalAlpha = 1;
          });
          drawSet(sVals, y - 24, C.accent);
          drawSet(aVals, y - 10, C.blue);
        }

        c.onDraw = (ctx, w, h) => {
          if (!P || !P.kept.length) {
            H.text(ctx, 'No complete rows to show — add some numbers.', w / 2, h / 2, { align: 'center', color: C.muted });
            return;
          }
          const k = P.kept;
          track(ctx, w, 72, 'BEFORE SCALING (raw units)', k.map((r) => ({ v: r.s2, f: r.sFilled })), k.map((r) => ({ v: r.a2, f: r.aFilled })), false);
          const lbl = scale === 'none' ? 'AFTER: no scaling (same as before)' : scale === 'standard' ? 'AFTER: standardized (z-scores)' : 'AFTER: min-max (0 to 1)';
          track(ctx, w, 176, lbl, k.map((r) => ({ v: r.s3, f: r.sFilled })), k.map((r) => ({ v: r.a3, f: r.aFilled })), scale !== 'none');
        };

        update();
      },
    },
  };

  /* Mini encoding demo used inside lesson 1's widget */
  function buildEncodingDemo(H) {
    const data = [
      ['Austin', 420], ['Boston', 780], ['Denver', 510], ['Austin', 380],
      ['Boston', 820], ['Denver', 530], ['Austin', 400],
    ];
    const cities = ['Austin', 'Boston', 'Denver'];
    const means = {};
    cities.forEach((c) => {
      const v = data.filter((d) => d[0] === c).map((d) => d[1]);
      means[c] = v.reduce((s, x) => s + x, 0) / v.length;
    });
    let mode = 'onehot';
    const table = H.table([], []);
    const note = H.note('');
    const seg = H.segmented({
      label: 'Encode the "city" column',
      options: [{ value: 'onehot', label: 'One-hot' }, { value: 'ordinal', label: 'Ordinal' }, { value: 'target', label: 'Target' }],
      value: mode, onChange: (v) => { mode = v; draw(); },
    });
    const hot = (on) => (on ? '<b style="color:var(--accent)">1</b>' : '<span style="color:var(--text-faint)">0</span>');
    function draw() {
      if (mode === 'onehot') {
        table.update(data.map((d) => [d[0], ...cities.map((c) => hot(d[0] === c)), `$${d[1]}k`]), ['City', 'is_Austin', 'is_Boston', 'is_Denver', 'Price']);
        note.innerHTML = 'Each city gets its own 0/1 column. No fake order — but 1,000 cities would mean 1,000 columns.';
      } else if (mode === 'ordinal') {
        table.update(data.map((d) => [d[0], `<b style="color:var(--accent)">${cities.indexOf(d[0])}</b>`, `$${d[1]}k`]), ['City', 'city_code', 'Price']);
        note.innerHTML = '<span style="color:var(--accent-2)">⚠</span> Compact, but a linear model now thinks Denver (2) &gt; Boston (1) &gt; Austin (0). Save ordinal codes for truly ordered values like S &lt; M &lt; L.';
      } else {
        table.update(data.map((d) => [d[0], `<b style="color:var(--accent)">${Math.round(means[d[0]])}</b>`, `$${d[1]}k`]), ['City', 'city_avg_price', 'Price']);
        note.innerHTML = `Austin → mean(420, 380, 400) = 400. One numeric column that carries real signal. Compute it on <b>training rows only</b> (with smoothing / cross-fitting) or the model is peeking at the answers.`;
      }
    }
    draw();
    return H.panel('Mini lab: encoding categories', seg, table, note);
  }

  /* =======================================================================
     LESSON 2 — Supervised Learning Algorithms
     ======================================================================= */
  const lessonSupervised = {
    id: 'ml-supervised',
    title: 'Supervised Learning Algorithms',
    widget: {
      title: 'Interactive Lab: Fit a Line, Draw a Boundary',
      description: 'Click/tap the plot to add points. Regression fits the best line live; Classification trains logistic regression by gradient descent.',
      render(root, H) {
        const C = H.colors;
        let mode = 'reg';
        let cls = 0;
        let reg = [];
        let clf = [];
        let W = [0, 0, 0]; // w_x, w_y, bias (on normalized coords)
        let epochs = 0, loss = NaN, training = false;
        let hover = null;
        let ax = null;
        const LAMBDA = 0.002, LR = 0.8, MAX_EPOCHS = 3000;

        function sampleReg() {
          reg = [];
          for (let i = 0; i < 12; i++) {
            const x = H.rand(0.7, 9.3);
            reg.push({ x, y: H.clamp(0.7 * x + 1.6 + H.randn() * 0.9, 0.2, 9.8) });
          }
        }
        function sampleClf() {
          clf = [];
          for (let i = 0; i < 14; i++) clf.push({ x: H.clamp(3.2 + H.randn() * 1.3, 0.3, 9.7), y: H.clamp(3.2 + H.randn() * 1.3, 0.3, 9.7), c: 0 });
          for (let i = 0; i < 14; i++) clf.push({ x: H.clamp(6.8 + H.randn() * 1.3, 0.3, 9.7), y: H.clamp(6.6 + H.randn() * 1.3, 0.3, 9.7), c: 1 });
        }
        sampleReg(); sampleClf();

        const modeSeg = H.segmented({
          label: 'Mode', value: mode,
          options: [{ value: 'reg', label: 'Regression' }, { value: 'clf', label: 'Classification' }],
          onChange: (v) => { mode = v; sync(); },
        });
        const clsSeg = H.segmented({
          label: 'Tap adds', value: 0,
          options: [{ value: 0, label: '● Class A' }, { value: 1, label: '● Class B' }],
          onChange: (v) => { cls = Number(v); },
        });
        const sampleBtn = H.button('Sample data', () => { if (mode === 'reg') sampleReg(); else { sampleClf(); restart(true); } refresh(); });
        const undoBtn = H.button('Undo', () => { (mode === 'reg' ? reg : clf).pop(); if (mode === 'clf') restart(false); refresh(); });
        const clearBtn = H.button('Clear', () => { if (mode === 'reg') reg = []; else { clf = []; restart(true); } refresh(); }, { variant: 'danger' });
        const retrainBtn = H.button('Retrain from scratch', () => { restart(true); refresh(); }, { variant: 'primary' });

        const regStats = H.stats([
          { key: 'n', label: 'Points' }, { key: 'm', label: 'Slope' }, { key: 'b', label: 'Intercept' }, { key: 'mse', label: 'MSE' }, { key: 'r2', label: 'R²' },
        ]);
        const clfStats = H.stats([
          { key: 'n', label: 'Points' }, { key: 'ep', label: 'Epochs' }, { key: 'loss', label: 'Log-loss' }, { key: 'acc', label: 'Accuracy' },
        ]);
        const out = H.output();
        const holder = H.el('div', { style: { minWidth: '0' } });
        const c = H.canvas(holder, { height: 330 });
        c.canvas.style.touchAction = 'manipulation';
        c.canvas.style.cursor = 'crosshair';

        root.appendChild(stack(H,
          H.controls(modeSeg, clsSeg),
          H.row(sampleBtn, undoBtn, clearBtn, retrainBtn),
          holder,
          regStats, clfStats, out,
        ));

        /* ---- regression math ---- */
        function fitLine(pts) {
          const n = pts.length;
          if (n < 2) return null;
          const mx = pts.reduce((s, p) => s + p.x, 0) / n;
          const my = pts.reduce((s, p) => s + p.y, 0) / n;
          let sxx = 0, sxy = 0, syy = 0;
          pts.forEach((p) => { sxx += (p.x - mx) ** 2; sxy += (p.x - mx) * (p.y - my); syy += (p.y - my) ** 2; });
          if (sxx < 1e-9) return null;
          const m = sxy / sxx, b = my - m * mx;
          let sse = 0;
          pts.forEach((p) => { sse += (p.y - (m * p.x + b)) ** 2; });
          return { m, b, mse: sse / n, r2: syy > 1e-12 ? 1 - sse / syy : NaN };
        }

        /* ---- logistic regression on normalized coords u,v in [-1,1] ---- */
        const nu = (x) => (x - 5) / 5;
        const prob = (x, y) => sigmoid(W[0] * nu(x) + W[1] * nu(y) + W[2]);
        const bothClasses = () => clf.some((p) => p.c === 0) && clf.some((p) => p.c === 1);
        function gdStep() {
          const n = clf.length;
          let g0 = 0, g1 = 0, gb = 0, L = 0;
          for (const p of clf) {
            const u = nu(p.x), v = nu(p.y);
            const s = sigmoid(W[0] * u + W[1] * v + W[2]);
            const e = s - p.c;
            g0 += e * u; g1 += e * v; gb += e;
            L -= p.c * Math.log(s + 1e-12) + (1 - p.c) * Math.log(1 - s + 1e-12);
          }
          g0 = g0 / n + LAMBDA * W[0];
          g1 = g1 / n + LAMBDA * W[1];
          gb /= n;
          W[0] -= LR * g0; W[1] -= LR * g1; W[2] -= LR * gb;
          loss = L / n;
          epochs++;
          return Math.hypot(g0, g1, gb);
        }
        function restart(fromScratch) {
          if (fromScratch) W = [0, 0, 0];
          epochs = 0;
          loss = NaN;
          if (!clf.length || !bothClasses()) { training = false; return; }
          if (training) return;
          training = true;
          H.raf(() => {
            if (mode !== 'clf' || !clf.length || !bothClasses()) { training = false; refresh(); return false; }
            let g = 1;
            for (let i = 0; i < (fromScratch ? 6 : 25); i++) g = gdStep();
            refresh();
            if (epochs >= MAX_EPOCHS || g < 1e-5) { training = false; refresh(); return false; }
            return true;
          });
        }

        function sync() {
          const isClf = mode === 'clf';
          clsSeg.style.display = isClf ? '' : 'none';
          retrainBtn.style.display = isClf ? '' : 'none';
          regStats.style.display = isClf ? 'none' : '';
          clfStats.style.display = isClf ? '' : 'none';
          if (isClf) restart(false);
          refresh();
        }

        function refresh() {
          if (mode === 'reg') {
            const f = fitLine(reg);
            regStats.set('n', reg.length);
            regStats.set('m', f ? H.fmt(f.m, 2) : '—');
            regStats.set('b', f ? H.fmt(f.b, 2) : '—');
            regStats.set('mse', f ? H.fmt(f.mse, 3) : '—');
            regStats.set('r2', f ? H.fmt(f.r2, 2) : '—');
            regStats.setTone('r2', f && Number.isFinite(f.r2) ? (f.r2 > 0.7 ? 'good' : f.r2 > 0.3 ? 'warn' : 'bad') : '');
            out.set(f
              ? `<b>ŷ = ${H.fmt(f.m, 2)}·x ${f.b >= 0 ? '+' : '−'} ${H.fmt(Math.abs(f.b), 2)}</b> &nbsp;— the red dashes are the errors (residuals). Least squares picks the line that makes the average of their <em>squares</em> (MSE) as small as possible. Try adding one far-away point: see how much it drags the line (outliers matter a lot when errors are squared).`
              : 'Add at least <b>2 points</b> with different x values to fit a line.');
          } else {
            const both = bothClasses();
            let correct = 0;
            if (both) clf.forEach((p) => { if ((prob(p.x, p.y) >= 0.5 ? 1 : 0) === p.c) correct++; });
            clfStats.set('n', clf.length);
            clfStats.set('ep', epochs);
            clfStats.set('loss', both ? H.fmt(loss, 3) : '—');
            clfStats.set('acc', both ? `${Math.round((correct / clf.length) * 100)}%` : '—');
            clfStats.setTone('acc', both ? (correct / clf.length > 0.9 ? 'good' : 'warn') : '');
            let msg = both
              ? `${training ? '<b>Training…</b> ' : ''}Colour shows <b>P(Class B)</b>: amber = likely B, teal = likely A. The dashed line is where P = 0.5 (the decision boundary). Each epoch nudges the weights downhill on the log-loss.`
              : 'Add points of <b>both</b> classes (switch “Tap adds”) to train the classifier.';
            if (both && hover) msg += `<br>At cursor: <b>P(Class B) = ${H.fmt(prob(hover.x, hover.y), 2)}</b>`;
            out.set(msg);
          }
          c.redraw();
        }

        c.onDraw = (ctx, w, h) => {
          const opts = { xmin: 0, xmax: 10, ymin: 0, ymax: 10, pad: 30, ticks: 5 };
          ax = H.axes(ctx, w, h, Object.assign({}, opts, { draw: false }));
          const x0 = ax.x(0), x1 = ax.x(10), y0 = ax.y(0), y1 = ax.y(10);
          if (mode === 'clf' && bothClasses()) {
            const cell = w < 480 ? 7 : 9;
            for (let px = x0; px < x1; px += cell) {
              for (let py = y1; py < y0; py += cell) {
                const p = prob(ax.ix(px + cell / 2), ax.iy(py + cell / 2));
                ctx.fillStyle = p >= 0.5 ? rgba(1, (p - 0.5) * 0.55) : rgba(0, (0.5 - p) * 0.55);
                ctx.fillRect(px, py, Math.min(cell, x1 - px), Math.min(cell, y0 - py));
              }
            }
          }
          H.axes(ctx, w, h, Object.assign({}, opts, { xlabel: mode === 'reg' ? 'x (e.g. size)' : 'feature 1', ylabel: mode === 'reg' ? 'y (e.g. price)' : 'feature 2' }));
          ctx.save();
          ctx.beginPath(); ctx.rect(x0, y1, x1 - x0, y0 - y1); ctx.clip();
          if (mode === 'reg') {
            const f = fitLine(reg);
            if (f) {
              reg.forEach((p) => H.line(ctx, [[ax.x(p.x), ax.y(p.y)], [ax.x(p.x), ax.y(f.m * p.x + f.b)]], rgba(3, 0.75), 1.5, [4, 3]));
              H.line(ctx, [[ax.x(0), ax.y(f.b)], [ax.x(10), ax.y(f.m * 10 + f.b)]], C.accent, 2.5);
            }
            reg.forEach((p) => H.dot(ctx, ax.x(p.x), ax.y(p.y), 5.5, C.accent2, 'rgba(0,0,0,0.5)'));
          } else {
            if (bothClasses()) {
              // decision boundary: W0*u + W1*v + W2 = 0
              const pts = [];
              if (Math.abs(W[1]) > Math.abs(W[0]) && Math.abs(W[1]) > 1e-9) {
                for (const x of [0, 10]) { const u = nu(x); const v = -(W[0] * u + W[2]) / W[1]; pts.push([ax.x(x), ax.y(v * 5 + 5)]); }
              } else if (Math.abs(W[0]) > 1e-9) {
                for (const y of [0, 10]) { const v = nu(y); const u = -(W[1] * v + W[2]) / W[0]; pts.push([ax.x(u * 5 + 5), ax.y(y)]); }
              }
              if (pts.length === 2) H.line(ctx, pts, 'rgba(255,255,255,0.85)', 2, [6, 5]);
            }
            clf.forEach((p) => {
              const wrong = bothClasses() && (prob(p.x, p.y) >= 0.5 ? 1 : 0) !== p.c;
              H.dot(ctx, ax.x(p.x), ax.y(p.y), 5.5, p.c ? C.accent2 : C.accent, wrong ? C.danger : 'rgba(0,0,0,0.55)');
            });
          }
          ctx.restore();
          const empty = mode === 'reg' ? !reg.length : !clf.length;
          if (empty) H.text(ctx, 'Tap anywhere to add points', (x0 + x1) / 2, (y0 + y1) / 2, { align: 'center', color: C.muted, size: 13 });
        };

        const toData = (e) => {
          if (!ax) return null;
          const p = c.pos(e);
          const x = ax.ix(p.x), y = ax.iy(p.y);
          return x >= 0 && x <= 10 && y >= 0 && y <= 10 ? { x, y } : null;
        };
        c.canvas.addEventListener('pointerdown', (e) => {
          const d = toData(e);
          if (!d) return;
          if (mode === 'reg') reg.push(d);
          else { clf.push({ x: d.x, y: d.y, c: cls }); restart(false); }
          refresh();
        });
        c.canvas.addEventListener('pointermove', (e) => {
          if (mode !== 'clf') return;
          hover = toData(e);
          if (!training) refresh();
        });
        c.canvas.addEventListener('pointerleave', () => { hover = null; if (mode === 'clf' && !training) refresh(); });

        sync();
      },
    },
  };

  /* =======================================================================
     LESSON 3 — Unsupervised Learning
     ======================================================================= */
  const lessonUnsupervised = {
    id: 'ml-unsupervised',
    title: 'Unsupervised Learning',
    widget: {
      title: 'Interactive Lab: Clustering & PCA Playground',
      description: 'Step through K-Means, tune DBSCAN’s eps and minPts, or reveal the principal axes. Tap the plot to add points.',
      render(root, H) {
        const C = H.colors;
        const DW = 14, DH = 10;
        let pts = [];
        let mode = 'kmeans';
        let shape = 'blobs';
        // k-means state
        let K = 3, cents = [], trails = [], assign = null, prevAssign = null, phase = 'assign', iter = 0, converged = false, anim = null, runStop = null;
        // dbscan
        let eps = 0.8, minPts = 4, db = null, hoverIdx = -1;
        // pca
        let project = false;
        let map = null;

        /* ---- data generation ---- */
        function genData() {
          const out = [];
          const clampP = (x, y) => out.push({ x: H.clamp(x, 0.2, DW - 0.2), y: H.clamp(y, 0.2, DH - 0.2) });
          if (shape === 'blobs') {
            const k = 3 + Math.floor(Math.random() * 2);
            const centers = [];
            let guard = 0;
            while (centers.length < k && guard++ < 500) {
              const cx = H.rand(2, DW - 2), cy = H.rand(2, DH - 2);
              if (centers.every((c) => Math.hypot(c[0] - cx, c[1] - cy) > 3.4)) centers.push([cx, cy]);
            }
            centers.forEach(([cx, cy]) => {
              const sd = H.rand(0.5, 0.8), n = 28 + Math.floor(Math.random() * 10);
              for (let i = 0; i < n; i++) clampP(cx + H.randn() * sd, cy + H.randn() * sd);
            });
          } else if (shape === 'moons') {
            for (let i = 0; i < 70; i++) {
              const t = Math.random() * Math.PI;
              clampP(7 + (Math.cos(t) - 0.5) * 3.6 + H.randn() * 0.22, 5 + (Math.sin(t) - 0.25) * 3.6 + H.randn() * 0.22);
              const t2 = Math.random() * Math.PI;
              clampP(7 + (1 - Math.cos(t2) - 0.5) * 3.6 + H.randn() * 0.22, 5 + (0.5 - Math.sin(t2) - 0.25) * 3.6 + H.randn() * 0.22);
            }
          } else if (shape === 'rings') {
            for (let i = 0; i < 50; i++) { const a = Math.random() * 2 * Math.PI, r = 1.1 + H.randn() * 0.15; clampP(7 + r * Math.cos(a), 5 + r * Math.sin(a)); }
            for (let i = 0; i < 100; i++) { const a = Math.random() * 2 * Math.PI, r = 3.7 + H.randn() * 0.18; clampP(7 + r * Math.cos(a), 5 + r * Math.sin(a)); }
          } else {
            const ang = H.rand(0.3, 0.8);
            for (let i = 0; i < 130; i++) {
              const t = H.randn() * 2.3, s = H.randn() * 0.6;
              clampP(7 + t * Math.cos(ang) - s * Math.sin(ang), 5 + t * Math.sin(ang) + s * Math.cos(ang));
            }
          }
          if (shape !== 'cloud') for (let i = 0; i < 6; i++) clampP(H.rand(0.5, DW - 0.5), H.rand(0.5, DH - 0.5));
          pts = out;
        }

        /* ---- K-Means ---- */
        function stopRun() { if (runStop) { runStop(); runStop = null; } runBtn.textContent = 'Run'; }
        function initCentroids() {
          stopRun();
          const idx = new Set();
          const k = Math.min(K, pts.length);
          while (idx.size < k) idx.add(Math.floor(Math.random() * pts.length));
          cents = [...idx].map((i) => ({ x: pts[i].x, y: pts[i].y }));
          trails = cents.map((c) => [{ x: c.x, y: c.y }]);
          assign = null; prevAssign = null; phase = 'assign'; iter = 0; converged = false; anim = null;
        }
        const nearest = (p) => {
          let best = 0, bd = Infinity;
          cents.forEach((c, j) => { const d = (p.x - c.x) ** 2 + (p.y - c.y) ** 2; if (d < bd) { bd = d; best = j; } });
          return best;
        };
        function inertia() {
          if (!assign) return NaN;
          return pts.reduce((s, p, i) => s + (p.x - cents[assign[i]].x) ** 2 + (p.y - cents[assign[i]].y) ** 2, 0);
        }
        function kStep() {
          if (converged || !cents.length) return;
          if (phase === 'assign') {
            prevAssign = assign;
            assign = pts.map(nearest);
            phase = 'update';
            if (prevAssign && prevAssign.length === assign.length && prevAssign.every((a, i) => a === assign[i])) { converged = true; phase = 'assign'; }
          } else {
            const from = cents.map((c) => ({ x: c.x, y: c.y }));
            const sums = cents.map(() => ({ x: 0, y: 0, n: 0 }));
            pts.forEach((p, i) => { const s = sums[assign[i]]; s.x += p.x; s.y += p.y; s.n++; });
            cents = cents.map((c, j) => (sums[j].n ? { x: sums[j].x / sums[j].n, y: sums[j].y / sums[j].n } : c));
            cents.forEach((c, j) => trails[j].push({ x: c.x, y: c.y }));
            iter++;
            phase = 'assign';
            anim = { from, t: 0 };
            H.raf((dt) => {
              if (!anim) return false;
              anim.t += dt / 0.35;
              if (anim.t >= 1) { anim = null; c.redraw(); return false; }
              c.redraw();
              return true;
            });
          }
          refresh();
        }

        /* ---- DBSCAN ---- */
        function runDbscan() {
          const n = pts.length, e2 = eps * eps;
          const nb = pts.map((p) => {
            const list = [];
            for (let j = 0; j < n; j++) if ((p.x - pts[j].x) ** 2 + (p.y - pts[j].y) ** 2 <= e2) list.push(j);
            return list;
          });
          const core = nb.map((l) => l.length >= minPts);
          const labels = new Array(n).fill(undefined);
          let cid = 0;
          for (let i = 0; i < n; i++) {
            if (labels[i] !== undefined) continue;
            if (!core[i]) { labels[i] = -1; continue; }
            labels[i] = cid;
            const queue = [...nb[i]];
            while (queue.length) {
              const j = queue.pop();
              if (labels[j] === -1) labels[j] = cid; // border point
              if (labels[j] !== undefined) continue;
              labels[j] = cid;
              if (core[j]) queue.push(...nb[j]);
            }
            cid++;
          }
          db = { labels, core, nb, clusters: cid };
        }

        /* ---- PCA (2x2 closed form) ---- */
        function pca() {
          const n = pts.length;
          if (n < 2) return null;
          const mx = pts.reduce((s, p) => s + p.x, 0) / n, my = pts.reduce((s, p) => s + p.y, 0) / n;
          let a = 0, b = 0, d = 0;
          pts.forEach((p) => { a += (p.x - mx) ** 2; b += (p.x - mx) * (p.y - my); d += (p.y - my) ** 2; });
          a /= n; b /= n; d /= n;
          const tr = a + d, det = a * d - b * b;
          const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
          const l1 = tr / 2 + disc, l2 = Math.max(0, tr / 2 - disc);
          let v1 = Math.abs(b) > 1e-12 ? [l1 - d, b] : (a >= d ? [1, 0] : [0, 1]);
          const nrm = Math.hypot(v1[0], v1[1]) || 1;
          v1 = [v1[0] / nrm, v1[1] / nrm];
          return { mx, my, l1, l2, v1, v2: [-v1[1], v1[0]], ratio: tr > 0 ? l1 / tr : NaN };
        }

        /* ---- UI ---- */
        const modeSeg = H.segmented({
          label: 'Algorithm', value: mode,
          options: [{ value: 'kmeans', label: 'K-Means' }, { value: 'dbscan', label: 'DBSCAN' }, { value: 'pca', label: 'PCA' }],
          onChange: (v) => { mode = v; stopRun(); sync(); },
        });
        const shapeSel = H.select({
          label: 'Data shape', value: shape,
          options: [{ value: 'blobs', label: 'Blobs' }, { value: 'moons', label: 'Two moons' }, { value: 'rings', label: 'Rings' }, { value: 'cloud', label: 'Stretched cloud' }],
          onChange: (v) => { shape = v; newData(); },
        });
        const newBtn = H.button('New data', () => newData());
        const kSlider = H.slider({ label: 'K (number of clusters)', min: 1, max: 7, step: 1, value: K, onInput: (v) => { K = v; initCentroids(); refresh(); } });
        const stepBtn = H.button('Step', () => { stopRun(); kStep(); }, { variant: 'primary' });
        const runBtn = H.button('Run', () => {
          if (runStop) { stopRun(); return; }
          if (converged) initCentroids();
          runBtn.textContent = 'Pause';
          runStop = H.interval(() => { kStep(); if (converged) { stopRun(); refresh(); } }, 480);
        });
        const restartBtn = H.button('New start', () => { initCentroids(); refresh(); });
        const epsSlider = H.slider({ label: 'eps (ε radius)', min: 0.2, max: 2.5, step: 0.05, value: eps, format: (v) => v.toFixed(2), onInput: (v) => { eps = v; runDbscan(); refresh(); } });
        const minSlider = H.slider({ label: 'minPts', min: 2, max: 12, step: 1, value: minPts, onInput: (v) => { minPts = v; runDbscan(); refresh(); } });
        const projToggle = H.toggle({ label: 'Project points onto PC1 (2D → 1D)', value: project, onChange: (v) => { project = v; refresh(); } });

        const kmCtl = H.controls(kSlider, H.row(stepBtn, runBtn, restartBtn));
        const dbCtl = H.controls(epsSlider, minSlider);
        const pcaCtl = H.controls(projToggle);
        const kmStats = H.stats([{ key: 'it', label: 'Iteration' }, { key: 'ph', label: 'Next step' }, { key: 'in', label: 'Inertia' }, { key: 'st', label: 'Status' }]);
        const dbStats = H.stats([{ key: 'cl', label: 'Clusters' }, { key: 'core', label: 'Core pts' }, { key: 'bd', label: 'Border pts' }, { key: 'noise', label: 'Noise pts' }]);
        const pcaStats = H.stats([{ key: 'p1', label: 'PC1 variance' }, { key: 'p2', label: 'PC2 variance' }, { key: 'n', label: 'Points' }]);
        const out = H.output();
        const holder = H.el('div', { style: { minWidth: '0' } });
        const c = H.canvas(holder, { height: 320 });
        c.canvas.style.touchAction = 'manipulation';

        root.appendChild(stack(H,
          H.controls(modeSeg, shapeSel, newBtn),
          kmCtl, dbCtl, pcaCtl,
          holder,
          kmStats, dbStats, pcaStats,
          out,
        ));

        function newData() {
          stopRun();
          genData();
          initCentroids();
          runDbscan();
          refresh();
        }

        function sync() {
          kmCtl.style.display = mode === 'kmeans' ? '' : 'none';
          kmStats.style.display = mode === 'kmeans' ? '' : 'none';
          dbCtl.style.display = mode === 'dbscan' ? '' : 'none';
          dbStats.style.display = mode === 'dbscan' ? '' : 'none';
          pcaCtl.style.display = mode === 'pca' ? '' : 'none';
          pcaStats.style.display = mode === 'pca' ? '' : 'none';
          refresh();
        }

        function refresh() {
          if (mode === 'kmeans') {
            kmStats.set('it', iter);
            kmStats.set('ph', converged ? '—' : phase === 'assign' ? 'Assign' : 'Move');
            kmStats.set('in', assign ? H.fmt(inertia(), 1) : '—');
            kmStats.set('st', converged ? 'Converged' : runStop ? 'Running' : 'Ready');
            kmStats.setTone('st', converged ? 'good' : '');
            let msg = converged
              ? `<b>Converged</b> after ${iter} moves — assignments stopped changing. Try <b>New start</b>: K-Means can land in a different (sometimes worse) answer depending on where centroids begin, which is why real libraries use k-means++ and several restarts.`
              : phase === 'assign'
                ? '<b>Next: Assign.</b> Every point will join its nearest centroid (big circles).'
                : '<b>Next: Move.</b> Each centroid will slide to the average position of its points (watch the trail).';
            if (shape === 'moons' || shape === 'rings') msg += '<br><span style="color:var(--accent-2)">Notice:</span> K-Means cuts these shapes with straight lines — it only understands round blobs. Switch to DBSCAN!';
            out.set(msg);
          } else if (mode === 'dbscan') {
            if (!db || db.labels.length !== pts.length) runDbscan();
            const noise = db.labels.filter((l) => l === -1).length;
            const core = db.core.filter(Boolean).length;
            dbStats.set('cl', db.clusters);
            dbStats.set('core', core);
            dbStats.set('bd', pts.length - core - noise);
            dbStats.set('noise', noise);
            dbStats.setTone('noise', noise > pts.length * 0.3 ? 'bad' : '');
            let msg = 'Filled dots = <b>core</b> points (≥ minPts neighbours within ε), rings = <b>border</b> points, small grey = <b>noise</b>. Hover/tap a point to see its ε-circle. ';
            if (db.clusters === 0) msg += 'No dense regions — increase eps or lower minPts.';
            else if (noise > pts.length * 0.3) msg += 'Lots of noise: ε is small for this density. Increase it.';
            else if (db.clusters === 1 && shape !== 'cloud') msg += 'Everything merged into one cluster — ε is too big. Decrease it.';
            else msg += 'Notice you never chose the number of clusters — DBSCAN discovered it from density.';
            out.set(msg);
          } else {
            const r = pca();
            pcaStats.set('p1', r ? `${Math.round(r.ratio * 100)}%` : '—');
            pcaStats.set('p2', r ? `${Math.round((1 - r.ratio) * 100)}%` : '—');
            pcaStats.set('n', pts.length);
            out.set(r
              ? `The teal arrow is <b>PC1</b>, the direction of greatest spread; blue is <b>PC2</b>, at a right angle. Keeping only PC1 keeps <b>${Math.round(r.ratio * 100)}%</b> of the variance. ${project ? 'Each point is now replaced by its shadow on PC1 — one number per point instead of two.' : 'Turn on projection to squash 2D points onto that single line.'} Try “Stretched cloud” for a high PC1 share, or “Rings” where no single direction wins.`
              : 'Need at least 2 points.');
          }
          c.redraw();
        }

        const makeMap = (w, h) => {
          const s = Math.min((w - 12) / DW, (h - 12) / DH);
          const ox = (w - s * DW) / 2, oy = (h - s * DH) / 2;
          return { s, x: (v) => ox + v * s, y: (v) => oy + (DH - v) * s, ix: (px) => (px - ox) / s, iy: (py) => DH - (py - oy) / s, ox, oy };
        };

        c.onDraw = (ctx, w, h) => {
          map = makeMap(w, h);
          const M = map;
          // frame + grid
          ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
          for (let gx = 0; gx <= DW; gx += 2) { ctx.beginPath(); ctx.moveTo(M.x(gx), M.y(0)); ctx.lineTo(M.x(gx), M.y(DH)); ctx.stroke(); }
          for (let gy = 0; gy <= DH; gy += 2) { ctx.beginPath(); ctx.moveTo(M.x(0), M.y(gy)); ctx.lineTo(M.x(DW), M.y(gy)); ctx.stroke(); }
          ctx.strokeStyle = 'rgba(255,255,255,0.18)';
          ctx.strokeRect(M.x(0), M.y(DH), DW * M.s, DH * M.s);
          const r = M.s > 26 ? 4 : 3.2;

          if (mode === 'kmeans') {
            const t = anim ? Math.min(1, anim.t) : 1;
            const ease = t < 1 ? 1 - (1 - t) ** 3 : 1;
            const pos = cents.map((cc, j) => (anim && anim.from[j] ? { x: H.lerp(anim.from[j].x, cc.x, ease), y: H.lerp(anim.from[j].y, cc.y, ease) } : cc));
            if (assign && phase === 'update' && !converged) {
              // show the assignment links that drive the next move
              pts.forEach((p, i) => H.line(ctx, [[M.x(p.x), M.y(p.y)], [M.x(pos[assign[i]].x), M.y(pos[assign[i]].y)]], rgba(assign[i], 0.12), 1));
            }
            pts.forEach((p, i) => H.dot(ctx, M.x(p.x), M.y(p.y), r, assign ? C.series[assign[i] % 7] : C.muted));
            trails.forEach((tr, j) => { if (tr.length > 1) H.line(ctx, tr.map((q) => [M.x(q.x), M.y(q.y)]), rgba(j, 0.6), 1.5, [3, 3]); });
            pos.forEach((cc, j) => {
              const X = M.x(cc.x), Y = M.y(cc.y);
              H.dot(ctx, X, Y, 10, C.series[j % 7], '#0b0f14');
              ctx.strokeStyle = '#0b0f14'; ctx.lineWidth = 2;
              ctx.beginPath(); ctx.moveTo(X - 4.5, Y - 4.5); ctx.lineTo(X + 4.5, Y + 4.5); ctx.moveTo(X + 4.5, Y - 4.5); ctx.lineTo(X - 4.5, Y + 4.5); ctx.stroke();
            });
          } else if (mode === 'dbscan') {
            if (!db || db.labels.length !== pts.length) runDbscan();
            const palette = (l) => C.series[l % 6];
            pts.forEach((p, i) => {
              const l = db.labels[i], X = M.x(p.x), Y = M.y(p.y);
              if (l === -1) H.dot(ctx, X, Y, r * 0.75, C.faint);
              else if (db.core[i]) H.dot(ctx, X, Y, r, palette(l));
              else { ctx.beginPath(); ctx.arc(X, Y, r, 0, Math.PI * 2); ctx.strokeStyle = palette(l); ctx.lineWidth = 1.6; ctx.stroke(); }
            });
            if (hoverIdx >= 0 && hoverIdx < pts.length) {
              const p = pts[hoverIdx], X = M.x(p.x), Y = M.y(p.y);
              ctx.beginPath(); ctx.arc(X, Y, eps * M.s, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill();
              ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]);
              const cnt = db.nb[hoverIdx].length;
              const kind = db.core[hoverIdx] ? 'core' : db.labels[hoverIdx] === -1 ? 'noise' : 'border';
              const label = `${cnt} in ε → ${kind}`;
              H.text(ctx, label, H.clamp(X, 50, w - 50), Y - eps * M.s - 8 < 14 ? Y + eps * M.s + 16 : Y - eps * M.s - 8, { align: 'center', size: 11, mono: true });
            }
            // eps scale bar
            const bx = M.x(0) + 10, by = M.y(0) - 10;
            H.line(ctx, [[bx, by], [bx + eps * M.s, by]], C.text, 2);
            H.text(ctx, `ε = ${eps.toFixed(2)}`, bx, by - 6, { size: 10, mono: true, color: C.muted });
          } else {
            const P = pca();
            pts.forEach((p) => H.dot(ctx, M.x(p.x), M.y(p.y), r, project ? 'rgba(139,152,168,0.35)' : C.blue));
            if (P) {
              const cx = M.x(P.mx), cy = M.y(P.my);
              // long faint PC1 line across the frame
              ctx.save();
              ctx.beginPath(); ctx.rect(M.x(0), M.y(DH), DW * M.s, DH * M.s); ctx.clip();
              H.line(ctx, [[M.x(P.mx - P.v1[0] * 20), M.y(P.my - P.v1[1] * 20)], [M.x(P.mx + P.v1[0] * 20), M.y(P.my + P.v1[1] * 20)]], 'rgba(46,230,197,0.35)', 1, [5, 5]);
              if (project) {
                pts.forEach((p) => {
                  const tproj = (p.x - P.mx) * P.v1[0] + (p.y - P.my) * P.v1[1];
                  const qx = P.mx + tproj * P.v1[0], qy = P.my + tproj * P.v1[1];
                  H.line(ctx, [[M.x(p.x), M.y(p.y)], [M.x(qx), M.y(qy)]], 'rgba(255,255,255,0.12)', 1);
                  H.dot(ctx, M.x(qx), M.y(qy), r, C.accent);
                });
              }
              ctx.restore();
              const arrow = (vx, vy, len, color, label) => {
                const ex = M.x(P.mx + vx * len), ey = M.y(P.my + vy * len);
                H.line(ctx, [[cx, cy], [ex, ey]], color, 3);
                const ang = Math.atan2(ey - cy, ex - cx);
                ctx.beginPath();
                ctx.moveTo(ex, ey);
                ctx.lineTo(ex - 10 * Math.cos(ang - 0.4), ey - 10 * Math.sin(ang - 0.4));
                ctx.lineTo(ex - 10 * Math.cos(ang + 0.4), ey - 10 * Math.sin(ang + 0.4));
                ctx.closePath(); ctx.fillStyle = color; ctx.fill();
                H.text(ctx, label, ex + 8 * Math.cos(ang), ey + 8 * Math.sin(ang) + 4, { size: 12, color, mono: true, align: Math.cos(ang) >= 0 ? 'left' : 'right' });
              };
              arrow(P.v1[0], P.v1[1], Math.max(0.5, 2 * Math.sqrt(P.l1)), C.accent, 'PC1');
              arrow(P.v2[0], P.v2[1], Math.max(0.3, 2 * Math.sqrt(P.l2)), C.blue, 'PC2');
              H.dot(ctx, cx, cy, 4, C.text);
            }
          }
          if (!pts.length) H.text(ctx, 'Tap to add points', w / 2, h / 2, { align: 'center', color: C.muted });
        };

        c.canvas.addEventListener('pointerdown', (e) => {
          if (!map) return;
          const p = c.pos(e);
          const x = map.ix(p.x), y = map.iy(p.y);
          if (x < 0 || x > DW || y < 0 || y > DH) return;
          if (mode === 'dbscan' && e.pointerType !== 'mouse') {
            // on touch: tap near a point shows its eps circle instead of adding
            const idx = nearestIdx(p);
            if (idx >= 0) { hoverIdx = idx; refresh(); return; }
          }
          pts.push({ x, y });
          if (assign) { assign.push(nearest(pts[pts.length - 1])); converged = false; }
          prevAssign = null;
          runDbscan();
          refresh();
        });
        function nearestIdx(p) {
          let best = -1, bd = 14 * 14;
          pts.forEach((q, i) => { const d = (map.x(q.x) - p.x) ** 2 + (map.y(q.y) - p.y) ** 2; if (d < bd) { bd = d; best = i; } });
          return best;
        }
        c.canvas.addEventListener('pointermove', (e) => {
          if (mode !== 'dbscan' || !map || e.pointerType !== 'mouse') return;
          const idx = nearestIdx(c.pos(e));
          if (idx !== hoverIdx) { hoverIdx = idx; c.redraw(); }
        });
        c.canvas.addEventListener('pointerleave', () => { if (hoverIdx >= 0 && mode === 'dbscan') { hoverIdx = -1; c.redraw(); } });

        newData();
        sync();
      },
    },
  };

  /* =======================================================================
     LESSON 4 — Model Evaluation & Tuning
     ======================================================================= */
  const lessonEvaluation = {
    id: 'ml-evaluation',
    title: 'Model Evaluation & Tuning',
    widget: {
      title: 'Interactive Lab: Spam Detector Threshold & Overfitting Explorer',
      description: 'Slide the threshold to trade precision for recall and watch the confusion matrix and ROC point move. Then change polynomial degree to see under- and overfitting.',
      render(root, H) {
        const C = H.colors;
        /* ================= Part A: threshold / confusion matrix / ROC ================= */
        const QUALITY = { weak: 0.9, good: 1.9, strong: 3.0 };
        let quality = 'good';
        let seed = 7;
        let thr = 0.5;
        let emails = [];
        let rocPts = [], auc = NaN;
        const NSPAM = 16, NHAM = 24;

        function genEmails() {
          const rng = mulberry32(seed * 7919 + 13);
          const d = QUALITY[quality];
          const mk = (spam) => {
            const z = (spam ? d / 2 : -d / 2) + gauss(rng);
            return { spam, s: H.clamp(Math.round(sigmoid(z) * 100) / 100, 0.01, 0.99), j: rng() * 2 - 1 };
          };
          emails = [];
          for (let i = 0; i < NSPAM; i++) emails.push(mk(true));
          for (let i = 0; i < NHAM; i++) emails.push(mk(false));
          // ROC
          const ths = [...new Set(emails.map((e) => e.s))].sort((a, b) => b - a);
          rocPts = [[0, 0]];
          ths.forEach((t) => {
            const tp = emails.filter((e) => e.spam && e.s >= t).length;
            const fp = emails.filter((e) => !e.spam && e.s >= t).length;
            rocPts.push([fp / NHAM, tp / NSPAM]);
          });
          auc = 0;
          for (let i = 1; i < rocPts.length; i++) auc += (rocPts[i][0] - rocPts[i - 1][0]) * (rocPts[i][1] + rocPts[i - 1][1]) / 2;
        }
        function counts() {
          let tp = 0, fp = 0, fn = 0, tn = 0;
          emails.forEach((e) => {
            const pred = e.s >= thr - 1e-9;
            if (e.spam && pred) tp++; else if (e.spam) fn++; else if (pred) fp++; else tn++;
          });
          return { tp, fp, fn, tn };
        }

        const thrSlider = H.slider({ label: 'Spam threshold (score ≥ threshold → spam folder)', min: 0, max: 1, step: 0.01, value: thr, format: (v) => v.toFixed(2), onInput: (v) => { thr = v; updateA(); } });
        const qualSeg = H.segmented({
          label: 'Model quality', value: quality,
          options: [{ value: 'weak', label: 'Weak' }, { value: 'good', label: 'Good' }, { value: 'strong', label: 'Strong' }],
          onChange: (v) => { quality = v; genEmails(); updateA(); },
        });
        const shuffleBtn = H.button('New emails', () => { seed++; genEmails(); updateA(); });

        const stripHolder = H.el('div', { style: { minWidth: '0' } });
        const strip = H.canvas(stripHolder, { height: 160 });

        // confusion matrix (DOM)
        const cell = (label, color) => {
          const num = H.el('div', { style: { fontSize: '26px', fontWeight: '700', lineHeight: '1.1', fontVariantNumeric: 'tabular-nums' } }, '0');
          const box = H.el('div', {
            style: { background: 'var(--surface-3)', borderLeft: `4px solid ${color}`, borderRadius: '8px', padding: '10px 12px', minWidth: '0' },
          }, num, H.el('div', { style: { fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' } }, label));
          box.num = num;
          return box;
        };
        const hdr = (t) => H.el('div', { style: { fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.05em', alignSelf: 'center' } }, t);
        const cTP = cell('True Positive — spam caught', 'var(--accent)');
        const cFN = cell('False Negative — spam missed', 'var(--accent-2)');
        const cFP = cell('False Positive — good mail lost', 'var(--danger)');
        const cTN = cell('True Negative — good mail kept', 'var(--text-faint)');
        const cm = H.el('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(54px, auto) 1fr 1fr', gap: '8px' } },
          H.el('div'), hdr('Pred: spam'), hdr('Pred: not spam'),
          hdr('Actual spam'), cTP, cFN,
          hdr('Actual good'), cFP, cTN);
        const metrics = H.stats([
          { key: 'acc', label: 'Accuracy' }, { key: 'p', label: 'Precision' }, { key: 'r', label: 'Recall' }, { key: 'f1', label: 'F1' },
        ]);
        const rocPanel = H.panel('ROC curve (all thresholds)');
        const roc = H.canvas(rocPanel, { height: 260 });
        const outA = H.output();

        /* ================= Part B: polynomial degree / bias-variance ================= */
        const MAXD = 12;
        let degree = 3;
        let seedB = 3;
        let train = [], test = [], fits = [], trainErr = [], testErr = [];
        const truth = (x) => Math.sin(2 * Math.PI * x) * 1.1;
        const basis = (x, d) => {
          const u = 2 * x - 1;
          const T = [1];
          if (d >= 1) T.push(u);
          for (let k = 2; k <= d; k++) T.push(2 * u * T[k - 1] - T[k - 2]);
          return T;
        };
        const evalPoly = (coef, x) => { const b = basis(x, coef.length - 1); let s = 0; for (let k = 0; k < coef.length; k++) s += coef[k] * b[k]; return s; };
        function fitPoly(d) {
          const m = d + 1;
          const A = Array.from({ length: m }, () => new Array(m).fill(0));
          const rhs = new Array(m).fill(0);
          train.forEach((p) => {
            const b = basis(p.x, d);
            for (let i = 0; i < m; i++) { rhs[i] += b[i] * p.y; for (let j = 0; j < m; j++) A[i][j] += b[i] * b[j]; }
          });
          for (let i = 0; i < m; i++) A[i][i] += 1e-9;
          return solveLinear(A, rhs) || new Array(m).fill(0);
        }
        const rmse = (coef, set) => Math.sqrt(set.reduce((s, p) => s + (p.y - evalPoly(coef, p.x)) ** 2, 0) / set.length);
        function genPoly() {
          const rng = mulberry32(seedB * 104729 + 1);
          const noise = 0.28;
          train = [];
          for (let i = 0; i < 14; i++) { const x = (i + 0.2 + rng() * 0.6) / 14; train.push({ x, y: truth(x) + gauss(rng) * noise }); }
          test = [];
          for (let i = 0; i < 40; i++) { const x = 0.01 + rng() * 0.98; test.push({ x, y: truth(x) + gauss(rng) * noise }); }
          fits = []; trainErr = []; testErr = [];
          for (let d = 1; d <= MAXD; d++) {
            const coef = fitPoly(d);
            fits[d] = coef;
            trainErr[d] = rmse(coef, train);
            testErr[d] = rmse(coef, test);
          }
        }
        const degSlider = H.slider({ label: 'Polynomial degree (model complexity)', min: 1, max: MAXD, step: 1, value: degree, onInput: (v) => { degree = v; updateB(); } });
        const newPolyBtn = H.button('New noisy sample', () => { seedB++; genPoly(); updateB(); });
        const fitPanel = H.panel('Fit on training points');
        const fitC = H.canvas(fitPanel, { height: 250 });
        const errPanel = H.panel('Error vs. complexity');
        const errC = H.canvas(errPanel, { height: 250 });
        const polyStats = H.stats([
          { key: 'd', label: 'Degree' }, { key: 'tr', label: 'Train RMSE' }, { key: 'te', label: 'Test RMSE' }, { key: 'dx', label: 'Diagnosis' },
        ]);
        const outB = H.output();

        root.appendChild(stack(H,
          H.panel('Part A — Spam detector: 40 emails, 16 are spam',
            H.controls(thrSlider, qualSeg, shuffleBtn),
            stripHolder,
            H.note('<span style="color:var(--accent)">●</span> spam caught (TP) &nbsp; <span style="color:var(--accent-2)">●</span> spam missed (FN) &nbsp; <span style="color:var(--danger)">●</span> good mail flagged (FP) &nbsp; <span style="color:var(--text-faint)">●</span> good mail kept (TN)'),
          ),
          H.grid2(H.panel('Confusion matrix', cm, metrics), rocPanel),
          outA,
          H.panel('Part B — Bias vs. variance: fit a wavy pattern',
            H.controls(degSlider, newPolyBtn),
            H.grid2(fitPanel, errPanel),
            H.note('<span style="color:var(--accent)">●</span> training points &nbsp; <span style="color:var(--accent-2)">○</span> test points (unseen) &nbsp; <span style="color:var(--text-faint)">- -</span> true pattern'),
            polyStats,
            outB,
          ),
        ));

        /* ---- Part A drawing ---- */
        strip.onDraw = (ctx, w, h) => {
          const L = 16, R = w - 16;
          const X = (s) => L + s * (R - L);
          const rows = [{ spam: true, y: 56, label: `ACTUAL SPAM (${NSPAM})` }, { spam: false, y: 112, label: `ACTUAL GOOD MAIL (${NHAM})` }];
          // flagged region
          ctx.fillStyle = 'rgba(255,107,107,0.07)';
          ctx.fillRect(X(thr), 6, R - X(thr), h - 34);
          rows.forEach((row) => {
            H.text(ctx, row.label, L, row.y - 24, { size: 10, mono: true, color: C.faint });
            ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(L, row.y); ctx.lineTo(R, row.y); ctx.stroke();
          });
          emails.forEach((e) => {
            const row = e.spam ? rows[0] : rows[1];
            const pred = e.s >= thr - 1e-9;
            const col = e.spam ? (pred ? C.accent : C.accent2) : (pred ? C.danger : C.faint);
            H.dot(ctx, X(e.s), row.y + e.j * 11, 5, col, 'rgba(0,0,0,0.45)');
          });
          // axis
          const ay = h - 22;
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.beginPath(); ctx.moveTo(L, ay); ctx.lineTo(R, ay); ctx.stroke();
          for (let k = 0; k <= 4; k++) H.text(ctx, (k / 4).toFixed(2), X(k / 4), ay + 14, { size: 10, mono: true, color: C.faint, align: k === 0 ? 'left' : k === 4 ? 'right' : 'center' });
          H.text(ctx, 'spam score →', R, ay - 5, { size: 10, color: C.muted, align: 'right' });
          // threshold line
          H.line(ctx, [[X(thr), 4], [X(thr), ay]], C.accent2, 2);
          const tl = `threshold ${thr.toFixed(2)}`;
          H.text(ctx, tl, H.clamp(X(thr), L + 50, R - 50), 14, { size: 11, mono: true, color: C.accent2, align: 'center' });
        };

        roc.onDraw = (ctx, w, h) => {
          const ax = H.axes(ctx, w, h, { xmin: 0, xmax: 1, ymin: 0, ymax: 1, ticks: 4, pad: 32, xlabel: 'False positive rate', ylabel: 'True positive rate (recall)' });
          H.line(ctx, [[ax.x(0), ax.y(0)], [ax.x(1), ax.y(1)]], 'rgba(255,255,255,0.25)', 1, [5, 5]);
          if (rocPts.length > 1) {
            ctx.beginPath();
            ctx.moveTo(ax.x(0), ax.y(0));
            rocPts.forEach((p) => ctx.lineTo(ax.x(p[0]), ax.y(p[1])));
            ctx.lineTo(ax.x(1), ax.y(0));
            ctx.closePath();
            ctx.fillStyle = 'rgba(46,230,197,0.10)';
            ctx.fill();
            H.line(ctx, rocPts.map((p) => [ax.x(p[0]), ax.y(p[1])]), C.accent, 2.2);
          }
          const k = counts();
          const fx = k.fp / NHAM, ty = k.tp / NSPAM;
          H.dot(ctx, ax.x(fx), ax.y(ty), 7, C.accent2, '#0b0f14');
          const lbl = `(${fx.toFixed(2)}, ${ty.toFixed(2)})`;
          const right = ax.x(fx) < w - 90;
          H.text(ctx, lbl, ax.x(fx) + (right ? 10 : -10), ax.y(ty) + 16, { size: 10.5, mono: true, color: C.accent2, align: right ? 'left' : 'right' });
          H.text(ctx, `AUC = ${H.fmt(auc, 3)}`, ax.x(1) - 4, ax.y(0) - 26, { size: 13, mono: true, color: C.text, align: 'right' });
          H.text(ctx, 'random = 0.5', ax.x(0.62), ax.y(0.5) + 4, { size: 10, color: C.faint, align: 'left' });
        };

        function updateA() {
          const k = counts();
          cTP.num.textContent = k.tp; cFN.num.textContent = k.fn; cFP.num.textContent = k.fp; cTN.num.textContent = k.tn;
          const acc = (k.tp + k.tn) / emails.length;
          const p = k.tp + k.fp ? k.tp / (k.tp + k.fp) : NaN;
          const r = k.tp + k.fn ? k.tp / (k.tp + k.fn) : NaN;
          const f1 = Number.isFinite(p) && Number.isFinite(r) && p + r > 0 ? (2 * p * r) / (p + r) : NaN;
          metrics.set('acc', H.fmt(acc, 2));
          metrics.set('p', H.fmt(p, 2));
          metrics.set('r', H.fmt(r, 2));
          metrics.set('f1', H.fmt(f1, 2));
          const tone = (v) => (!Number.isFinite(v) ? '' : v >= 0.85 ? 'good' : v >= 0.6 ? 'warn' : 'bad');
          ['acc', 'p', 'r', 'f1'].forEach((key, i) => metrics.setTone(key, tone([acc, p, r, f1][i])));
          let msg = `At threshold <b>${thr.toFixed(2)}</b>: caught <b>${k.tp} of ${NSPAM}</b> spam (recall ${Number.isFinite(r) ? Math.round(r * 100) : 0}%) and wrongly hid <b>${k.fp} of ${NHAM}</b> good emails. `;
          if (thr <= 0.15) msg += 'Very low threshold → almost everything is flagged: recall is high but precision collapses.';
          else if (thr >= 0.85) msg += 'Very high threshold → only the most obvious spam is flagged: precision is high but recall collapses.';
          else msg += 'Slide <b>left</b> to catch more spam (recall ↑, precision ↓) or <b>right</b> to protect good mail (precision ↑, recall ↓).';
          msg += `<br>The ROC curve shows every possible threshold at once; your current choice is the amber dot. AUC = <b>${H.fmt(auc, 2)}</b> ${auc > 0.9 ? '(excellent separation)' : auc > 0.75 ? '(decent)' : '(weak — scores of spam and good mail overlap a lot)'}. Change model quality to see AUC move.`;
          outA.set(msg);
          strip.redraw();
          roc.redraw();
        }

        /* ---- Part B drawing ---- */
        fitC.onDraw = (ctx, w, h) => {
          const ax = H.axes(ctx, w, h, { xmin: 0, xmax: 1, ymin: -2, ymax: 2, ticks: 4, pad: 30, xlabel: 'x', ylabel: 'y' });
          ctx.save();
          ctx.beginPath(); ctx.rect(ax.x(0), ax.y(2), ax.x(1) - ax.x(0), ax.y(-2) - ax.y(2)); ctx.clip();
          const N = 160;
          const tPts = [], fPts = [];
          const coef = fits[degree];
          for (let i = 0; i <= N; i++) {
            const x = i / N;
            tPts.push([ax.x(x), ax.y(truth(x))]);
            if (coef) fPts.push([ax.x(x), ax.y(H.clamp(evalPoly(coef, x), -50, 50))]);
          }
          H.line(ctx, tPts, 'rgba(139,152,168,0.55)', 1.5, [5, 5]);
          test.forEach((p) => { ctx.beginPath(); ctx.arc(ax.x(p.x), ax.y(p.y), 3.5, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,181,71,0.8)'; ctx.lineWidth = 1.3; ctx.stroke(); });
          H.line(ctx, fPts, C.accent, 2.5);
          train.forEach((p) => H.dot(ctx, ax.x(p.x), ax.y(p.y), 5, C.accent, '#0b0f14'));
          ctx.restore();
        };

        errC.onDraw = (ctx, w, h) => {
          let maxE = 0;
          for (let d = 1; d <= MAXD; d++) maxE = Math.max(maxE, testErr[d] || 0, trainErr[d] || 0);
          const ymax = Math.max(0.6, Math.min(1.5, maxE));
          const ax = H.axes(ctx, w, h, { xmin: 0, xmax: MAXD, ymin: 0, ymax, ticks: 6, pad: 30, xlabel: 'degree', ylabel: 'RMSE' });
          const series = (arr) => { const out = []; for (let d = 1; d <= MAXD; d++) out.push([ax.x(d), ax.y(Math.min(arr[d], ymax))]); return out; };
          H.line(ctx, [[ax.x(degree), ax.y(0)], [ax.x(degree), ax.y(ymax)]], 'rgba(255,255,255,0.25)', 1, [4, 4]);
          const sTr = series(trainErr), sTe = series(testErr);
          H.line(ctx, sTr, C.accent, 2);
          H.line(ctx, sTe, C.accent2, 2);
          sTr.forEach((p, i) => H.dot(ctx, p[0], p[1], i + 1 === degree ? 5.5 : 2.5, C.accent));
          sTe.forEach((p, i) => H.dot(ctx, p[0], p[1], i + 1 === degree ? 5.5 : 2.5, C.accent2));
          H.text(ctx, 'train', ax.x(MAXD) - 4, Math.min(ax.y(Math.min(trainErr[MAXD], ymax)) - 8, ax.y(0) - 20), { size: 10.5, color: C.accent, align: 'right', mono: true });
          H.text(ctx, 'test', ax.x(MAXD) - 4, Math.max(ax.y(ymax) + 40, ax.y(Math.min(testErr[MAXD], ymax)) + 16), { size: 10.5, color: C.accent2, align: 'right', mono: true });
          H.text(ctx, '← underfit', ax.x(0.2), ax.y(ymax) + 24, { size: 10, color: C.faint });
          H.text(ctx, 'overfit →', ax.x(MAXD) - 4, ax.y(ymax) + 24, { size: 10, color: C.faint, align: 'right' });
        };

        function updateB() {
          let best = 1;
          for (let d = 2; d <= MAXD; d++) if (testErr[d] < testErr[best]) best = d;
          const tr = trainErr[degree], te = testErr[degree];
          polyStats.set('d', degree);
          polyStats.set('tr', H.fmt(tr, 3));
          polyStats.set('te', H.fmt(te, 3));
          let dx, tone, msg;
          if (te <= testErr[best] * 1.12 + 0.01) {
            dx = 'Good fit'; tone = 'good';
            msg = `<b>Sweet spot.</b> The curve follows the real wave without chasing noise, so error on unseen test points is near its lowest (best here: degree ${best}).`;
          } else if (degree < best) {
            dx = 'Underfit'; tone = 'warn';
            msg = '<b>Underfitting (high bias).</b> The model is too simple to bend with the wave — both train and test error are high. Increase the degree.';
          } else {
            dx = 'Overfit'; tone = 'bad';
            msg = `<b>Overfitting (high variance).</b> Training error is tiny (${H.fmt(tr, 2)}) but test error is ${H.fmt(te / Math.max(tr, 1e-6), 1)}× larger — the curve wiggles through noisy training points and fails on new ones. Click “New noisy sample”: an overfit curve changes wildly each time.`;
          }
          polyStats.set('dx', dx);
          polyStats.setTone('dx', tone);
          polyStats.setTone('te', tone);
          outB.set(msg);
          fitC.redraw();
          errC.redraw();
        }

        genEmails();
        genPoly();
        updateA();
        updateB();
      },
    },
  };

  Tutor.registerModule({
    id: 'ml',
    num: '01',
    title: 'Machine Learning',
    short: 'ML',
    tagline: 'Go from raw, messy data to models you can trust: clean features, classic algorithms, clustering, and honest evaluation.',
    hue: 172,
    lessons: [lessonPreprocessing, lessonSupervised, lessonUnsupervised, lessonEvaluation],
  });
})();
