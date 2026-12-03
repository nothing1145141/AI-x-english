// 百词斩式背单词：先逐个认识，再进入轮换背诵，错词隔几张换问法重来
import { builtinLookup } from '../gaokao.js';
import { getWords } from '../store.js';
import { icon, esc, toast } from '../ui.js';
import { refresh, getRoute } from '../router.js';
import { vocabList } from '../article-vocab.js';
import { learnState, dayStat, shuffle, learnedScore, newSession, beginQuiz, pickOption, nextCard, applyAnswer } from '../drill.js';

let phase = 'home';        // home | study | done
let session = null;        // 先学后背的一轮记录（drill.js newSession）
let scope = 'list';
let scopeFromRoute = '';
let startTime = 0;

export const title = '背单词';
export const subtitle = '先认识，再轮换背诵';

/* ---------- 选词 ---------- */

/** 词表的词：范围 = 《高中核心词汇1000+高考超纲词》 */
function listWords() {
  const byTerm = new Map(getWords().map((w) => [String(w.term || '').toLowerCase(), w]));
  return vocabList().map((v) => {
    const ref = byTerm.get(v.term.toLowerCase()) || null;
    return {
      term: v.term, phonetic: v.phonetic || '', pos: '',
      meaning: v.meaning, example: '', ref, level: v.level
    };
  });
}

/** 阅读错词：阅读里答错的词 + 词库中答错/已到期的词 */
function wrongWords() {
  const byTerm = new Map(vocabList().map((v) => [v.term.toLowerCase(), v]));
  const rows = new Map();
  const learned = learnState().learned || {};

  Object.keys(learned).forEach((term) => {
    const r = learned[term];
    if (!r || !r.wrong) return;
    if (!(r.src === 'article' || r.readingWrong)) return;
    const entry = byTerm.get(term);
    if (!entry) return;
    rows.set(term, {
      term: entry.term, phonetic: entry.phonetic, pos: '', meaning: entry.meaning,
      example: '', ref: null, wrong: r.wrong
    });
  });

  getWords().forEach((w) => {
    const key = String(w.term || '').toLowerCase();
    if (!w.meaning || rows.has(key)) return;
    const wrong = w.srs?.wrong || 0;
    const due = (w.srs?.seen || 0) > 0 && Number(w.srs?.dueAt || 0) <= Date.now();
    if (!wrong && !due) return;
    rows.set(key, {
      term: w.term, phonetic: w.phonetic || '', pos: w.pos || '',
      meaning: w.meaning, example: w.example || '', ref: w, wrong
    });
  });

  return [...rows.values()].sort((a, b) => (b.wrong || 0) - (a.wrong || 0) || a.term.localeCompare(b.term));
}

function pool() {
  return scope === 'wrong' ? wrongWords() : listWords();
}

/** 本轮要背的词：错词优先，其次没练过的，最后已掌握的 */
function pickWords(all, goal) {
  const groups = { 0: [], 1: [], 2: [] };
  all.forEach((w) => {
    const s = learnedScore(w.term);
    groups[s < 0 ? 0 : s === 0 ? 1 : 2].push(w);
  });
  return [...groups[0], ...shuffle(groups[1]), ...shuffle(groups[2])].slice(0, goal);
}

function start() {
  const all = pool();
  if (!all.length) {
    toast(scope === 'wrong' ? '还没有阅读错词，先读一篇、做几道题吧' : '词表没有可学习的词条', 'info');
    return;
  }
  const goal = Math.min(learnState().goal || 20, all.length);
  // 错词只有两三个时，用词表补齐干扰项，避免出现 2 选 1
  const optionPool = all.length >= 5 ? all
    : [...all, ...listWords().filter((w) => !all.some((x) => x.term.toLowerCase() === w.term.toLowerCase()))];
  session = newSession(pickWords(all, goal), optionPool);
  startTime = Date.now();
  phase = 'study';
  refresh();
}

/* ---------- 渲染 ---------- */

export function render() {
  const params = (getRoute() || {}).params || {};
  const key = `${params.scope || ''}|${params.t || ''}`;
  if (params.scope && key !== scopeFromRoute) {
    if (params.scope === 'wrong' || params.scope === 'list') scope = params.scope;
    scopeFromRoute = key;
    phase = 'home';
  } else if (!params.scope) {
    scopeFromRoute = '';
  }
  if (phase === 'study') return session.phase === 'learn' ? renderLearn() : renderQuiz();
  if (phase === 'done') return renderDone();
  return renderHome();
}

function renderScopePicker(wrongCount, listCount) {
  return `<div class="learn-scope" role="group" aria-label="背诵范围">
    <button class="learn-scope-btn ${scope === 'wrong' ? 'active' : ''}" data-act="setScope" data-scope="wrong" type="button">
      <b>阅读错词</b><span>阅读 / 练习里答错、到期的词</span><em>${wrongCount}</em>
    </button>
    <button class="learn-scope-btn ${scope === 'list' ? 'active' : ''}" data-act="setScope" data-scope="list" type="button">
      <b>词表的词</b><span>核心 1000 + 超纲词</span><em>${listCount}</em>
    </button>
  </div>`;
}

