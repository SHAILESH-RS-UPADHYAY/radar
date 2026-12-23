// WCAG 2 contrast of two #rrggbb colours, for the tests that read shades out of the stylesheets.

/** Relative luminance, 0 (black) to 1 (white). */
export const light = (hex: string) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return sum + weight * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0);

export const contrast = (a: string, b: string) => {
  const [dark, bright] = [light(a), light(b)].sort((x, y) => x - y);
  return (bright + 0.05) / (dark + 0.05);
};

/** `top` laid over `under` at `share` (0 to 1), the way color-mix(in srgb) and an alpha fill come out. */
export const mix = (top: string, share: number, under: string) =>
  '#' +
  [1, 3, 5]
    .map((i) =>
      Math.round(parseInt(top.slice(i, i + 2), 16) * share + parseInt(under.slice(i, i + 2), 16) * (1 - share)),
    )
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');
