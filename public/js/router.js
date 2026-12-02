// 极简 hash 路由

let current = { name: 'home', params: {} };
const listeners = new Set();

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
  current = { name, params };
  notify(current);
}

function notify(route, opts = {}) {
  current = route;
  listeners.forEach((fn) => { try { fn(route); } catch (e) { console.error(e); } });
  if (!opts.keepScroll) window.scrollTo({ top: 0, behavior: 'instant' });
}

export function refresh(opts) { notify(parseHash(), opts); }
export function getRoute() { return current; }
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function initRouter() {
  window.addEventListener('hashchange', () => {
    const next = parseHash();
    if (sameRoute(next, current)) return;   // go() 已经渲染过这次跳转
    notify(next);
  });
  current = parseHash();
  if (!location.hash) history.replaceState(null, '', '#/home');
}
