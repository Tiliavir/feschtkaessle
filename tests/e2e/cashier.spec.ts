import { expect, type Page, test } from '@playwright/test';
import { STORAGE_KEY } from './utils';

const ITEMS = [
  { id: 'wasser', name: 'Wasser', price: 1.5, color: '#85c1e9' },
  { id: 'bier', name: 'Bier', price: 2.5, color: '#e67e22' },
];

function fest(id: string, name: string, closed = false) {
  return { id, name, createdAt: '2026-07-01T10:00:00.000Z', items: ITEMS, transactions: [], closed, devices: {} };
}

async function open(page: Page, path = '/') {
  const state = {
    events: [fest('e1', 'Sommerfest'), fest('e2', 'Weinfest'), fest('e3', 'Fastnacht', true)],
    activeEventId: 'e1',
    deviceId: 'dev-a',
    deviceName: '',
  };
  await page.addInitScript(
    ([key, value]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, value);
    },
    [STORAGE_KEY, JSON.stringify(state)],
  );
  await page.goto(path);
}

function readTotals(page: Page) {
  return page.evaluate(
    (key) =>
      JSON.parse(localStorage.getItem(key) ?? '{}').events[0].transactions.map((tx: { total: number }) => tx.total),
    STORAGE_KEY,
  );
}

function add(page: Page, name: string) {
  return page.locator('.item-tile', { hasText: name }).locator('.tile-add');
}

test('tiles add items, the badge takes them away', async ({ page }) => {
  await open(page);
  await expect(page.locator('.item-tile')).toHaveCount(2);

  await add(page, 'Wasser').click();
  await add(page, 'Wasser').click();
  await expect(page.locator('#tx-total')).toHaveText('3,00 €');

  await page.getByRole('button', { name: 'Wasser: 2 gewählt, eins weniger' }).click();
  await expect(page.locator('#tx-total')).toHaveText('1,50 €');
  await page.getByRole('button', { name: 'Wasser: 1 gewählt, eins weniger' }).click();
  await expect(page.locator('.tile-minus').first()).toBeHidden();
});

test('every tap counts, however fast', async ({ page }) => {
  await open(page);
  await add(page, 'Bier').evaluate((button: HTMLElement) => {
    for (let i = 0; i < 5; i++) button.click();
  });
  await expect(page.locator('.tile-qty').nth(1)).toHaveText('5');
});

test('adding by keyboard keeps the focus on the tile', async ({ page }) => {
  await open(page);
  await add(page, 'Bier').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('#tx-total')).toHaveText('5,00 €');
  await expect(add(page, 'Bier')).toBeFocused();
});

test('the last sale can be taken back and corrected', async ({ page }) => {
  await open(page);
  await add(page, 'Bier').click();
  await page.fill('#tx-received', '5');
  await page.click('#btn-next-tx');
  await expect(page.locator('#last-sale-text')).toHaveText('Letzter Verkauf: 2,50 €');

  await page.click('#btn-undo-sale');
  expect(await readTotals(page)).toEqual([]);
  await expect(page.locator('#tx-total')).toHaveText('2,50 €');
  await expect(page.locator('#tx-received')).toHaveValue('5,00');
  await expect(page.locator('#last-sale')).toBeHidden();
});

test('taking back a sale keeps the next one that has begun', async ({ page }) => {
  await open(page);
  await add(page, 'Bier').click();
  await page.click('#btn-next-tx');
  await add(page, 'Wasser').click();

  page.once('dialog', (dialog) => dialog.accept());
  await page.click('#btn-undo-sale');
  expect(await readTotals(page)).toEqual([]);
  await expect(page.locator('#tx-total')).toHaveText('1,50 €');
});

