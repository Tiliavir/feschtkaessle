import type { AppState } from './shared/index';
import { Install, Models, Storage, UI } from './shared/index';

// ─── App State ────────────────────────────────────────────────────────────────
const App = (() => {
  let state: AppState;
  // cart: { itemId: quantity }
  let cart: Record<string, number> = {};

  // ─── Init ──────────────────────────────────────────────────────────────────
  function init(): void {
    state = Storage.loadState();
    const active = Storage.getActiveEvent(state);
    if (!active) {
      location.replace(new URL('create/', document.baseURI).href);
      return;
    }
    const title = document.getElementById('cashier-event-name');
    if (title) title.textContent = active.name;
    UI.renderItemGrid(active.items, cart);
    updateTransactionBar();
    bindEvents();
    Install.bind();
    Storage.onExternalChange(reload);
  }

  // Another tab changed the data: take over the price list, keep the running sale.
  function reload(): void {
    state = Storage.loadState();
    const active = Storage.getActiveEvent(state);
    if (!active) {
      location.replace(new URL('create/', document.baseURI).href);
      return;
    }
    UI.setText('cashier-event-name', active.name);
    const itemIds = new Set(active.items.map((item) => item.id));
    cart = Object.fromEntries(Object.entries(cart).filter(([id]) => itemIds.has(id)));
    UI.renderItemGrid(active.items, cart);
    updateTransactionBar();
  }

  // Empty counts as 0; null if the text is no valid amount.
  function readReceived(): number | null {
    const input = document.getElementById('tx-received') as HTMLInputElement | null;
    const text = input ? input.value.trim() : '';
    if (text === '') return 0;
    const amount = Models.parseAmount(text);
    return amount === null || amount < 0 ? null : amount;
  }

  // ─── Transaction bar update ───────────────────────────────────────────────
  function updateTransactionBar(): void {
    const active = Storage.getActiveEvent(state);
    if (!active) return;
    const itemsMap = Models.buildItemsMap(active.items);
    const total = Models.calculateTotal(cart, itemsMap);
    const received = readReceived();
    UI.renderTransactionBar(total, received === null ? null : Models.calculateChange(total, received));
  }

  // ─── Bind events ──────────────────────────────────────────────────────────
  function bindEvents(): void {
    // Per-tile debounce to prevent ghost-click double-counting on mobile
    const tileLastClick: Record<string, number> = {};

    // Item grid click: tile adds item, qty badge reduces
    UI.on('item-grid', 'click', (e: Event) => {
      const event = e as MouseEvent;
      const tile = (event.target as HTMLElement).closest('.item-tile');
      if (!tile) return;
      const id = (tile as HTMLElement).dataset.id;
      if (!id) return;
      const now = Date.now();
      if (tileLastClick[id] && now - tileLastClick[id] < 150) return;
      tileLastClick[id] = now;
      if ((event.target as HTMLElement).closest('.tile-qty')) {
        if (cart[id] > 1) {
          cart[id]--;
        } else {
          delete cart[id];
        }
      } else {
        cart[id] = (cart[id] || 0) + 1;
      }
      const active = Storage.getActiveEvent(state);
      if (active) UI.renderItemGrid(active.items, cart);
      updateTransactionBar();
    });

    // Cancel transaction
    UI.on('btn-cancel-tx', 'click', () => {
      cart = {};
      const receivedInput = document.getElementById('tx-received') as HTMLInputElement;
      if (receivedInput) receivedInput.value = '';
      const active = Storage.getActiveEvent(state);
      if (active) UI.renderItemGrid(active.items, cart);
      updateTransactionBar();
    });

    // Received input
    UI.on('tx-received', 'input', () => {
      updateTransactionBar();
    });

    // Next transaction
    UI.on('btn-next-tx', 'click', () => {
      const active = Storage.getActiveEvent(state);
      if (!active) return;

      const hasItems = Object.values(cart).some((q) => q > 0);
      if (!hasItems) {
        alert('Bitte mindestens einen Artikel auswählen.');
        return;
      }

      const itemsMap = Models.buildItemsMap(active.items);
      const total = Models.calculateTotal(cart, itemsMap);
      const received = readReceived();
      if (received === null) {
        alert('Der erhaltene Betrag ist keine gültige Zahl. Bitte z. B. 12,50 eingeben.');
        return;
      }
      const change = Math.max(Models.calculateChange(total, received), 0);
      const lines = Models.createLines(cart, active.items);
      const tx = Models.createTransaction(state.deviceId, lines, total, received, change);
      const saved = UI.trySave(() => {
        state = Storage.addTransaction(active.id, tx);
      });
      if (!saved) return;

      cart = {};
      const receivedInput = document.getElementById('tx-received') as HTMLInputElement | null;
      if (receivedInput) receivedInput.value = '';
      const updatedActive = Storage.getActiveEvent(state);
      if (updatedActive) UI.renderItemGrid(updatedActive.items, cart);
      updateTransactionBar();
    });

    // Settings navigation
    UI.on('btn-settings', 'click', () => {
      const href = (document.getElementById('btn-settings') as HTMLElement).dataset.href;
      if (href) location.href = href;
    });
  }

  // ─── Utility: attach listener if element exists ───────────────────────────
  return { init };
})();

// ─── Bootstrap ────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  App.init();
});
