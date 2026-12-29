import type { Item } from './models';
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

// ─── Screen management ────────────────────────────────────────────────
function showScreen(screenId: string): void {
  const screens = document.querySelectorAll('.screen');
  screens.forEach((screen) => {
    screen.classList.remove('active');
  });
  const targetScreen = document.getElementById(screenId);
  if (targetScreen) {
    targetScreen.classList.add('active');
  }
}

// ─── Setup Screen ────────────────────────────────────────────────────
function renderSetupScreen(): void {
  showScreen('screen-setup');
}

// ─── Item list rendering (setup and settings) ────────────────────────
function renderSetupItems(items: Item[], editingItemId: string | null, containerId?: string): void {
  const container = document.getElementById(containerId || 'setup-items-list');
  if (!container) return;
  container.innerHTML = '';
  if (items.length === 0) {
    container.innerHTML = '<p class="empty-hint">Noch keine Artikel. Füge oben Artikel hinzu.</p>';
    return;
  }
  items.forEach((item) => {
    const div = document.createElement('div');
    div.dataset.id = item.id;

    if (item.id === editingItemId) {
      div.className = 'setup-item-row setup-item-edit';
      div.innerHTML =
        '<input type="text" class="text-input edit-name" value="' +
        escapeAttr(item.name) +
        '" aria-label="Artikelname" autocomplete="off">' +
        '<input type="text" class="text-input edit-price" value="' +
        escapeAttr(formatAmount(item.price)) +
        '" aria-label="Preis" autocomplete="off">' +
        '<input type="color" class="color-input edit-color" value="' +
        escapeAttr(item.color) +
        '" aria-label="Farbe">' +
        '<button class="btn-icon btn-save-item" data-id="' +
        escapeAttr(item.id) +
        '" aria-label="Speichern">✓</button>' +
        '<button class="btn-icon btn-cancel-edit" data-id="' +
        escapeAttr(item.id) +
        '" aria-label="Abbrechen">✕</button>';
    } else {
      div.className = 'setup-item-row';
      div.draggable = true;
      div.innerHTML =
        '<span class="drag-handle" aria-hidden="true">⠿</span>' +
        '<span class="setup-item-color" style="background:' +
        escapeAttr(item.color) +
        '"></span>' +
        '<span class="setup-item-name">' +
        escapeHtml(item.name) +
        '</span>' +
        '<span class="setup-item-price">' +
        formatCurrency(item.price) +
        '</span>' +
        '<button class="btn-icon btn-remove-item" data-id="' +
        escapeAttr(item.id) +
        '" aria-label="Artikel entfernen">✕</button>';
    }
    container.appendChild(div);
  });

  // Auto-focus the name field when entering edit mode
  if (editingItemId) {
    const nameInput = container.querySelector('.edit-name') as HTMLInputElement;
    if (nameInput) nameInput.focus();
  }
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
// `change` null: the received amount is no valid number.
function renderTransactionBar(total: number, change: number | null): void {
  const totalEl = document.getElementById('tx-total');
  if (totalEl) totalEl.textContent = formatCurrency(total);

  const changeEl = document.getElementById('tx-change');
  if (changeEl) {
    changeEl.textContent = change === null ? 'Betrag prüfen' : formatCurrency(change);
    changeEl.classList.toggle('tx-change-negative', change === null || change < 0);
  }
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

// ─── XSS helpers ─────────────────────────────────────────────────────
function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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
  trySave,
  downloadFile,
  shareOrDownloadFile,
  formatAmount,
  formatCurrency,
  formatDate,
  showScreen,
  renderSetupScreen,
  renderSetupItems,
  bindSetupItemsDragDrop,
  renderItemGrid,
  renderQuantities,
  renderTransactionBar,
  readItemEditRow,
  setText,
  on,
  escapeHtml,
  escapeAttr,
};
