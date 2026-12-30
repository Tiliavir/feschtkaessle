// ─── Light / dark ─────────────────────────────────────────────────────────────
// Without a choice the system decides (CSS). A choice is stored and set as `data-theme` on
// <html>; layouts/partials/head.html does the same before the first paint of every page.
const THEME_KEY = 'feschtkaessle_theme_v1';

// Radio buttons `name="theme"` in the settings; value "" follows the system.
function bind(): void {
  const current = document.documentElement.dataset.theme ?? '';
  document.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach((input) => {
    input.checked = input.value === current;
    input.addEventListener('change', () => choose(input.value));
  });
}

function choose(theme: string): void {
  if (theme === '') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try {
    if (theme === '') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch (e) {
    // Visible at once, just not remembered.
    console.error('Failed to save the theme:', e);
  }
}

export const Theme = { bind };
