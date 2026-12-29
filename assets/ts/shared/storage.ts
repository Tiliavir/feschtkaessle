import type { Event, Item, Transaction, TransactionLine } from './models';
import { Models } from './models';

const STORAGE_KEY = 'feschtkaessle_app_v1';
// Key up to 0.x (app name "MVW Kassierer"); data found there is moved once to STORAGE_KEY.
const LEGACY_STORAGE_KEY = 'kassierer_app_v1';
const UNREADABLE_PREFIX = `${STORAGE_KEY}_unreadable_`;

// The message is shown to the user.
class StorageError extends Error {}

function readRaw(): string | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw !== null) return raw;
  const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
  if (legacy === null) return null;
  localStorage.setItem(STORAGE_KEY, legacy);
  localStorage.removeItem(LEGACY_STORAGE_KEY);
  return legacy;
}

// ─── State interface ──────────────────────────────────────────────────
interface AppState {
  events: Event[];
  activeEventId: string | null;
  // Identifies this device's sales when several devices' sales are merged.
  deviceId: string;
  deviceName: string;
}

// ─── Default state ───────────────────────────────────────────────────
function defaultState(): AppState {
  return {
    events: [],
    activeEventId: null,
    deviceId: Models.generateId(),
    deviceName: '',
  };
}

// ─── Migration ────────────────────────────────────────────────────────
// Older data, as far as it differs: transactions without ids and lines without name and price
// (up to 2.3.0 looked up in `items` and `importedItems`). Filled in once and saved, so ids stay
// stable: exported sales are deduplicated by transaction id.
type StoredLine = Pick<TransactionLine, 'itemId' | 'quantity'> & Partial<TransactionLine>;
type StoredEvent = Event & { importedItems?: Item[] };

function completeLines(lines: StoredLine[], itemsMap: Record<string, Item>): TransactionLine[] {
  return lines.map((line) => {
    if (typeof line.name === 'string' && typeof line.price === 'number') return line as TransactionLine;
    const item = itemsMap[line.itemId];
    return {
      itemId: line.itemId,
      quantity: line.quantity,
      name: item ? item.name : 'Gelöschter Artikel (Preis unbekannt)',
      price: item ? item.price : 0,
    };
  });
}

function migrateEvent(stored: StoredEvent, deviceId: string): { event: Event; changed: boolean } {
  const { importedItems, ...event } = stored;
  const hasDevices = !!event.devices && typeof event.devices === 'object';
  const itemsMap = Models.buildItemsMap([...event.items, ...(importedItems ?? [])]);
  let changed = importedItems !== undefined || !hasDevices;
  const transactions = event.transactions.map((tx) => {
    const complete = tx.items.every((line) => typeof line.name === 'string' && typeof line.price === 'number');
    if (tx.id && tx.deviceId && complete) return tx;
    changed = true;
    return {
      ...tx,
      id: tx.id || Models.generateId(),
      deviceId: tx.deviceId || deviceId,
      items: completeLines(tx.items, itemsMap),
    };
  });
  return { event: { ...event, transactions, devices: hasDevices ? event.devices : {} }, changed };
}

function migrate(parsed: AppState): { state: AppState; changed: boolean } {
  let changed = typeof parsed.deviceId !== 'string' || typeof parsed.deviceName !== 'string';
  const deviceId = typeof parsed.deviceId === 'string' ? parsed.deviceId : Models.generateId();
  const events = parsed.events.map((event) => {
    const result = migrateEvent(event, deviceId);
    changed = changed || result.changed;
    return result.event;
  });
  const state: AppState = {
    events,
    activeEventId: parsed.activeEventId ?? null,
    deviceId,
    deviceName: typeof parsed.deviceName === 'string' ? parsed.deviceName : '',
  };
  return { state, changed };
}

// ─── Unreadable data ──────────────────────────────────────────────────
// Data that can't be read is set aside under its own key instead of being overwritten by the
// next save; `Recovery` offers it for download.
function setAsideUnreadable(raw: string): void {
  // Moved, not copied: near the quota there is no room for both.
  localStorage.removeItem(STORAGE_KEY);
  try {
    localStorage.setItem(`${UNREADABLE_PREFIX}${Date.now()}`, raw);
  } catch (e) {
    localStorage.setItem(STORAGE_KEY, raw);
    throw new StorageError('Die gespeicherten Daten sind nicht lesbar und konnten nicht gesichert werden.', {
      cause: e,
    });
  }
}

function unreadableKeys(): string[] {
  return Object.keys(localStorage).filter((key) => key.startsWith(UNREADABLE_PREFIX));
}

function getUnreadable(): string[] {
  return unreadableKeys().map((key) => localStorage.getItem(key) ?? '');
}

function discardUnreadable(): void {
  for (const key of unreadableKeys()) localStorage.removeItem(key);
}

// ─── Load / Save ──────────────────────────────────────────────────────
function parseState(raw: string): { state: AppState; changed: boolean } | null {
  try {
    const parsed = JSON.parse(raw) as AppState | null;
    return parsed && Array.isArray(parsed.events) ? migrate(parsed) : null;
  } catch {
    return null;
  }
}

