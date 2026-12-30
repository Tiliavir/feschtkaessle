import { Color } from './color';
import type { Item, TransactionLine } from './models';
import { StorageError } from './storage';

// ─── Format helpers ──────────────────────────────────────────────────
function formatAmount(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

function formatCurrency(value: number): string {
  return `${formatAmount(value)} €`;
}

// Runs a change that is saved. If saving fails, the user is told and the result is false:
// the caller must then keep what was entered.
function trySave(change: () => void): boolean {
  try {
    change();
    return true;
  } catch (e) {
    if (!(e instanceof StorageError)) throw e;
    console.error('Not saved:', e);
    alert(`Nicht gespeichert! ${e.message}`);
    return false;
  }
}

function formatDate(isoString: string): string {
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return isoString;
  }
}

// ─── Item list rendering (setup and settings) ────────────────────────
function emptyHint(text: string): HTMLElement {
  const hint = document.createElement('p');
  hint.className = 'empty-hint';
  hint.textContent = text;
  return hint;
}

function iconButton(className: string, symbol: string, label: string, itemId: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `btn-icon ${className}`;
  button.dataset.id = itemId;
  button.setAttribute('aria-label', label);
  button.textContent = symbol;
  return button;
}

function editInput(type: string, className: string, label: string, value: string): HTMLInputElement {
  const input = document.createElement('input');
  input.type = type;
  input.className = className;
  input.setAttribute('aria-label', label);
  input.autocomplete = 'off';
  input.value = value;
  return input;
}

