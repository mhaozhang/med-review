/* 医考记忆站 — 纯前端复习工具 */
(function () {
  "use strict";

  const DATA = window.DATA || { subjects: [] };
  const DAY = 86400000;
  const INTERVALS = [0, 1 * DAY, 3 * DAY, 7 * DAY, 15 * DAY, 30 * DAY];
  const STORE_KEY = "medreview.v1";
  const THEME_KEY = "medreview.theme";
  const BOX_LABEL = ["新题", "学习中", "复习中", "已掌握", "已掌握", "已掌握"];

  /* ---------- flatten ---------- */
  const ITEMS = [];
  const SUBJECTS = [];
  const CHAPTERS = [];

  DATA.subjects.forEach(function (s) {
    const subj = { id: s.id, name: s.name, short: s.short, count: 0, chapters: [] };
    s.chapters.forEach(function (c) {
      const chKey = s.id + "::" + c.name;
      const ch = { key: chKey, subjectId: s.id, subjectName: s.name, short: s.short, name: c.name, items: [] };
      c.items.forEach(function (it) {
        const obj = {
          key: s.id + ":" + it.id,
          subjectId: s.id,
          subjectName: s.name,
          short: s.short,
          chapterKey: chKey,
          chapterName: c.name,
          id: it.id,
          q: it.q,
          a: it.a,
          plain: (strip(it.q) + " " + strip(it.a)).toLowerCase()
        };
        ITEMS.push(obj);
        ch.items.push(obj);
        subj.count++;
      });
      subj.chapters.push(ch);
      CHAPTERS.push(ch);
    });
    SUBJECTS.push(subj);
  });

  function strip(html) {
    return String(html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  }

  /* ---------- progress store ---------- */
  let store = {};
  try {
    store = JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {};
  } catch (e) {
    store = {};
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) {}
  }
  function get(key) {
    return store[key] || { b: 0, seen: 0, ok: 0, bad: 0, due: 0, star: 0 };
  }
  function ensure(key) {
    if (!store[key]) store[key] = { b: 0, seen: 0, ok: 0, bad: 0, due: 0, star: 0 };
    return store[key];
  }

  /* ---------- state ---------- */
  const state = {
    subject: "all",
    chapter: "all",
    mode: "seq",
    query: "",
    idx: 0,
    revealed: false,
    queue: []
  };

  /* ---------- dom ---------- */
  const $ = function (id) { return document.getElementById(id); };
  const el = {
    subjectTabs: $("subjectTabs"), modes: $("modes"), chapters: $("chapters"),
    chapterCount: $("chapterCount"), card: $("card"), empty: $("empty"),
    emptyTitle: $("emptyTitle"), emptyText: $("emptyText"), emptyReset: $("emptyReset"),
    metaSubject: $("metaSubject"), metaChapter: $("metaChapter"), metaId: $("metaId"),
    metaBox: $("metaBox"), starBtn: $("starBtn"), question: $("question"),
    answerWrap: $("answerWrap"), answer: $("answer"), revealBtn: $("revealBtn"),
    gradeBar: $("gradeBar"), counterNow: $("counterNow"), counterAll: $("counterAll"),
    barFill: $("barFill"), prevBtn: $("prevBtn"), nextBtn: $("nextBtn"),
    statMastered: $("statMastered"), statDue: $("statDue"), statNew: $("statNew"),
    statRate: $("statRate"), statBar: $("statBar"), resetBtn: $("resetBtn"),
    search: $("search"), themeBtn: $("themeBtn"), exportBtn: $("exportBtn"),
    importFile: $("importFile"), toast: $("toast"), mMode: $("mMode"), mChapter: $("mChapter")
  };
  let toastTimer = null;

  /* ---------- helpers ---------- */
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove("show"); }, 2100);
  }
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function pct(a, b) { return b ? Math.round((a / b) * 100) : 0; }
  function isMastered(key) { return get(key).b >= 4; }
  function isSeen(key) { return get(key).seen > 0; }
  function isWrong(key) {
    const r = get(key);
    return r.seen > 0 && r.b <= 1 && (r.bad || 0) > 0;
  }
  function isDue(key) {
    const r = get(key);
    return r.seen > 0 && r.due <= Date.now();
  }

  /* ---------- filters / queue ---------- */
  function scopeItems() {
    const q = state.query.trim().toLowerCase();
    return ITEMS.filter(function (it) {
      if (state.subject !== "all" && it.subjectId !== state.subject) return false;
      if (state.chapter !== "all" && it.chapterKey !== state.chapter) return false;
      if (q && it.plain.indexOf(q) < 0) return false;
      return true;
    });
  }

  function buildQueue(resetIndex) {
    let list = scopeItems();
    if (state.mode === "due") {
      list = list.filter(function (it) { return isDue(it.key); })
        .sort(function (a, b) { return (get(a.key).due || 0) - (get(b.key).due || 0); });
    } else if (state.mode === "wrong") {
      list = list.filter(function (it) { return isWrong(it.key); });
    } else if (state.mode === "star") {
      list = list.filter(function (it) { return get(it.key).star; });
    } else if (state.mode === "random") {
      list = shuffle(list.slice());
    }
    state.queue = list;
    if (resetIndex !== false) state.idx = 0;
    if (state.idx >= state.queue.length) state.idx = 0;
    state.revealed = false;
    renderAll();
  }

  function current() { return state.queue[state.idx]; }

  /* ---------- render ---------- */
  function renderAll() {
    renderSubjects();
    renderModes();
    renderChapters();
    renderStats();
    renderCard();
    renderMobile();
  }

  function renderSubjects() {
    const allSeen = ITEMS.filter(function (it) { return isSeen(it.key); }).length;
    const parts = [
      '<button class="subj' + (state.subject === "all" ? " active" : "") + '" data-subject="all" title="已练 / 总题数">' +
        '<b>全部</b><em>' + allSeen + "/" + ITEMS.length + "</em></button>"
    ];
    SUBJECTS.forEach(function (s) {
      const m = s.chapters.reduce(function (n, c) {
        return n + c.items.filter(function (it) { return isSeen(it.key); }).length;
      }, 0);
      parts.push(
        '<button class="subj' + (state.subject === s.id ? " active" : "") + '" data-subject="' + s.id + '" title="已练 / 总题数">' +
        "<b>" + s.name + "</b><em>" + m + "/" + s.count + "</em></button>"
      );
    });
    el.subjectTabs.innerHTML = parts.join("");
  }

  function renderModes() {
    const scope = scopeItems();
    const due = scope.filter(function (it) { return isDue(it.key); }).length;
    const wrong = scope.filter(function (it) { return isWrong(it.key); }).length;
    const star = scope.filter(function (it) { return get(it.key).star; }).length;
    const modes = [
      ["seq", "顺序", scope.length],
      ["random", "随机", scope.length],
      ["due", "待复习", due],
      ["wrong", "错题", wrong],
      ["star", "收藏", star]
    ];
    el.modes.innerHTML = modes.map(function (m) {
      return '<button class="mode' + (state.mode === m[0] ? " active" : "") + '" data-mode="' + m[0] + '">' +
        "<span>" + m[1] + "</span><i>" + m[2] + "</i></button>";
    }).join("");
  }

  function renderChapters() {
    const shown = state.subject === "all" ? CHAPTERS : CHAPTERS.filter(function (c) { return c.subjectId === state.subject; });
    const total = shown.reduce(function (n, c) { return n + c.items.length; }, 0);
    el.chapterCount.textContent = total + " 题";
    const out = [];
    out.push(
      '<button class="chap' + (state.chapter === "all" ? " active" : "") + '" data-chapter="all">' +
      '<span class="cname">全部章节</span><span class="cnum">' + total + "</span>" +
      '<span class="cbar"><i style="width:' + pct(shown.reduce(function (n, c) {
        return n + c.items.filter(function (it) { return isSeen(it.key); }).length;
      }, 0), total) + '%"></i></span></button>'
    );
    let lastSubject = null;
    shown.forEach(function (c) {
      if (state.subject === "all" && c.subjectId !== lastSubject) {
        out.push('<div class="chap-group">' + c.short + "</div>");
        lastSubject = c.subjectId;
      }
      const seen = c.items.filter(function (it) { return isSeen(it.key); }).length;
      out.push(
        '<button class="chap' + (state.chapter === c.key ? " active" : "") + '" data-chapter="' + c.key + '" data-subject-of="' + c.subjectId + '">' +
        '<span class="cname">' + c.name.replace(/^第.+?章\s*/, "") + "</span>" +
        '<span class="cnum">' + seen + "/" + c.items.length + "</span>" +
        '<span class="cbar"><i style="width:' + pct(seen, c.items.length) + '%"></i></span></button>'
      );
    });
    el.chapters.innerHTML = out.join("");
  }

  function renderStats() {
    const scope = scopeItems();
    const mastered = scope.filter(function (it) { return isMastered(it.key); }).length;
    const due = scope.filter(function (it) { return isDue(it.key); }).length;
    const fresh = scope.filter(function (it) { return !get(it.key).seen; }).length;
    let ok = 0, bad = 0;
    scope.forEach(function (it) { const r = get(it.key); ok += r.ok || 0; bad += r.bad || 0; });
    el.statMastered.textContent = mastered;
    el.statDue.textContent = due;
    el.statNew.textContent = fresh;
    el.statRate.textContent = ok + bad ? pct(ok, ok + bad) + "%" : "—";
    el.statBar.style.width = pct(mastered, scope.length) + "%";
  }

  function boxClass(b) {
    if (b >= 3) return "b3";
    if (b === 2) return "b2";
    if (b === 1) return "b1";
    return "b0";
  }

  function renderCard() {
    const it = current();
    if (!it) {
      el.card.hidden = true;
      el.empty.hidden = false;
      el.counterNow.textContent = "0";
      el.counterAll.textContent = "0";
      el.barFill.style.width = "0";
      if (state.mode === "due") {
        el.emptyTitle.textContent = "今天没有到期要复习的题";
        el.emptyText.textContent = "可以去「顺序」或「随机」继续往前刷，练过的题会按间隔自动排进待复习。";
      } else if (state.mode === "wrong") {
        el.emptyTitle.textContent = "错题本还是空的";
        el.emptyText.textContent = "答题时点「不会」，这道题就会收进错题本，方便集中攻克。";
      } else if (state.mode === "star") {
        el.emptyTitle.textContent = "还没有收藏的题";
        el.emptyText.textContent = "点卡片右上角的星标，把容易忘的题单独收起来。";
      } else {
        el.emptyTitle.textContent = "这一组暂时没有题";
        el.emptyText.textContent = "换个章节、科目，或清空搜索词试试。";
      }
      return;
    }

    el.empty.hidden = true;
    el.card.hidden = false;

    const r = get(it.key);
    el.metaSubject.textContent = it.short;
    el.metaChapter.textContent = it.chapterName;
    el.metaId.textContent = it.id;
    el.metaBox.textContent = !r.seen ? "新题" : (r.b === 0 ? "需重学" : (BOX_LABEL[r.b] || "学习中"));
    el.metaBox.className = "box-badge " + boxClass(r.b);
    el.starBtn.classList.toggle("on", !!r.star);
    el.starBtn.textContent = r.star ? "★" : "☆";
    el.starBtn.setAttribute("aria-label", r.star ? "取消收藏" : "收藏本题");

    el.question.innerHTML = it.q;
    el.answer.innerHTML = it.a;
    el.answerWrap.hidden = !state.revealed;
    el.gradeBar.hidden = !state.revealed;
    el.revealBtn.hidden = state.revealed;

    el.counterNow.textContent = String(state.idx + 1);
    el.counterAll.textContent = String(state.queue.length);
    el.barFill.style.width = pct(state.idx + 1, state.queue.length) + "%";
  }

  function renderMobile() {
    const modes = [["seq", "顺序"], ["random", "随机"], ["due", "待复习"], ["wrong", "错题"], ["star", "收藏"]];
    el.mMode.innerHTML = modes.map(function (m) {
      return '<option value="' + m[0] + '"' + (state.mode === m[0] ? " selected" : "") + ">" + m[1] + "</option>";
    }).join("");

    const shown = state.subject === "all" ? CHAPTERS : CHAPTERS.filter(function (c) { return c.subjectId === state.subject; });
    const out = ['<option value="all">全部章节</option>'];
    let last = null;
    shown.forEach(function (c) {
      if (state.subject === "all" && c.subjectId !== last) {
        if (last !== null) out.push("</optgroup>");
        out.push('<optgroup label="' + c.short + '">');
        last = c.subjectId;
      }
      out.push('<option value="' + c.key + '"' + (state.chapter === c.key ? " selected" : "") + ">" + c.name + "</option>");
    });
    if (last !== null) out.push("</optgroup>");
    el.mChapter.innerHTML = out.join("");
  }

  /* ---------- actions ---------- */
  function reveal() {
    if (!current()) return;
    state.revealed = true;
    el.answerWrap.hidden = false;
    el.gradeBar.hidden = false;
    el.revealBtn.hidden = true;
  }

  function grade(g) {
    const it = current();
    if (!it) return;
    const r = ensure(it.key);
    r.seen = (r.seen || 0) + 1;
    r.b = r.b || 0;
    if (g === 2) {
      r.b = Math.min(5, r.b + 1);
      r.ok = (r.ok || 0) + 1;
      r.due = Date.now() + INTERVALS[r.b];
    } else if (g === 1) {
      r.b = Math.min(2, Math.max(1, r.b));
      r.due = Date.now() + DAY;
    } else {
      r.b = 0;
      r.bad = (r.bad || 0) + 1;
      r.due = Date.now() + 10 * 60000;
    }
    save();
    next();
  }

  function next() {
    if (!state.queue.length) return;
    state.revealed = false;
    if (state.idx + 1 >= state.queue.length) {
      state.idx = 0;
      toast("这一轮过完了，回到第一题");
    } else {
      state.idx++;
    }
    renderCard();
    renderStats();
    renderSubjects();
    renderModes();
    renderChapters();
  }

  function prev() {
    if (!state.queue.length) return;
    state.revealed = false;
    state.idx = (state.idx - 1 + state.queue.length) % state.queue.length;
    renderCard();
  }

  function toggleStar() {
    const it = current();
    if (!it) return;
    const r = ensure(it.key);
    r.star = r.star ? 0 : 1;
    save();
    if (state.mode === "star" && !r.star) {
      buildQueue(false);
      toast("已取消收藏");
    } else {
      renderCard();
      renderModes();
    }
  }

  function setSubject(id) {
    state.subject = id;
    state.chapter = "all";
    buildQueue(true);
  }

  function setChapter(key, subjectId) {
    if (key !== "all" && !CHAPTERS.some(function (c) { return c.key === key; })) {
      key = "all"; subjectId = null;
    }
    if (key !== "all" && subjectId) state.subject = subjectId;
    state.chapter = key;
    buildQueue(true);
  }

  function setMode(mode) {
    state.mode = mode;
    buildQueue(true);
  }

  /* ---------- theme ---------- */
  function applyTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    el.themeBtn.textContent = t === "dark" ? "☀" : "◐";
    try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
  }
  function initTheme() {
    let t = null;
    try { t = localStorage.getItem(THEME_KEY); } catch (e) {}
    if (!t) t = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    applyTheme(t);
  }

  /* ---------- import / export ---------- */
  function exportProgress() {
    const payload = { app: "medreview", version: 1, exportedAt: new Date().toISOString(), store: store };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    const d = new Date();
    const name = "medreview-" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + ".json";
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    toast("进度已导出");
  }

  function importProgress(file) {
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const obj = JSON.parse(String(reader.result));
        const incoming = obj && obj.store ? obj.store : obj;
        if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) throw new Error("bad");
        if (!confirm("导入会覆盖本机现有进度，确定继续？")) return;
        const clean = {};
        Object.keys(incoming).forEach(function (k) {
          const r = incoming[k];
          if (!r || typeof r !== "object" || Array.isArray(r)) return;
          clean[k] = {
            b: Math.max(0, Math.min(5, Number(r.b) || 0)),
            seen: Math.max(0, Number(r.seen) || 0),
            ok: Math.max(0, Number(r.ok) || 0),
            bad: Math.max(0, Number(r.bad) || 0),
            due: Number(r.due) || 0,
            star: Number(r.star) ? 1 : 0
          };
        });
        store = clean;
        save();
        buildQueue(true);
        toast("进度已导入");
      } catch (e) {
        toast("文件格式不对，导入失败");
      }
    };
    reader.readAsText(file, "utf-8");
  }

  /* ---------- events ---------- */
  el.subjectTabs.addEventListener("click", function (e) {
    const b = e.target.closest("[data-subject]");
    if (b) setSubject(b.getAttribute("data-subject"));
  });

  el.modes.addEventListener("click", function (e) {
    const b = e.target.closest("[data-mode]");
    if (!b) return;
    if (b.getAttribute("data-mode") === state.mode) return;
    setMode(b.getAttribute("data-mode"));
  });

  el.chapters.addEventListener("click", function (e) {
    const b = e.target.closest("[data-chapter]");
    if (!b) return;
    setChapter(b.getAttribute("data-chapter"), b.getAttribute("data-subject-of"));
  });

  el.revealBtn.addEventListener("click", reveal);
  el.gradeBar.addEventListener("click", function (e) {
    const b = e.target.closest("[data-grade]");
    if (b) grade(Number(b.getAttribute("data-grade")));
  });
  el.prevBtn.addEventListener("click", prev);
  el.nextBtn.addEventListener("click", next);
  el.starBtn.addEventListener("click", toggleStar);
  el.emptyReset.addEventListener("click", function () { setMode("seq"); });

  el.mMode.addEventListener("change", function () { setMode(el.mMode.value); });
  el.mChapter.addEventListener("change", function () {
    const key = el.mChapter.value;
    if (!key) { setChapter("all", null); return; }
    let sid = null;
    if (key !== "all") {
      const ch = CHAPTERS.find(function (c) { return c.key === key; });
      if (!ch) { setChapter("all", null); return; }
      sid = ch.subjectId;
    }
    setChapter(key, sid);
  });

  el.search.addEventListener("input", function () {
    clearTimeout(el.search._t);
    el.search._t = setTimeout(function () {
      state.query = el.search.value;
      buildQueue(true);
    }, 180);
  });

  el.themeBtn.addEventListener("click", function () {
    applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
  });

  el.exportBtn.addEventListener("click", exportProgress);
  el.importFile.addEventListener("change", function () {
    if (el.importFile.files && el.importFile.files[0]) importProgress(el.importFile.files[0]);
    el.importFile.value = "";
  });

  el.resetBtn.addEventListener("click", function () {
    if (!confirm("确定清空本机全部复习进度？此操作不可撤销。")) return;
    store = {};
    save();
    buildQueue(true);
    toast("进度已重置");
  });

  document.addEventListener("keydown", function (e) {
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") {
      if (e.key === "Escape") e.target.blur();
      return;
    }
    if (e.key === "/") {
      e.preventDefault();
      el.search.focus();
      return;
    }
    if (e.key === " " || e.key === "Enter") {
      if (!state.revealed && current()) { e.preventDefault(); reveal(); }
      return;
    }
    if (e.key === "1" && state.revealed) { e.preventDefault(); grade(0); return; }
    if (e.key === "2" && state.revealed) { e.preventDefault(); grade(1); return; }
    if (e.key === "3" && state.revealed) { e.preventDefault(); grade(2); return; }
    if (e.key === "ArrowRight") { e.preventDefault(); next(); return; }
    if (e.key === "ArrowLeft") { e.preventDefault(); prev(); return; }
    if (e.key.toLowerCase() === "s") { e.preventDefault(); toggleStar(); }
  });

  /* ---------- boot ---------- */
  initTheme();
  buildQueue(true);
})();