function readState(): AppState {
  const raw = readRaw();
  if (raw === null) return defaultState();
  const result = parseState(raw);
  if (result === null) {
    setAsideUnreadable(raw);
    return defaultState();
  }
  if (result.changed) saveState(result.state);
  return result.state;
}

// For showing data. With blocked storage the page still opens, with an empty state; every
// attempt to save then reads again in `update` and reports the problem to the user.
function loadState(): AppState {
  try {
    return readState();
  } catch (e) {
    console.error('Failed to load state:', e);
    return defaultState();
  }
}

function saveState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    throw new StorageError('Der Speicher des Browsers ist voll oder gesperrt.', { cause: e });
  }
}

// Every change starts from what is stored now, not from what the page loaded earlier: the app
// may be open in a second tab. Loading and saving run in one synchronous step, so the change is
// on disk when the function returns. Throws StorageError if it could not be saved.
function update(change: (state: AppState) => AppState): AppState {
  const next = change(readState());
  saveState(next);
  return next;
}

// Calls back when another tab changed the data or the browser shows an old copy of the page
// (back button), so the page can reload its state.
function onExternalChange(callback: () => void): void {
  globalThis.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) callback();
  });
  globalThis.addEventListener('pageshow', (event) => {
    if (event.persisted) callback();
  });
}

// ─── Event operations ─────────────────────────────────────────────────
function addEvent(event: Event): AppState {
  return update((state) => ({ ...state, events: [...state.events, event], activeEventId: event.id }));
}

function getActiveEvent(state: AppState): Event | null {
  if (!state.activeEventId) return null;
  return state.events.find((e) => e.id === state.activeEventId) || null;
}

function updateEvent(eventId: string, change: (event: Event) => Event): AppState {
  return update((state) => {
    if (!state.events.some((e) => e.id === eventId)) {
      throw new StorageError('Diese Veranstaltung gibt es nicht mehr. Wurde sie in einem anderen Tab gelöscht?');
    }
    return { ...state, events: state.events.map((e) => (e.id === eventId ? change(e) : e)) };
  });
}

function setEventItems(eventId: string, items: Item[]): AppState {
  return updateEvent(eventId, (event) => ({ ...event, items }));
}

function addTransaction(eventId: string, transaction: Transaction): AppState {
  return updateEvent(eventId, (event) => ({ ...event, transactions: [...event.transactions, transaction] }));
}

function removeTransaction(eventId: string, transactionId: string): AppState {
  return updateEvent(eventId, (event) => ({
    ...event,
    transactions: event.transactions.filter((tx) => tx.id !== transactionId),
  }));
}

function setDeviceName(deviceName: string): AppState {
  return update((state) => ({ ...state, deviceName: deviceName.trim() }));
}

// Makes an event the one of the cashier; a closed one is reopened.
function openEvent(eventId: string): AppState {
  return update((state) => ({
    ...state,
    events: state.events.map((e) => (e.id === eventId ? { ...e, closed: false } : e)),
    activeEventId: eventId,
  }));
}

function closeEvent(eventId: string): AppState {
  return update((state) => ({
    ...state,
    events: state.events.map((e) => (e.id === eventId ? { ...e, closed: true } : e)),
    activeEventId: state.activeEventId === eventId ? null : state.activeEventId,
  }));
}

function deleteEvent(eventId: string): AppState {
  return update((state) => ({
    ...state,
    events: state.events.filter((e) => e.id !== eventId),
    activeEventId: state.activeEventId === eventId ? null : state.activeEventId,
  }));
}

// ─── Persistent storage ───────────────────────────────────────────────
// Without persistence the browser may evict localStorage under storage pressure.
type PersistenceStatus = 'persisted' | 'not-persisted' | 'unsupported';

function storageManager(): StorageManager | null {
  if (typeof navigator === 'undefined' || !navigator.storage) return null;
  if (typeof navigator.storage.persisted !== 'function' || typeof navigator.storage.persist !== 'function') return null;
  return navigator.storage;
}

async function getPersistenceStatus(): Promise<PersistenceStatus> {
  const manager = storageManager();
  if (!manager) return 'unsupported';
  try {
    return (await manager.persisted()) ? 'persisted' : 'not-persisted';
  } catch {
    return 'unsupported';
  }
}

async function requestPersistence(): Promise<PersistenceStatus> {
  const manager = storageManager();
  if (!manager) return 'unsupported';
  try {
    if (await manager.persisted()) return 'persisted';
    return (await manager.persist()) ? 'persisted' : 'not-persisted';
  } catch {
    return 'unsupported';
  }
}

export const Storage = {
  loadState,
  onExternalChange,
  addEvent,
  getActiveEvent,
  updateEvent,
  setEventItems,
  addTransaction,
  removeTransaction,
  setDeviceName,
  openEvent,
  closeEvent,
  deleteEvent,
  getUnreadable,
  discardUnreadable,
  getPersistenceStatus,
  requestPersistence,
};

export type { AppState, PersistenceStatus };
export { StorageError };
