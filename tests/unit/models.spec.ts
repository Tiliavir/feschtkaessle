import { expect, test } from '@playwright/test';
import { type Event, Models, type TransactionLine } from '../../assets/ts/shared/models';

const AMOUNTS: [string, number | null][] = [
  ['12,50', 12.5],
  ['12.5', 12.5],
  ['12,', 12],
  [' 7 € ', 7],
  ['0,05', 0.05],
  ['-2', -2],
  ['−2,00', -2],
  ['', null],
  ['abc', null],
  ['1.250,00', null],
  ['12,505', null],
  ['1e3', null],
  ['5 5', null],
];

for (const [text, expected] of AMOUNTS) {
  test(`parseAmount("${text}") is ${expected}`, () => {
    expect(Models.parseAmount(text)).toBe(expected);
  });
}

test('every amount in cents survives formatting and parsing', () => {
  for (let cents = -1000; cents <= 100000; cents += 7) {
    const value = cents / 100;
    expect(Models.parseAmount(value.toFixed(2).replace('.', ','))).toBe(value === 0 ? 0 : value);
  }
});

test('change covers paid, missing, untouched and returned deposit', () => {
  expect(Models.calculateChange(7, 20)).toBe(13);
  expect(Models.calculateChange(6, 5)).toBe(-1);
  expect(Models.calculateChange(6, 0)).toBe(0);
  expect(Models.calculateChange(-2, 0)).toBe(2);
  expect(Models.calculateChange(0.3, 1)).toBe(0.7);
});

test('totals have no floating point errors', () => {
  const items = [{ id: 'a', name: 'A', price: 0.1, color: '#cccccc' }];
  expect(Models.calculateTotal({ a: 3 }, Models.buildItemsMap(items))).toBe(0.3);
});

test('items sold are grouped by name and price', () => {
  const line = (itemId: string, name: string, price: number, quantity: number): TransactionLine => ({
    itemId,
    name,
    price,
    quantity,
  });
  const event: Event = {
    ...Models.createEvent('Fest'),
    transactions: [
      Models.createTransaction('d', [line('1', 'Bier', 2.5, 2)], 5, 5, 0),
      Models.createTransaction('d', [line('2', ' bier ', 2.5, 1), line('1', 'Bier', 3, 1)], 5.5, 6, 0.5),
    ],
  };
  expect(Models.calculateItemsSold(event)).toEqual([
    { name: 'Bier', price: 2.5, quantity: 3, revenue: 7.5 },
    { name: 'Bier', price: 3, quantity: 1, revenue: 3 },
  ]);
});
