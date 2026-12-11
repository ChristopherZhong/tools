import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

test('has title', async ({ page }) => {
  await expect(page).toHaveTitle(/ConfigLens/);
});

test('expanding and collapsing the compare panel', async ({ page }) => {
  const compareToggle = page.getByRole('button', { name: 'Expand compare panel' });
  const modifiedEditor = page.locator('diff-component .cm-merge-b .cm-content');

  await expect(modifiedEditor).not.toBeVisible();
  await compareToggle.click();
  await expect(modifiedEditor).toBeVisible();
  await expect(page.getByRole('button', { name: 'Collapse compare panel' })).toHaveAttribute('aria-expanded', 'true');
});

test('editor visibility', async ({ page }) => {
  const editor = page.locator('diff-component .cm-editor .cm-content');
  await expect(editor).toBeVisible();
});

test('formatting functionality', async ({ page }) => {
  const formatBtn = page.getByRole('button', { name: 'Format' });
  await expect(formatBtn).toBeVisible();
  await formatBtn.click();
});

test('persistence', async ({ page }) => {
  const persistedContent = '{"persisted": true}';
  await page.evaluate((content) => localStorage.setItem('config-lens-content-json', content), persistedContent);
  await page.reload();
  await expect(page.locator('diff-component .cm-editor .cm-content')).toContainText('persisted');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('config-lens-content-json'))).toBe(persistedContent);
});

test('favicons and manifest link tags exist', async ({ page }) => {
  const svgIcon = page.locator('link[rel="icon"][type="image/svg+xml"]');
  await expect(svgIcon).toHaveAttribute('href', './favicon.svg');

  const manifest = page.locator('link[rel="manifest"]');
  await expect(manifest).toHaveAttribute('href', './site.webmanifest');
});

test('editor scrolls when content exceeds screen height', async ({ page }) => {
  // Generate large JSON content (100 lines)
  const largeJson = JSON.stringify(
    Array.from({ length: 100 }, (_, i) => ({ id: i, name: `Item ${i}` })),
    null,
    2
  );

  await page.evaluate((json) => {
    localStorage.setItem('config-lens-content-json', json);
  }, largeJson);

  await page.reload();

  const scroller = page.locator('diff-component .cm-scroller');
  await expect(scroller).toBeVisible();

  const metrics = await scroller.evaluate((element) => ({
    clientHeight: (element as HTMLElement).clientHeight,
    scrollHeight: (element as HTMLElement).scrollHeight
  }));

  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
});

test('diff component scrolls when content exceeds screen height', async ({ page }) => {
  const largeJson = JSON.stringify(
    Array.from({ length: 100 }, (_, i) => ({ id: i, name: `Item ${i}` })),
    null,
    2
  );

  await page.evaluate((json) => {
    localStorage.setItem('config-lens-content-json', json);
  }, largeJson);

  await page.reload();

  await page.getByRole('button', { name: 'Expand compare panel' }).click();

  // In compare mode the panes share one scroll container (.cm-mergeView),
  // as upstream @codemirror/merge intends.
  const mergeView = page.locator('diff-component .cm-mergeView');
  const isScrollable = await mergeView.evaluate((element) => {
    const scrollElement = element as HTMLElement;
    return scrollElement.scrollHeight > scrollElement.clientHeight;
  });

  expect(isScrollable).toBe(true);
});

