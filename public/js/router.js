// 极简 hash 路由 + 滚动位置记忆
// 约定：
//   go()      主动跳转 → 新页面从顶部开始（并丢掉该页上次的位置）
//   浏览器后退 / 前进 → 恢复上次离开该页时的滚动位置
//   refresh() 重渲染当前页 → 默认保持不动，需要回顶时传 { keepScroll: false }

let current = { name: 'home', params: {} };
const listeners = new Set();
const scrollMemory = new Map();
let liveScroll = 0;
let scrollBound = false;
let pendingRestore = null;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [name = 'home', query = ''] = raw.split('?');
  const params = {};
  new URLSearchParams(query).forEach((v, k) => { params[k] = v; });
  return { name: name || 'home', params };
}

/** 两个路由是否同一次跳转（用于吞掉 go() 之后紧跟着的那次 hashchange） */
function sameRoute(a, b) {
  if (!a || !b || a.name !== b.name) return false;
  const pa = a.params || {}, pb = b.params || {};
  const ka = Object.keys(pa);
  if (ka.length !== Object.keys(pb).length) return false;
  return ka.every((k) => String(pa[k]) === String(pb[k]));
}

function routeKey(route) {
  const q = new URLSearchParams((route && route.params) || {}).toString();
  return `${(route && route.name) || 'home'}${q ? `?${q}` : ''}`;
}

function bindScroll() {
  if (scrollBound) return;
  scrollBound = true;
  window.addEventListener('scroll', () => { liveScroll = window.scrollY || 0; }, { passive: true });
  // 只有「用户自己动」才取消恢复：内容高度变化也会触发 scroll 事件，
  // 用 scroll 事件判断会把恢复过程自己掐掉
  const cancel = () => { pendingRestore = null; };
  window.addEventListener('wheel', cancel, { passive: true });
  window.addEventListener('touchmove', cancel, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) cancel();
  });
}

function jumpTop() {
  pendingRestore = null;
  liveScroll = 0;
  window.scrollTo({ top: 0, behavior: 'instant' });
}

/**
 * 视图 mount 里常有 await（覆盖率、NLP），内容高度是陆续长出来的，
 * 所以不能只等一帧：在 1.2 秒内反复尝试，直到目标位置真的可达。
 */
function restoreScroll(y) {
  if (!y) { jumpTop(); return; }
  liveScroll = y;
  pendingRestore = y;
  const deadline = Date.now() + 1200;
  const attempt = () => {
    if (pendingRestore !== y) return;
    const reachable = document.documentElement.scrollHeight - window.innerHeight >= y;
    if (reachable) {
      window.scrollTo({ top: y, behavior: 'instant' });
      pendingRestore = null;
      return;
    }
    if (Date.now() < deadline) setTimeout(attempt, 120);
    else pendingRestore = null;
  };
  requestAnimationFrame(attempt);
}

export function go(name, params = {}, replace = false) {
  const query = new URLSearchParams(params).toString();
  const hash = `#/${name}${query ? `?${query}` : ''}`;
  // 目标与当前完全一致时不重复渲染：防止误点当前 tab 重建视图丢失滚动/答题状态；
  // 需要主动重渲染请用 refresh()
  if (location.hash === hash) return;
  if (replace) history.replaceState(null, '', hash);
  else location.hash = hash;
  // 先记下目标路由再渲染：设置 hash 会异步触发 hashchange，
  // 不记的话同一次跳转会渲染两遍（视图 mount 跑两次、滚动被重置两次）
  notify({ name, params });
}

function notify(route, opts = {}) {
  const prevKey = routeKey(current);
  const nextKey = routeKey(route);
  scrollMemory.set(prevKey, liveScroll);
  current = route;
  listeners.forEach((fn) => { try { fn(route); } catch (e) { console.error(e); } });
  if (opts.keepScroll) return;
  if (opts.restore) { restoreScroll(scrollMemory.get(nextKey) || 0); return; }
  // 主动跳转：目标页从顶部开始，并丢掉它上次留下的位置
  if (prevKey !== nextKey) scrollMemory.delete(nextKey);
  jumpTop();
}

export function refresh(opts) { notify(parseHash(), opts); }
export function getRoute() { return current; }
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function initRouter() {
  bindScroll();
  window.addEventListener('hashchange', () => {
    const next = parseHash();
    if (sameRoute(next, current)) return;   // go() 已经渲染过这次跳转
    // 能走到这里说明是浏览器前进/后退：恢复离开时的位置
    notify(next, { restore: true });
  });
  current = parseHash();
  if (!location.hash) history.replaceState(null, '', '#/home');
}
