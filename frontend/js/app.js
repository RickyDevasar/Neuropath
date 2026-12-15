/* ==========================================================================
   NeuralPath — application shell
   Router, sidebar, home, lesson renderer, quiz, progress, search, auth, AI tutor.
   Lesson text + progress + tutor answers come from the FastAPI backend (see js/api.js).
   ========================================================================== */
(async function () {
  'use strict';

  const { el, escapeHTML } = Tutor;
  const $ = (sel, root = document) => root.querySelector(sel);

  /* ------------------------------------------------------------ icons */
  const ICON = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h14V10"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    bulb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/></svg>',
    flask: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7 15h10"/></svg>',
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    arrowR: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  };
  const icon = (name) => ICON[name] || '';

  /* ------------------------------------------------------------ data (course map from the API) */
  let modules = [];
  try {
    modules = await API.get('/api/modules');
  } catch (err) {
    $('#main').innerHTML = `<div class="view"><h1 style="font-size:28px">Can't load the course</h1><p style="color:var(--text-muted)">${escapeHTML(err.message)}</p><p style="color:var(--text-muted)">Start the backend (see README) and refresh this page.</p></div>`;
    return;
  }
  const lessons = [];
  modules.forEach((m, mi) => {
    m.lessons.forEach((l, li) => {
      l._module = m;
      l._mi = mi;
      l._li = li;
      l._index = lessons.length;
      l.concepts = Array.isArray(l.concepts) ? l.concepts : [];
      l.quiz = [];
      lessons.push(l);
    });
  });
  const lessonById = Object.fromEntries(lessons.map((l) => [l.id, l]));

  /* Full lesson text is fetched on demand and merged into the catalog entry. */
  const lessonCache = {};
  function loadLesson(id) {
    if (!lessonCache[id]) {
      lessonCache[id] = API.get(`/api/lessons/${encodeURIComponent(id)}`).then((full) => {
        const l = lessonById[id];
        ['summary', 'duration', 'simple', 'analogy', 'concepts', 'howItWorks', 'takeaways', 'quiz', 'widget'].forEach((k) => {
          if (full[k] !== undefined) l[k] = full[k];
        });
        l.concepts = Array.isArray(l.concepts) ? l.concepts : [];
        l.quiz = Array.isArray(l.quiz) ? l.quiz : [];
        l._full = true;
        return l;
      }).catch((e) => { delete lessonCache[id]; throw e; });
    }
    return lessonCache[id];
  }

  /* ------------------------------------------------------------ state */
  const STORE_KEY = 'neuralpath-progress-v1';
  const state = (() => {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY)) || {};
      return { done: s.done || {}, quiz: s.quiz || {}, last: s.last || null };
    } catch (e) {
      return { done: {}, quiz: {}, last: null };
    }
  })();
  const save = () => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* storage unavailable */ }
  };
  const doneCount = () => lessons.filter((l) => state.done[l.id]).length;

  /* ------------------------------------------------------------ toast */
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }

  /* ------------------------------------------------------------ progress UI */
  function updateProgress() {
    const total = lessons.length || 1;
    const d = doneCount();
    $('#progress-count').textContent = `${d}/${lessons.length}`;
    const circ = 2 * Math.PI * 15;
    $('#progress-ring-fill').style.strokeDashoffset = String(circ * (1 - d / total));
    document.querySelectorAll('[data-lesson-link]').forEach((a) => {
      a.closest('.side-lesson, .path-lesson')?.classList.toggle('done', !!state.done[a.dataset.lessonLink]);
    });
    document.querySelectorAll('.path-lesson[data-lesson-link]').forEach((a) => a.classList.toggle('done', !!state.done[a.dataset.lessonLink]));
    document.querySelectorAll('[data-mod-progress]').forEach((bar) => {
      const m = modules.find((x) => x.id === bar.dataset.modProgress);
      if (!m) return;
      const c = m.lessons.filter((l) => state.done[l.id]).length;
      bar.querySelector('div').style.width = `${(c / m.lessons.length) * 100}%`;
      const lab = bar.nextElementSibling;
      if (lab) lab.textContent = `${c}/${m.lessons.length} complete`;
    });
    document.querySelectorAll('[data-mod-meta]').forEach((s) => {
      const m = modules.find((x) => x.id === s.dataset.modMeta);
      if (m) s.textContent = `${m.lessons.filter((l) => state.done[l.id]).length}/${m.lessons.length}`;
    });
  }

  /* ------------------------------------------------------------ sidebar */
  const openModules = new Set();
  function renderSidebar(activeId) {
    const side = $('#sidebar');
    side.innerHTML = '';
    side.appendChild(el('a', { href: '#/', class: `side-home ${activeId ? '' : 'active'}`, id: 'side-home', html: `${icon('home')}<span>Course overview</span>` }));
    modules.forEach((m) => {
      const isActiveMod = activeId && m.lessons.some((l) => l.id === activeId);
      if (isActiveMod) openModules.add(m.id);
      const wrap = el('div', { class: `side-module ${openModules.has(m.id) ? 'open' : ''}`, style: `--hue:${m.hue}` });
      const head = el('button', {
        class: 'side-module-head', type: 'button', id: `side-mod-${m.id}`,
        'aria-expanded': openModules.has(m.id) ? 'true' : 'false',
        onclick: () => {
          const open = !wrap.classList.contains('open');
          wrap.classList.toggle('open', open);
          head.setAttribute('aria-expanded', open ? 'true' : 'false');
          open ? openModules.add(m.id) : openModules.delete(m.id);
        },
      });
      head.innerHTML = `<span class="side-num">${escapeHTML(m.num)}</span><span class="side-module-title">${escapeHTML(m.title)}</span><span class="side-module-meta" data-mod-meta="${m.id}"></span><span class="side-chevron">${icon('chevron')}</span>`;
      const list = el('div');
      m.lessons.forEach((l) => {
        const li = el('li', { class: `side-lesson ${state.done[l.id] ? 'done' : ''}` },
          el('a', {
            href: `#/lesson/${l.id}`, 'data-lesson-link': l.id, class: l.id === activeId ? 'active' : '',
            html: `<span class="side-check">${icon('check')}</span><span>${escapeHTML(l.title)}</span>`,
          }));
        list.appendChild(li);
      });
      wrap.append(head, el('ul', { class: 'side-lessons' }, list));
      side.appendChild(wrap);
    });
    const foot = el('div', { class: 'side-foot' },
      el('div', { html: `Progress is saved in this browser. <b>Tip:</b> press <span class="kbd">Ctrl K</span> to search any concept.` }),
      el('button', {
        class: 'btn btn-ghost btn-sm', id: 'reset-progress', type: 'button',
        onclick: () => {
          if (!confirm('Reset all lesson progress and quiz scores?')) return;
          state.done = {}; state.quiz = {}; save(); route();
          if (API.token) API.del('/api/progress').catch(() => {});
          toast('Progress reset');
        },
      }, 'Reset progress'));
    side.appendChild(foot);
    updateProgress();
  }

  /* ------------------------------------------------------------ python highlighter */
  const PY_KW = /\b(def|return|import|from|as|for|in|if|else|elif|while|class|with|lambda|None|True|False|and|or|not|try|except|yield|await|async|pass|is)\b/;
  function highlightPy(src) {
    const re = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|f?"[^"\n]*"|f?'[^'\n]*')|\b(def|return|import|from|as|for|in|if|else|elif|while|class|with|lambda|None|True|False|and|or|not|try|except|yield|await|async|pass|is)\b|\b(\d+(?:\.\d+)?(?:e-?\d+)?)\b|\b([A-Za-z_]\w*)(?=\()/g;
    let out = '', last = 0, m;
    while ((m = re.exec(src))) {
      out += escapeHTML(src.slice(last, m.index));
      const t = escapeHTML(m[0]);
      if (m[1]) out += `<span class="tk-c">${t}</span>`;
      else if (m[2]) out += `<span class="tk-s">${t}</span>`;
      else if (m[3]) out += `<span class="tk-k">${t}</span>`;
      else if (m[4]) out += `<span class="tk-n">${t}</span>`;
      else if (m[5]) out += PY_KW.test(m[5]) ? `<span class="tk-k">${t}</span>` : `<span class="tk-f">${t}</span>`;
      last = re.lastIndex;
    }
    return out + escapeHTML(src.slice(last));
  }

  function codeBlock(code, lang = 'python') {
    const pre = el('pre', { html: highlightPy(code.replace(/^\n+|\s+$/g, '')) });
    const copy = el('button', {
      type: 'button',
      onclick: () => {
        const done = () => { copy.textContent = 'copied ✓'; setTimeout(() => (copy.textContent = 'copy'), 1500); };
        if (navigator.clipboard) navigator.clipboard.writeText(code.trim()).then(done, done);
        else done();
      },
    }, 'copy');
    return el('div', { class: 'code-block' }, el('div', { class: 'code-block-bar' }, el('span', null, lang), copy), pre);
  }

  /* ------------------------------------------------------------ view lifecycle */
  let viewH = null;
  function newView() {
    if (viewH) viewH.destroy();
    viewH = Tutor.createHelpers();
    const main = $('#main');
    main.innerHTML = '';
    return { main, H: viewH };
  }

  /* ------------------------------------------------------------ HOME */
  function renderHome() {
    document.title = 'NeuralPath — Interactive AI/ML Tutor | Learn ML, Deep Learning, NLP, LLMs, RAG & Agents';
    const { main, H } = newView();
    const view = el('div', { class: 'view view-wide view-enter' });
    const totalConcepts = lessons.reduce((s, l) => s + l.concepts.length, 0);
    const resume = state.last && lessonById[state.last] ? lessonById[state.last] : null;
    const firstUndone = lessons.find((l) => !state.done[l.id]) || lessons[0];

    const visual = el('div', { class: 'hero-visual', 'aria-hidden': 'true' });
    visual.innerHTML = `<div class="hero-visual-bar"><i></i><i></i><i></i><span>forward_pass.live — network learning “is this spam?”</span></div>`;
    const caption = el('div', { class: 'hero-visual-caption', html: '<span>epoch <b id="hv-epoch">1</b></span><span>loss <b id="hv-loss">0.693</b></span><span>accuracy <b id="hv-acc">50%</b></span>' });
    visual.appendChild(caption);

    const hero = el('section', { class: 'hero' },
      el('div', null,
        el('div', { class: 'eyebrow' }, 'Interactive AI/ML course'),
        el('h1', { html: 'Learn AI by <em>playing</em> with it, not just reading about it.' }),
        el('p', { class: 'lead' }, 'From data cleaning to AI agents — every concept explained in simple words, with an easy example, a real-life use, and a hands-on lab you can poke at.'),
        el('div', { class: 'hero-actions' },
          el('a', { class: 'btn btn-primary', id: 'cta-start', href: `#/lesson/${(resume || firstUndone)?.id || ''}`, html: `${resume ? 'Continue learning' : 'Start learning'} ${icon('arrowR')}` }),
          el('button', { class: 'btn btn-ghost', id: 'cta-tutor', type: 'button', onclick: () => openTutor(), html: `${icon('spark')} Ask the AI tutor` })),
        el('div', { class: 'hero-stats' },
          el('div', { class: 'hero-stat', html: `<b>${modules.length}</b><span>modules</span>` }),
          el('div', { class: 'hero-stat', html: `<b>${lessons.length}</b><span>lessons</span>` }),
          el('div', { class: 'hero-stat', html: `<b>${totalConcepts}</b><span>concepts</span>` }),
          el('div', { class: 'hero-stat', html: `<b>${lessons.filter((l) => l.hasWidget).length}</b><span>interactive labs</span>` }))),
      visual);
    view.appendChild(hero);

    // method
    view.appendChild(el('div', { class: 'section-head' }, el('div', null, el('h2', null, 'How every lesson works'), el('p', null, 'A short, repeatable loop designed to make ideas stick.'))));
    const steps = [
      ['Simple meaning', 'The idea in plain words — no jargon, no maths wall.'],
      ['Easy example', 'Small numbers and everyday situations you can picture.'],
      ['Real life', 'Where companies actually use it: Netflix, banks, ChatGPT…'],
      ['Interactive lab', 'Drag, click and tweak — watch the concept react live.'],
      ['Quick quiz', 'Three questions to lock it in, with explanations.'],
    ];
    view.appendChild(el('div', { class: 'method' }, ...steps.map(([t, d], i) =>
      el('div', { class: 'method-step' }, el('div', { class: 'n' }, `0${i + 1}`), el('h3', null, t), el('p', null, d)))));

    // path
    view.appendChild(el('div', { class: 'section-head', id: 'learning-path' },
      el('div', null, el('h2', null, 'Your learning path'), el('p', null, 'Go in order for the smoothest ride — each module builds on the previous one.'))));
    const path = el('div', { class: 'path' });
    modules.forEach((m) => {
      const card = el('div', { class: 'path-module', style: `--hue:${m.hue}` },
        el('div', { class: 'path-module-info' },
          el('div', { class: 'side-num' }, m.num),
          el('h3', null, m.title),
          el('p', null, m.tagline || ''),
          el('div', { class: 'mini-progress', 'data-mod-progress': m.id }, el('div', { style: 'width:0' })),
          el('div', { class: 'mini-progress-label' }, '')),
        el('div', { class: 'path-lessons' }, ...m.lessons.map((l, i) =>
          el('a', {
            class: `path-lesson ${state.done[l.id] ? 'done' : ''}`, href: `#/lesson/${l.id}`, 'data-lesson-link': l.id,
            html: `<span class="idx">${m.num}.${i + 1}</span><div><h4>${escapeHTML(l.title)}</h4><p>${escapeHTML(l.summary || '')}</p></div>`,
          }))));
      path.appendChild(card);
    });
    view.appendChild(path);

    view.appendChild(el('div', { class: 'home-cta' },
      el('div', null, el('h3', null, 'Stuck on a term?'), el('p', null, 'Ask Neo, the built-in tutor — “what is LoRA?”, “explain dropout”, “quiz me”.')),
      el('button', { class: 'btn btn-primary', type: 'button', id: 'cta-tutor-2', onclick: () => openTutor(), html: `${icon('spark')} Open tutor` })));

    main.appendChild(view);
    heroNetwork(visual, H);
    updateProgress();
  }

  /* animated neural network for the hero */
  function heroNetwork(holder, H) {
    const canvas = el('canvas');
    holder.insertBefore(canvas, holder.firstChild.nextSibling);
    const ctx = canvas.getContext('2d');
    const layers = [4, 6, 6, 3, 1];
    let W = 0, Hh = 0, nodes = [], edges = [];
    const build = () => {
      const dpr = window.devicePixelRatio || 1;
      W = holder.clientWidth; Hh = holder.clientHeight;
      canvas.width = W * dpr; canvas.height = Hh * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nodes = []; edges = [];
      const top = 64, bottom = Hh - 52;
      layers.forEach((n, li) => {
        const x = W * 0.12 + (W * 0.76 * li) / (layers.length - 1);
        const col = [];
        for (let i = 0; i < n; i++) {
          const y = top + ((bottom - top) * (i + 1)) / (n + 1);
          col.push({ x, y, a: 0, li });
        }
        nodes.push(col);
      });
      for (let li = 0; li < layers.length - 1; li++) {
        nodes[li].forEach((a) => nodes[li + 1].forEach((b) => edges.push({ a, b, w: Math.random() * 2 - 1, li })));
      }
    };
    build();
    const ro = new ResizeObserver(build);
    ro.observe(holder);
    H.onCleanup(() => ro.disconnect());

    let pulses = [], t = 0, epoch = 1, loss = 0.693, wave = 0;
    const epochEl = $('#hv-epoch'), lossEl = $('#hv-loss'), accEl = $('#hv-acc');
    const fire = () => {
      nodes[0].forEach((n) => (n.a = 1));
      edges.filter((e) => e.li === 0).forEach((e) => pulses.push({ e, p: 0, s: 0.9 + Math.random() * 0.5 }));
    };
    fire();
    H.raf((dt) => {
      t += dt;
      ctx.clearRect(0, 0, W, Hh);
      // edges
      edges.forEach((e) => {
        const alpha = 0.06 + Math.abs(e.w) * 0.12;
        ctx.strokeStyle = e.w > 0 ? `hsla(168,78%,54%,${alpha})` : `hsla(38,100%,64%,${alpha * 0.8})`;
        ctx.lineWidth = 0.6 + Math.abs(e.w) * 1.1;
        ctx.beginPath(); ctx.moveTo(e.a.x, e.a.y); ctx.lineTo(e.b.x, e.b.y); ctx.stroke();
      });
      // pulses
      const next = [];
      pulses.forEach((p) => {
        p.p += dt * p.s * 1.25;
        if (p.p >= 1) {
          p.e.b.a = Math.min(1, p.e.b.a + 0.35);
          if (p.e.li < layers.length - 2 && !p.e.b._fired) {
            p.e.b._fired = true;
            edges.filter((e2) => e2.a === p.e.b).forEach((e2) => next.push({ e: e2, p: 0, s: 0.9 + Math.random() * 0.5 }));
          }
          return;
        }
        const x = H.lerp(p.e.a.x, p.e.b.x, p.p), y = H.lerp(p.e.a.y, p.e.b.y, p.p);
        ctx.fillStyle = p.e.w > 0 ? 'hsla(168,90%,70%,0.95)' : 'hsla(38,100%,70%,0.9)';
        ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill();
        next.push(p);
      });
      pulses = next;
      // nodes
      nodes.flat().forEach((n) => {
        n.a = Math.max(0, n.a - dt * 0.6);
        const r = n.li === layers.length - 1 ? 9 : 6;
        if (n.a > 0.02) {
          const g = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, r * 3.2);
          g.addColorStop(0, `hsla(168,90%,60%,${0.35 * n.a})`);
          g.addColorStop(1, 'hsla(168,90%,60%,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(n.x, n.y, r * 3.2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = 'hsl(214,22%,10%)';
        ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = n.li === layers.length - 1 ? `hsla(38,100%,64%,${0.5 + n.a * 0.5})` : `hsla(168,78%,54%,${0.35 + n.a * 0.65})`;
        ctx.lineWidth = 1.6; ctx.stroke();
        ctx.fillStyle = `hsla(168,90%,70%,${n.a})`;
        ctx.beginPath(); ctx.arc(n.x, n.y, r * 0.45, 0, Math.PI * 2); ctx.fill();
      });
      // layer labels
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillStyle = 'hsl(213,11%,46%)';
      ctx.textAlign = 'center';
      const labels = ['input', 'hidden', 'hidden', 'hidden', 'output'];
      nodes.forEach((col, i) => col[0] && ctx.fillText(labels[i], col[0].x, 52));
      // loop
      if (!pulses.length) {
        wave += 1;
        nodes.flat().forEach((n) => (n._fired = false));
        edges.forEach((e) => (e.w = H.clamp(e.w + (Math.random() - 0.5) * 0.25, -1, 1)));
        epoch += 1;
        loss = Math.max(0.04, loss * (0.86 + Math.random() * 0.08));
        if (epochEl) epochEl.textContent = epoch;
        if (lossEl) lossEl.textContent = loss.toFixed(3);
        if (accEl) accEl.textContent = `${Math.min(99, Math.round(50 + (1 - loss / 0.693) * 49))}%`;
        if (epoch > 40) { epoch = 1; loss = 0.693; }
        fire();
      }
    });
  }

  /* ------------------------------------------------------------ LESSON */
  let routeSeq = 0;
  async function renderLesson(lesson, openConcept, seq) {
    if (!lesson._full) {
      const { main } = newView();
      main.appendChild(el('div', { class: 'view view-enter', style: `--hue:${lesson._module.hue}` },
        el('nav', { class: 'crumbs', html: `<a href="#/">Course</a><span>/</span><span class="mod">${escapeHTML(lesson._module.num)} ${escapeHTML(lesson._module.title)}</span>` }),
        el('div', { class: 'lesson-head' }, el('h1', null, lesson.title), el('p', { class: 'summary' }, 'Loading lesson…')),
        el('div', { class: 'skeleton' }), el('div', { class: 'skeleton' }), el('div', { class: 'skeleton short' })));
      try {
        await loadLesson(lesson.id);
      } catch (err) {
        if (seq === routeSeq) {
          main.querySelector('.summary').textContent = `Could not load this lesson: ${err.message}`;
          main.querySelectorAll('.skeleton').forEach((s) => s.remove());
        }
        return;
      }
      if (seq !== routeSeq) return; // user navigated elsewhere meanwhile
    }
    renderLessonView(lesson, openConcept);
  }

  function renderLessonView(lesson, openConcept) {
    const m = lesson._module;
    document.title = `${lesson.title} — ${m.title} | NeuralPath AI/ML Tutor`;
    state.last = lesson.id;
    save();
    const { main, H } = newView();
    const view = el('article', { class: 'view view-enter', style: `--hue:${m.hue}` });

    // header
    view.appendChild(el('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb', html: `<a href="#/">Course</a><span>/</span><span class="mod">${escapeHTML(m.num)} ${escapeHTML(m.title)}</span><span>/</span><span>Lesson ${lesson._li + 1}</span>` }));
    const isDone = !!state.done[lesson.id];
    view.appendChild(el('header', { class: 'lesson-head' },
      el('h1', null, lesson.title),
      el('p', { class: 'summary', html: lesson.summary || '' }),
      el('div', { class: 'lesson-meta' },
        el('span', { class: 'chip mod', html: `${icon('layers')} ${escapeHTML(m.short || m.title)}` }),
        lesson.duration ? el('span', { class: 'chip', html: `${icon('clock')} ${escapeHTML(lesson.duration)}` }) : null,
        el('span', { class: 'chip', html: `${icon('bulb')} ${lesson.concepts.length} concepts` }),
        lesson.widget ? el('span', { class: 'chip', html: `${icon('flask')} interactive lab` }) : null,
        el('span', { class: `chip ${isDone ? 'done' : ''}`, id: 'lesson-status-chip', html: isDone ? `${icon('check')} completed` : 'not completed' }))));

    // toc
    const sections = [['overview', 'Overview'], ['concepts', 'Concepts']];
    if (lesson.howItWorks && lesson.howItWorks.length) sections.push(['how', 'How it works']);
    if (lesson.widget) sections.push(['lab', 'Interactive lab']);
    if (lesson.takeaways && lesson.takeaways.length) sections.push(['takeaways', 'Takeaways']);
    if (lesson.quiz.length) sections.push(['quiz', 'Quiz']);
    view.appendChild(el('div', { class: 'toc', role: 'navigation', 'aria-label': 'On this page' },
      ...sections.map(([id, label]) => el('a', {
        href: `#/lesson/${lesson.id}`, id: `toc-${id}`,
        onclick: (e) => { e.preventDefault(); $(`#sec-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
      }, label))));

    // overview
    view.appendChild(el('section', { class: 'block', id: 'sec-overview' },
      el('h2', { class: 'block-title' }, 'Overview'),
      el('div', { class: 'intro-grid' },
        el('div', { class: 'intro-card simple' }, el('div', { class: 'label', html: `${icon('bulb')} In simple words` }), el('p', { html: lesson.simple || '' })),
        el('div', { class: 'intro-card analogy' }, el('div', { class: 'label', html: `${icon('spark')} Think of it like…` }), el('p', { html: lesson.analogy || '' })))));

    // concepts
    const conceptWrap = el('div', { class: 'concepts' });
    const conceptEls = lesson.concepts.map((c, i) => {
      const card = el('div', { class: 'concept', id: `concept-${i}` });
      const teaser = (c.simple || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().split(/(?<=[.!?:])\s/)[0];
      const head = el('button', {
        class: 'concept-head', type: 'button', 'aria-expanded': 'false', id: `concept-head-${i}`,
        onclick: () => setOpen(!card.classList.contains('open')),
        html: `<span class="concept-idx">${String(i + 1).padStart(2, '0')}</span><span class="concept-name">${escapeHTML(c.name)}<span class="concept-teaser">${escapeHTML(teaser.length > 110 ? teaser.slice(0, 107) + '…' : teaser)}</span></span><span class="concept-toggle">${icon('plus')}</span>`,
      });
      const inner = el('div', { class: 'concept-inner' },
        el('div', { class: 'concept-simple', html: c.simple || '' }),
        el('div', { class: 'concept-pair' },
          el('div', { class: 'concept-box example' }, el('div', { class: 'label', html: `${icon('flask')} Easy example` }), el('div', { html: c.example || '' })),
          el('div', { class: 'concept-box real' }, el('div', { class: 'label', html: `${icon('globe')} In real life` }), el('div', { html: c.realLife || '' }))),
        c.formula ? el('div', { class: 'formula' }, c.formula) : null,
        c.code ? codeBlock(c.code) : null);
      const body = el('div', { class: 'concept-body' }, el('div', null, inner));
      function setOpen(open) {
        card.classList.toggle('open', open);
        head.setAttribute('aria-expanded', open ? 'true' : 'false');
        const teaserEl = head.querySelector('.concept-teaser');
        if (teaserEl) teaserEl.style.display = open ? 'none' : '';
      }
      card.setOpen = setOpen;
      card.append(head, body);
      conceptWrap.appendChild(card);
      return card;
    });
    const expandBtn = el('button', {
      class: 'btn btn-ghost btn-sm', type: 'button', id: 'expand-all',
      onclick: () => {
        const allOpen = conceptEls.every((c) => c.classList.contains('open'));
        conceptEls.forEach((c) => c.setOpen(!allOpen));
        expandBtn.textContent = allOpen ? 'Expand all' : 'Collapse all';
      },
    }, 'Expand all');
    view.appendChild(el('section', { class: 'block', id: 'sec-concepts' },
      el('div', { style: 'display:flex;align-items:center;gap:12px' }, el('h2', { class: 'block-title', style: 'flex:1;margin-bottom:16px' }, `Concepts · ${lesson.concepts.length}`), el('div', { style: 'margin-bottom:16px' }, expandBtn)),
      conceptWrap));

    // how it works
    if (lesson.howItWorks && lesson.howItWorks.length) {
      view.appendChild(el('section', { class: 'block', id: 'sec-how' },
        el('h2', { class: 'block-title' }, 'How it works, step by step'),
        el('ol', { class: 'steps' }, ...lesson.howItWorks.map((s) => el('li', { html: s })))));
    }

    // lab
    if (lesson.widget) {
      const body = el('div', { class: 'lab-body' });
      let labH = null;
      const mount = async () => {
        if (labH) labH.destroy();
        labH = Tutor.createHelpers();
        const myH = labH;
        H.onCleanup(() => myH.destroy());
        body.innerHTML = '<div class="lab-note">Loading lab…</div>';
        try {
          await Tutor.loadWidgets(m.widgetFile);
          if (myH !== labH) return; // re-mounted or navigated meanwhile
          const widget = Tutor.findWidget(m.id, lesson.id);
          if (!widget) throw new Error('lab not found');
          body.innerHTML = '';
          widget.render(body, myH);
        } catch (err) {
          console.error(err);
          body.innerHTML = '';
          body.appendChild(el('div', { class: 'lab-error' }, `Lab failed to load: ${err.message}`));
        }
      };
      view.appendChild(el('section', { class: 'block', id: 'sec-lab' },
        el('h2', { class: 'block-title' }, 'Interactive lab'),
        el('div', { class: 'lab' },
          el('div', { class: 'lab-head' },
            el('div', null,
              el('h3', { html: `${escapeHTML(lesson.widget.title || 'Interactive lab')} <span class="live">LIVE</span>` }),
              lesson.widget.description ? el('p', null, lesson.widget.description) : null),
            el('button', { class: 'btn btn-ghost btn-sm lab-reset', type: 'button', id: 'lab-reset', onclick: mount, html: `${icon('reset')} Reset` })),
          body)));
      requestAnimationFrame(mount);
    }

    // takeaways
    if (lesson.takeaways && lesson.takeaways.length) {
      view.appendChild(el('section', { class: 'block', id: 'sec-takeaways' },
        el('h2', { class: 'block-title' }, 'Key takeaways'),
        el('ul', { class: 'takeaways' }, ...lesson.takeaways.map((t) => el('li', { html: `${icon('check')}<span>${t}</span>` })))));
    }

    // quiz
    if (lesson.quiz.length) view.appendChild(renderQuiz(lesson));

    // footer nav
    const prev = lessons[lesson._index - 1], next = lessons[lesson._index + 1];
    const completeBtn = el('button', {
      class: `btn btn-primary complete-btn ${isDone ? 'is-done' : ''}`, type: 'button', id: 'complete-btn',
      html: isDone ? `${icon('check')} Completed` : `${icon('check')} Mark as complete`,
      onclick: () => {
        const nowDone = !state.done[lesson.id];
        if (nowDone) state.done[lesson.id] = true; else delete state.done[lesson.id];
        save();
        completeBtn.classList.toggle('is-done', nowDone);
        completeBtn.innerHTML = nowDone ? `${icon('check')} Completed` : `${icon('check')} Mark as complete`;
        const chip = $('#lesson-status-chip');
        chip.classList.toggle('done', nowDone);
        chip.innerHTML = nowDone ? `${icon('check')} completed` : 'not completed';
        updateProgress();
        syncCompletion(lesson.id, nowDone);
        if (nowDone) toast(doneCount() === lessons.length ? '🎉 Course complete! You are an AI/ML explorer now.' : `Nice! ${doneCount()}/${lessons.length} lessons done`);
      },
    });
    view.appendChild(el('footer', { class: 'lesson-foot' },
      prev ? el('a', { class: 'nav-card prev', href: `#/lesson/${prev.id}`, id: 'prev-lesson', html: `<small>← Previous</small><span>${escapeHTML(prev.title)}</span>` }) : el('span', { class: 'nav-card empty' }),
      completeBtn,
      next ? el('a', { class: 'nav-card next', href: `#/lesson/${next.id}`, id: 'next-lesson', html: `<small>Next →</small><span>${escapeHTML(next.title)}</span>` }) : el('a', { class: 'nav-card next', href: '#/', html: '<small>Finish →</small><span>Back to course overview</span>' })));

    main.appendChild(view);

    // open concept
    const idx = Number.isInteger(openConcept) && conceptEls[openConcept] ? openConcept : 0;
    if (conceptEls[idx]) conceptEls[idx].setOpen(true);
    if (Number.isInteger(openConcept) && conceptEls[openConcept]) {
      setTimeout(() => conceptEls[openConcept].scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    }
  }

  function renderQuiz(lesson) {
    const letters = 'ABCDEFG';
    const answered = new Array(lesson.quiz.length).fill(null);
    const scoreBox = el('div', { class: 'quiz-score', style: 'display:none' });
    const wrap = el('div', { class: 'quiz' });
    lesson.quiz.forEach((q, qi) => {
      const opts = el('div', { class: 'quiz-opts' });
      const explain = el('div', { class: 'quiz-explain', style: 'display:none' });
      const btns = (q.options || []).map((o, oi) => {
        const b = el('button', {
          class: 'quiz-opt', type: 'button', id: `quiz-${qi}-opt-${oi}`,
          html: `<span class="letter">${letters[oi]}</span><span>${o}</span>`,
          onclick: () => {
            if (answered[qi] !== null) return;
            answered[qi] = oi === q.answer;
            btns.forEach((bb, bi) => {
              bb.disabled = true;
              if (bi === q.answer) bb.classList.add('correct');
            });
            if (oi !== q.answer) b.classList.add('wrong');
            explain.innerHTML = `<b>${oi === q.answer ? '✓ Correct!' : '✗ Not quite.'}</b> ${q.explain || ''}`;
            explain.style.display = '';
            if (answered.every((a) => a !== null)) {
              const score = answered.filter(Boolean).length;
              state.quiz[lesson.id] = Math.max(state.quiz[lesson.id] || 0, score);
              save();
              recordQuiz(lesson.id, score, lesson.quiz.length);
              scoreBox.style.display = '';
              scoreBox.innerHTML = '';
              scoreBox.append(
                el('span', { html: `You scored <b>${score}/${lesson.quiz.length}</b>${score === lesson.quiz.length ? ' — perfect! 🎯' : '. Review the concepts above and try again.'}` }),
                el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
                  el('button', { class: 'btn btn-ghost btn-sm', type: 'button', id: 'quiz-retry', onclick: () => { const fresh = renderQuiz(lesson); $('#sec-quiz').replaceWith(fresh); } }, 'Retry quiz'),
                  !state.done[lesson.id] ? el('button', { class: 'btn btn-primary btn-sm', type: 'button', id: 'quiz-complete', onclick: (e) => { $('#complete-btn').click(); e.currentTarget.remove(); } }, 'Mark lesson complete') : null));
            }
          },
        });
        opts.appendChild(b);
        return b;
      });
      wrap.appendChild(el('div', { class: 'quiz-q' }, el('h4', { html: `<span>Q${qi + 1}</span><div>${q.q}</div>` }), opts, explain));
    });
    wrap.appendChild(scoreBox);
    const best = state.quiz[lesson.id];
    return el('section', { class: 'block', id: 'sec-quiz' },
      el('h2', { class: 'block-title' }, `Quick quiz${best !== undefined ? ` · best ${best}/${lesson.quiz.length}` : ''}`),
      wrap);
  }

  /* ------------------------------------------------------------ router */
  function route() {
    const hash = location.hash || '#/';
    const m = hash.match(/^#\/lesson\/([\w-]+)(?:\/(\d+))?/);
    const seq = ++routeSeq;
    closeNav();
    if (m && lessonById[m[1]]) {
      renderSidebar(m[1]);
      renderLesson(lessonById[m[1]], m[2] !== undefined ? parseInt(m[2], 10) : undefined, seq);
    } else {
      renderSidebar(null);
      renderHome();
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    updateReadProgress();
    refreshSuggestions();
  }
  window.addEventListener('hashchange', route);

  /* ------------------------------------------------------------ nav drawer */
  function closeNav() { document.body.classList.remove('nav-open'); }
  $('#menu-btn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
  $('#scrim').addEventListener('click', closeNav);

  /* ------------------------------------------------------------ read progress */
  function updateReadProgress() {
    const h = document.documentElement.scrollHeight - window.innerHeight;
    $('#read-progress').style.width = `${h > 0 ? (window.scrollY / h) * 100 : 0}%`;
  }
  window.addEventListener('scroll', updateReadProgress, { passive: true });

  /* ------------------------------------------------------------ search index */
  const strip = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ');
  const index = [];
  lessons.forEach((l) => {
    index.push({ type: 'lesson', lesson: l, title: l.title, sub: strip(l.summary), hay: `${l.title} ${strip(l.summary)} ${l._module.title}`.toLowerCase() });
    l.concepts.forEach((c, ci) => {
      index.push({
        type: 'concept', lesson: l, ci, concept: c, title: c.name, sub: `${l.title} · ${l._module.title}`,
        hay: `${c.name} ${(c.keywords || []).join(' ')} ${l.title}`.toLowerCase(),
      });
    });
  });

  function searchIndex(q) {
    q = q.trim().toLowerCase();
    if (!q) return index.filter((x) => x.type === 'lesson').slice(0, 12);
    const terms = q.split(/\s+/).filter(Boolean);
    return index
      .map((x) => {
        let s = 0;
        const t = x.title.toLowerCase();
        if (t === q) s += 50;
        if (t.startsWith(q)) s += 25;
        if (t.includes(q)) s += 15;
        for (const term of terms) {
          if (!x.hay.includes(term)) return { x, s: -1 };
          if (t.includes(term)) s += 6;
          s += 1;
        }
        if (x.type === 'lesson') s += 1;
        return { x, s };
      })
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 14)
      .map((r) => r.x);
  }

  const overlay = $('#search-overlay'), sInput = $('#search-input'), sResults = $('#search-results');
  let sActive = 0, sItems = [];
  function openSearch() {
    overlay.classList.add('open');
    sInput.value = '';
    renderResults();
    setTimeout(() => sInput.focus(), 30);
  }
  function closeSearch() { overlay.classList.remove('open'); }
  function hrefFor(item) { return item.type === 'concept' ? `#/lesson/${item.lesson.id}/${item.ci}` : `#/lesson/${item.lesson.id}`; }
  function renderResults() {
    sItems = searchIndex(sInput.value);
    sActive = 0;
    sResults.innerHTML = '';
    if (!sItems.length) {
      sResults.appendChild(el('div', { class: 'search-empty' }, 'No matches. Try “gradient”, “attention”, “chunking”…'));
      return;
    }
    sItems.forEach((it, i) => {
      const a = el('a', {
        class: `search-item ${i === 0 ? 'active' : ''}`, href: hrefFor(it), style: `--hue:${it.lesson._module.hue}`,
        onclick: closeSearch,
        onmousemove: () => setActive(i),
        html: `<span class="side-num">${it.type === 'lesson' ? escapeHTML(it.lesson._module.num) : '•'}</span><div><b>${escapeHTML(it.title)}</b><small>${it.type === 'lesson' ? 'Lesson · ' : 'Concept · '}${escapeHTML(it.sub)}</small></div>`,
      });
      sResults.appendChild(a);
    });
  }
  function setActive(i) {
    sActive = i;
    [...sResults.children].forEach((c, ci) => c.classList.toggle('active', ci === i));
  }
  sInput.addEventListener('input', renderResults);
  sInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(sItems.length - 1, sActive + 1)); sResults.children[sActive]?.scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, sActive - 1)); sResults.children[sActive]?.scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'Enter' && sItems[sActive]) { location.hash = hrefFor(sItems[sActive]); closeSearch(); }
  });
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSearch(); });
  $('#search-trigger').addEventListener('click', openSearch);

  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); overlay.classList.contains('open') ? closeSearch() : openSearch(); return; }
    if (e.key === 'Escape') { closeSearch(); closeTutor(); closeNav(); return; }
    if (!typing && e.key === '/') { e.preventDefault(); openSearch(); }
  });

  /* ------------------------------------------------------------ auth (Google Sign-In + dev login) */
  const authOverlay = $('#auth-overlay');
  let authConfig = { googleClientId: null, devLogin: false };
  let googleReady = null;

  function renderAuthSlot() {
    const slot = $('#auth-slot');
    slot.innerHTML = '';
    const u = API.token && API.user;
    if (!u) {
      slot.appendChild(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', id: 'signin-btn', onclick: openAuth }, 'Sign in'));
      return;
    }
    const initials = (u.name || u.email || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
    const avatar = u.picture
      ? el('img', { src: u.picture, alt: '', class: 'user-avatar', referrerpolicy: 'no-referrer' })
      : el('span', { class: 'user-avatar' }, initials);
    const menu = el('div', { class: 'user-menu', hidden: true },
      el('div', { class: 'user-menu-head' }, el('b', null, u.name || 'Learner'), el('small', null, u.email)),
      el('div', { class: 'user-menu-note' }, 'Progress is synced to your account.'),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', id: 'signout-btn', onclick: signOut }, 'Sign out'));
    const chip = el('button', {
      class: 'user-chip', type: 'button', id: 'user-chip', 'aria-haspopup': 'true',
      onclick: (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; },
    }, avatar, el('span', { class: 'user-name' }, (u.name || u.email).split(' ')[0]));
    slot.append(chip, menu);
  }
  document.addEventListener('click', () => { const m = $('.user-menu'); if (m) m.hidden = true; });

  function loadGoogle() {
    if (!authConfig.googleClientId) return Promise.resolve(false);
    if (!googleReady) {
      googleReady = new Promise((resolve) => {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.onload = () => {
          window.google.accounts.id.initialize({
            client_id: authConfig.googleClientId,
            callback: (resp) => finishLogin(API.post('/api/auth/google', { credential: resp.credential })),
          });
          resolve(true);
        };
        s.onerror = () => resolve(false);
        document.head.appendChild(s);
      });
    }
    return googleReady;
  }

  async function openAuth() {
    authOverlay.classList.add('open');
    const note = $('#auth-note');
    const gBox = $('#google-btn');
    const dev = $('#dev-login-btn');
    dev.hidden = !authConfig.devLogin;
    note.textContent = '';
    gBox.innerHTML = '';
    if (authConfig.googleClientId) {
      const ok = await loadGoogle();
      if (ok) {
        window.google.accounts.id.renderButton(gBox, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: 280 });
      } else {
        note.textContent = 'Could not load Google Sign-In (are you offline?).';
      }
    } else {
      note.innerHTML = 'Google Sign-In is not configured yet — set <code>GOOGLE_CLIENT_ID</code> in <code>.env</code> (free, see README).';
    }
  }
  function closeAuth() { authOverlay.classList.remove('open'); }
  authOverlay.addEventListener('click', (e) => { if (e.target === authOverlay) closeAuth(); });
  $('#dev-login-btn').addEventListener('click', () => finishLogin(API.post('/api/auth/dev', { name: 'Demo Learner' })));

  async function finishLogin(promise) {
    try {
      const { token, user } = await promise;
      API.setSession(token, user);
      closeAuth();
      await pullProgress(true);
      renderAuthSlot();
      toast(`Welcome, ${(user.name || 'learner').split(' ')[0]}! Progress synced ☁️`);
    } catch (err) {
      $('#auth-note').textContent = err.message;
    }
  }

  function signOut() {
    API.clearSession();
    if (window.google && window.google.accounts) window.google.accounts.id.disableAutoSelect();
    renderAuthSlot();
    toast('Signed out — progress stays saved in this browser');
  }
  window.addEventListener('np-session-expired', () => { renderAuthSlot(); toast('Session expired — please sign in again'); });

  /* Merge browser progress with the account (union of completed lessons, best quiz scores). */
  async function pullProgress(pushLocal) {
    if (!API.token) return;
    try {
      const merged = pushLocal
        ? await API.post('/api/progress/sync', { done: state.done, quiz: state.quiz })
        : await API.get('/api/progress');
      state.done = { ...(pushLocal ? {} : state.done), ...merged.done };
      Object.entries(merged.quiz || {}).forEach(([k, v]) => { state.quiz[k] = Math.max(state.quiz[k] || 0, v); });
      save();
      updateProgress();
      if (!pushLocal && Object.keys(state.done).some((k) => !merged.done[k])) {
        // the browser knows completions the server doesn't (e.g. done while offline) -> push them
        await API.post('/api/progress/sync', { done: state.done, quiz: state.quiz });
      }
    } catch (err) {
      console.warn('Progress sync failed:', err.message);
    }
  }
  function syncCompletion(lessonId, completed) {
    if (!API.token) return;
    API.put(`/api/progress/${encodeURIComponent(lessonId)}`, { completed })
      .catch(() => toast('Saved in this browser — will sync when the server is reachable'));
  }
  function recordQuiz(lessonId, score, total) {
    if (!API.token) return;
    API.post(`/api/quiz/${encodeURIComponent(lessonId)}/attempts`, { score, total }).catch(() => {});
  }

  /* ------------------------------------------------------------ AI tutor (RAG backend) */
  const tutorPanel = $('#tutor-panel'), tutorFab = $('#tutor-fab'), msgs = $('#tutor-msgs'), tInput = $('#tutor-input');
  let greeted = false, pendingQuiz = null, busy = false;
  const chatHistory = []; // short-term memory sent with each question

  async function openTutor(prefill) {
    tutorPanel.classList.add('open');
    tutorFab.style.display = 'none';
    if (!greeted) {
      greeted = true;
      botSay(`<p>Hi! I'm <b>Neo</b> 👋 I answer from the <b>${index.filter((x) => x.type === 'concept').length} concepts</b> in this course using RAG — the same retrieval technique you learn in Module 05.</p><p>Try “what is overfitting?”, “explain LoRA”, “what should I learn next?” or “quiz me”.</p>`, 0);
      API.get('/api/tutor/status').then((s) => {
        const sub = $('#tutor-mode');
        if (sub) sub.textContent = s.generator.startsWith('openai') ? `AI answers · ${s.generator.replace('openai:', '')}` : 'Answers from course search';
      }).catch(() => {});
    }
    refreshSuggestions();
    if (prefill) ask(prefill);
    setTimeout(() => tInput.focus(), 60);
  }
  function closeTutor() {
    tutorPanel.classList.remove('open');
    tutorFab.style.display = '';
  }
  tutorFab.addEventListener('click', () => openTutor());
  $('#tutor-close').addEventListener('click', closeTutor);
  $('#tutor-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = tInput.value.trim();
    if (!q || busy) return;
    tInput.value = '';
    ask(q);
  });

  function addMsg(html, who) {
    const m = el('div', { class: `msg ${who}`, html });
    msgs.appendChild(m);
    msgs.scrollTop = msgs.scrollHeight;
    return m;
  }
  function typingIndicator() {
    const t = el('div', { class: 'msg bot typing', html: '<i></i><i></i><i></i>' });
    msgs.appendChild(t);
    msgs.scrollTop = msgs.scrollHeight;
    return t;
  }
  function wireLinks(m) {
    m.querySelectorAll('a[href^="#/"]').forEach((a) => a.addEventListener('click', () => { if (window.innerWidth < 900) closeTutor(); }));
  }
  function botSay(html, delay = 400) {
    const typing = typingIndicator();
    return new Promise((res) => setTimeout(() => {
      typing.remove();
      const m = addMsg(html, 'bot');
      wireLinks(m);
      res(m);
    }, delay));
  }

  /* Tiny, safe Markdown renderer for tutor answers (escape first, then format). */
  function md(src) {
    let s = escapeHTML(String(src || '').trim());
    s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
    return s.split(/\n{2,}/).map((block) => {
      const lines = block.split('\n');
      if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
        return `<ul>${lines.map((l) => `<li>${l.replace(/^\s*([-*•]|\d+[.)])\s+/, '')}</li>`).join('')}</ul>`;
      }
      return `<p>${lines.join('<br>')}</p>`;
    }).join('');
  }

  function currentLesson() {
    const m = (location.hash || '').match(/^#\/lesson\/([\w-]+)/);
    return m ? lessonById[m[1]] : null;
  }

  async function ask(q) {
    addMsg(escapeHTML(q), 'user');
    const lq = q.toLowerCase().trim();

    // small local intents (instant, no server needed)
    if (pendingQuiz && /^[a-d]$/i.test(lq)) return answerQuiz('ABCD'.indexOf(lq.toUpperCase()));
    if (/^(hi|hello|hey|namaste|hii+|yo|hola)\b/.test(lq)) {
      return botSay('<p>Hello! 😊 Ask me about any AI/ML concept — e.g. “What is a transformer?” or “Explain cosine similarity”.</p>');
    }
    if (/^(thanks|thank you|thx|shukriya|dhanyavad)\b/.test(lq)) return botSay('<p>Anytime! Keep going — you are doing great. 🚀</p>');
    if (/(quiz me|test me|^quiz\b|give me a quiz)/.test(lq)) return startQuiz();
    if (/(what('?s| is)? next\s*\??$|^next\s*\??$|(learn|study|do) next|what should i (learn|study)|where (do|should) i (start|begin)|roadmap|kahan se)/.test(lq)) {
      const n = lessons.find((l) => !state.done[l.id]);
      if (!n) return botSay('<p>You have completed every lesson! 🎉 Revisit any lab, or ask me to quiz you.</p>');
      return botSay(`<p>${doneCount() ? `You've finished <b>${doneCount()}/${lessons.length}</b> lessons.` : 'Start at the very beginning!'} Next up:</p><p><b>${escapeHTML(n._module.num)}.${n._li + 1} ${escapeHTML(n.title)}</b><br><span style="color:var(--text-muted)">${escapeHTML(strip(n.summary))}</span></p><a class="open-link" href="#/lesson/${n.id}">Open lesson →</a>`);
    }
    if (/^(my |show( me)? (my )?)?progress\b|how (much|many) (have i|did i|lessons)|kitna (complete|hua)/.test(lq)) {
      return botSay(`<p>You've completed <b>${doneCount()}/${lessons.length}</b> lessons. ${modules.map((m) => `${escapeHTML(m.short || m.title)}: ${m.lessons.filter((l) => state.done[l.id]).length}/${m.lessons.length}`).join(' · ')}</p>`);
    }

    // everything else -> RAG backend
    busy = true;
    const typing = typingIndicator();
    try {
      const cur = currentLesson();
      const res = await API.post('/api/tutor/chat', { message: q, history: chatHistory.slice(-6), lesson_id: cur ? cur.id : null });
      typing.remove();
      chatHistory.push({ role: 'user', content: q }, { role: 'assistant', content: res.answer });
      let html = md(res.answer);
      const seen = new Set();
      const links = (res.sources || []).filter((s) => {
        const key = `${s.lessonId}/${s.conceptIndex}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 3).map((s) => `<a href="#/lesson/${s.lessonId}${s.conceptIndex !== null && s.conceptIndex !== undefined ? `/${s.conceptIndex}` : ''}">${escapeHTML(s.title)}</a>`);
      if (links.length) html += `<p class="msg-sources">Sources: ${links.join(' · ')}</p>`;
      const modeLabel = res.mode.startsWith('llm:') ? `AI · ${res.mode.slice(4)}` : res.mode === 'extractive' ? 'from course' : res.mode;
      html += `<p class="msg-meta">${escapeHTML(modeLabel)} · ${res.latencyMs} ms${res.piiMasked && res.piiMasked.length ? ` · masked: ${escapeHTML(res.piiMasked.join(', '))}` : ''}</p>`;
      wireLinks(addMsg(html, 'bot'));
    } catch (err) {
      typing.remove();
      addMsg(`<p>⚠️ ${escapeHTML(err.message)}</p>`, 'bot');
    } finally {
      busy = false;
    }
  }

  async function startQuiz() {
    const cur = currentLesson();
    let pick;
    try {
      if (cur && cur.quiz.length) {
        const q = cur.quiz[Math.floor(Math.random() * cur.quiz.length)];
        pick = { q, title: cur.title };
      } else {
        const q = await API.get(`/api/quiz/random${cur ? `?lesson_id=${encodeURIComponent(cur.id)}` : ''}`);
        pick = { q, title: q.lessonTitle };
      }
    } catch (err) {
      return botSay(`<p>⚠️ ${escapeHTML(err.message)}</p>`);
    }
    pendingQuiz = pick;
    const wrap = `<p><span class="mlabel s">Quiz · ${escapeHTML(pick.title)}</span>${pick.q.q}</p>` +
      pick.q.options.map((o, i) => `<p style="margin:4px 0"><button type="button" class="btn btn-ghost btn-sm" data-quiz-opt="${i}" style="width:100%;justify-content:flex-start;white-space:normal;text-align:left"><b>${'ABCD'[i]}.</b>&nbsp;${o}</button></p>`).join('');
    return botSay(wrap).then((m) => {
      m.querySelectorAll('[data-quiz-opt]').forEach((b) => b.addEventListener('click', () => {
        if (pendingQuiz !== pick) return;
        addMsg(escapeHTML('ABCD'[+b.dataset.quizOpt]), 'user');
        answerQuiz(+b.dataset.quizOpt);
      }));
    });
  }
  function answerQuiz(i) {
    const p = pendingQuiz;
    pendingQuiz = null;
    if (!p) return;
    const ok = i === p.q.answer;
    return botSay(`<p><b>${ok ? '✓ Correct!' : `✗ The answer is ${'ABCD'[p.q.answer]}.`}</b> ${p.q.explain || ''}</p><p style="font-size:13px;color:var(--text-muted)">Type “quiz me” for another one.</p>`);
  }

  function refreshSuggestions() {
    const box = $('#tutor-suggest');
    if (!box) return;
    const cur = currentLesson();
    const items = cur
      ? [...cur.concepts.slice(0, 2).map((c) => `Explain ${c.name}`), 'Quiz me']
      : ['What is overfitting?', 'Explain LoRA', 'What should I learn next?'];
    box.innerHTML = '';
    items.forEach((t) => box.appendChild(el('button', { type: 'button', onclick: () => { if (!busy) ask(t); } }, t)));
  }

  /* ------------------------------------------------------------ boot */
  if (!lessons.length) {
    $('#main').innerHTML = '<div class="view"><h1>Content failed to load</h1><p>Please check the browser console.</p></div>';
    return;
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAuth(); });
  renderAuthSlot();
  route();
  API.get('/api/auth/config').then((cfg) => { authConfig = cfg; }).catch(() => {});
  if (API.token) {
    API.get('/api/auth/me')
      .then((user) => { API.setSession(API.token, user); renderAuthSlot(); return pullProgress(false); })
      .catch(() => renderAuthSlot());
  }
})();