test('diff component panes scroll together in compare view', async ({ page }) => {
  const largeJson = JSON.stringify(
    Array.from({ length: 100 }, (_, i) => ({ id: i, name: `Item ${i}` })),
    null,
    2
  );

  await page.evaluate((json) => {
    localStorage.setItem('config-lens-content-json', json);
    localStorage.setItem('config-lens-modified-json', json);
  }, largeJson);

  await page.reload();

  await page.getByRole('button', { name: 'Expand compare panel' }).click();

  const mergeView = page.locator('diff-component .cm-mergeView');
  await expect(mergeView).toBeVisible();

  // Wheel over the Modified (right) pane must scroll the shared container,
  // moving both panes together.
  const box = await mergeView.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width * 0.75, box!.y + box!.height / 2);
  await page.mouse.wheel(0, 400);

  await expect.poll(() => mergeView.evaluate((element) => (element as HTMLElement).scrollTop)).toBeGreaterThan(100);

  const firstVisibleLines = await page.evaluate(() => {
    const app = document.querySelector('config-lens-app');
    const diff = app?.shadowRoot?.querySelector('diff-component');
    const shadow = diff?.shadowRoot;
    const firstLineOf = (selector: string) => {
      const pane = shadow?.querySelector(selector);
      const gutters = [...(pane?.querySelectorAll('.cm-lineNumbers .cm-gutterElement') ?? [])]
        .map((element) => Number(element.textContent?.trim()))
        .filter((value) => Number.isFinite(value) && value > 0 && value <= 10000);
      return gutters[0];
    };
    return { a: firstLineOf('.cm-merge-a'), b: firstLineOf('.cm-merge-b') };
  });

  expect(firstVisibleLines.a).toBeGreaterThan(1);
  expect(firstVisibleLines.b).toBe(firstVisibleLines.a);
});

test('large document scrolls past line 100 without snapping back', async ({ page }) => {
  // ~2500 lines: regression test for rubber-band scrolling that stopped
  // around line 100 on large documents.
  const largeJson = JSON.stringify(
    Array.from({ length: 500 }, (_, i) => ({ id: i, name: `Item ${i}`, val: i * 3 })),
    null,
    2
  );

  await page.evaluate((json) => {
    localStorage.setItem('config-lens-content-json', json);
    localStorage.setItem('config-lens-modified-json', json);
  }, largeJson);

  await page.reload();

  const scroller = page.locator('diff-component .cm-scroller');
  await expect(scroller).toBeVisible();

  const box = await scroller.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);

  for (let i = 0; i < 12; i++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(60);
  }

  await expect
    .poll(() => scroller.evaluate((element) => (element as HTMLElement).scrollTop))
    .toBeGreaterThan(3000);

  // Let any momentum/rubber-band correction play out: the position must stick.
  await page.waitForTimeout(600);
  const settledTop = await scroller.evaluate((element) => (element as HTMLElement).scrollTop);
  expect(settledTop).toBeGreaterThan(3000);

  const firstVisibleLine = await page.evaluate(() => {
    const app = document.querySelector('config-lens-app');
    const diff = app?.shadowRoot?.querySelector('diff-component');
    const gutters = [...(diff?.shadowRoot?.querySelectorAll('.cm-lineNumbers .cm-gutterElement') ?? [])]
      .map((element) => Number(element.textContent?.trim()))
      .filter((value) => Number.isFinite(value) && value > 0 && value <= 10000);
    return gutters[0];
  });
  expect(firstVisibleLine).toBeGreaterThan(100);
});

test('editor shows a persistent scrollbar for large content', async ({ page }) => {
  const largeJson = JSON.stringify(
    Array.from({ length: 100 }, (_, i) => ({ id: i, name: `Item ${i}` })),
    null,
    2
  );

  await page.evaluate((json) => {
    localStorage.setItem('config-lens-content-json', json);
  }, largeJson);

  await page.reload();

  const scroller = page.locator('diff-component .cm-scroller');
  await expect(scroller).toBeVisible();

  // A classic (non-overlay) scrollbar is styled to always be present: it
  // reserves layout space instead of fading out over the content, so its
  // thumb stays visible and grabbable. (Synthetic thumb drags are not
  // reliable under headless Chromium's overlay scrollbars, so this asserts
  // the styling/reserved-space properties that make the thumb persistent
  // and draggable in a real browser.)
  const metrics = await scroller.evaluate((element) => {
    const scrollElement = element as HTMLElement;
    return {
      clientWidth: scrollElement.clientWidth,
      offsetWidth: scrollElement.offsetWidth,
      scrollHeight: scrollElement.scrollHeight,
      clientHeight: scrollElement.clientHeight,
      scrollbarWidth: getComputedStyle(scrollElement, '::-webkit-scrollbar').width
    };
  });
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  expect(metrics.clientWidth).toBeLessThan(metrics.offsetWidth);
  expect(metrics.scrollbarWidth).toBe('12px');
});

