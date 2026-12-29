import { expect, type Page, test } from '@playwright/test';
import { STORAGE_KEY } from './utils';

// Wrong amounts and lost sales: the failures the app must never have.
const ITEMS = [
  { id: 'bier', name: 'Bier', price: 2.5, color: '#e67e22' },
  { id: 'steak', name: 'Steak', price: 6, color: '#795548' },
  { id: 'pfand', name: 'Pfand zurück', price: -2, color: '#95a5a6' },
];

function buildState(transactions: unknown[] = [], items = ITEMS) {
  return {
    events: [
      {
        id: 'e1',
        name: 'Vereinsfest',
        createdAt: '2026-07-01T10:00:00.000Z',
        items,
        transactions,
        closed: false,
        devices: {},
      },
    ],
    activeEventId: 'e1',
    deviceId: 'dev-a',
    deviceName: '',
  };
}

async function seed(page: Page, raw: string) {
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(key, value);
    },
    [STORAGE_KEY, raw],
  );
}

function readSales(page: Page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').events[0].transactions, STORAGE_KEY);
}

function tile(page: Page, name: string) {
  return page.locator('.item-tile', { hasText: name });
}

test('sales from two tabs are both kept', async ({ context }) => {
  const first = await context.newPage();
  await seed(first, JSON.stringify(buildState()));
  await first.goto('/');
  const second = await context.newPage();
  await second.goto('/');

  await tile(first, 'Bier').click();
  await first.click('#btn-next-tx');
  await tile(second, 'Steak').click();
  await second.click('#btn-next-tx');

  const sales = await readSales(second);
  expect(sales.map((tx: { total: number }) => tx.total)).toEqual([2.5, 6]);
});

test('a price change in another tab reaches the open cashier', async ({ context }) => {
  const cashier = await context.newPage();
  await seed(cashier, JSON.stringify(buildState()));
  await cashier.goto('/');
  await tile(cashier, 'Bier').click();

  const edit = await context.newPage();
  await edit.goto('/edit/?id=e1');
  await edit.locator('.setup-item-row').first().click();
  await edit.fill('.edit-price', '3,50');
  await edit.click('.btn-save-item');

  await expect(cashier.locator('#tx-total')).toHaveText('3,50 €');
});

test('a sale that cannot be saved stays in the cashier and is reported', async ({ page }) => {
  await seed(page, JSON.stringify(buildState()));
  await page.goto('/');
  await tile(page, 'Bier').click();
  await page.evaluate(() => {
    Object.getPrototypeOf(localStorage).setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  const dialog = page.waitForEvent('dialog');
  const click = page.click('#btn-next-tx');
  const shown = await dialog;
  expect(shown.message()).toContain('Nicht gespeichert');
  await shown.accept();
  await click;

  await expect(page.locator('#tx-total')).toHaveText('2,50 €');
  expect(await readSales(page)).toEqual([]);
});

test('unreadable data is set aside, not overwritten', async ({ page }) => {
  const broken = '{"events":[{"id":';
  await seed(page, broken);
  await page.goto('/');
  await expect(page).toHaveURL(/\/create\/$/);
  await expect(page.locator('#recovery')).toBeVisible();

  await page.click('#start-example');
  await page.check('#accept-liability');
  await page.click('#btn-start-event');
  await expect(page.locator('.item-tile').first()).toBeVisible();

  await page.goto('/settings/');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#btn-recovery-download')]);
  const stream = await file.createReadStream();
  let content = '';
  for await (const chunk of stream) content += chunk;
  expect(content).toBe(broken);

  page.once('dialog', (dialog) => dialog.accept());
  await page.click('#btn-recovery-discard');
  await expect(page.locator('#recovery')).toBeHidden();
  await expect(page.locator('#settings-event-name')).toHaveText('Vereinsfest');
});

test('returned deposit alone is shown as change', async ({ page }) => {
  await seed(page, JSON.stringify(buildState()));
  await page.goto('/');
  await tile(page, 'Pfand zurück').click();
  await expect(page.locator('#tx-total')).toHaveText('-2,00 €');
  await expect(page.locator('#tx-change')).toHaveText('2,00 €');
  await page.click('#btn-next-tx');
  expect(await readSales(page)).toEqual([expect.objectContaining({ total: -2, received: 0, change: 2 })]);
});

for (const typed of ['12,50', '12.5', '12,5 €']) {
  test(`received amount "${typed}" is read as 12.50`, async ({ page }) => {
    await seed(page, JSON.stringify(buildState()));
    await page.goto('/');
    await tile(page, 'Bier').click();
    await page.locator('#tx-received').pressSequentially(typed);
    await expect(page.locator('#tx-change')).toHaveText('10,00 €');
  });
}

test('an unclear received amount is not recorded', async ({ page }) => {
  await seed(page, JSON.stringify(buildState()));
  await page.goto('/');
  await tile(page, 'Bier').click();
  await page.fill('#tx-received', '1.250,00');
  await expect(page.locator('#tx-change')).toHaveText('Betrag prüfen');
  page.once('dialog', (dialog) => dialog.accept());
  await page.click('#btn-next-tx');
  await expect(page.locator('#tx-total')).toHaveText('2,50 €');
  expect(await readSales(page)).toEqual([]);
});

test('price changes and removed items do not alter past sales', async ({ page }) => {
  await seed(page, JSON.stringify(buildState()));
  await page.goto('/');
  await tile(page, 'Bier').click();
  await tile(page, 'Steak').click();
  await page.click('#btn-next-tx');

  await page.goto('/edit/?id=e1');
  await page.locator('.setup-item-row', { hasText: 'Bier' }).click();
  await page.fill('.edit-price', '4');
  await page.click('.btn-save-item');
  await page.locator('.setup-item-row', { hasText: 'Steak' }).locator('.btn-remove-item').click();

  await page.goto('/');
  await tile(page, 'Bier').click();
  await page.click('#btn-next-tx');

  await page.goto('/stats/?id=e1');
  await expect(page.locator('.stat-card-value').first()).toHaveText('12,50 €');
  await expect(page.locator('#items-table-body tr')).toHaveText([
    /Bier \(2,50 €\)\s*1\s*2,50 €/,
    /Steak\s*1\s*6,00 €/,
    /Bier \(4,00 €\)\s*1\s*4,00 €/,
  ]);
});

test('sales of 2.3.0 get name and price once', async ({ page }) => {
  const old = buildState([
    {
      id: 't1',
      deviceId: 'dev-b',
      timestamp: '2026-07-01T18:00:00.000Z',
      items: [
        { itemId: 'bier', quantity: 2 },
        { itemId: 'b-wurst', quantity: 1 },
        { itemId: 'weg', quantity: 1 },
      ],
      total: 9.5,
      received: 10,
      change: 0.5,
    },
  ]);
  Object.assign(old.events[0], { importedItems: [{ id: 'b-wurst', name: 'Wurst', price: 3.5, color: '#d35400' }] });
  await seed(page, JSON.stringify(old));
  await page.goto('/stats/?id=e1');
  await expect(page.locator('#items-table-body tr')).toHaveText([
    /Bier\s*2\s*5,00 €/,
    /Wurst\s*1\s*3,50 €/,
    /Gelöschter Artikel \(Preis unbekannt\)\s*1\s*0,00 €/,
  ]);
  expect((await readSales(page))[0].items[0]).toEqual({ itemId: 'bier', quantity: 2, name: 'Bier', price: 2.5 });
});
