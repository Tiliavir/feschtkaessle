import type { Event, Item, Transaction, TransactionLine } from './models';
import { Models } from './models';
import type { AppState } from './storage';

// ─── Sales export and merge ───────────────────────────────────────────────────
// Several people sell at the same fest, each on their own device. Each device
// exports its sales; one device imports the others to see the evening's total.
const EXPORT_TYPE = 'feschtkaessle-sales';
const EXPORT_VERSION = 1;

interface SalesExport {
  type: typeof EXPORT_TYPE;
  version: typeof EXPORT_VERSION;
  exportedAt: string;
  event: { id: string; name: string; createdAt: string };
  // All items the transactions refer to. Versions up to 2.3.0 look up name and price here.
  items: Item[];
  // Device id → name, for every device with transactions in this export.
  devices: Record<string, string>;
  transactions: SalesTransaction[];
}

// Exports of versions up to 2.3.0 have lines without name and price.
type SalesLine = Pick<TransactionLine, 'itemId' | 'quantity'> & Partial<TransactionLine>;
type SalesTransaction = Omit<Transaction, 'items'> & { items: SalesLine[] };

interface MergeResult {
  event: Event;
  added: number;
  skipped: number;
}

function deviceLabel(state: AppState, event: Event, deviceId: string): string {
  if (deviceId === state.deviceId) return state.deviceName || 'Dieses Gerät';
  return event.devices[deviceId] || `Gerät ${deviceId.slice(0, 4)}`;
}

// The event's items plus those sold but no longer in the price list.
function referencedItems(event: Event): Item[] {
  const items = new Map(event.items.map((item) => [item.id, item]));
  for (const line of event.transactions.flatMap((tx) => tx.items)) {
    if (!items.has(line.itemId)) {
      items.set(line.itemId, { id: line.itemId, name: line.name, price: line.price, color: '#cccccc' });
    }
  }
  return [...items.values()];
}

function buildExport(state: AppState, event: Event): SalesExport {
  const devices: Record<string, string> = {};
  for (const tx of event.transactions) {
    devices[tx.deviceId] = deviceLabel(state, event, tx.deviceId);
  }
  return {
    type: EXPORT_TYPE,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    event: { id: event.id, name: event.name, createdAt: event.createdAt },
    items: referencedItems(event),
    devices,
    transactions: event.transactions,
  };
}

// ─── Validation (untrusted file) ──────────────────────────────────────────────
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isItem(value: unknown): value is Item {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    isFiniteNumber(value.price) &&
    typeof value.color === 'string'
  );
}

function isTxLine(value: unknown): value is SalesLine {
  return (
    isRecord(value) &&
    typeof value.itemId === 'string' &&
    Number.isInteger(value.quantity) &&
    (value.name === undefined || typeof value.name === 'string') &&
    (value.price === undefined || isFiniteNumber(value.price))
  );
}

function isTransaction(value: unknown): value is SalesTransaction {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.deviceId === 'string' &&
    typeof value.timestamp === 'string' &&
    !Number.isNaN(Date.parse(value.timestamp)) &&
    Array.isArray(value.items) &&
    value.items.every(isTxLine) &&
    isFiniteNumber(value.total) &&
    isFiniteNumber(value.received) &&
    isFiniteNumber(value.change)
  );
}

function isDevices(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((name) => typeof name === 'string');
}

function parseExport(raw: unknown): SalesExport | null {
  if (!isRecord(raw) || raw.type !== EXPORT_TYPE || raw.version !== EXPORT_VERSION) return null;
  const event = raw.event;
  if (!isRecord(event) || typeof event.id !== 'string' || typeof event.name !== 'string') return null;
  if (!Array.isArray(raw.items) || !raw.items.every(isItem)) return null;
  if (!Array.isArray(raw.transactions) || !raw.transactions.every(isTransaction)) return null;
  if (!isDevices(raw.devices)) return null;
  const itemIds = new Set(raw.items.map((item) => item.id));
  const known = raw.transactions.every((tx) => tx.items.every((line) => itemIds.has(line.itemId)));
  return known ? (raw as unknown as SalesExport) : null;
}

// ─── Merge ────────────────────────────────────────────────────────────────────
function merge(state: AppState, event: Event, data: SalesExport): MergeResult {
  const existing = new Set(event.transactions.map((tx) => tx.id));
  const fresh = data.transactions.filter((tx) => !existing.has(tx.id));
  const itemsMap = Models.buildItemsMap(data.items);
  const transactions: Transaction[] = fresh.map((tx) => ({
    ...tx,
    items: tx.items.map((line) => ({
      itemId: line.itemId,
      quantity: line.quantity,
      name: line.name ?? itemsMap[line.itemId].name,
      price: line.price ?? itemsMap[line.itemId].price,
    })),
  }));
  const devices = { ...event.devices };
  for (const [deviceId, name] of Object.entries(data.devices)) {
    if (deviceId !== state.deviceId && !devices[deviceId]) devices[deviceId] = name;
  }
  const merged: Event = {
    ...event,
    devices,
    transactions: [...event.transactions, ...transactions].sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
  };
  return { event: merged, added: transactions.length, skipped: data.transactions.length - transactions.length };
}

// ─── CSV (for the treasurer's spreadsheet) ────────────────────────────────────
// Semicolon and decimal comma: what German Excel/LibreOffice open without asking.
// Text starting with = + @ would run as a formula in the spreadsheet, so it is prefixed with '.
function csvCell(value: string | number): string {
  const text = typeof value === 'number' ? value.toFixed(2).replace('.', ',') : value.replace(/^[=+@]/, "'$&");
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvRow(cells: (string | number)[]): string {
  return cells.map(csvCell).join(';');
}

function buildCsv(state: AppState, event: Event): string {
  const totals = Models.calculateEventTotals(event);
  const rows = [
    csvRow(['Veranstaltung', event.name]),
    csvRow(['Datum', event.createdAt.slice(0, 10)]),
    '',
    csvRow(['Artikel', 'Preis', 'Anzahl', 'Umsatz']),
    ...Models.calculateItemsSold(event).map((sold) =>
      csvRow([sold.name, sold.price, String(sold.quantity), sold.revenue]),
    ),
    '',
    csvRow(['Gerät', 'Transaktionen', 'Umsatz']),
    ...Models.calculateDeviceTotals(event).map((d) =>
      csvRow([deviceLabel(state, event, d.deviceId), String(d.transactionCount), d.revenue]),
    ),
    '',
    csvRow(['Summe', String(totals.transactionCount), totals.revenue]),
  ];
  return `${rows.join('\r\n')}\r\n`;
}

function fileBaseName(event: Event): string {
  return `${event.name.replace(/[^a-z0-9äöüß]/gi, '_')}_${event.createdAt.slice(0, 10)}`;
}

export const Sales = {
  buildExport,
  parseExport,
  merge,
  buildCsv,
  deviceLabel,
  fileBaseName,
};

export type { MergeResult, SalesExport };
