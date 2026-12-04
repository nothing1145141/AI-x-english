import { init, subscribe, onSync, getState, setSettings, getSettings } from './store.js';
import { fetchMe, getUser, logout } from './auth.js';
import { showLogin } from './login-screen.js';
import { speak as speakText, speakSequence, splitForSpeech, stop as stopSpeaking, ttsAvailable } from './tts.js';
import { isNative } from './bridge.js';
import { computeStats } from './stats.js';
import { icon } from './ui.js';
import { initRouter, onChange, go } from './router.js';
import { startLocalScheduler } from './reminder.js';
import { applyPrefs } from './prefs.js';

import * as home from './views/home.js';
import * as reader from './views/reader.js';
import * as history from './views/history.js';
import * as lookup from './views/lookup.js';
import * as importView from './views/import.js';
import * as words from './views/words.js';
import * as learn from './views/learn.js';
import * as quiz from './views/quiz.js';
import * as dashboard from './views/dashboard.js';
import * as settings from './views/settings.js';

window.__wwBooted = true;

const VIEWS = { home, reader, history, lookup, import: importView, words, learn, quiz, dashboard, settings };
// tab: true 的项出现在移动端底栏（其余仍需在侧栏抽屉中访问）
// 口语评测暂不开放入口：后端（speech/ 与 /api/speech/*）保留，说明见「口语评测说明.md」
const NAV = [
  { name: 'home', label: '今天', icon: 'home', tab: true, group: '学习' },
  { name: 'reader', label: '阅读', icon: 'reader', tab: true, group: '学习' },
  { name: 'words', label: '词库', icon: 'book', tab: true, group: '学习' },
  { name: 'learn', label: '复习', icon: 'target', group: '学习' },
  { name: 'quiz', label: '试卷', icon: 'clipboard', tab: true, group: '学习' },
  { name: 'lookup', label: '查词', icon: 'searchWord', tab: true, group: '工具' },
  { name: 'history', label: '句库', icon: 'chat', group: '工具' },
  { name: 'dashboard', label: '统计', icon: 'chart', tab: true, group: '工具' },
  { name: 'settings', label: '设置', icon: 'gear', group: '' }
];

function buildNav() {
  const side = document.getElementById('sideNav');
  const tabs = document.getElementById('tabbar');
  side.innerHTML = NAV.map((n, i) => {
    const head = n.group && (i === 0 || NAV[i - 1].group !== n.group)
      ? `<div class="nav-group">${n.group}</div>` : '';
    return `${head}<button class="nav-item" data-nav="${n.name}" type="button">${icon(n.icon)}<span>${n.label}</span><span class="badge hide" data-badge="${n.name}"></span></button>`;
  }).join('');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', '主要导航');
  tabs.innerHTML = NAV.filter((n) => n.tab).map((n) => `
    <button class="tab-item" data-nav="${n.name}" type="button" role="tab" aria-selected="false" tabindex="-1">${icon(n.icon, 20)}<span>${n.label}</span></button>`).join('');

  // 底栏是 tablist：左右方向键在当前 tab 之间移动并激活，焦点不会掉出底栏
  tabs.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const items = [...tabs.querySelectorAll('[role="tab"]')];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = items[(i + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length];
    next.focus();
    go(next.dataset.nav);
  });

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-nav]');
    if (!btn) return;
    go(btn.dataset.nav);
    closeSidebar();
  });
}

function openSidebar() {
  document.getElementById('sidebar')?.classList.add('open');
  if (!document.querySelector('.scrim')) {
    const scrim = document.createElement('div');
    scrim.className = 'scrim';
    scrim.addEventListener('click', closeSidebar);
    document.getElementById('app').appendChild(scrim);
  }
}

function closeSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.querySelector('.scrim')?.remove();
}

function updateChrome(route) {
  const safeName = VIEWS[route.name] ? route.name : 'home';
  const view = VIEWS[safeName];
  const title = typeof view.title === 'function' ? view.title(route.params) : view.title;
  const subtitle = typeof view.subtitle === 'function' ? view.subtitle(route.params) : view.subtitle;
  document.getElementById('pageTitle').textContent = title;
  document.getElementById('pageSubtitle').textContent = subtitle;
  document.querySelectorAll('[data-nav]').forEach((el) => {
    const active = el.dataset.nav === safeName;
    el.classList.toggle('active', active);
    // 屏幕阅读器需要显式的当前位置；视觉上的 .active 类它们看不到
    if (active) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
    if (el.getAttribute('role') === 'tab') {
      el.setAttribute('aria-selected', active ? 'true' : 'false');
      // roving tabindex：只有当前项能 Tab 进来，左右键在项间移动
      el.tabIndex = active ? 0 : -1;
    }
  });
  // 当前页不在底栏里（复习 / 句库 / 设置）时，仍要留一个可 Tab 的入口
  const tabbar = document.getElementById('tabbar');
  if (tabbar && !tabbar.querySelector('[role="tab"][aria-selected="true"]')) {
    const firstTab = tabbar.querySelector('[role="tab"]');
    if (firstTab) firstTab.tabIndex = 0;
  }
}

