import { expect, test } from '@playwright/test';
import { PriceList } from '../../assets/ts/shared/price-list';

// Seeded, so a failure is reproducible.
function randomGenerator(seed: number) {
  let value = seed;
  return (max: number) => {
    value = (value * 48271) % 2147483647;
    return value % max;
  };
}

const NAMES = ['Bier', 'Bier 0,5l', 'Käse-Laugen', 'Pfand zurück', 'Wurst (rot)', 'Kaffee & Kuchen', '1/4 Wein'];
const GAPS = [' ', ': ', ' = ', '\t', ' ..... '];
const CURRENCIES = ['', ' €', '€', ' EUR'];

test('name and price are found in every notation', () => {
  const random = randomGenerator(20261229);
  for (let i = 0; i < 2000; i++) {
    const name = NAMES[random(NAMES.length)];
    const cents = random(10000);
    const price = (cents / 100).toFixed(2).replace('.', random(2) === 0 ? ',' : '.');
    const line = `${name}${GAPS[random(GAPS.length)]}${price}${CURRENCIES[random(CURRENCIES.length)]}`;
    const { items, rejected } = PriceList.parse(line);
    expect(rejected, line).toEqual([]);
    expect({ name: items[0].name, price: items[0].price }, line).toEqual({ name, price: cents / 100 });
  }
});

test('no line gets lost, whatever is pasted', () => {
  const random = randomGenerator(42);
  const chars = 'aB 0123456789,.-–€():\t…=ß';
  for (let i = 0; i < 2000; i++) {
    const text = Array.from({ length: 1 + random(20) }, () => chars[random(chars.length)]).join('');
    const { items, rejected } = PriceList.parse(text);
    expect(items.length + rejected.length, JSON.stringify(text)).toBe(text.trim() === '' ? 0 : 1);
  }
});