test('too little money is only accepted after asking', async ({ page }) => {
  await open(page);
  await add(page, 'Bier').click();
  await page.fill('#tx-received', '2');

  page.once('dialog', (dialog) => {
    expect(dialog.message()).toContain('Es fehlen noch 0,50 €');
    return dialog.dismiss();
  });
  await page.click('#btn-next-tx');
  expect(await readTotals(page)).toEqual([]);

  page.once('dialog', (dialog) => dialog.accept());
  await page.click('#btn-next-tx');
  expect(await readTotals(page)).toEqual([2.5]);
});

test('the running sale survives a reload', async ({ page }) => {
  await open(page);
  await add(page, 'Bier').click();
  await page.fill('#tx-received', '10');
  await page.reload();
  await expect(page.locator('#tx-total')).toHaveText('2,50 €');
  await expect(page.locator('#tx-change')).toHaveText('7,50 €');

  await page.click('#btn-next-tx');
  await page.reload();
  await expect(page.locator('#tx-total')).toHaveText('0,00 €');
});

test('settings switch between events and reopen a closed one', async ({ page }) => {
  await open(page, '/settings/');
  await page.locator('.all-event-row', { hasText: 'Weinfest' }).getByText('Zur Kasse').click();
  await expect(page.locator('#cashier-event-name')).toHaveText('Weinfest');

  await page.goto('/settings/');
  await page.locator('.all-event-row', { hasText: 'Fastnacht' }).getByText('Wieder öffnen').click();
  await expect(page.locator('#cashier-event-name')).toHaveText('Fastnacht');

  await page.goto('/settings/');
  await expect(page.locator('#settings-event-name')).toHaveText('Fastnacht');
  await page.getByText('+ Neue Veranstaltung').click();
  await expect(page.locator('#start-screen')).toBeVisible();
});

test('a removed item can be brought back in place', async ({ page }) => {
  await open(page, '/edit/?id=e1');
  const rows = page.locator('.setup-item-row');
  await rows.first().locator('.btn-remove-item').click();
  await expect(rows).toHaveCount(1);
  await page.click('#btn-undo-item');
  await expect(rows.first()).toContainText('Wasser');
  await expect(page.locator('#item-undo')).toBeHidden();
});

test('touch targets are at least 44 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await open(page);
  await add(page, 'Bier').click();
  const targets: [string, string[]][] = [
    [
      '/',
      [
        '.tile-minus:not([hidden])',
        '#btn-settings',
        '#tx-received',
        '#btn-next-tx',
        '#btn-cancel-tx',
        '.btn-note',
        '#btn-clear-received',
      ],
    ],
    ['/edit/?id=e1', ['.btn-remove-item', '.drag-handle']],
    ['/settings/', ['.all-event-link', '.all-event-delete']],
  ];
  for (const [path, selectors] of targets) {
    await page.goto(path);
    for (const selector of selectors) {
      const box = await page.locator(selector).first().boundingBox();
      expect(Math.round(box?.height ?? 0), selector).toBeGreaterThanOrEqual(44);
      if (!selector.startsWith('.all-event')) expect(Math.round(box?.width ?? 0), selector).toBeGreaterThanOrEqual(44);
    }
  }
});

test('notes add up, "Passend" takes the total, ✕ clears only the amount', async ({ page }) => {
  await open(page);
  await add(page, 'Bier').click();
  await expect(page.locator('#tx-change')).toHaveText('–');

  await page.getByRole('button', { name: '20 € dazu' }).click();
  await page.getByRole('button', { name: '5 € dazu', exact: true }).click();
  await expect(page.locator('#tx-received')).toHaveValue('25,00');
  await expect(page.locator('#btn-next-tx')).toContainText('Rückgeld 22,50 €');

  await page.click('#btn-clear-received');
  await expect(page.locator('#tx-received')).toHaveValue('');
  await expect(page.locator('#tx-total')).toHaveText('2,50 €');

  await page.click('#btn-exact');
  await expect(page.locator('#btn-next-tx')).toContainText('Rückgeld 0,00 €');
  await add(page, 'Wasser').click();
  await expect(page.locator('#btn-next-tx')).toContainText('Es fehlen 1,50 €');

  await page.click('#btn-cancel-tx');
  await expect(page.locator('#tx-total')).toHaveText('0,00 €');
  await expect(page.locator('#tx-received')).toHaveValue('');
});

