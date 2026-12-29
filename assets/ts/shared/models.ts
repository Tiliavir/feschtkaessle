// ─── UUID helper ─────────────────────────────────────────────────────
function generateId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  // Fallback for environments without crypto.randomUUID
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.trunc(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// ─── Model interfaces ─────────────────────────────────────────────────
interface Event {
  id: string;
  name: string;
  createdAt: string;
  items: Item[];
  transactions: Transaction[];
  closed: boolean;
  // Names of other devices whose sales were merged into this event, by device id.
  devices: Record<string, string>;
}

interface Item {
  id: string;
  name: string;
  price: number;
  color: string;
}

// Name and price are copied from the item at the time of sale, so later changes to the
// price list (new price, removed item) don't alter past sales.
interface TransactionLine {
  itemId: string;
  quantity: number;
  name: string;
  price: number;
}

interface Transaction {
  id: string;
  deviceId: string;
  timestamp: string;
  items: TransactionLine[];
  total: number;
  received: number;
  change: number;
}

// ─── Model factories ─────────────────────────────────────────────────
function createEvent(name: string): Event {
  return {
    id: generateId(),
    name: String(name).trim(),
    createdAt: new Date().toISOString(),
    items: [],
    transactions: [],
    closed: false,
    devices: {},
  };
}

function createItem(name: string, price: number, color: string): Item {
  return {
    id: generateId(),
    name: String(name).trim(),
    price,
    color: String(color).trim(),
  };
}

function createTransaction(
  deviceId: string,
  items: TransactionLine[],
  total: number,
  received: number,
  change: number,
): Transaction {
  return {
    id: generateId(),
    deviceId,
    timestamp: new Date().toISOString(),
    items: items,
    total: total,
    received: received,
    change: change,
  };
}

// ─── Pure calculation functions ───────────────────────────────────────
function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

// Amount as typed: comma or dot as decimal separator, optional minus and €. Anything else,
// also thousands separators, is null: a wrong guess would be a wrong amount of money.
// Not `type="number"`: depending on the browser language that drops the comma (12,50 → 1250).
function parseAmount(text: string): number | null {
  const match = /^([-−]?)(\d+)(?:[.,](\d{0,2}))?$/.exec(text.replace('€', '').trim());
  if (!match) return null;
  // One division of whole cents: 4 + 0.69 would be 4.6899999999999995.
  const value = Number(match[2] + (match[3] ?? '').padEnd(2, '0')) / 100;
  return match[1] === '' ? value : -value;
}

function calculateTotal(cart: Record<string, number>, itemsMap: Record<string, Item>): number {
  let total = 0;
  for (const itemId in cart) {
    const quantity = cart[itemId];
    const item = itemsMap[itemId];
    if (item && quantity > 0) {
      total += item.price * quantity;
    }
  }
  return roundCents(total);
}

// Negative: amount still missing. Nothing received yet counts as 0, not as missing.
// A negative total (returned deposit) is paid out, whether or not something was received.
function calculateChange(total: number, received: number): number {
  if (received === 0 && total >= 0) return 0;
  return roundCents(received - total);
}

function createLines(cart: Record<string, number>, items: Item[]): TransactionLine[] {
  return items
    .filter((item) => cart[item.id] > 0)
    .map((item) => ({ itemId: item.id, quantity: cart[item.id], name: item.name, price: item.price }));
}

function buildItemsMap(items: Item[]): Record<string, Item> {
  const map: Record<string, Item> = {};
  for (const item of items) {
    map[item.id] = item;
  }
  return map;
}

interface EventTotals {
  revenue: number;
  transactionCount: number;
}

function calculateEventTotals(event: Event): EventTotals {
  let totalRevenue = 0;
  for (const tx of event.transactions) {
    totalRevenue += tx.total;
  }
  return {
    revenue: roundCents(totalRevenue),
    transactionCount: event.transactions.length,
  };
}

interface ItemSoldInfo {
  name: string;
  price: number;
  quantity: number;
  revenue: number;
}

// One entry per name and price: item ids differ between devices, and an item whose price
// changed during the event was sold at both prices. Most sold first.
function calculateItemsSold(event: Event): ItemSoldInfo[] {
  const sold = new Map<string, ItemSoldInfo>();
  for (const tx of event.transactions) {
    for (const line of tx.items) {
      const key = `${line.name.trim().toLowerCase()}|${line.price}`;
      const entry = sold.get(key) ?? { name: line.name, price: line.price, quantity: 0, revenue: 0 };
      entry.quantity += line.quantity;
      entry.revenue = roundCents(entry.revenue + line.price * line.quantity);
      sold.set(key, entry);
    }
  }
  return [...sold.values()].sort((a, b) => b.quantity - a.quantity);
}

interface DeviceTotals {
  deviceId: string;
  revenue: number;
  transactionCount: number;
}

// Sorted by revenue, highest first.
function calculateDeviceTotals(event: Event): DeviceTotals[] {
  const totals: Record<string, DeviceTotals> = {};
  for (const tx of event.transactions) {
    const entry = totals[tx.deviceId] ?? { deviceId: tx.deviceId, revenue: 0, transactionCount: 0 };
    entry.revenue = roundCents(entry.revenue + tx.total);
    entry.transactionCount += 1;
    totals[tx.deviceId] = entry;
  }
  return Object.values(totals).sort((a, b) => b.revenue - a.revenue);
}

function moveItem(items: Item[], srcId: string, dstId: string): Item[] {
  const srcIdx = items.findIndex((i) => i.id === srcId);
  const dstIdx = items.findIndex((i) => i.id === dstId);
  if (srcIdx < 0 || dstIdx < 0 || srcIdx === dstIdx) return items;
  const result = items.slice();
  const [moved] = result.splice(srcIdx, 1);
  result.splice(dstIdx, 0, moved);
  return result;
}

export const Models = {
  generateId,
  createEvent,
  createItem,
  createTransaction,
  createLines,
  parseAmount,
  roundCents,
  calculateTotal,
  calculateChange,
  buildItemsMap,
  calculateEventTotals,
  calculateItemsSold,
  calculateDeviceTotals,
  moveItem,
};

export type { DeviceTotals, Event, EventTotals, Item, ItemSoldInfo, Transaction, TransactionLine };