function updateStreak() {
  const st = computeStats(getState());
  document.getElementById('streakChip').innerHTML = `${icon('flame', 13)} <span class="streak-text">连续 ${st.streak} 天</span>`;
}

function updateBadges() {
  const due = getState().words.filter((w) => !w.srs?.dueAt || w.srs.dueAt <= Date.now() || !w.srs?.level).length;
  const badge = document.querySelector('[data-badge="learn"]');
  if (badge) { badge.textContent = due > 99 ? '99+' : due; badge.classList.toggle('hide', due === 0); }
}

let routeSerial = 0;
let activeView = null;

function prefersReducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
}

/** 换页：支持 View Transition 的浏览器做一次淡入淡出，其余直接替换 */
async function renderRoute(route) {
  const serial = ++routeSerial;
  stopSpeaking();          // 换页面时停掉正在进行的朗读
  const old = document.getElementById('view');
  const fresh = document.createElement('main');
  fresh.className = 'view'; fresh.id = 'view';
  fresh.tabIndex = -1;      // 供「跳到主内容」聚焦，不进入 Tab 序列

  updateChrome(route);
  const view = VIEWS[route.name] || VIEWS.home;
  fresh.innerHTML = view.render(route.params || {});
  updateStreak();
  updateBadges();

  // 并发导航防护：startViewTransition 的回调是异步的，排队期间可能又点了一次导航；
  // 序号不一致说明本次已过期，直接放弃，避免旧视图盖掉新视图
  const commit = () => {
    if (serial !== routeSerial) return;
    // 上一屏的 window 级监听 / observer 在这里统一释放
    try { activeView?.unmount?.(); } catch (err) { console.error('[view unmount]', err); }
    activeView = view;
    old.replaceWith(fresh);
    try {
      const p = view.mount?.(route.params || {});
      if (p && typeof p.catch === 'function') p.catch((err) => console.error('[view mount]', err));
    } catch (err) {
      console.error('[view mount]', err);
    }
  };

  if (document.startViewTransition && !prefersReducedMotion()) {
    try {
      const vt = document.startViewTransition(commit);
      // 连续导航时浏览器会跳过上一次转场，ready/finished 会 reject；
      // 不接住会变成 unhandledrejection，在控制台里看起来像报错
      vt.ready.catch(() => {});
      vt.finished.catch(() => {});
      return;
    } catch (_) { /* 回退到直接替换 */ }
  }
  commit();
}

function renderSideUser() {
  const box = document.getElementById('sideUser');
  if (!box) return;
  const u = getUser();
  if (!u) { box.innerHTML = ''; return; }
  box.innerHTML = `
    <div class="side-user">
      <div class="side-avatar">${icon('user', 15)}</div>
      <div class="side-user-text">
        <strong>${escapeHTML(u.nickname || u.username)}</strong>
        <span>@${escapeHTML(u.username)}${u.local ? ' · 本机' : ''}</span>
      </div>
      <button class="icon-btn" id="logoutBtn" title="退出登录" aria-label="退出登录">${icon('logout', 15)}</button>
    </div>`;
  box.querySelector('#logoutBtn')?.addEventListener('click', async () => {
    await logout();
    location.reload();
  });
}