test('theme toggle', async ({ page }) => {
  const themeToggle = page.locator('.theme-toggle');
  await expect(themeToggle).toBeVisible();

  const lightBtn = page.getByRole('radio', { name: 'Light Theme' });
  const darkBtn = page.getByRole('radio', { name: 'Dark Theme' });
  const systemBtn = page.getByRole('radio', { name: 'System Theme' });

  // Click Light
  await lightBtn.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // Click Dark
  await darkBtn.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // Click System
  await systemBtn.click();
  // Resolved theme for system might be light or dark, but data-theme attribute should reflect it.
  const theme = await page.locator('html').getAttribute('data-theme');
  expect(['light', 'dark']).toContain(theme);

  // Check persistence
  await darkBtn.click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('editing text in left view of compare window updates state and persists', async ({ page }) => {
  const originalEditor = page.locator('diff-component .cm-editor .cm-content');

  const editedText = '{"inserted": "left-side-test"}';
  await originalEditor.fill(editedText);

  const stored = await page.evaluate(() => localStorage.getItem('config-lens-content-json'));
  expect(stored).toBe(editedText);
  await expect(originalEditor).toContainText('left-side-test');
});

test('property annotations visible in compare view', async ({ page }) => {
  const annotationCount = await page.locator('diff-component .cm-property-annotation').count();

  expect(annotationCount).toBeGreaterThan(0);
});

test('fold all and expand all in lint editor', async ({ page }) => {
  const foldBtn = page.getByRole('button', { name: 'Fold All' });
  const expandBtn = page.getByRole('button', { name: 'Expand All' });

  await expect(foldBtn).toBeVisible();
  await expect(expandBtn).toBeVisible();

  // Click Fold All
  await foldBtn.click();
  await page.waitForTimeout(100);

  // Check if folded placeholders exist
  const foldPlaceholders = page.locator('diff-component .cm-foldPlaceholder');

  await expect(foldPlaceholders).not.toHaveCount(0);

  // Click Expand All
  await expandBtn.click();
  await page.waitForTimeout(100);

  await expect(foldPlaceholders).toHaveCount(0);
});

test('fold all and expand all in compare view', async ({ page }) => {
  await page.getByRole('button', { name: 'Expand compare panel' }).click();

  const foldBtn = page.getByRole('button', { name: 'Fold All' });
  const expandBtn = page.getByRole('button', { name: 'Expand All' });

  await expect(foldBtn).toBeVisible();
  await expect(expandBtn).toBeVisible();

  // Click Fold All
  await foldBtn.click();
  await page.waitForTimeout(100);

  const foldPlaceholders = page.locator('diff-component .cm-foldPlaceholder');

  await expect(foldPlaceholders).not.toHaveCount(0);

  // Click Expand All
  await expandBtn.click();
  await page.waitForTimeout(100);

  await expect(foldPlaceholders).toHaveCount(0);
});

test('schema validation highlights error at specific location', async ({ page }) => {
  const invalidJson = '{\n  "name": "config-lens",\n  "version":\n}';

  await page.evaluate((json) => {
    localStorage.setItem('config-lens-content-json', json);
  }, invalidJson);

  await page.reload();

  const lintMarkers = page.locator('diff-component .cm-gutter-lint .cm-lint-marker, diff-component .cm-lintRange-error');
  await expect(lintMarkers.first()).toBeVisible();
});

test('footer displays release version link', async ({ page }) => {
  const versionLink = page.getByRole('link', { name: /Version v\d+\.\d+\.\d+/ });
  await expect(versionLink).toBeVisible();
  await expect(versionLink).toHaveText(/^v\d+\.\d+\.\d+/);
  await expect(versionLink).toHaveAttribute('target', '_blank');
  await expect(versionLink).toHaveAttribute('rel', 'noopener noreferrer');
  const href = await versionLink.getAttribute('href');
  expect(href).toMatch(/^https:\/\/github\.com\/ChristopherZhong\/tools\/releases\/tag\/v/);
});
