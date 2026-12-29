import { expect, test } from '@playwright/test';
import { type Event, Models } from '../../assets/ts/shared/models';
import { Sales } from '../../assets/ts/shared/sales';

const BIER = { id: 'a-bier', name: 'Bier', price: 2.5, color: '#e67e22' };

function sell(event: Event, deviceId: string, quantity: number): Event {
  const lines = Models.createLines({ [BIER.id]: quantity }, [BIER]);
  const total = Models.calculateTotal({ [BIER.id]: quantity }, Models.buildItemsMap([BIER]));
  return {
    ...event,
    transactions: [...event.transactions, Models.createTransaction(deviceId, lines, total, total, 0)],
  };
}

function device(deviceId: string, event: Event) {
  return { events: [event], activeEventId: event.id, deviceId, deviceName: `Kasse ${deviceId}` };
}

function exportFile(deviceId: string, event: Event) {
  const parsed = Sales.parseExport(JSON.parse(JSON.stringify(Sales.buildExport(device(deviceId, event), event))));
  if (!parsed) throw new Error('export was rejected');
  return parsed;
}

test('merging twice and in any order gives the same totals', () => {
  const empty = { ...Models.createEvent('Fest'), items: [BIER] };
  const a = sell(empty, 'a', 1);
  const b = exportFile('b', sell(sell(empty, 'b', 2), 'b', 3));
  const c = exportFile('c', sell(empty, 'c', 4));
  const state = device('a', a);
  const mergeAll = (files: (typeof b)[]) => files.reduce((event, file) => Sales.merge(state, event, file).event, a);

  const once = mergeAll([b, c]);
  expect(Models.calculateEventTotals(once)).toEqual({ revenue: 25, transactionCount: 4 });
  expect(Models.calculateItemsSold(once)).toEqual([{ name: 'Bier', price: 2.5, quantity: 10, revenue: 25 }]);
  expect(Models.calculateEventTotals(mergeAll([c, b, b, c]))).toEqual(Models.calculateEventTotals(once));
});

test('sales of an item removed from the price list can be exported', () => {
  const event = { ...sell({ ...Models.createEvent('Fest'), items: [BIER] }, 'a', 1), items: [] };
  expect(exportFile('a', event).items).toEqual([expect.objectContaining({ id: BIER.id, name: 'Bier', price: 2.5 })]);
});

test('files of 2.3.0 get name and price from their item list', () => {
  const event = sell({ ...Models.createEvent('Fest'), items: [BIER] }, 'b', 2);
  const file = JSON.parse(JSON.stringify(Sales.buildExport(device('b', event), event)));
  for (const line of file.transactions[0].items) {
    delete line.name;
    delete line.price;
  }
  const data = Sales.parseExport(file);
  if (!data) throw new Error('old export was rejected');
  const own = Models.createEvent('Fest');
  const merged = Sales.merge(device('a', own), own, data).event;
  expect(Models.calculateItemsSold(merged)).toEqual([{ name: 'Bier', price: 2.5, quantity: 2, revenue: 5 }]);
});
