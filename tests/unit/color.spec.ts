import { expect, test } from '@playwright/test';
import { Color } from '../../assets/ts/shared/color';

test('text on every item color has a contrast of at least 4.5:1', () => {
  for (let step = 0; step <= 0xffffff; step += 4099) {
    const background = `#${step.toString(16).padStart(6, '0')}`;
    const [a, b] = [background, Color.textColorOn(background)].map((color) => (Color.luminance(color) ?? 0) + 0.05);
    expect(Math.max(a, b) / Math.min(a, b), background).toBeGreaterThanOrEqual(4.5);
  }
});

test('an unknown color gets black text', () => {
  expect(Color.textColorOn('red')).toBe('#000000');
});