function textSpan(className: string, text: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

function buildEditRow(item: Item): HTMLElement {
  const row = document.createElement('div');
  row.className = 'setup-item-row setup-item-edit';
  row.append(
    editInput('text', 'text-input edit-name', 'Artikelname', item.name),
    editInput('text', 'text-input edit-price', 'Preis', formatAmount(item.price)),
    editInput('color', 'color-input edit-color', 'Farbe', item.color),
    iconButton('btn-save-item', '✓', 'Speichern', item.id),
    iconButton('btn-cancel-edit', '✕', 'Abbrechen', item.id),
  );
  return row;
}

function buildItemRow(item: Item): HTMLElement {
  const row = document.createElement('div');
  row.className = 'setup-item-row';
  row.draggable = true;
  const handle = textSpan('drag-handle', '⠿');
  handle.setAttribute('aria-hidden', 'true');
  const color = textSpan('setup-item-color', '');
  color.style.background = item.color;
  row.append(
    handle,
    color,
    textSpan('setup-item-name', item.name),
    textSpan('setup-item-price', formatCurrency(item.price)),
    iconButton('btn-remove-item', '✕', 'Artikel entfernen', item.id),
  );
  return row;
}

function renderSetupItems(items: Item[], editingItemId: string | null): void {
  const container = document.getElementById('setup-items-list');
  if (!container) return;
  if (items.length === 0) {
    container.replaceChildren(emptyHint('Noch keine Artikel. Füge Artikel hinzu.'));
    return;
  }
  container.replaceChildren(
    ...items.map((item) => {
      const row = item.id === editingItemId ? buildEditRow(item) : buildItemRow(item);
      row.dataset.id = item.id;
      return row;
    }),
  );
  container.querySelector<HTMLInputElement>('.edit-name')?.focus();
}

// ─── Cashier ─────────────────────────────────────────────────────────
// Two buttons per tile: the tile adds one, the badge with the quantity takes one away.
function renderItemGrid(items: Item[]): void {
  const grid = document.getElementById('item-grid');
  if (!grid) return;
  grid.replaceChildren(
    ...items.map((item) => {
      const tile = document.createElement('div');
      tile.className = 'item-tile';
      tile.style.backgroundColor = item.color;
      tile.style.color = Color.textColorOn(item.color);
      tile.dataset.id = item.id;

      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'tile-add';
      const name = document.createElement('span');
      name.className = 'tile-name';
      name.textContent = item.name;
      const price = document.createElement('span');
      price.className = 'tile-price';
      price.textContent = formatCurrency(item.price);
      add.append(name, price);

      const minus = document.createElement('button');
      minus.type = 'button';
      minus.className = 'tile-minus';
      minus.hidden = true;
      const quantity = document.createElement('span');
      quantity.className = 'tile-qty';
      minus.append(quantity);

      tile.append(add, minus);
      return tile;
    }),
  );
}

// Changes only the badges: rebuilding the tiles would lose the keyboard focus.
function renderQuantities(cart: Record<string, number>): void {
  document.querySelectorAll<HTMLElement>('#item-grid .item-tile').forEach((tile) => {
    const quantity = cart[tile.dataset.id ?? ''] ?? 0;
    const minus = tile.querySelector<HTMLElement>('.tile-minus');
    const badge = tile.querySelector('.tile-qty');
    if (!minus || !badge) return;
    minus.hidden = quantity === 0;
    badge.textContent = String(quantity);
    const name = tile.querySelector('.tile-name')?.textContent ?? '';
    minus.setAttribute('aria-label', `${name}: ${quantity} gewählt, eins weniger`);
  });
}

// ─── Transaction bar ─────────────────────────────────────────────────
// The received amount is empty, no valid number, or gives a change (negative: still missing).
type ChangeInfo = 'empty' | 'invalid' | number;

function renderTransactionBar(total: number, change: ChangeInfo): void {
  setText('tx-total', formatCurrency(total));
  const missing = typeof change === 'number' && change < 0;
  if (change === 'invalid') {
    setText('tx-change-label', '');
    setText('tx-change', 'Betrag prüfen');
  } else {
    setText('tx-change-label', missing ? 'Es fehlen' : 'Rückgeld');
    setText('tx-change', change === 'empty' ? '–' : formatCurrency(Math.abs(change)));
  }
  document.getElementById('btn-next-tx')?.classList.toggle('is-missing', missing || change === 'invalid');
}

// Only visible beside the tiles (tablet), where there is room.
function renderReceipt(lines: TransactionLine[]): void {
  document.getElementById('receipt')?.replaceChildren(
    ...lines.map((line) => {
      const row = document.createElement('li');
      const amount = document.createElement('strong');
      amount.textContent = formatCurrency(line.price * line.quantity);
      row.append(textSpan('', `${line.quantity} × ${line.name}`), amount);
      return row;
    }),
  );
}

// ─── Setup item edit row ─────────────────────────────────────────────
interface ItemEditValues {
  name: string;
  price: string;
  color: string;
}

function readItemEditRow(container: HTMLElement, id: string): ItemEditValues | null {
  const row = container.querySelector(`[data-id="${id}"]`);
  if (!row) return null;
  const nameInput = row.querySelector('.edit-name') as HTMLInputElement | null;
  const priceInput = row.querySelector('.edit-price') as HTMLInputElement | null;
  const colorInput = row.querySelector('.edit-color') as HTMLInputElement | null;
  return {
    name: nameInput ? nameInput.value.trim() : '',
    price: priceInput ? priceInput.value : '',
    color: colorInput ? colorInput.value : '#cccccc',
  };
}

function on(id: string, event: string, handler: EventListener): void {
  const el = document.getElementById(id);
  if (el) el.addEventListener(event, handler);
}

function setText(id: string, text: string): void {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

// ─── Setup item drag-and-drop ────────────────────────────────────────
function bindSetupItemsDragDrop(container: HTMLElement, onReorder: (srcId: string, dstId: string) => void): void {
  let dragSrcId: string | null = null;
  let touchDragSrcId: string | null = null;
  let touchClone: HTMLElement | null = null;

  // Desktop drag-and-drop
  container.addEventListener('dragstart', (event) => {
    const row = (event.target as HTMLElement).closest('.setup-item-row');
    if (!row) return;
    dragSrcId = (row as HTMLElement).dataset.id ?? null;
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    row.classList.add('dragging');
  });

  container.addEventListener('dragend', (event) => {
    const row = (event.target as HTMLElement).closest('.setup-item-row');
    if (row) row.classList.remove('dragging');
    document.querySelectorAll('.setup-item-row.drag-over').forEach((el) => {
      el.classList.remove('drag-over');
    });
    dragSrcId = null;
  });

  container.addEventListener('dragover', (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const row = (event.target as HTMLElement).closest('.setup-item-row');
    if (!row || (row as HTMLElement).dataset.id === dragSrcId) return;
    document.querySelectorAll('.setup-item-row.drag-over').forEach((el) => {
      el.classList.remove('drag-over');
    });
    row.classList.add('drag-over');
  });

  container.addEventListener('dragleave', (event) => {
    const row = (event.target as HTMLElement).closest('.setup-item-row');
    if (row) row.classList.remove('drag-over');
  });

  container.addEventListener('drop', (event) => {
    event.preventDefault();
    const row = (event.target as HTMLElement).closest('.setup-item-row');
    if (!row) return;
    row.classList.remove('drag-over');
    const dropId = (row as HTMLElement).dataset.id;
    if (dragSrcId && dropId && dragSrcId !== dropId) {
      onReorder(dragSrcId, dropId);
    }
    dragSrcId = null;
  });

  // Touch drag-and-drop
  container.addEventListener(
    'touchstart',
    (event) => {
      const handle = (event.target as HTMLElement).closest('.drag-handle');
      if (!handle) return;
      const row = handle.closest<HTMLElement>('.setup-item-row');
      if (!row) return;
      touchDragSrcId = row.dataset.id ?? null;
      event.preventDefault();
      touchClone = row.cloneNode(true) as HTMLElement;
      touchClone.style.cssText = `left:0;opacity:0.7;pointer-events:none;position:fixed;top:0;width:${row.offsetWidth}px;z-index:1000;`;
      document.body.appendChild(touchClone);
      const touch = event.touches[0];
      touchClone.style.left = `${touch.clientX - row.offsetWidth / 2}px`;
      touchClone.style.top = `${touch.clientY - row.offsetHeight / 2}px`;
    },
    { passive: false },
  );

  container.addEventListener(
    'touchmove',
    (event) => {
      if (!touchDragSrcId || !touchClone) return;
      event.preventDefault();
      const touch = event.touches[0];
      touchClone.style.left = `${touch.clientX - touchClone.offsetWidth / 2}px`;
      touchClone.style.top = `${touch.clientY - touchClone.offsetHeight / 2}px`;
      document.querySelectorAll('.setup-item-row.drag-over').forEach((el) => {
        el.classList.remove('drag-over');
      });
      const el = document.elementFromPoint(touch.clientX, touch.clientY);
      const row = el ? el.closest('.setup-item-row') : null;
      if (row && (row as HTMLElement).dataset.id !== touchDragSrcId) row.classList.add('drag-over');
    },
    { passive: false },
  );

  container.addEventListener('touchend', (event) => {
    if (!touchDragSrcId) return;
    if (touchClone) {
      touchClone.remove();
      touchClone = null;
    }
    document.querySelectorAll('.setup-item-row.drag-over').forEach((el) => {
      el.classList.remove('drag-over');
    });
    const touch = event.changedTouches[0];
    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    const row = el ? el.closest<HTMLElement>('.setup-item-row') : null;
    const dropId = row ? row.dataset.id : undefined;
    if (dropId && dropId !== touchDragSrcId) {
      onReorder(touchDragSrcId, dropId);
    }
    touchDragSrcId = null;
  });
}

// ─── File output ─────────────────────────────────────────────────────
function downloadFile(fileName: string, type: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

// Share sheet with the file where supported (Android: messenger, mail, Drive), else download.
// Returns false if the user cancelled the share sheet.
async function shareOrDownloadFile(fileName: string, type: string, content: string): Promise<boolean> {
  const file = new File([content], fileName, { type });
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false;
    }
  }
  downloadFile(fileName, type, content);
  return true;
}

export const UI = {
  emptyHint,
  trySave,
  downloadFile,
  shareOrDownloadFile,
  formatAmount,
  formatCurrency,
  formatDate,
  renderSetupItems,
  bindSetupItemsDragDrop,
  renderItemGrid,
  renderQuantities,
  renderReceipt,
  renderTransactionBar,
  readItemEditRow,
  setText,
  on,
};
