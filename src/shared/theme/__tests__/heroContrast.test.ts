import { palettes } from '../palette';

type Rgb = [number, number, number];
const hex = (value: string): Rgb => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16)) as Rgb;

/** Paints a hex or rgba() colour on an opaque one. */
function over(colour: string, base: Rgb): Rgb {
  if (colour.startsWith('#')) return hex(colour);
  const [r, g, b, a] = colour.match(/[\d.]+/g)!.map(Number);
  return [r, g, b].map((channel, index) => channel * a + base[index] * (1 - a)) as Rgb;
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

describe.each(['light', 'dark'] as const)('rest timer on the %s theme', (mode) => {
  const palette = palettes[mode];
  const bar = hex(palette.hero);

  it.each(['heroText', 'heroAlert', 'heroTextMuted'] as const)('%s is readable on the bar', (key) => {
    expect(contrast(over(palette[key], bar), bar)).toBeGreaterThanOrEqual(4.5);
  });

  it('button labels are readable on their fill', () => {
    expect(contrast(hex(palette.heroText), over(palette.heroOverlay, bar))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(bar, hex(palette.heroText))).toBeGreaterThanOrEqual(4.5);
  });

  it('the bar stands out from the footer', () => {
    expect(contrast(hex(palette.accent), hex(palette.workoutFooter))).toBeGreaterThanOrEqual(3);
  });
});