function escapeHTML(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * 朗读：全站统一接管 [data-speak]（词/句）与 [data-speak-article]（整篇文章）。
 * 用捕获阶段 —— 点到「听」时不会再触发它所在卡片 / 句子的点击（例如打开句子精讲）。
 * 浏览器不支持 speechSynthesis 时给 <html> 加 .no-tts，CSS 会把所有听按钮隐藏。
 */
function bindTts() {
  if (!ttsAvailable()) {
    document.documentElement.classList.add('no-tts');
    return;
  }
  document.addEventListener('click', (e) => {
    const artBtn = e.target.closest('[data-speak-article]');
    if (artBtn) {
      e.preventDefault();
      e.stopPropagation();
      const article = getState().articles.find((a) => a.id === artBtn.dataset.speakArticle);
      if (article) speakSequence(splitForSpeech(article.text), { btn: artBtn });
      return;
    }
    const el = e.target.closest('[data-speak]');
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    speakText(el.dataset.speak, { btn: el });
  }, true);
}

bindTts();

async function boot() {
  // APK 内置版没有服务端，数据只存本机：不走账号
  if (isNative()) {
    await startApp({ id: 'local', username: '本机', nickname: '本机用户', local: true });
    return;
  }

  // 会话在使用中失效（过期 / 服务端清理）：切回登录屏，登录后重新进入
  window.addEventListener('ww:unauthorized', () => {
    stopSpeaking();
    showLogin((user) => startApp(user));
  });

  // 未登录 → 登录屏；服务不可达 → 外层 catch 的错误提示
  const me = await fetchMe();
  if (!me) {
    showLogin((user) => startApp(user));
    return;
  }
  await startApp(me);
}

// 会话过期后重新登录会再次进入 startApp：全局级的监听只能挂一次，
// 否则菜单按钮会一次点击切两次（开了又立刻关）、路由也会重复渲染
let globalsBound = false;

/* ---------- 全局状态条：离线提示 / 新版本就绪 ---------- */

function mountBanner(id, text, actionLabel, onAction) {
  if (document.getElementById(id)) return;
  const el = document.createElement('div');
  el.id = id;
  el.className = 'app-banner';
  el.setAttribute('role', 'status');
  const span = document.createElement('span');
  span.textContent = text;
  el.appendChild(span);
  if (actionLabel) {
    const btn = document.createElement('button');
    btn.className = 'btn btn-sm btn-primary';
    btn.type = 'button';
    btn.textContent = actionLabel;
    btn.addEventListener('click', onAction, { once: true });
    el.appendChild(btn);
  }
  document.body.appendChild(el);
}

function setupNetworkBanner() {
  const sync = () => {
    if (navigator.onLine) { document.getElementById('netBanner')?.remove(); return; }
    mountBanner('netBanner', '当前离线：AI 分析与在线查词不可用，阅读、词库与复习仍可正常使用');
  };
  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
  sync();
}

// sw.js 里 install 阶段已经 skipWaiting，新 SW 会立刻接管；
// 但页面还在跑旧 JS，所以提示用户刷新一次
function setupSwUpdate() {
  if (!('serviceWorker' in navigator)) return;
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; }   // 首次安装，不打扰
    mountBanner('updateBanner', '新版本已就绪', '刷新', () => location.reload());
  });
}

async function startApp(me) {
  if (!globalsBound) {
    globalsBound = true;
    buildNav();
    document.getElementById('menuBtn').innerHTML = icon('menu', 20);
    document.getElementById('menuBtn').addEventListener('click', () => {
      if (document.getElementById('sidebar')?.classList.contains('open')) closeSidebar();
      else openSidebar();
    });
    document.getElementById('bellBtn').innerHTML = icon('bell', 19);
    document.getElementById('bellBtn').addEventListener('click', () => go('settings'));
    initRouter();
    setupNetworkBanner();
    setupSwUpdate();
    // 快捷键统一入口：视图只实现 onKey，输入框 / 弹窗里不拦截
    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''))) return;
      if (document.getElementById('modalRoot')?.childElementCount) return;
      activeView?.onKey?.(e);
    });
    // 跳过导航：只移焦点，不改 hash（否则会被 hash 路由当成路由）
    document.getElementById('skipLink')?.addEventListener('click', (e) => {
      e.preventDefault();
      const view = document.getElementById('view');
      view?.focus({ preventScroll: true });
      view?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    subscribe(() => { updateStreak(); updateBadges(); });
    onSync(({ level, text }) => {
      const pill = document.getElementById('syncPill');
      pill.className = `sync-pill ${level === 'busy' ? 'busy' : level === 'error' ? 'error' : ''}`;
      pill.querySelector('span').textContent = text;
    });
    onChange((route) => { renderRoute(route).catch(console.error); });
  }
  renderSideUser();
  await init(me.id);
  // 主题与阅读偏好要在首屏渲染前落地，避免浅色闪一下再变深色
  applyPrefs();

  // APK 内：默认首次授予通知权限时机由用户在设置页决定，并刷新一次系统闹钟
  if (isNative()) {
    const s = getSettings();
    if (s.reminderEnabled) {
      const { syncPushSettings } = await import('./reminder.js');
      syncPushSettings();
    }
  }

  await renderRoute({ name: (await import('./router.js')).getRoute().name, params: (await import('./router.js')).getRoute().params });

  startLocalScheduler();

  if (!isNative() && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch((err) => console.warn('SW 注册失败', err));
  }
}

boot().catch((err) => {
  console.error(err);
  document.getElementById('view').innerHTML = `<div class="card"><h2>无法连接服务</h2><p class="small muted">${escapeHTML(err.message)}</p><button class="btn btn-primary" onclick="location.reload()">重试</button></div>`;
});
