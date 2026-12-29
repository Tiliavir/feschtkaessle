import type { Item } from './models';
import { Models } from './models';
import { UI } from './ui';

// ─── Item editor ──────────────────────────────────────────────────────────────
// Item list shared by the create and edit pages: add form, inline edit,
// remove and drag-and-drop reorder. The page owns where the items live.
interface ItemStore {
  getItems(): Item[];
  // Returns false if the items could not be saved.
  setItems(items: Item[]): boolean;
}

interface ItemEditor {
  isEditing(): boolean;
  render(): void;
  stopEditing(): void;
}

function bindItemEditor(store: ItemStore): ItemEditor {
  let editingItemId: string | null = null;
  // Position and item of the last removal, for "Rückgängig".
  let removed: { index: number; item: Item } | null = null;

  function render(): void {
    UI.renderSetupItems(store.getItems(), editingItemId);
  }

  function parsePrice(text: string): number | null {
    const price = Models.parseAmount(text);
    if (price === null) alert('Bitte Preis als Zahl eingeben, z. B. 2,50 oder -2.');
    return price;
  }

  function stopEditing(): void {
    editingItemId = null;
    render();
  }

  function addItem(): void {
    const nameInput = document.getElementById('item-name') as HTMLInputElement | null;
    const priceInput = document.getElementById('item-price') as HTMLInputElement | null;
    const colorInput = document.getElementById('item-color') as HTMLInputElement | null;
    const name = nameInput ? nameInput.value.trim() : '';
    const color = colorInput ? colorInput.value.trim() : '#cccccc';
    if (!name) {
      alert('Bitte Artikelname eingeben.');
      return;
    }
    const price = parsePrice(priceInput ? priceInput.value : '');
    if (price === null) return;
    if (!store.setItems([...store.getItems(), Models.createItem(name, price, color)])) return;
    stopEditing();
    if (nameInput) nameInput.value = '';
    if (priceInput) priceInput.value = '';
    if (colorInput) colorInput.value = '#cccccc';
    if (nameInput) nameInput.focus();
  }

  function saveItem(container: HTMLElement, id: string): void {
    const values = UI.readItemEditRow(container, id);
    if (!values) return;
    if (!values.name) {
      alert('Bitte Artikelname eingeben.');
      return;
    }
    const price = parsePrice(values.price);
    if (price === null) return;
    const items = store
      .getItems()
      .map((i) => (i.id === id ? { ...i, name: values.name, price, color: values.color } : i));
    if (store.setItems(items)) stopEditing();
  }

  function renderUndo(): void {
    const box = document.getElementById('item-undo');
    if (box) box.hidden = removed === null;
    if (removed) UI.setText('item-undo-text', `„${removed.item.name}“ entfernt.`);
  }

  function removeItem(id: string): void {
    const items = store.getItems();
    const index = items.findIndex((i) => i.id === id);
    if (index < 0 || !store.setItems(items.filter((i) => i.id !== id))) return;
    removed = { index, item: items[index] };
    renderUndo();
    stopEditing();
  }

  function undoRemove(): void {
    if (!removed) return;
    const items = store.getItems().slice();
    items.splice(removed.index, 0, removed.item);
    if (!store.setItems(items)) return;
    removed = null;
    renderUndo();
    render();
  }

  function handleClick(container: HTMLElement, target: HTMLElement): void {
    const removeBtn = target.closest<HTMLElement>('.btn-remove-item');
    if (removeBtn) {
      removeItem(removeBtn.dataset.id ?? '');
      return;
    }
    const saveBtn = target.closest<HTMLElement>('.btn-save-item');
    if (saveBtn) {
      saveItem(container, saveBtn.dataset.id ?? '');
      return;
    }
    if (target.closest('.btn-cancel-edit')) {
      stopEditing();
      return;
    }
    const row = target.closest<HTMLElement>('.setup-item-row');
    if (row && !row.classList.contains('setup-item-edit')) {
      editingItemId = row.dataset.id ?? null;
      render();
    }
  }

  function reorder(srcId: string, dstId: string): void {
    const items = store.getItems();
    const moved = Models.moveItem(items, srcId, dstId);
    if (moved === items) return;
    store.setItems(moved);
    render();
  }

  const addBtn = document.getElementById('btn-add-item');
  if (addBtn) addBtn.addEventListener('click', addItem);

  UI.on('btn-undo-item', 'click', undoRemove);

  const container = document.getElementById('setup-items-list');
  if (container) {
    container.addEventListener('click', (e: Event) => {
      handleClick(container, e.target as HTMLElement);
    });
    UI.bindSetupItemsDragDrop(container, reorder);
  }

  return { isEditing: () => editingItemId !== null, render, stopEditing };
}

export const ItemEditor = {
  bind: bindItemEditor,
};
export type { ItemStore };