function renderHome() {
  const st = learnState();
  const d = dayStat();
  const words = pool();
  const learnedCount = Object.keys(st.learned).length;
  const mastered = Object.values(st.learned).filter((r) => r.right >= 2 && r.right > r.wrong).length;
  const total = words.length;
  return `
    <div class="learn-hero">
      <div>
        <div class="learn-eyebrow">今日计划</div>
        <h2>每天 ${st.goal || 20} 词，积少成多</h2>
        <p>先把本轮单词逐个认识一遍，再进入轮换背诵。答错的词会隔几张换一种问法再出现，答对才移出；阅读器里的「背诵本文词」用的是同一套流程和记录。</p>
        ${renderScopePicker(wrongWords().length, vocabList().length)}
        <div class="learn-hero-actions">
          <button class="btn btn-primary" data-act="start" ${total ? '' : 'disabled'}>${icon('play', 15)} 开始今日学习</button>
        </div>
      </div>
      <div class="learn-ring">
        <div class="learn-ring-num">${d.count}<span>/${st.goal || 20}</span></div>
        <div class="learn-ring-label">今日已学</div>
      </div>
    </div>

    <div class="grid grid-4 keep mt16">
      ${stat('今日已学', d.count, `正确 ${d.count ? Math.round(d.right / d.count * 100) : 0}%`, 'book')}
      ${stat('已接触词', learnedCount, `累计练习记录`, 'sparkles')}
      ${stat('已掌握', mastered, '答对 2 次以上', 'target')}
      ${stat('可用词条', total, scopeLabel(), 'layers')}
    </div>

    <section class="card mt16">
      <div class="card-head"><div><h2>怎么玩</h2><div class="sub">先学后背，三步一个循环</div></div></div>
      <div class="learn-steps">
        <div class="learn-step"><span>01</span><div><b>先认识</b><small>逐个过词形、音标和释义，不判对错</small></div></div>
        <div class="learn-step"><span>02</span><div><b>轮换背诵</b><small>看词选义 / 看义选词随机出现，答对才移出</small></div></div>
        <div class="learn-step"><span>03</span><div><b>错词回头</b><small>答错的词隔 3 张换一种问法再出现，直到答对</small></div></div>
      </div>
    </section>`;
}

function stat(label, value, foot, ico) {
  return `<div class="card learn-stat"><div class="row spread"><span class="stat-label">${label}</span>${icon(ico, 15)}</div>
    <div class="stat-value">${value}</div><div class="tiny muted">${esc(foot)}</div></div>`;
}
function scopeLabel() {
  return scope === 'wrong' ? '阅读错词' : '词表的词';
}

function renderLearn() {
  const w = session.words[session.learnIdx];
  const pct = Math.round((session.learnIdx / session.words.length) * 100);
  const isLast = session.learnIdx + 1 >= session.words.length;
  return `
    <div class="learn-study">
      <div class="learn-top">
        <button class="btn btn-sm" data-act="quit">${icon('x', 13)} 退出</button>
        <div class="learn-progress"><div class="learn-progress-bar" style="width:${pct}%"></div></div>
        <span class="tiny muted">学习 ${session.learnIdx + 1} / ${session.words.length}</span>
      </div>
      <div class="learn-card">
        <div class="learn-mode">先认识一下</div>
        <div class="learn-word">${esc(w.term)}<button class="tts-btn" type="button" data-speak="${esc(w.term)}" title="听发音" aria-label="听 ${esc(w.term)} 的发音">${icon('volume', 18)}</button></div>
        <div class="learn-phonetic">${esc(w.phonetic || builtinLookup(w.term)?.phonetic || '')} ${esc(w.pos || '')}</div>
        <div class="learn-meaning">${esc(w.meaning)}</div>
        ${w.example ? `<div class="learn-example">${esc(w.example)}</div>` : ''}
        <div class="row mt16" style="justify-content:center">
          <button class="btn btn-primary" data-act="learnNext" type="button">${isLast ? '开始背诵' : '认识了，下一个'} ${icon('arrowRight', 13)}</button>
          <button class="btn btn-sm btn-ghost" data-act="learnNext" type="button">不认识，也先过</button>
        </div>
      </div>
    </div>`;
}

