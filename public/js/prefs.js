// 外观与阅读偏好：主题（跟随系统 / 浅色 / 深色）与正文字号、行距、版心
// 唯一职责：把 settings 里的偏好换算成 <html> 上的 data-theme 与 CSS 变量。
// 只写 DOM，不存状态 —— 状态的唯一来源仍然是 store.settings。

import { getSettings } from './store.js';

const FONT = { s: '16px', m: '17px', l: '19px' };
const TYPEFACE = { serif: 'var(--font-serif)', sans: 'var(--font-ui)' };
const LEADING = { tight: '1.85', normal: '2.05', loose: '2.35' };
const MEASURE = { narrow: '52ch', normal: '62ch', wide: '74ch' };
const THEME_COLOR = { light: '#f7f4ec', dark: '#141618' };

let systemWatcherBound = false;

export function resolveTheme(mode) {
  if (mode === 'light' || mode === 'dark') return mode;
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch (_) {
    return 'light';
  }
}

function bindSystemWatcher() {
  if (systemWatcherBound) return;
  systemWatcherBound = true;
  let mq;
  try { mq = window.matchMedia('(prefers-color-scheme: dark)'); } catch (_) { return; }
  const onChange = () => {
    const mode = (getSettings() || {}).theme || 'auto';
    // 只有「跟随系统」时才响应系统切换，手动选定的主题不被系统覆盖
    if (mode === 'auto') applyPrefs();
  };
  if (mq.addEventListener) mq.addEventListener('change', onChange);
  else if (mq.addListener) mq.addListener(onChange);
}

export function applyPrefs() {
  const s = getSettings() || {};
  const theme = resolveTheme(s.theme);
  const root = document.documentElement;

  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  // 让浏览器原生控件（滚动条、日期选择器、输入框）跟着换深浅
  root.style.colorScheme = theme;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLOR[theme] || THEME_COLOR.light);

  root.style.setProperty('--reader-font-size', FONT[s.readerFont] || FONT.m);
  root.style.setProperty('--reader-font-family', TYPEFACE[s.readerTypeface] || TYPEFACE.serif);
  root.style.setProperty('--reader-line-height', LEADING[s.readerLeading] || LEADING.normal);
  root.style.setProperty('--reader-measure', MEASURE[s.readerMeasure] || MEASURE.normal);

  bindSystemWatcher();
}