test('tablets show the receipt beside the tiles, phones do not', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 640 });
  await open(page);
  await add(page, 'Bier').click();
  await add(page, 'Bier').click();
  await expect(page.locator('#receipt li')).toHaveText(['2 × Bier5,00 €']);
  await expect(page.locator('#receipt')).toBeVisible();
  const grid = await page.locator('.cashier-main').boundingBox();
  const bar = await page.locator('.tx-bar').boundingBox();
  expect(bar?.x).toBeGreaterThanOrEqual((grid?.x ?? 0) + (grid?.width ?? 0));

  await page.setViewportSize({ width: 390, height: 780 });
  await expect(page.locator('#receipt')).toBeHidden();
});

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [390, 780],
  [667, 375],
  [844, 390],
  [768, 1024],
]) {
  test(`everything needed to finish a sale is on screen at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await add(page, 'Bier').click();
    await page.click('#btn-next-tx');
    for (const selector of ['#btn-undo-sale', '#tx-total', '.btn-note', '#tx-received', '#btn-next-tx']) {
      await expect(page.locator(selector).first(), selector).toBeInViewport({ ratio: 1 });
    }
    await expect(page.locator('.item-tile').first()).toBeInViewport({ ratio: 1 });
    // Nothing runs out of its box, also with a three-digit total.
    await page.click('#btn-clear-received');
    await add(page, 'Bier').evaluate((button: HTMLElement) => {
      for (let i = 0; i < 50; i++) button.click();
    });
    const tooWide = await page
      .locator('.tx-bar, .tx-bar button')
      .evaluateAll((elements) =>
        elements.filter((element) => element.scrollWidth > element.clientWidth).map((element) => element.textContent),
      );
    expect(tooWide).toEqual([]);
  });
}

test('dark mode follows the system unless chosen in the settings', async ({ page }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page, '/settings/');
  const dark = await background();
  await expect(page.getByLabel('System')).toBeChecked();

  await page.getByText('Hell', { exact: true }).click();
  expect(await background()).not.toBe(dark);
  await page.goto('/');
  expect(await background()).not.toBe(dark);

  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/settings/');
  await page.getByText('Dunkel', { exact: true }).click();
  expect(await background()).toBe(dark);
  await page.getByText('System', { exact: true }).click();
  expect(await background()).not.toBe(dark);
});

// Upright phone, the same with the keyboard open, low landscape with browser bars, tablet.
for (const [width, height] of [
  [360, 640],
  [360, 340],
  [640, 280],
  [844, 300],
  [1024, 600],
]) {
  test(`only the item list scrolls at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const items = Array.from({ length: 30 }, (_, i) => ({ ...ITEMS[0], id: `i${i}`, name: `Artikel ${i}` }));
    const state = { events: [{ ...fest('e1', 'Sommerfest'), items }], activeEventId: 'e1', deviceId: 'dev-a' };
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [STORAGE_KEY, JSON.stringify(state)]);
    await page.goto('/');
    // The bar is at its tallest with a last sale to take back.
    await page.locator('.tile-add').first().click();
    await page.click('#btn-next-tx');
    await page.locator('.tile-add').first().click();

    const overflow = await page.evaluate(() => {
      const hidden = (selector: string) => {
        const element = document.querySelector(selector);
        return element ? element.scrollHeight - element.clientHeight : Number.NaN;
      };
      return { page: hidden('html'), frame: hidden('body'), bar: hidden('.tx-bar'), list: hidden('.cashier-main') };
    });
    expect(overflow).toMatchObject({ page: 0, frame: 0, bar: 0 });
    expect(overflow.list).toBeGreaterThan(0);
    await expect(page.locator('body')).toHaveCSS('position', 'fixed');
    await expect(page.locator('#btn-next-tx')).toBeInViewport({ ratio: 1 });
  });
}