function renderQuiz() {
  const q = session.queue[0];
  if (!q) return renderDone();
  const total = session.words.length;
  const pct = Math.round((session.mastered.length / total) * 100);

  const prompt = q.mode === 'w2m'
    ? `<div class="learn-word">${esc(q.word.term)}<button class="tts-btn" type="button" data-speak="${esc(q.word.term)}" title="听发音" aria-label="听 ${esc(q.word.term)} 的发音">${icon('volume', 18)}</button></div>
       <div class="learn-phonetic">${esc(q.word.phonetic || builtinLookup(q.word.term)?.phonetic || '')} ${esc(q.word.pos || '')}</div>
       <div class="learn-hint">选出正确的中文释义</div>`
    : `<div class="learn-meaning">${esc(q.word.meaning)}</div>
       <div class="learn-hint">选出对应的英文单词</div>`;

  const options = q.options.map((o, i) => {
    let cls = '';
    if (session.answered) {
      if (o === q.answer) cls = 'right';
      else if (o === session.answered.choice) cls = 'wrong';
      else cls = 'dim';
    }
    return `<button class="learn-option ${cls}" data-act="choice" data-i="${i}" ${session.answered ? 'disabled' : ''}>
      <span class="learn-opt-key">${'ABCD'[i]}</span><span>${esc(o)}</span></button>`;
  }).join('');

  const feedback = session.answered ? `
    <div class="learn-feedback ${session.answered.ok ? 'ok' : 'no'}">
      <b>${session.answered.ok ? '回答正确' : '再记一下'}</b>
      <div><b>${esc(q.word.term)}</b><button class="tts-btn" type="button" data-speak="${esc(q.word.term)}" title="听发音" aria-label="听 ${esc(q.word.term)} 的发音">${icon('volume', 13)}</button> ${esc(q.word.phonetic || '')} ${esc(q.word.pos || '')} —— ${esc(q.word.meaning)}</div>
      ${q.word.example ? `<div class="learn-example">${esc(q.word.example)}</div>` : ''}
      ${session.answered.ok ? '' : '<div class="tiny muted mt8">这个词稍后会换一种问法再出现</div>'}
      <button class="btn btn-primary btn-sm mt12" data-act="next">下一个 ${icon('arrowRight', 13)}</button>
    </div>` : '';

  return `
    <div class="learn-study">
      <div class="learn-top">
        <button class="btn btn-sm" data-act="quit">${icon('x', 13)} 退出</button>
        <div class="learn-progress"><div class="learn-progress-bar" style="width:${pct}%"></div></div>
        <span class="tiny muted">已掌握 ${session.mastered.length} / ${total}</span>
      </div>
      <div class="learn-card">
        <div class="learn-mode">${q.mode === 'w2m' ? '看词选义' : '看义选词'}</div>
        ${prompt}
        <div class="learn-options">${options}</div>
        ${feedback}
      </div>
    </div>`;
}

function renderDone() {
  const total = session ? session.words.length : 0;
  const tries = session ? session.tries : 0;
  const right = session ? session.right : 0;
  const wrongList = session ? session.wrong : [];
  const acc = tries ? Math.round(right / tries * 100) : 0;
  const ms = Date.now() - startTime;
  return `
    <div class="card learn-done">
      <div class="learn-done-badge">${acc >= 80 ? '很棒' : acc >= 60 ? '继续保持' : '再来一轮'}</div>
      <div class="learn-done-score">${total}<span>词</span></div>
      <div class="sub">作答 ${tries} 次 · 正确率 ${acc}% · 用时 ${Math.max(1, Math.round(ms / 60000))} 分钟</div>
      <div class="row mt16" style="justify-content:center">
        <button class="btn btn-primary" data-act="start">${icon('refresh', 14)} 再来一轮</button>
        <button class="btn" data-act="home">返回计划</button>
      </div>
    </div>
    ${wrongList.length ? `<section class="card mt16">
      <div class="card-head"><div><h2>需要复习</h2><div class="sub">这些词本轮答错过，${scope === 'wrong' ? '仍留在阅读错词里，下一轮先出现' : '下一轮会优先出现'}</div></div></div>
      <div class="grid grid-2">${wrongList.map((w) => `<div class="learn-wrong">
        <b>${esc(w.term)}</b><button class="tts-btn" type="button" data-speak="${esc(w.term)}" title="听发音" aria-label="听 ${esc(w.term)} 的发音">${icon('volume', 12)}</button><span class="tiny muted">${esc(w.phonetic || '')}</span>
        <div class="small">${esc(w.meaning)}</div></div>`).join('')}</div>
    </section>` : ''}`;
}

/* ---------- 交互 ---------- */

export function mount() {
  const view = document.getElementById('view');
  view.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const a = btn.dataset.act;
    if (a === 'start') return start();
    if (a === 'home' || a === 'quit') { phase = 'home'; refresh(); return; }
    if (a === 'setScope') {
      const next = btn.dataset.scope;
      if (next === 'wrong' || next === 'list') scope = next;
      phase = 'home';
      refresh(); return;
    }
    if (phase !== 'study' || !session) return;
    if (a === 'learnNext' && session.phase === 'learn') {
      session.learnIdx++;
      if (session.learnIdx >= session.words.length) beginQuiz(session);
      refresh(); return;
    }
    if (a === 'choice' && session.phase === 'quiz') {
      if (session.answered) return;
      const q = session.queue[0];
      const ok = pickOption(session, q.options[Number(btn.dataset.i)]);
      applyAnswer(q.word, ok, scope === 'wrong' ? 'article' : 'list');
      refresh(); return;
    }
    if (a === 'next' && session.phase === 'quiz') {
      nextCard(session);
      if (session.phase === 'done') phase = 'done';
      refresh();
    }
  });
}
