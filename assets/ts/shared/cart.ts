// ─── Running sale ─────────────────────────────────────────────────────────────
// Kept on the device, so it survives a reload or Android closing the app in the background.
const CART_KEY = 'feschtkaessle_cart_v1';

interface Draft {
  eventId: string;
  // Item id → quantity.
  cart: Record<string, number>;
  received: string;
}

function save(draft: Draft): void {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(draft));
  } catch (e) {
    // Only a convenience: the sale is on screen, and recording it reports storage problems.
    console.error('Failed to save the running sale:', e);
  }
}

// null: nothing stored for this event, or not readable.
function load(eventId: string): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(CART_KEY) ?? 'null') as Partial<Draft> | null;
    if (draft?.eventId !== eventId || !draft.cart || typeof draft.received !== 'string') return null;
    const entries = Object.entries(draft.cart).filter(([, quantity]) => Number.isInteger(quantity) && quantity > 0);
    return { eventId, cart: Object.fromEntries(entries), received: draft.received };
  } catch {
    return null;
  }
}

export const Cart = { load, save };
