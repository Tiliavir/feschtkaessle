import type { AppState, Event as FestEvent, Transaction } from './shared/index';
import { Cart, Install, Models, Storage, UI } from './shared/index';

// ─── Cashier Page ─────────────────────────────────────────────────────────────
const App = (() => {
  let state: AppState;
  // Item id → quantity.
  let cart: Record<string, number> = {};
  // The sale "Rückgängig" takes back; only offered until the page is left.
  let lastSale: { eventId: string; tx: Transaction } | null = null;

  // ─── Init ──────────────────────────────────────────────────────────────────
  function init(): void {
    const active = loadActiveEvent();
    if (!active) return;
    const draft = Cart.load(active.id);
    if (draft) {
      cart = draft.cart;
      setReceivedText(draft.received);
    }
    showEvent(active);
    bindEvents();
    Install.bind();
    // Another tab changed the data: take over the price list, keep the running sale.
    Storage.onExternalChange(() => {
      const current = loadActiveEvent();
      if (current) showEvent(current);
    });
  }

  // Without an active event there is nothing to sell: on to the start screen.
  function loadActiveEvent(): FestEvent | null {
    state = Storage.loadState();
    const active = Storage.getActiveEvent(state);
    if (!active) location.replace(new URL('create/', document.baseURI).href);
    return active;
  }

  function showEvent(event: FestEvent): void {
    UI.setText('cashier-event-name', event.name);
    const itemIds = new Set(event.items.map((item) => item.id));
    cart = Object.fromEntries(Object.entries(cart).filter(([id]) => itemIds.has(id)));
    UI.renderItemGrid(event.items);
    update();
  }

  // ─── Received amount ───────────────────────────────────────────────────────
  function receivedInput(): HTMLInputElement | null {
    return document.getElementById('tx-received') as HTMLInputElement | null;
  }

  function setReceivedText(text: string): void {
    const input = receivedInput();
    if (input) input.value = text;
  }

  // Empty counts as 0; null if the text is no valid amount.
  function readReceived(): number | null {
    const text = receivedInput()?.value.trim() ?? '';
    if (text === '') return 0;
    const amount = Models.parseAmount(text);
    return amount === null || amount < 0 ? null : amount;
  }

  function changeReceived(text: string): void {
    setReceivedText(text);
    update();
  }

  // Notes add up: 20 and 5 are 25. Text that is no amount is replaced.
  function addNote(value: number): void {
    changeReceived(UI.formatAmount(Models.roundCents((readReceived() ?? 0) + value)));
  }

  function receiveExactly(): void {
    const active = Storage.getActiveEvent(state);
    const total = active ? currentTotal(active) : 0;
    changeReceived(total > 0 ? UI.formatAmount(total) : '');
  }

  // ─── Display ───────────────────────────────────────────────────────────────
  function currentTotal(event: FestEvent): number {
    return Models.calculateTotal(cart, Models.buildItemsMap(event.items));
  }

  // After every change of the running sale.
  function update(): void {
    const active = Storage.getActiveEvent(state);
    if (!active) return;
    UI.renderQuantities(cart);
    const total = currentTotal(active);
    const received = readReceived();
    const receivedText = receivedInput()?.value.trim() ?? '';
    // A negative total (returned deposit) is paid out without receiving anything.
    const nothingYet = receivedText === '' && total >= 0;
    if (received === null) UI.renderTransactionBar(total, 'invalid');
    else UI.renderTransactionBar(total, nothingYet ? 'empty' : Models.calculateChange(total, received));
    UI.renderReceipt(Models.createLines(cart, active.items));
    Cart.save({ eventId: active.id, cart, received: receivedText });
  }

  function renderLastSale(): void {
    const box = document.getElementById('last-sale');
    if (box) box.hidden = lastSale === null;
    if (lastSale) UI.setText('last-sale-text', `Letzter Verkauf: ${UI.formatCurrency(lastSale.tx.total)}`);
  }

  function clearSale(): void {
    cart = {};
    setReceivedText('');
    update();
  }

  // ─── Actions ───────────────────────────────────────────────────────────────
  function changeQuantity(itemId: string, difference: number): void {
    const quantity = (cart[itemId] ?? 0) + difference;
    if (quantity > 0) cart[itemId] = quantity;
    else delete cart[itemId];
    update();
  }

  function finishSale(): void {
    const active = Storage.getActiveEvent(state);
    if (!active) return;
    const lines = Models.createLines(cart, active.items);
    if (lines.length === 0) {
      alert('Bitte mindestens einen Artikel auswählen.');
      return;
    }
    const received = readReceived();
    if (received === null) {
      alert('Der erhaltene Betrag ist keine gültige Zahl. Bitte z. B. 12,50 eingeben.');
      return;
    }
    const total = currentTotal(active);
    const change = Models.calculateChange(total, received);
    if (change < 0 && !confirm(`Es fehlen noch ${UI.formatCurrency(-change)}. Trotzdem abschliessen?`)) return;

    const tx = Models.createTransaction(state.deviceId, lines, total, received, Math.max(change, 0));
    const saved = UI.trySave(() => {
      state = Storage.addTransaction(active.id, tx);
    });
    if (!saved) return;
    lastSale = { eventId: active.id, tx };
    renderLastSale();
    clearSale();
  }

  // The sale returns to the cashier for correction, unless the next one has already begun.
  function undoLastSale(): void {
    if (!lastSale) return;
    const { eventId, tx } = lastSale;
    const nextBegun = Object.keys(cart).length > 0;
    const amount = UI.formatCurrency(tx.total);
    if (nextBegun && !confirm(`Verkauf über ${amount} löschen? Der laufende Verkauf bleibt.`)) return;
    const removed = UI.trySave(() => {
      state = Storage.removeTransaction(eventId, tx.id);
    });
    if (!removed) return;
    lastSale = null;
    renderLastSale();
    if (nextBegun) return;
    cart = Object.fromEntries(tx.items.map((line) => [line.itemId, line.quantity]));
    setReceivedText(tx.received > 0 ? UI.formatAmount(tx.received) : '');
    const active = Storage.getActiveEvent(state);
    if (active) showEvent(active);
  }

  function bindEvents(): void {
    UI.on('item-grid', 'click', (e) => {
      const target = e.target as HTMLElement;
      const itemId = target.closest<HTMLElement>('.item-tile')?.dataset.id;
      if (itemId) changeQuantity(itemId, target.closest('.tile-minus') ? -1 : 1);
    });
    UI.on('btn-cancel-tx', 'click', clearSale);
    UI.on('tx-received', 'input', update);
    UI.on('btn-exact', 'click', receiveExactly);
    UI.on('btn-clear-received', 'click', () => changeReceived(''));
    document.querySelectorAll<HTMLElement>('[data-note]').forEach((button) => {
      button.addEventListener('click', () => addNote(Number(button.dataset.note)));
    });
    UI.on('btn-next-tx', 'click', finishSale);
    UI.on('btn-undo-sale', 'click', undoLastSale);
    UI.on('btn-settings', 'click', () => {
      const href = document.getElementById('btn-settings')?.dataset.href;
      if (href) location.href = href;
    });
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', () => {
  App.init();
});
