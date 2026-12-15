/* Labs for module 02 Deep Learning. Lesson text lives in content/dl.json (served by the API). */
/* ==========================================================================
   NeuralPath — Module 02: Deep Learning
   Lessons: dl-fundamentals, dl-optimization, dl-architectures
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------- shared tiny helpers (module-local) ---------------- */
  const RGB = {
    teal: '46,230,197',
    amber: '255,181,71',
    blue: '90,169,255',
    red: '255,107,107',
    green: '74,222,128',
    white: '230,237,243',
  };
  const rgba = (k, a) => `rgba(${RGB[k]},${a})`;
  const sig = (x) => 1 / (1 + Math.exp(-x));
  const round2 = (v) => Math.round(v * 100) / 100;

  /* Tab switcher: a segmented control on top + one pane per tab. */
  function tabs(root, H, defs) {
    const panes = defs.map(() => H.el('div', { style: { display: 'none' } }));
    const seg = H.segmented({
      options: defs.map((d, i) => ({ value: String(i), label: d.label })),
      value: '0',
      label: 'Lab section',
      onChange: (v) => show(Number(v)),
    });
    root.appendChild(H.controls(seg));
    panes.forEach((p) => root.appendChild(p));
    function show(i) {
      panes.forEach((p, j) => { p.style.display = j === i ? '' : 'none'; });
    }
    show(0);
    defs.forEach((d, i) => d.build(panes[i], H));
  }

  /* Custom grid + labels at chosen values (A from H.axes with draw:false). */
  function grid(ctx, H, A, o) {
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = H.colors.grid;
    (o.xs || []).forEach((v) => {
      ctx.beginPath(); ctx.moveTo(A.x(v), A.y(o.ymin)); ctx.lineTo(A.x(v), A.y(o.ymax)); ctx.stroke();
      H.text(ctx, String(v), A.x(v), A.y(o.ymin) + 14, { size: 10, mono: true, color: H.colors.faint, align: 'center' });
    });
    (o.ys || []).forEach((v) => {
      ctx.beginPath(); ctx.moveTo(A.x(o.xmin), A.y(v)); ctx.lineTo(A.x(o.xmax), A.y(v)); ctx.stroke();
      H.text(ctx, String(v), A.x(o.xmin) - 6, A.y(v) + 3, { size: 10, mono: true, color: H.colors.faint, align: 'right' });
    });
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.moveTo(A.x(o.xmin), A.y(o.ymin)); ctx.lineTo(A.x(o.xmax), A.y(o.ymin)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(A.x(o.xmin), A.y(o.ymin)); ctx.lineTo(A.x(o.xmin), A.y(o.ymax)); ctx.stroke();
    if (o.xlabel) H.text(ctx, o.xlabel, A.x(o.xmax), A.y(o.ymin) - 6, { size: 10, color: H.colors.muted, align: 'right' });
    if (o.ylabel) H.text(ctx, o.ylabel, A.x(o.xmin) + 6, A.y(o.ymax) + 10, { size: 10, color: H.colors.muted });
    ctx.restore();
  }

  function clipRect(ctx, x0, y0, x1, y1) {
    ctx.beginPath();
    ctx.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.clip();
  }

  /* =====================================================================
     LESSON 1 WIDGET — activations, softmax, perceptron
     ===================================================================== */
  function buildActivation(pane, H) {
    const FN = {
      relu: {
        f: (x) => Math.max(0, x), d: (x) => (x > 0 ? 1 : 0),
        ymin: -1, ymax: 5, ys: [0, 1, 2, 3, 4, 5],
        formula: 'ReLU(x) = max(0, x)',
      },
      sigmoid: {
        f: sig, d: (x) => sig(x) * (1 - sig(x)),
        ymin: -0.35, ymax: 1.25, ys: [0, 0.25, 0.5, 0.75, 1],
        formula: 'σ(x) = 1 / (1 + e^(−x))',
      },
      tanh: {
        f: Math.tanh, d: (x) => 1 - Math.tanh(x) ** 2,
        ymin: -1.4, ymax: 1.4, ys: [-1, -0.5, 0, 0.5, 1],
        formula: 'tanh(x) = (eˣ − e^(−x)) / (eˣ + e^(−x))',
      },
    };
    let kind = 'relu';
    let x0 = 1.5;

    const seg = H.segmented({
      label: 'Activation',
      options: [{ value: 'relu', label: 'ReLU' }, { value: 'sigmoid', label: 'Sigmoid' }, { value: 'tanh', label: 'Tanh' }],
      value: kind,
      onChange: (v) => { kind = v; update(); },
    });
    const sl = H.slider({
      label: 'Input x (the neuron’s raw score)', min: -5, max: 5, step: 0.1, value: x0,
      format: (v) => H.fmt(v, 1), onInput: (v) => { x0 = v; update(); },
    });
    pane.appendChild(H.controls(seg, sl));
    const c = H.canvas(pane, { height: 280 });
    const stats = H.stats([
      { key: 'x', label: 'Input x' },
      { key: 'y', label: 'Output f(x)' },
      { key: 'd', label: 'Slope f′(x)' },
    ]);
    const out = H.output();
    pane.append(stats, out);

    c.onDraw = (ctx, w, h) => {
      if (w < 60) return; // pane hidden / not laid out yet
      const F = FN[kind];
      const o = { xmin: -5, xmax: 5, ymin: F.ymin, ymax: F.ymax, xs: [-4, -2, 0, 2, 4], ys: F.ys, xlabel: 'x', ylabel: 'f(x)' };
      const A = H.axes(ctx, w, h, { ...o, draw: false, pad: 34 });
      grid(ctx, H, A, o);
      ctx.save();
      clipRect(ctx, A.x(o.xmin), A.y(o.ymin), A.x(o.xmax), A.y(o.ymax));
      // zero axes
      H.line(ctx, [[A.x(-5), A.y(0)], [A.x(5), A.y(0)]], 'rgba(255,255,255,0.3)', 1);
      H.line(ctx, [[A.x(0), A.y(o.ymin)], [A.x(0), A.y(o.ymax)]], 'rgba(255,255,255,0.3)', 1);
      const pts = [], dpts = [];
      for (let i = 0; i <= 240; i++) {
        const x = -5 + (10 * i) / 240;
        pts.push([A.x(x), A.y(F.f(x))]);
        dpts.push([A.x(x), A.y(F.d(x))]);
      }
      H.line(ctx, dpts, H.colors.accent2, 1.6, [5, 4]);
      H.line(ctx, pts, H.colors.accent, 2.8);
      const y0 = F.f(x0), s = F.d(x0);
      H.line(ctx, [[A.x(x0), A.y(0)], [A.x(x0), A.y(y0)]], H.colors.faint, 1, [3, 3]);
      H.line(ctx, [[A.x(x0 - 1.3), A.y(y0 - 1.3 * s)], [A.x(x0 + 1.3), A.y(y0 + 1.3 * s)]], H.colors.blue, 2);
      H.dot(ctx, A.x(x0), A.y(F.d(x0)), 4, H.colors.accent2);
      H.dot(ctx, A.x(x0), A.y(y0), 6.5, H.colors.accent, '#ffffff');
      ctx.restore();
      // legend
      const lx = A.x(-5) + 10, ly = A.y(o.ymax) + 26;
      H.line(ctx, [[lx, ly], [lx + 18, ly]], H.colors.accent, 2.8);
      H.text(ctx, 'f(x) output', lx + 24, ly + 4, { size: 11, color: H.colors.text });
      H.line(ctx, [[lx, ly + 17], [lx + 18, ly + 17]], H.colors.accent2, 1.6, [5, 4]);
      H.text(ctx, 'f′(x) slope / gradient', lx + 24, ly + 21, { size: 11, color: H.colors.text });
      H.line(ctx, [[lx, ly + 34], [lx + 18, ly + 34]], H.colors.blue, 2);
      H.text(ctx, 'tangent at x', lx + 24, ly + 38, { size: 11, color: H.colors.text });
    };

    function update() {
      const F = FN[kind];
      const y = F.f(x0), d = F.d(x0);
      stats.set('x', H.fmt(x0, 1));
      stats.set('y', H.fmt(y, 3));
      stats.set('d', H.fmt(d, 3));
      stats.setTone('d', d < 0.05 ? 'bad' : d < 0.3 ? 'warn' : 'good');
      let msg = `<code>${F.formula}</code><br>`;
      if (kind === 'relu') {
        msg += x0 <= 0
          ? 'Negative input → ReLU outputs <b>0</b> and its slope is <b>0</b>. The neuron is “switched off”. If a neuron is off for <em>every</em> input, it is called a <b>dead neuron</b> — it can no longer learn.'
          : `Positive input passes straight through: output = x = <b>${H.fmt(x0, 1)}</b>. The slope is always <b>1</b>, so gradients flow backwards without shrinking — a big reason deep networks train well with ReLU.`;
      } else if (kind === 'sigmoid') {
        msg += Math.abs(x0) > 3.5
          ? `<b>Saturated!</b> The output is stuck near ${y > 0.5 ? '1' : '0'} and the slope is tiny (${H.fmt(d, 3)}). Tiny slopes multiplied across many layers cause <b>vanishing gradients</b>.`
          : `Any number is squashed into (0, 1), so the output can be read as a <b>probability</b> (here ${H.fmt(y * 100, 1)}%). The biggest slope is only 0.25, at x = 0.`;
      } else {
        msg += Math.abs(x0) > 2.5
          ? `<b>Saturated!</b> Output is pinned near ${y > 0 ? '+1' : '−1'} and the slope is only ${H.fmt(d, 3)} — gradients vanish here too.`
          : 'Like sigmoid but squashes into (−1, 1) and is <b>centred on zero</b>. Its maximum slope is 1 at x = 0. Classic RNNs and LSTMs use tanh for their hidden state.';
      }
      out.set(msg);
      c.redraw();
    }
    update();
  }

  function buildSoftmax(pane, H) {
    const names = ['🐱 Cat', '🐶 Dog', '🐦 Bird'];
    const logits = [2, 1, 0.1];
    let temp = 1;
    let truth = 0;
    const sliders = logits.map((v, i) => H.slider({
      label: `Logit for ${names[i]}`, min: -5, max: 5, step: 0.1, value: v,
      format: (x) => H.fmt(x, 1), onInput: (x) => { logits[i] = x; update(); },
    }));
    const tSl = H.slider({
      label: 'Temperature T (advanced)', min: 0.2, max: 3, step: 0.1, value: 1,
      format: (x) => H.fmt(x, 1), onInput: (x) => { temp = x; update(); },
    });
    const truthSeg = H.segmented({
      label: 'The photo really shows',
      options: names.map((n, i) => ({ value: String(i), label: n })),
      value: '0',
      onChange: (v) => { truth = Number(v); update(); },
    });
    pane.append(
      H.note('A network looking at a photo outputs three raw scores called <b>logits</b>. Softmax turns them into probabilities that add up to 100%. Drag the logits and watch.'),
      H.controls(...sliders),
      H.controls(tSl, truthSeg),
    );
    const bars = H.bars([]);
    const stats = H.stats([
      { key: 'top', label: 'Top guess' },
      { key: 'sum', label: 'Sum of probabilities' },
      { key: 'loss', label: 'Cross-entropy loss' },
    ]);
    const table = H.table(['Class', 'Logit z', 'e^(z/T)', 'Probability'], []);
    pane.append(H.panel('Probabilities', bars), stats, table);
    const out = H.output();
    pane.append(out);

    function update() {
      const zs = logits.map((z) => z / temp);
      const m = Math.max(...zs);
      const ex = zs.map((z) => Math.exp(z - m));
      const exRaw = zs.map((z) => Math.exp(z));
      const sum = ex.reduce((a, b) => a + b, 0);
      const p = ex.map((e) => e / sum);
      const top = p.indexOf(Math.max(...p));
      bars.update(p.map((v, i) => ({
        label: names[i], value: v, display: `${H.fmt(v * 100, 1)}%`,
        color: H.colors.series[i === 0 ? 0 : i === 1 ? 1 : 2],
      })));
      const sumRaw = exRaw.reduce((a, b) => a + b, 0);
      table.update(names.map((n, i) => [n, H.fmt(logits[i], 1), H.fmt(exRaw[i], 3), `<b>${H.fmt(p[i], 3)}</b>`])
        .concat([['<em>Total</em>', '', H.fmt(sumRaw, 3), H.fmt(1, 3)]]));
      const loss = -Math.log(Math.max(p[truth], 1e-12));
      stats.set('top', names[top]);
      stats.set('sum', `${H.fmt(p.reduce((a, b) => a + b, 0) * 100, 0)}%`);
      stats.set('loss', H.fmt(loss, 3));
      stats.setTone('loss', loss < 0.3 ? 'good' : loss < 1.2 ? 'warn' : 'bad');
      out.set(`Each probability = e^(z/T) ÷ total. Loss = −ln(p of the true class) = −ln(${H.fmt(p[truth], 3)}) = <b>${H.fmt(loss, 3)}</b>. ` +
        (loss < 0.3 ? 'Confident and correct → tiny loss.' : top === truth ? 'Correct but unsure → medium loss.' : '<b>Wrong guess → big loss</b>, so training will push this logit up.') +
        (temp < 0.8 ? ' Low T makes softmax “sharper” (more confident).' : temp > 1.5 ? ' High T flattens the probabilities (more random) — chatbots use this “temperature” knob for creativity.' : ''));
    }
    update();
  }

  function buildPerceptron(pane, H) {
    const GATES = {
      AND: [[0, 0, 0], [0, 1, 0], [1, 0, 0], [1, 1, 1]],
      OR: [[0, 0, 0], [0, 1, 1], [1, 0, 1], [1, 1, 1]],
      XOR: [[0, 0, 0], [0, 1, 1], [1, 0, 1], [1, 1, 0]],
    };
    let gate = 'AND';
    let w1 = 0.5, w2 = 0.5, b = -0.2;
    let learnStop = null, li = 0, epochErr = 0, epochs = 0, focus = -1, sticky = false;
    const LR = 0.1;

    const gateSeg = H.segmented({
      label: 'Teach it the gate',
      options: ['AND', 'OR', 'XOR'],
      value: gate,
      onChange: (v) => { gate = v; stopLearn(); sticky = false; update(); },
    });
    const mk = (label, val, set) => H.slider({
      label, min: -2, max: 2, step: 0.1, value: val, format: (v) => H.fmt(v, 2),
      onInput: (v) => { stopLearn(); sticky = false; set(v); update(); },
    });
    const s1 = mk('Weight w₁', w1, (v) => { w1 = v; });
    const s2 = mk('Weight w₂', w2, (v) => { w2 = v; });
    const sb = mk('Bias b', b, (v) => { b = v; });
    const learnBtn = H.button('▶ Let it learn (perceptron rule)', () => (learnStop ? stopLearn() : startLearn()), { variant: 'primary' });
    const resetBtn = H.button('Random start', () => {
      stopLearn();
      w1 = round2(H.rand(-1.5, 1.5)); w2 = round2(H.rand(-1.5, 1.5)); b = round2(H.rand(-1.5, 1.5));
      w1 = Math.round(w1 * 10) / 10; w2 = Math.round(w2 * 10) / 10; b = Math.round(b * 10) / 10;
      sticky = false; update();
    });
    pane.append(
      H.note('A perceptron computes <code>z = w₁·x₁ + w₂·x₂ + b</code> and outputs <b>1 if z &gt; 0</b>, else 0. The line where z = 0 is its <b>decision boundary</b>. Move the sliders until every point is on the correct side.'),
      H.controls(gateSeg, s1, s2, sb),
      H.row(learnBtn, resetBtn),
    );
    const c = H.canvas(pane, { height: 300 });
    const stats = H.stats([
      { key: 'ok', label: 'Correct points' },
      { key: 'ep', label: 'Learning epochs' },
    ]);
    const table = H.table(['x₁', 'x₂', 'z = w₁x₁+w₂x₂+b', 'Output', 'Target', ''], []);
    const out = H.output();
    pane.append(stats, table, out);

    const zOf = (x1, x2) => { const z = w1 * x1 + w2 * x2 + b; return Math.abs(z) < 1e-9 ? 0 : z; };
    const pred = (x1, x2) => (zOf(x1, x2) > 0 ? 1 : 0);
    function msg(h) { out.set(h); }

    c.onDraw = (ctx, w, h) => {
      if (w < 60) return; // pane hidden / not laid out yet
      const size = Math.min(w, h + 20);
      ctx.save();
      ctx.translate((w - size) / 2, 0);
      const o = { xmin: -0.5, xmax: 1.5, ymin: -0.5, ymax: 1.5, xs: [0, 1], ys: [0, 1], xlabel: 'x₁' };
      const A = H.axes(ctx, size, h, { ...o, draw: false, pad: 30 });
      // shaded regions
      const step = 7;
      const X0 = A.x(o.xmin), X1 = A.x(o.xmax), Y0 = A.y(o.ymax), Y1 = A.y(o.ymin);
      for (let px = X0; px < X1; px += step) {
        for (let py = Y0; py < Y1; py += step) {
          const z = zOf(A.ix(px + step / 2), A.iy(py + step / 2));
          ctx.fillStyle = z > 0 ? rgba('teal', 0.16) : rgba('amber', 0.07);
          ctx.fillRect(px, py, Math.min(step, X1 - px), Math.min(step, Y1 - py));
        }
      }
      grid(ctx, H, A, o);
      // decision line
      ctx.save();
      clipRect(ctx, X0, Y0, X1, Y1);
      let seg = null;
      if (Math.abs(w2) > 1e-9) {
        const yAt = (x) => -(w1 * x + b) / w2;
        seg = [[A.x(-0.5), A.y(yAt(-0.5))], [A.x(1.5), A.y(yAt(1.5))]];
      } else if (Math.abs(w1) > 1e-9) {
        const xv = -b / w1;
        seg = [[A.x(xv), A.y(-0.5)], [A.x(xv), A.y(1.5)]];
      }
      if (seg) H.line(ctx, seg, '#ffffff', 2.2);
      ctx.restore();
      // points
      GATES[gate].forEach(([x1, x2, t], i) => {
        const px = A.x(x1), py = A.y(x2);
        const ok = pred(x1, x2) === t;
        if (i === focus) H.dot(ctx, px, py, 21, 'rgba(255,255,255,0.12)');
        ctx.beginPath(); ctx.arc(px, py, 16, 0, Math.PI * 2);
        ctx.strokeStyle = ok ? H.colors.good : H.colors.danger; ctx.lineWidth = 2.5; ctx.stroke();
        H.dot(ctx, px, py, 11, t ? H.colors.accent : '#1b2430', t ? null : H.colors.accent2);
        H.text(ctx, String(t), px, py + 4, { size: 12, mono: true, align: 'center', color: t ? '#0b0f14' : H.colors.accent2 });
      });
      H.text(ctx, 'x₂', X0 - 6, Y0 + 10, { size: 10, align: 'right', color: H.colors.muted });
      H.text(ctx, 'teal zone → outputs 1', X0 + 6, Y0 + 14, { size: 10, color: H.colors.accent });
      H.text(ctx, 'amber zone → outputs 0', X0 + 6, Y0 + 28, { size: 10, color: H.colors.accent2 });
      const sgn = (v, first) => (first ? (v < 0 ? '−' : '') : (v < 0 ? ' − ' : ' + ')) + Math.abs(v).toFixed(1);
      H.text(ctx, `${sgn(w1, true)}x₁${sgn(w2)}x₂${sgn(b)} = 0`, X1 - 4, Y1 - 6, { size: 9, mono: true, align: 'right', color: '#ffffff' });
      ctx.restore();
    };

    function update() {
      s1.setValue(w1); s2.setValue(w2); sb.setValue(b);
      const data = GATES[gate];
      let ok = 0;
      const rows = data.map(([x1, x2, t]) => {
        const z = zOf(x1, x2), y = pred(x1, x2);
        if (y === t) ok++;
        return [x1, x2, `<b>${H.fmt(z, 2)}</b>`, y, t,
          y === t ? '<span style="color:var(--good)">✓</span>' : '<span style="color:var(--danger)">✗</span>'];
      });
      table.update(rows);
      stats.set('ok', `${ok} / 4`);
      stats.setTone('ok', ok === 4 ? 'good' : ok >= 3 ? 'warn' : 'bad');
      stats.set('ep', String(epochs));
      if (!learnStop && !sticky) {
        if (ok === 4) msg(`🎉 All 4 correct! Your perceptron has learned <b>${gate}</b>. One straight line separates the 1s from the 0s.`);
        else msg(`${ok} of 4 points are correct. Points with a <span style="color:var(--danger)">red ring</span> are on the wrong side of the white line — adjust the sliders or press <b>Let it learn</b>.` +
          (gate === 'XOR' ? ' (Hint: try your best with XOR… is it even possible?)' : ''));
      }
      c.redraw();
    }

    function startLearn() {
      li = 0; epochErr = 0; epochs = 0;
      learnBtn.textContent = '⏸ Stop learning';
      msg('Learning… For each point: if the output is wrong, nudge each weight by <code>0.1 × (target − output) × input</code> and the bias by <code>0.1 × (target − output)</code>.');
      learnStop = H.interval(learnTick, 320);
    }
    function stopLearn() {
      if (learnStop) learnStop();
      learnStop = null;
      focus = -1;
      learnBtn.textContent = '▶ Let it learn (perceptron rule)';
    }
    function learnTick() {
      const [x1, x2, t] = GATES[gate][li];
      const e = t - pred(x1, x2);
      focus = li;
      if (e !== 0) {
        w1 = H.clamp(round2(w1 + LR * e * x1), -2, 2);
        w2 = H.clamp(round2(w2 + LR * e * x2), -2, 2);
        b = H.clamp(round2(b + LR * e), -2, 2);
        epochErr++;
      }
      li++;
      if (li === 4) {
        epochs++;
        if (epochErr === 0) {
          stopLearn();
          sticky = true;
          update();
          msg(`✅ Converged after <b>${epochs}</b> epoch${epochs > 1 ? 's' : ''}: a full pass with zero mistakes. The perceptron learned <b>${gate}</b> by itself!`);
          return;
        }
        if (epochs >= 30) {
          stopLearn();
          sticky = true;
          update();
          msg(gate === 'XOR'
            ? '❌ It never converges. <b>XOR is not linearly separable</b>: no single straight line can split (0,1),(1,0) from (0,0),(1,1). This exact limitation (Minsky &amp; Papert, 1969) is why we stack neurons into <b>hidden layers</b> — a 2-layer network solves XOR easily.'
            : 'Stopped after 30 epochs. Try “Random start” and learn again.');
          return;
        }
        li = 0; epochErr = 0;
      }
      update();
    }
    update();
  }

  /* =====================================================================
     LESSON 2 WIDGET — optimizers, dropout, early stopping
     ===================================================================== */
  function buildOptimizers(pane, H) {
    const fL = (x, y) => 0.1 * x * x + 2 * y * y;
    const grad = (x, y) => [0.2 * x, 4 * y];
    const DOM = { xmin: -5, xmax: 5, ymin: -3, ymax: 3 };
    const KINDS = {
      sgd: { label: 'SGD', color: () => H.colors.accent2, key: 'sgd' },
      momentum: { label: 'Momentum', color: () => H.colors.blue, key: 'mom' },
      adam: { label: 'Adam', color: () => H.colors.accent, key: 'adam' },
    };
    const MAX_STEPS = 250;
    let mode = 'sgd';
    let lr = 0.1;
    let noisy = false;
    let start = { x: -4.3, y: 2.2 };
    let runners = [];
    let step = 0;
    let stopFn = null;
    let lastA = null;

    const seg = H.segmented({
      label: 'Optimizer',
      options: [{ value: 'sgd', label: 'SGD' }, { value: 'momentum', label: 'Momentum' }, { value: 'adam', label: 'Adam' }, { value: 'race', label: 'Race all 3' }],
      value: mode,
      onChange: (v) => { mode = v; reset(); },
    });
    const lrSl = H.slider({
      label: 'Learning rate (step size)', min: 0.01, max: 1, step: 0.01, value: lr,
      format: (v) => H.fmt(v, 2), onInput: (v) => { lr = v; reset(); },
    });
    const noiseT = H.toggle({ label: 'Mini-batch noise (realistic SGD)', value: false, onChange: (v) => { noisy = v; reset(); } });
    const runBtn = H.button('▶ Run', () => (stopFn ? pause() : run()), { variant: 'primary' });
    const resetBtn = H.button('↺ Reset', () => reset());
    pane.append(
      H.note('The coloured map is a <b>loss landscape</b>: dark = low loss, bright = high loss. The model’s two weights are the ball’s position. Training = rolling the ball to the lowest point ✚. <b>Tip:</b> tap the map to choose a new start.'),
      H.controls(seg, lrSl, noiseT),
      H.row(runBtn, resetBtn),
    );
    const c = H.canvas(pane, { height: 300 });
    const stats = H.stats([
      { key: 'step', label: 'Step' },
      { key: 'sgd', label: 'SGD loss' },
      { key: 'mom', label: 'Momentum loss' },
      { key: 'adam', label: 'Adam loss' },
    ]);
    const out = H.output();
    pane.append(stats, out);

    function makeRunner(kind) {
      return { kind, x: start.x, y: start.y, vx: 0, vy: 0, mx: 0, my: 0, sx: 0, sy: 0, t: 0, path: [[start.x, start.y]], status: 'running', doneAt: 0 };
    }
    function reset() {
      pause();
      step = 0;
      runners = (mode === 'race' ? ['sgd', 'momentum', 'adam'] : [mode]).map(makeRunner);
      update();
      out.set(`Press <b>Run</b>. Starting loss = ${H.fmt(fL(start.x, start.y), 2)}. ` +
        (lr > 0.5 && (mode === 'sgd' || mode === 'race') ? '⚠️ This learning rate is very large for plain SGD on this valley — watch what happens.' : 'Try a tiny rate (0.02), a medium one (0.3) and a huge one (0.6+).'));
    }
    function stepRunner(r) {
      if (r.status !== 'running') return;
      let [gx, gy] = grad(r.x, r.y);
      if (noisy) { gx += H.randn() * 0.9; gy += H.randn() * 0.9; }
      r.t++;
      if (r.kind === 'sgd') {
        r.x -= lr * gx; r.y -= lr * gy;
      } else if (r.kind === 'momentum') {
        r.vx = 0.9 * r.vx + gx; r.vy = 0.9 * r.vy + gy;
        r.x -= lr * r.vx; r.y -= lr * r.vy;
      } else {
        const b1 = 0.9, b2 = 0.999, eps = 1e-8;
        r.mx = b1 * r.mx + (1 - b1) * gx; r.my = b1 * r.my + (1 - b1) * gy;
        r.sx = b2 * r.sx + (1 - b2) * gx * gx; r.sy = b2 * r.sy + (1 - b2) * gy * gy;
        const c1 = 1 - Math.pow(b1, r.t), c2 = 1 - Math.pow(b2, r.t);
        r.x -= (lr * (r.mx / c1)) / (Math.sqrt(r.sx / c2) + eps);
        r.y -= (lr * (r.my / c1)) / (Math.sqrt(r.sy / c2) + eps);
      }
      const L = fL(r.x, r.y);
      if (!Number.isFinite(L) || Math.abs(r.x) > 15 || Math.abs(r.y) > 9) {
        r.status = 'diverged'; r.doneAt = r.t;
        r.path.push([H.clamp(r.x, -15, 15), H.clamp(r.y, -9, 9)]);
        return;
      }
      r.path.push([r.x, r.y]);
      if (r.path.length > 600) r.path.shift();
      if (!noisy && L < 1e-3) { r.status = 'converged'; r.doneAt = r.t; }
    }
    const allDone = () => runners.every((r) => r.status !== 'running');
    function run() {
      if (stopFn) return;
      if (allDone() || step >= MAX_STEPS) reset();
      runBtn.textContent = '⏸ Pause';
      let acc = 0;
      stopFn = H.raf((dt) => {
        acc += dt;
        let changed = false;
        while (acc >= 1 / 30) {
          acc -= 1 / 30;
          runners.forEach(stepRunner);
          step++;
          changed = true;
          if (step >= MAX_STEPS || allDone()) {
            finish();
            return false;
          }
        }
        if (changed) update();
        return true;
      });
    }
    function pause() {
      if (stopFn) stopFn();
      stopFn = null;
      runBtn.textContent = '▶ Run';
    }
    function finish() {
      pause();
      update();
      const parts = runners.map((r) => {
        const name = `<b>${KINDS[r.kind].label}</b>`;
        if (r.status === 'diverged') return `${name}: 💥 diverged after ${r.doneAt} steps — the learning rate is too big, every step overshoots further.`;
        if (r.status === 'converged') return `${name}: ✅ reached the minimum in <b>${r.doneAt}</b> steps.`;
        return `${name}: stopped at loss ${H.fmt(fL(r.x, r.y), 4)} after ${MAX_STEPS} steps${noisy ? ' (noise keeps it jiggling near the bottom — that is normal for SGD)' : ' (still crawling — try a larger learning rate)'}.`;
      });
      out.set(parts.join('<br>'));
    }
    function update() {
      stats.set('step', String(step));
      ['sgd', 'mom', 'adam'].forEach((k) => { stats.set(k, '—'); stats.setTone(k, null); });
      runners.forEach((r) => {
        const k = KINDS[r.kind].key;
        if (r.status === 'diverged') { stats.set(k, '∞ diverged'); stats.setTone(k, 'bad'); return; }
        stats.set(k, H.fmt(fL(r.x, r.y), 4));
        stats.setTone(k, r.status === 'converged' ? 'good' : null);
      });
      c.redraw();
    }

    c.onDraw = (ctx, w, h) => {
      if (w < 60) return; // pane hidden / not laid out yet
      const A = H.axes(ctx, w, h, { ...DOM, draw: false, pad: 26 });
      lastA = A;
      const X0 = A.x(DOM.xmin), X1 = A.x(DOM.xmax), Y0 = A.y(DOM.ymax), Y1 = A.y(DOM.ymin);
      ctx.save();
      clipRect(ctx, X0, Y0, X1, Y1);
      const cs = 8, maxL = fL(5, 3);
      for (let px = X0; px < X1; px += cs) {
        for (let py = Y0; py < Y1; py += cs) {
          const L = fL(A.ix(px + cs / 2), A.iy(py + cs / 2));
          ctx.fillStyle = H.heat(0.04 + 0.5 * Math.sqrt(L / maxL));
          ctx.fillRect(px, py, cs + 0.5, cs + 0.5);
        }
      }
      // contour ellipses: 0.1x² + 2y² = level
      const sx = (X1 - X0) / (DOM.xmax - DOM.xmin), sy = (Y1 - Y0) / (DOM.ymax - DOM.ymin);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 1;
      [0.2, 0.8, 1.8, 3.2, 5, 8, 12].forEach((lv) => {
        ctx.beginPath();
        ctx.ellipse(A.x(0), A.y(0), Math.abs(Math.sqrt(lv / 0.1) * sx), Math.abs(Math.sqrt(lv / 2) * sy), 0, 0, Math.PI * 2);
        ctx.stroke();
      });
      // minimum marker
      H.line(ctx, [[A.x(0) - 7, A.y(0)], [A.x(0) + 7, A.y(0)]], '#ffffff', 2);
      H.line(ctx, [[A.x(0), A.y(0) - 7], [A.x(0), A.y(0) + 7]], '#ffffff', 2);
      // start
      ctx.beginPath(); ctx.arc(A.x(start.x), A.y(start.y), 7, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]);
      // paths + balls
      runners.forEach((r) => {
        const col = KINDS[r.kind].color();
        H.line(ctx, r.path.map(([x, y]) => [A.x(x), A.y(y)]), col, 1.8);
        r.path.forEach(([x, y], i) => { if (i % 3 === 0) H.dot(ctx, A.x(x), A.y(y), 1.8, col); });
        const [bx, by] = r.path[r.path.length - 1];
        H.dot(ctx, A.x(bx), A.y(by), 7, col, '#ffffff');
      });
      ctx.restore();
      // legend
      let lx = X0 + 8;
      runners.forEach((r) => {
        const col = KINDS[r.kind].color();
        H.dot(ctx, lx + 5, Y0 + 12, 5, col);
        H.text(ctx, KINDS[r.kind].label, lx + 14, Y0 + 16, { size: 11, color: '#ffffff' });
        lx += 26 + KINDS[r.kind].label.length * 7;
      });
      H.text(ctx, 'weight 1 →', X1 - 4, Y1 - 6, { size: 10, align: 'right', color: 'rgba(255,255,255,0.75)' });
      H.text(ctx, '↑ weight 2', X0 + 6, Y1 - 6, { size: 10, color: 'rgba(255,255,255,0.75)' });
    };

    const onDown = (e) => {
      if (!lastA) return;
      const p = c.pos(e);
      const x = lastA.ix(p.x), y = lastA.iy(p.y);
      if (x < DOM.xmin || x > DOM.xmax || y < DOM.ymin || y > DOM.ymax) return;
      start = { x: round2(x), y: round2(y) };
      reset();
    };
    c.canvas.addEventListener('pointerdown', onDown);
    c.canvas.style.cursor = 'crosshair';
    reset();
  }

  function buildDropout(pane, H) {
    const LAYERS = [4, 6, 6, 2];
    let rate = 0.5;
    let phase = 'train';
    let dropped = LAYERS.map((n) => new Array(n).fill(false));
    let steps = 0;
    let autoStop = null;

    const rateSl = H.slider({
      label: 'Dropout rate p', min: 0, max: 0.8, step: 0.05, value: rate,
      format: (v) => `${Math.round(v * 100)}%`, onInput: (v) => { rate = v; resample(); },
    });
    const phaseSeg = H.segmented({
      label: 'Phase',
      options: [{ value: 'train', label: 'Training' }, { value: 'test', label: 'Testing / using the app' }],
      value: phase,
      onChange: (v) => { phase = v; if (v === 'test') stopAuto(); update(); },
    });
    const stepBtn = H.button('⟳ Next training step', () => { if (phase !== 'train') { phase = 'train'; phaseSeg.setValue('train'); } resample(); }, { variant: 'primary' });
    const autoT = H.toggle({ label: 'Auto-play', value: false, onChange: (v) => (v ? startAuto() : stopAuto()) });
    pane.append(
      H.note('During training, dropout randomly switches off a fraction <b>p</b> of hidden neurons <em>at every step</em>. No neuron can rely on a specific partner, so the network learns sturdier, spread-out features.'),
      H.controls(rateSl, phaseSeg),
      H.row(stepBtn, autoT),
    );
    const c = H.canvas(pane, { height: 270 });
    const stats = H.stats([
      { key: 'steps', label: 'Training steps' },
      { key: 'off', label: 'Hidden neurons off' },
      { key: 'scale', label: 'Survivor scale 1/(1−p)' },
    ]);
    const out = H.output();
    pane.append(stats, out);

    function resample() {
      steps++;
      dropped = LAYERS.map((n, li) => {
        if (li === 0 || li === LAYERS.length - 1) return new Array(n).fill(false);
        const d = new Array(n).fill(0).map(() => Math.random() < rate);
        if (d.every(Boolean)) d[Math.floor(Math.random() * n)] = false; // keep at least one alive
        return d;
      });
      update();
    }
    function startAuto() {
      stopAuto();
      phase = 'train'; phaseSeg.setValue('train');
      autoStop = H.interval(resample, 850);
    }
    function stopAuto() {
      if (autoStop) autoStop();
      autoStop = null;
      autoT.setValue(false);
    }
    const isOff = (li, ni) => phase === 'train' && dropped[li][ni];

    c.onDraw = (ctx, w, h) => {
      if (w < 60) return; // pane hidden / not laid out yet
      const padX = Math.max(30, w * 0.08), padY = 30;
      const pos = LAYERS.map((n, li) => {
        const x = padX + (li * (w - 2 * padX)) / (LAYERS.length - 1);
        return new Array(n).fill(0).map((_, ni) => [x, padY + ((ni + 0.5) * (h - 2 * padY)) / n]);
      });
      const r = Math.min(13, ((h - 2 * padY) / 6) * 0.34);
      // edges
      for (let li = 0; li < LAYERS.length - 1; li++) {
        pos[li].forEach((a, i) => pos[li + 1].forEach((bb, j) => {
          const off = isOff(li, i) || isOff(li + 1, j);
          if (off) return;
          H.line(ctx, [a, bb], 'rgba(46,230,197,0.28)', 1);
        }));
      }
      // nodes
      pos.forEach((layer, li) => layer.forEach(([x, y], ni) => {
        const off = isOff(li, ni);
        const col = li === 0 ? H.colors.blue : li === LAYERS.length - 1 ? H.colors.accent2 : H.colors.accent;
        if (off) {
          H.dot(ctx, x, y, r, '#1b2430', 'rgba(255,107,107,0.7)');
          const k = r * 0.5;
          H.line(ctx, [[x - k, y - k], [x + k, y + k]], H.colors.danger, 2);
          H.line(ctx, [[x - k, y + k], [x + k, y - k]], H.colors.danger, 2);
        } else {
          H.dot(ctx, x, y, r, col, 'rgba(255,255,255,0.8)');
        }
      }));
      const names = ['Input', 'Hidden 1', 'Hidden 2', 'Output'];
      pos.forEach((layer, li) => H.text(ctx, names[li], layer[0][0], 16, { size: 11, align: 'center', color: H.colors.muted }));
      H.text(ctx, phase === 'train' ? `Training step #${steps}` : 'Test time: all neurons on', w / 2, h - 8, { size: 11, align: 'center', color: phase === 'train' ? H.colors.accent2 : H.colors.good });
    };

    function update() {
      const hidden = dropped.slice(1, -1).flat();
      const offCount = phase === 'train' ? hidden.filter(Boolean).length : 0;
      stats.set('steps', String(steps));
      stats.set('off', `${offCount} / ${hidden.length}`);
      stats.set('scale', rate >= 1 ? '—' : `×${H.fmt(1 / (1 - rate), 2)}`);
      if (phase === 'test') {
        out.set('At test time (e.g. when you actually use the app) <b>dropout is turned off</b>: every neuron works together. Because PyTorch/Keras use “inverted dropout” — scaling survivors by 1/(1−p) during training — no extra adjustment is needed now. Calling <code>model.eval()</code> in PyTorch does this switch.');
      } else if (rate === 0) {
        out.set('p = 0%: no dropout. Every neuron is always on, so neurons can “co-adapt” (memorise together) and the network may overfit.');
      } else {
        out.set(`This step, <b>${offCount}</b> of ${hidden.length} hidden neurons are switched off (expected ≈ ${H.fmt(rate * hidden.length, 1)}). The survivors’ outputs are multiplied by <b>${H.fmt(1 / (1 - rate), 2)}</b> so the total signal stays the same on average. Each step trains a different “thinned” network — like an ensemble of many small networks.` +
          (rate > 0.6 ? ' ⚠️ Very high rates make learning slow and unstable (underfitting).' : ''));
      }
      c.redraw();
    }
    resample();
  }

  function buildEarlyStop(pane, H) {
    const E = 60;
    let train = [], val = [];
    let patience = 5;

    const pSl = H.slider({
      label: 'Patience (epochs to wait for improvement)', min: 1, max: 20, step: 1, value: patience,
      onInput: (v) => { patience = v; update(); },
    });
    const newBtn = H.button('🎲 New training run', () => { gen(); update(); });
    pane.append(
      H.note('Training loss keeps falling, but validation loss (on unseen data) turns back up when the model starts <b>overfitting</b>. Early stopping watches validation loss and stops after <b>patience</b> epochs without improvement, then restores the best weights.'),
      H.controls(pSl),
      H.row(newBtn),
    );
    const c = H.canvas(pane, { height: 280 });
    const stats = H.stats([
      { key: 'best', label: 'Best epoch (restored)' },
      { key: 'bestv', label: 'Best val loss' },
      { key: 'stop', label: 'Stopped at epoch' },
      { key: 'saved', label: 'Epochs saved' },
    ]);
    const out = H.output();
    pane.append(stats, out);

    function gen() {
      train = []; val = [];
      const shift = H.rand(-4, 4);
      for (let e = 1; e <= E; e++) {
        train.push(Math.max(0.02, 0.08 + 0.92 * Math.exp(-e / 11) + H.randn() * 0.006));
        const over = Math.max(0, e - (17 + shift));
        val.push(0.22 + 0.78 * Math.exp(-e / 9) + 0.00022 * over * over + H.randn() * 0.014);
      }
    }
    function compute() {
      let best = Infinity, bestE = 1, wait = 0, stop = E;
      for (let e = 1; e <= E; e++) {
        const v = val[e - 1];
        if (v < best) { best = v; bestE = e; wait = 0; } else { wait++; }
        if (wait >= patience) { stop = e; break; }
      }
      let gMin = Infinity, gE = 1;
      val.forEach((v, i) => { if (v < gMin) { gMin = v; gE = i + 1; } });
      return { best, bestE, stop, gMin, gE };
    }

    c.onDraw = (ctx, w, h) => {
      if (w < 60) return; // pane hidden / not laid out yet
      if (!val.length) return;
      const R = compute();
      const o = { xmin: 0, xmax: E, ymin: 0, ymax: 1.25, xs: [0, 10, 20, 30, 40, 50, 60], ys: [0, 0.25, 0.5, 0.75, 1], xlabel: 'epoch', ylabel: 'loss' };
      const A = H.axes(ctx, w, h, { ...o, draw: false, pad: 34 });
      grid(ctx, H, A, o);
      // skipped region
      if (R.stop < E) {
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(A.x(R.stop), A.y(o.ymax), A.x(E) - A.x(R.stop), A.y(0) - A.y(o.ymax));
        if (A.x(E) - A.x(R.stop) > 80) H.text(ctx, 'skipped epochs', (A.x(R.stop) + A.x(E)) / 2, A.y(1.0), { size: 10, align: 'center', color: H.colors.muted });
      }
      const tp = train.map((v, i) => [A.x(i + 1), A.y(v)]);
      const vp = val.map((v, i) => [A.x(i + 1), A.y(Math.min(v, 1.25))]);
      H.line(ctx, tp, H.colors.blue, 2);
      H.line(ctx, vp.slice(R.stop - 1), 'rgba(255,181,71,0.35)', 2, [4, 4]);
      H.line(ctx, vp.slice(0, R.stop), H.colors.accent2, 2.4);
      // stop line
      H.line(ctx, [[A.x(R.stop), A.y(0)], [A.x(R.stop), A.y(o.ymax)]], H.colors.danger, 1.6, [5, 4]);
      H.text(ctx, `stop @${R.stop}`, A.x(R.stop) + 4, A.y(0.82), { size: 10, color: H.colors.danger });
      // best point
      H.dot(ctx, A.x(R.bestE), A.y(R.best), 6, H.colors.good, '#ffffff');
      H.text(ctx, `best @${R.bestE}`, A.x(R.bestE), A.y(R.best) + 18, { size: 10, align: 'center', color: H.colors.good });
      // legend
      const lx = A.x(0) + 34, ly = A.y(o.ymax) + 10;
      H.line(ctx, [[lx, ly], [lx + 16, ly]], H.colors.blue, 2);
      H.text(ctx, 'training loss', lx + 21, ly + 4, { size: 11 });
      H.line(ctx, [[lx + 112, ly], [lx + 128, ly]], H.colors.accent2, 2.4);
      H.text(ctx, 'validation loss', lx + 133, ly + 4, { size: 11 });
    };

    function update() {
      const R = compute();
      stats.set('best', String(R.bestE));
      stats.set('bestv', H.fmt(R.best, 3));
      stats.set('stop', String(R.stop));
      stats.set('saved', `${E - R.stop} of ${E}`);
      const tooEarly = R.best > R.gMin + 0.01;
      stats.setTone('bestv', tooEarly ? 'warn' : 'good');
      out.set(tooEarly
        ? `⚠️ Patience ${patience} was too short: a noisy bump fooled it. It stopped at epoch ${R.stop}, but the true best was epoch <b>${R.gE}</b> (val loss ${H.fmt(R.gMin, 3)}). Try a higher patience.`
        : `✅ Stopped at epoch <b>${R.stop}</b> and restored the weights from epoch <b>${R.bestE}</b> (lowest validation loss). Training on would only make the model memorise the training data.` +
          (patience >= 12 ? ' Large patience is safe but wastes more compute before stopping.' : ''));
      c.redraw();
    }
    gen();
    update();
  }

  /* =====================================================================
     LESSON 3 WIDGET — convolution playground + unrolled RNN
     ===================================================================== */
  function buildConv(pane, H) {
    const N = 10, K = 3, M = N - K + 1; // 10x10 input, 3x3 kernel, 8x8 output
    const ninth = 1 / 9;
    const KERNELS = {
      edge: { label: 'Edge detect (outline)', k: [[-1, -1, -1], [-1, 8, -1], [-1, -1, -1]], info: 'Center weight 8, neighbours −1. Flat areas sum to 0; only places where the pixel differs from its neighbours light up → outlines.' },
      blur: { label: 'Blur (box)', k: [[ninth, ninth, ninth], [ninth, ninth, ninth], [ninth, ninth, ninth]], info: 'Every weight is 1/9, so each output is the average of 9 pixels → a softer, blurred image (removes noise).' },
      sharpen: { label: 'Sharpen', k: [[0, -1, 0], [-1, 5, -1], [0, -1, 0]], info: 'Boost the centre (5) and subtract the 4 neighbours → edges become crisper while flat areas stay the same.' },
      vert: { label: 'Vertical edges (Sobel)', k: [[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]], info: 'Right column minus left column. Big positive = dark→bright going right; big negative = bright→dark. Horizontal lines are ignored.' },
      horiz: { label: 'Horizontal edges (Sobel)', k: [[-1, -2, -1], [0, 0, 0], [1, 2, 1]], info: 'Bottom row minus top row. Detects horizontal edges (like the top and bottom of a box) and ignores vertical ones.' },
    };
    const P = (rows) => rows.map((r) => r.split('').map((ch) => (ch === '#' ? 1 : 0)));
    const PRESETS = {
      Square: P(['..........', '..........', '..######..', '..#....#..', '..#....#..', '..#....#..', '..#....#..', '..######..', '..........', '..........']),
      Plus: P(['..........', '....##....', '....##....', '....##....', '.########.', '.########.', '....##....', '....##....', '....##....', '..........']),
      Diagonal: P(['#.........', '##........', '.##.......', '..##......', '...##.....', '....##....', '.....##...', '......##..', '.......##.', '........##']),
      Smiley: P(['..........', '..##..##..', '..##..##..', '..........', '..........', '.#......#.', '..#....#..', '...####...', '..........', '..........']),
    };
    let img = PRESETS.Square.map((r) => r.slice());
    let kname = 'vert';
    let mode = 'raw';
    let hover = null; // {r,c} in current output grid coordinates
    let anim = null; // {idx, stop}
    let drawing = false, paintVal = 1;
    let layIn = null, layOut = null;

    const kSel = H.select({
      label: 'Kernel (filter)',
      options: Object.entries(KERNELS).map(([v, o]) => ({ value: v, label: o.label })),
      value: kname,
      onChange: (v) => { kname = v; stopAnim(); update(); },
    });
    const modeSeg = H.segmented({
      label: 'Show output as',
      options: [{ value: 'raw', label: 'Feature map' }, { value: 'relu', label: '+ ReLU' }, { value: 'pool', label: '+ ReLU + Max-pool 2×2' }],
      value: mode,
      onChange: (v) => { mode = v; hover = null; stopAnim(); update(); },
    });
    const kGrid = H.el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, 40px)', gap: '4px', fontFamily: 'var(--font-mono)', fontSize: '12px' } });
    const kWrap = H.el('div', { class: 'lab-field' }, H.el('span', { class: 'lab-label' }, 'Kernel weights'), kGrid);
    const presetBtns = Object.keys(PRESETS).map((name) => H.button(name, () => { img = PRESETS[name].map((r) => r.slice()); stopAnim(); update(); }));
    const clearBtn = H.button('Clear', () => { img = img.map((r) => r.map(() => 0)); stopAnim(); update(); }, { variant: 'danger' });
    const animBtn = H.button('▶ Animate sliding window', () => (anim ? stopAnim() : startAnim()), { variant: 'primary' });

    pane.append(
      H.note('<b>Draw</b> on the left grid (click/tap &amp; drag). A 3×3 <b>kernel</b> slides over every position; at each stop it multiplies the 9 pixels by its 9 weights and adds them up → one number in the <b>feature map</b>. Hover a cell to see the maths.'),
      H.controls(kSel, kWrap, modeSeg),
      H.row(animBtn, ...presetBtns, clearBtn),
    );
    const inPanel = H.panel('Input image (10×10) — draw here');
    const outPanel = H.panel('Output');
    pane.appendChild(H.grid2(inPanel, outPanel));
    const cIn = H.canvas(inPanel, { height: 260 });
    const cOut = H.canvas(outPanel, { height: 260 });
    const outTitle = outPanel.querySelector('.lab-panel-title');
    const stats = H.stats([
      { key: 'max', label: 'Strongest response' },
      { key: 'min', label: 'Most negative' },
      { key: 'size', label: 'Output size' },
    ]);
    const calc = H.output();
    pane.append(stats, calc);

    const kfmt = (v) => (Math.abs(v - ninth) < 1e-9 ? '1/9' : String(v));
    function convMap() {
      const k = KERNELS[kname].k;
      const out = [];
      for (let r = 0; r < M; r++) {
        const row = [];
        for (let c = 0; c < M; c++) {
          let s = 0;
          for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) s += img[r + i][c + j] * k[i][j];
          row.push(Math.abs(s) < 1e-9 ? 0 : s);
        }
        out.push(row);
      }
      return out;
    }
    function shownMap() {
      const raw = convMap();
      if (mode === 'raw') return raw;
      const relu = raw.map((r) => r.map((v) => Math.max(0, v)));
      if (mode === 'relu') return relu;
      const pooled = [];
      for (let r = 0; r < M / 2; r++) {
        const row = [];
        for (let c = 0; c < M / 2; c++) row.push(Math.max(relu[2 * r][2 * c], relu[2 * r][2 * c + 1], relu[2 * r + 1][2 * c], relu[2 * r + 1][2 * c + 1]));
        pooled.push(row);
      }
      return pooled;
    }
    const outN = () => (mode === 'pool' ? M / 2 : M);
    const vfmt = (v) => (Number.isInteger(v) ? String(v) : H.fmt(v, 2));

    function layout(w, h, n) {
      const size = Math.max(40, Math.min(w, h) - 10);
      const cell = size / n;
      return { ox: (w - size) / 2, oy: (h - size) / 2, cell, n };
    }

    cIn.onDraw = (ctx, w, h) => {
      if (w < 60) return; // pane hidden / not laid out yet
      const L = (layIn = layout(w, h, N));
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          ctx.fillStyle = img[r][c] ? 'rgba(230,237,243,0.92)' : 'rgba(255,255,255,0.04)';
          ctx.fillRect(L.ox + c * L.cell + 1, L.oy + r * L.cell + 1, L.cell - 2, L.cell - 2);
        }
      }
      if (hover) {
        const pool = mode === 'pool';
        const r0 = pool ? hover.r * 2 : hover.r, c0 = pool ? hover.c * 2 : hover.c;
        const span = pool ? K + 1 : K;
        ctx.fillStyle = rgba('amber', 0.16);
        ctx.fillRect(L.ox + c0 * L.cell, L.oy + r0 * L.cell, span * L.cell, span * L.cell);
        ctx.strokeStyle = H.colors.accent2; ctx.lineWidth = 2.5;
        ctx.strokeRect(L.ox + c0 * L.cell, L.oy + r0 * L.cell, span * L.cell, span * L.cell);
        if (!pool && L.cell >= 20) {
          const k = KERNELS[kname].k;
          for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) {
            H.text(ctx, kfmt(k[i][j]), L.ox + (c0 + j) * L.cell + L.cell - 3, L.oy + (r0 + i) * L.cell + 11,
              { size: 9, mono: true, align: 'right', color: img[r0 + i][c0 + j] ? '#9a5b00' : H.colors.accent2 });
          }
        }
      }
    };

    cOut.onDraw = (ctx, w, h) => {
      if (w < 60) return; // pane hidden / not laid out yet
      const map = shownMap();
      const n = outN();
      const L = (layOut = layout(w, h, n));
      let maxAbs = 0;
      map.forEach((r) => r.forEach((v) => { maxAbs = Math.max(maxAbs, Math.abs(v)); }));
      if (maxAbs === 0) maxAbs = 1;
      const revealed = anim ? anim.idx : n * n;
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const x = L.ox + c * L.cell + 1, y = L.oy + r * L.cell + 1, s = L.cell - 2;
          const idx = r * n + c;
          ctx.fillStyle = 'rgba(255,255,255,0.04)';
          ctx.fillRect(x, y, s, s);
          if (idx > revealed) continue;
          const v = map[r][c];
          if (v !== 0) {
            ctx.fillStyle = v > 0 ? rgba('teal', 0.15 + 0.85 * (v / maxAbs)) : rgba('amber', 0.15 + 0.85 * (-v / maxAbs));
            ctx.fillRect(x, y, s, s);
          }
          if (L.cell >= 24) {
            const strong = Math.abs(v) / maxAbs > 0.55;
            H.text(ctx, vfmt(v), x + s / 2, y + s / 2 + 4, { size: L.cell >= 40 ? 12 : 10, mono: true, align: 'center', color: strong ? '#0b0f14' : H.colors.muted });
          }
        }
      }
      if (hover) {
        ctx.strokeStyle = H.colors.accent2; ctx.lineWidth = 2.5;
        ctx.strokeRect(L.ox + hover.c * L.cell, L.oy + hover.r * L.cell, L.cell, L.cell);
      }
    };

    function cellAt(L, e) {
      if (!L) return null;
      const p = (e.currentTarget === cIn.canvas ? cIn : cOut).pos(e);
      const c = Math.floor((p.x - L.ox) / L.cell), r = Math.floor((p.y - L.oy) / L.cell);
      if (r < 0 || c < 0 || r >= L.n || c >= L.n) return null;
      return { r, c };
    }
    const sameCell = (a, b) => (a === b) || (!!a && !!b && a.r === b.r && a.c === b.c);
    function hoverFromInput(cell) {
      if (!cell) return null;
      const r = H.clamp(cell.r - 1, 0, M - 1), c = H.clamp(cell.c - 1, 0, M - 1);
      return mode === 'pool' ? { r: Math.floor(r / 2), c: Math.floor(c / 2) } : { r, c };
    }
    // input canvas: draw + hover
    cIn.canvas.style.touchAction = 'none';
    cIn.canvas.style.cursor = 'pointer';
    cIn.canvas.addEventListener('pointerdown', (e) => {
      const cell = cellAt(layIn, e);
      if (!cell) return;
      e.preventDefault();
      stopAnim();
      drawing = true;
      paintVal = img[cell.r][cell.c] ? 0 : 1;
      img[cell.r][cell.c] = paintVal;
      try { cIn.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      hover = hoverFromInput(cell);
      update();
    });
    cIn.canvas.addEventListener('pointermove', (e) => {
      const cell = cellAt(layIn, e);
      let changed = false;
      if (drawing && cell && img[cell.r][cell.c] !== paintVal) { img[cell.r][cell.c] = paintVal; changed = true; }
      if (!anim) {
        const nh = hoverFromInput(cell);
        if (!sameCell(nh, hover)) { hover = nh; changed = true; }
      }
      if (changed) update();
    });
    const endDraw = () => { drawing = false; };
    cIn.canvas.addEventListener('pointerup', endDraw);
    cIn.canvas.addEventListener('pointercancel', endDraw);
    cIn.canvas.addEventListener('pointerleave', () => { if (!drawing && !anim) { hover = null; update(); } });
    // output canvas: hover
    cOut.canvas.addEventListener('pointermove', (e) => {
      if (anim) return;
      const nh = cellAt(layOut, e);
      if (!sameCell(nh, hover)) { hover = nh; update(); }
    });
    cOut.canvas.addEventListener('pointerdown', (e) => {
      if (anim) return;
      hover = cellAt(layOut, e);
      update();
    });
    cOut.canvas.addEventListener('pointerleave', () => { if (!anim) { hover = null; update(); } });

    function startAnim() {
      stopAnim();
      const n = outN();
      anim = { idx: 0, stop: null };
      animBtn.textContent = '⏸ Stop animation';
      hover = { r: 0, c: 0 };
      update();
      anim.stop = H.interval(() => {
        if (!anim) return;
        anim.idx++;
        if (anim.idx >= n * n) { stopAnim(); hover = { r: n - 1, c: n - 1 }; update(); return; }
        hover = { r: Math.floor(anim.idx / n), c: anim.idx % n };
        update();
      }, mode === 'pool' ? 420 : 160);
    }
    function stopAnim() {
      if (anim && anim.stop) anim.stop();
      anim = null;
      animBtn.textContent = '▶ Animate sliding window';
    }

    function renderKernel() {
      const k = KERNELS[kname].k;
      kGrid.innerHTML = '';
      k.flat().forEach((v) => {
        const bg = v > 0 ? 'rgba(46,230,197,0.22)' : v < 0 ? 'rgba(255,181,71,0.22)' : 'var(--surface-3)';
        kGrid.appendChild(H.el('div', { style: { background: bg, borderRadius: '6px', padding: '6px 0', textAlign: 'center', color: 'var(--text)' } }, kfmt(v)));
      });
    }

    function update() {
      renderKernel();
      const map = shownMap();
      const n = outN();
      let mx = -Infinity, mn = Infinity, mxAt = null;
      map.forEach((row, r) => row.forEach((v, c) => { if (v > mx) { mx = v; mxAt = [r, c]; } if (v < mn) mn = v; }));
      stats.set('max', `${vfmt(mx)}${mxAt && mx > 0 ? ` @ (${mxAt[0]},${mxAt[1]})` : ''}`);
      stats.set('min', vfmt(mn));
      stats.set('size', `${n}×${n}`);
      if (outTitle) {
        outTitle.textContent = mode === 'raw' ? 'Feature map (8×8) — teal = positive, amber = negative'
          : mode === 'relu' ? 'Feature map after ReLU (negatives → 0)' : 'After 2×2 max pooling (4×4)';
      }
      let html = `<b>${KERNELS[kname].label}:</b> ${KERNELS[kname].info}`;
      if (hover) {
        if (mode === 'pool') {
          const raw = convMap();
          const vals = [[0, 0], [0, 1], [1, 0], [1, 1]].map(([a, b]) => Math.max(0, raw[2 * hover.r + a][2 * hover.c + b]));
          html += `<br><br><b>Pooled cell (${hover.r},${hover.c})</b> = max(${vals.map(vfmt).join(', ')}) = <b>${vfmt(Math.max(...vals))}</b><br>` +
            'It keeps only the strongest of 4 neighbouring feature-map values: the map shrinks from 8×8 to 4×4 (75% fewer numbers) while keeping “was the feature here?”.';
        } else {
          const k = KERNELS[kname].k;
          const terms = [];
          let s = 0;
          for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) {
            const px = img[hover.r + i][hover.c + j];
            s += px * k[i][j];
            terms.push(`${px}×${k[i][j] < 0 ? `(${kfmt(k[i][j])})` : kfmt(k[i][j])}`);
          }
          if (Math.abs(s) < 1e-9) s = 0;
          const shown = mode === 'relu' ? Math.max(0, s) : s;
          html += `<br><br><b>Window at row ${hover.r}, col ${hover.c}:</b><br><code>${terms.slice(0, 3).join(' + ')} +<br>${terms.slice(3, 6).join(' + ')} +<br>${terms.slice(6).join(' + ')}</code><br>= <b>${vfmt(s)}</b>` +
            (mode === 'relu' ? ` → ReLU → <b>${vfmt(shown)}</b>` : '') +
            (Math.abs(s) < 1e-9 ? ' (no pattern match here)' : s > 0 ? ' (pattern found ✔)' : ' (opposite pattern)');
        }
      } else {
        html += '<br><br>Hover or tap a cell (or press Animate) to see the multiply-and-add for that window.';
      }
      calc.set(html);
      cIn.redraw();
      cOut.redraw();
    }
    update();
  }

  function buildRNN(pane, H) {
    // fixed toy weights (scaled so memory fades gradually, like a real plain RNN)
    const W = [[1.0, -0.6, 0.4], [-0.5, 0.9, 0.7], [0.6, 0.5, -0.9], [-0.8, 0.3, 0.6]].map((r) => r.map((v) => v * 0.6));
    const U = [[0.5, -0.3, 0.2, 0.1], [0.2, 0.4, -0.3, 0.2], [-0.1, 0.3, 0.5, -0.2], [0.3, -0.2, 0.1, 0.4]].map((r) => r.map((v) => v * 1.3));
    const B = [0.1, -0.1, 0.05, 0];
    const MAXLEN = 12;
    const embed = (ch) => {
      const k = ch.toLowerCase().charCodeAt(0);
      return [Math.sin(k * 1.7), Math.cos(k * 0.9), Math.sin(k * 0.37 + 1)];
    };
    const cell = (x, hPrev) => W.map((row, i) => {
      let s = B[i];
      for (let j = 0; j < 3; j++) s += row[j] * x[j];
      for (let j = 0; j < 4; j++) s += U[i][j] * hPrev[j];
      return Math.tanh(s);
    });
    const runSeq = (chars) => {
      const hs = [];
      let h = [0, 0, 0, 0];
      chars.forEach((ch) => { h = cell(embed(ch), h); hs.push(h); });
      return hs;
    };
    const norm = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));

    let word = 'hello';
    let chars = word.split('');
    let hs = runSeq(chars);
    let t = chars.length - 1;
    let playStop = null;

    const inp = H.input({
      label: `Type a word (max ${MAXLEN} letters)`, value: word, placeholder: 'e.g. hello',
      onInput: (v) => {
        word = String(v || '').replace(/\s+/g, '').slice(0, MAXLEN);
        chars = word.split('');
        hs = runSeq(chars);
        t = chars.length - 1;
        stopPlay();
        update();
      },
    });
    const prevBtn = H.button('◀ Step', () => { stopPlay(); if (chars.length) { t = Math.max(0, t - 1); update(); } });
    const nextBtn = H.button('Step ▶', () => { stopPlay(); if (chars.length) { t = Math.min(chars.length - 1, t + 1); update(); } });
    const playBtn = H.button('▶ Play from start', () => (playStop ? stopPlay() : startPlay()), { variant: 'primary' });
    pane.append(
      H.note('An RNN reads one character at a time. After each one it updates a small <b>hidden state</b> (its memory, here 4 numbers) using the new character <em>and</em> the previous memory: <code>hₜ = tanh(W·xₜ + U·hₜ₋₁ + b)</code>. The same W and U are reused at every step.'),
      H.controls(inp),
      H.row(playBtn, prevBtn, nextBtn),
    );
    const c = H.canvas(pane, { height: 210 });
    const bars = H.bars([]);
    const stats = H.stats([
      { key: 'step', label: 'Time step' },
      { key: 'char', label: 'Reading' },
      { key: 'mem', label: '1st letter’s influence left' },
    ]);
    const out = H.output();
    pane.append(H.grid2(H.panel('Hidden state hₜ (memory)', bars), H.panel('What is happening', out)), stats);

    c.onDraw = (ctx, w, h) => {
      if (w < 60) return; // pane hidden / not laid out yet
      const n = chars.length;
      if (!n) {
        H.text(ctx, 'Type a word above to unroll the RNN', w / 2, h / 2, { size: 13, align: 'center', color: H.colors.muted });
        return;
      }
      const gap = n > 7 && w < 520 ? 4 : 10;
      const cw = Math.min(78, (w - 20 - gap * (n - 1)) / n);
      const total = n * cw + (n - 1) * gap;
      const x0 = (w - total) / 2;
      const boxY = 44, boxH = 74, xY = boxY + boxH + 46;
      for (let i = 0; i < n; i++) {
        const x = x0 + i * (cw + gap);
        const active = i === t, future = i > t;
        ctx.globalAlpha = future ? 0.25 : 1;
        // x input
        H.dot(ctx, x + cw / 2, xY, Math.min(15, cw / 2.4), active ? H.colors.accent2 : '#1b2430', H.colors.accent2);
        H.text(ctx, chars[i], x + cw / 2, xY + 5, { size: 13, mono: true, align: 'center', color: active ? '#0b0f14' : H.colors.accent2 });
        H.line(ctx, [[x + cw / 2, xY - 16], [x + cw / 2, boxY + boxH + 3]], H.colors.faint, 1.5);
        // box
        ctx.fillStyle = 'rgba(255,255,255,0.04)';
        ctx.fillRect(x, boxY, cw, boxH);
        ctx.strokeStyle = active ? H.colors.accent : 'rgba(255,255,255,0.2)';
        ctx.lineWidth = active ? 2.5 : 1;
        ctx.strokeRect(x, boxY, cw, boxH);
        // hidden values as 4 vertical bars
        const hv = hs[i];
        const bw = (cw - 10) / 4, mid = boxY + boxH / 2;
        H.line(ctx, [[x + 4, mid], [x + cw - 4, mid]], 'rgba(255,255,255,0.15)', 1);
        hv.forEach((v, j) => {
          const bh = v * (boxH / 2 - 6);
          ctx.fillStyle = v >= 0 ? H.colors.accent : H.colors.accent2;
          ctx.fillRect(x + 5 + j * bw + 1, Math.min(mid, mid - bh), Math.max(2, bw - 2), Math.abs(bh));
        });
        H.text(ctx, `h${i + 1}`, x + cw / 2, boxY - 8, { size: 11, mono: true, align: 'center', color: active ? H.colors.accent : H.colors.muted });
        // recurrent arrow
        if (i < n - 1) {
          const ax = x + cw + 1, bx = x + cw + gap - 1, ay = boxY + boxH / 2;
          H.line(ctx, [[ax, ay], [bx, ay]], H.colors.text, 1.5);
          H.line(ctx, [[bx - 4, ay - 3], [bx, ay], [bx - 4, ay + 3]], H.colors.text, 1.5);
        }
        ctx.globalAlpha = 1;
      }
      H.text(ctx, 'memory flows left → right; each letter updates it', w / 2, 18, { size: 11, align: 'center', color: H.colors.muted });
    };

    function influence() {
      // How much does changing the FIRST letter still change the memory at step t?
      if (!chars.length) return null;
      const alt = chars.slice(0, t + 1);
      alt[0] = alt[0].toLowerCase() === 'z' ? 'a' : 'z';
      const a = runSeq(chars.slice(0, t + 1)), b = runSeq(alt);
      const d1 = norm(a[0], b[0]);
      if (d1 < 1e-9) return null;
      return H.clamp(norm(a[t], b[t]) / d1, 0, 9.99);
    }

    function update() {
      if (!chars.length) {
        bars.update([]);
        stats.set('step', '—'); stats.set('char', '—'); stats.set('mem', '—');
        out.set('Type a word to start.');
        c.redraw();
        return;
      }
      t = H.clamp(t, 0, chars.length - 1);
      const hv = hs[t];
      bars.update(hv.map((v, j) => ({
        label: `h[${j + 1}]`, value: (v + 1) / 2, display: H.fmt(v, 2),
        color: v >= 0 ? 'var(--accent)' : 'var(--accent-2)',
      })));
      const inf = influence();
      stats.set('step', `${t + 1} / ${chars.length}`);
      stats.set('char', `“${chars[t]}”`);
      stats.set('mem', inf === null ? '—' : `${Math.round(Math.min(inf, 1) * 100)}%`);
      stats.setTone('mem', inf === null ? null : inf > 0.5 ? 'good' : inf > 0.15 ? 'warn' : 'bad');
      out.set(t === 0
        ? `Step 1: memory starts as all zeros. Reading “<b>${chars[0]}</b>” gives the first hidden state h1 (bars range from −1 to +1 because of tanh).`
        : `Step ${t + 1}: reading “<b>${chars[t]}</b>”. New memory = mix of this letter + the old memory h${t}. So h${t + 1} summarises “<b>${chars.slice(0, t + 1).join('')}</b>”.` +
          (inf !== null && inf < 0.15 ? '<br>⚠️ The first letter has almost faded from memory — this is the <b>vanishing gradient / short memory</b> problem that LSTMs and later Transformers fix.' : ' Try a long word like <em>extraordinary</em> and watch the first letter’s influence fade.'));
      c.redraw();
    }
    function startPlay() {
      if (!chars.length) return;
      stopPlay();
      t = 0;
      playBtn.textContent = '⏸ Pause';
      update();
      playStop = H.interval(() => {
        if (t >= chars.length - 1) { stopPlay(); return; }
        t++;
        update();
      }, 700);
    }
    function stopPlay() {
      if (playStop) playStop();
      playStop = null;
      playBtn.textContent = '▶ Play from start';
    }
    update();
  }

  /* =====================================================================
     MODULE REGISTRATION
     ===================================================================== */
  Tutor.registerModule({
    id: 'dl',
    num: '02',
    title: 'Deep Learning',
    short: 'DL',
    tagline: 'Understand how neural networks think, learn and see — from a single neuron to CNNs, RNNs and the road to Transformers.',
    hue: 145,
    lessons: [
      /* ------------------------------------------------------------- */
      {
        id: 'dl-fundamentals',
        title: 'Neural Network Fundamentals',
        widget: {
          title: 'Interactive Lab: Neuron Workbench',
          description: 'Explore activation curves and their slopes, turn logits into softmax probabilities, then tune (or auto-train) a perceptron to learn logic gates.',
          render(root, H) {
            tabs(root, H, [
              { label: '① Activations', build: buildActivation },
              { label: '② Softmax', build: buildSoftmax },
              { label: '③ Perceptron', build: buildPerceptron },
            ]);
          },
        },
      },

      /* ------------------------------------------------------------- */
      {
        id: 'dl-optimization',
        title: 'Optimization & Regularization',
        widget: {
          title: 'Interactive Lab: Training Dynamics',
          description: 'Race SGD, Momentum and Adam down a loss valley with your learning rate, watch dropout silence neurons, and tune early-stopping patience.',
          render(root, H) {
            tabs(root, H, [
              { label: '① Optimizers', build: buildOptimizers },
              { label: '② Dropout', build: buildDropout },
              { label: '③ Early stopping', build: buildEarlyStop },
            ]);
          },
        },
      },

      /* ------------------------------------------------------------- */
      {
        id: 'dl-architectures',
        title: 'Core Architectures: CNNs & RNNs',
        widget: {
          title: 'Interactive Lab: Convolution & Recurrence',
          description: 'Draw on a pixel grid, pick a kernel and watch the feature map (and pooling) form; then type a word to see an RNN’s memory update letter by letter.',
          render(root, H) {
            tabs(root, H, [
              { label: '① Convolution', build: buildConv },
              { label: '② RNN memory', build: buildRNN },
            ]);
          },
        },
      },
    ],
  });
})();
