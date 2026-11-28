// Applies the look (theme, accent colour, density, cover size and shape) to the page.
// The user's own choice wins, then the site default from the admin page, then the theme's own.

import type { Prefs, Site, Theme } from './server';

const THEMES = ['dark', 'light', 'retro'];
const media = window.matchMedia('(prefers-color-scheme: light)');

export interface Look {
  theme: Theme;
  accent: string;
  density: Prefs['density'];
  gridSize: Prefs['gridSize'];
  coverShape: Prefs['coverShape'];
}

let current: Look | null = null;

export function lookFrom(prefs: Partial<Prefs> | null, site: Site | null): Look {
  return {
    theme: (prefs?.theme || site?.branding.defaultTheme || 'dark') as Theme,
    accent: prefs?.accent || site?.branding.accent || '',
    density: prefs?.density ?? 'comfortable',
    gridSize: prefs?.gridSize ?? 'm',
    coverShape: prefs?.coverShape ?? 'square',
  };
}

export function applyLook(look: Look) {
  current = look;
  const b = document.body;
  const theme = look.theme === 'auto' ? (media.matches ? 'light' : 'dark') : look.theme;
  b.classList.remove(...THEMES, 'compact', 'covers-rounded', 'covers-record');
  b.classList.add(theme);
  if (look.density === 'compact') b.classList.add('compact');
  if (look.coverShape !== 'square') b.classList.add(`covers-${look.coverShape}`);
  b.style.setProperty('--grid-min', { s: '130px', m: '170px', l: '230px' }[look.gridSize]);
  for (const p of ['--accent', '--accent-2', '--accent-deep', '--accent-ink', '--label-ink']) b.style.removeProperty(p);
  if (/^#[0-9a-f]{6}$/i.test(look.accent)) {
    const rgb = hexToRgb(look.accent);
    b.style.setProperty('--accent', look.accent);
    b.style.setProperty('--accent-2', rgbToHex(mix(rgb, [255, 255, 255], 0.25)));
    b.style.setProperty('--accent-deep', rgbToHex(mix(rgb, [0, 0, 0], 0.35)));
    const ink = luminance(rgb) > 0.45 ? rgbToHex(mix(rgb, [0, 0, 0], 0.8)) : '#ffffff';
    b.style.setProperty('--accent-ink', ink);
    b.style.setProperty('--label-ink', ink);
  }
  const bg = getComputedStyle(b).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg || '#0f111a');
  try {
    localStorage.setItem('roam.look', JSON.stringify(look));
  } catch {
    /* private mode */
  }
}

media.addEventListener('change', () => current?.theme === 'auto' && applyLook(current));

// Avoid a flash of the wrong look before the server answers.
try {
  const saved = localStorage.getItem('roam.look');
  applyLook(saved ? (JSON.parse(saved) as Look) : lookFrom(null, null));
} catch {
  applyLook(lookFrom(null, null));
}

type RGB = [number, number, number];
function hexToRgb(h: string): RGB {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(c: RGB) {
  return '#' + c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
}
function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function luminance([r, g, b]: RGB) {
  const f = (v: number) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** Accent presets offered in Settings: the JPlay family plus a few. */
export const ACCENTS = [
  { name: 'Emerald (JPlay)', hex: '' },
  { name: 'Ocean', hex: '#3b82f6' },
  { name: 'Violet', hex: '#8b5cf6' },
  { name: 'Rose', hex: '#f43f5e' },
  { name: 'Amber', hex: '#f59e0b' },
  { name: 'Cyan', hex: '#06b6d4' },
  { name: 'Lime', hex: '#84cc16' },
  { name: 'Orange', hex: '#f97316' },
];
