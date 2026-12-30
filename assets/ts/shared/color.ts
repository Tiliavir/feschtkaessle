// ─── Text color on a free background color ────────────────────────────────────
// Relative luminance per WCAG 2; null for anything but #rrggbb.
function luminance(hex: string): number | null {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Black or white, whichever contrasts more: at least 4.5:1 on every color.
function textColorOn(background: string): string {
  const value = luminance(background);
  if (value === null) return '#000000';
  return (value + 0.05) / 0.05 >= 1.05 / (value + 0.05) ? '#000000' : '#ffffff';
}

export const Color = { luminance, textColorOn };
