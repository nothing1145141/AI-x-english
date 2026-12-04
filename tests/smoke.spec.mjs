import { test, expect } from '@playwright/test';

// 主链路冒烟：每个用例注册独立账号，互不影响；data/ 已 gitignore。
const uniqueName = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function signup(page) {
  const username = uniqueName();
  const res = await page.request.post('/api/auth/register', {
    data: { username, password: 'test1234', nickname: '冒烟测试' }
  });
  expect(res.ok(), await res.text()).toBeTruthy();
}

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function importArticle(page, text, title = '冒烟测试文章') {
  await page.goto('/#/reader');
  await page.locator('[data-action="newImport"]').first().click();
  await page.fill('#impTitle', title);
  await page.fill('#impText', text);
  await page.locator('[data-action="savePaste"]').click();
  await expect(page.locator('#articlePaper')).toBeVisible();
}

test('首次进入：三步引导可见且可跳过', async ({ page }) => {
  const errors = collectErrors(page);
  await signup(page);
  await page.goto('/#/home');
  await expect(page.getByRole('heading', { name: '第一次用？三步就能转起来' })).toBeVisible();
  // 跳过导航：第一个 Tab 落在 skip link，回车把焦点交给主内容
  await page.keyboard.press('Tab');
  await expect(page.locator('#skipLink')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('view');
  await page.getByRole('button', { name: '跳过' }).click();
  await expect(page.getByRole('heading', { name: '第一次用？三步就能转起来' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('外观与阅读：字体选项与深色模式即时生效', async ({ page }) => {
  const errors = collectErrors(page);
  await signup(page);
  await page.goto('/#/settings');
  const font = page.locator('select[data-setting="readerTypeface"]');
  await expect(font).toBeVisible();
  await expect(font.locator('option')).toHaveText(['衬线', '无衬线']);
  await font.selectOption('sans');
  await expect(font).toHaveValue('sans');
  await page.locator('input[name="theme"][value="dark"]').check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(errors).toEqual([]);
});

test('阅读页：逐句快捷键 + 选区只更新选择栏', async ({ page }) => {
  const errors = collectErrors(page);
  await signup(page);
  await importArticle(
    page,
    'The quick brown fox jumps over the lazy dog. Reading slowly helps you notice structure. A careful reader asks why the writer chose this word. Practice makes the habit stick.'
  );

  const sentences = page.locator('#articlePaper .sentence');
  expect(await sentences.count()).toBeGreaterThan(2);
  await expect(page.locator('#readProgressBar')).toHaveCount(1);
  await expect(page.locator('#toTop')).toHaveCount(1);

  await page.keyboard.press('j');
  await expect.poll(() => page.evaluate(() => document.activeElement?.classList.contains('sentence'))).toBe(true);
  const first = await page.evaluate(() => document.activeElement?.dataset.si);
  await page.keyboard.press('j');
  const second = await page.evaluate(() => document.activeElement?.dataset.si);
  expect(Number(second)).toBe(Number(first) + 1);
  await page.keyboard.press('k');
  expect(await page.evaluate(() => document.activeElement?.dataset.si)).toBe(first);

  // 选中文字后正文节点不应被重建：给 paper 打标记，选区后标记还在
  await page.evaluate(() => {
    document.getElementById('articlePaper').dataset.marker = 'keep';
    const el = document.querySelector('#articlePaper .sentence');
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await expect(page.locator('#selBar')).toContainText('已选中');
  expect(await page.evaluate(() => document.getElementById('articlePaper')?.dataset.marker)).toBe('keep');
  expect(errors).toEqual([]);
});

test('长文：分段渲染并在滚动后补全', async ({ page }) => {
  const errors = collectErrors(page);
  await signup(page);
  // 5 句一段 × 68 段 = 340 句，超过 300 句阈值
  const paragraphs = Array.from({ length: 68 }, (_, i) => Array.from({ length: 5 }, (_, j) => {
    const n = i * 5 + j + 1;
    return `Sentence ${n} explains why slow reading helps the mind notice structure and meaning.`;
  }).join(' '));
  await importArticle(page, paragraphs.join('\n\n'), '长文分段测试');

  const bodyParas = page.locator('#articlePaper p');
  await expect(page.locator('#paraLoader')).toBeVisible();
  const initial = await bodyParas.count();
  expect(initial).toBeLessThan(68);

  // 每次滚到底都会续铺一批，直到哨兵消失
  await expect.poll(async () => {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    return bodyParas.count();
  }, { timeout: 20_000 }).toBe(68);
  await expect(page.locator('#paraLoader')).toHaveCount(0);
  expect(errors).toEqual([]);
});
