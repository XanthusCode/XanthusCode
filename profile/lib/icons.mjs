// Logos from simple-icons; a simple line icon when simple-icons has no logo for the slug.
import * as simpleIcons from 'simple-icons';

const bySlug = new Map(Object.values(simpleIcons).filter((i) => i && i.slug).map((i) => [i.slug, i]));

// 24x24 stroke paths.
const LINE = {
  java: 'M5 10h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z M16 11h1.5a2.5 2.5 0 0 1 0 5H16 M8.5 2.5c-1 1.5 1 2.5 0 4.5 M12 2.5c-1 1.5 1 2.5 0 4.5 M4 21.5h14',
  vscode: 'M8 7l-5 5 5 5 M16 7l5 5-5 5 M14 4l-4 16',
  linkedin: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M8 10.5V17 M8 7.2v.1 M12 17v-6.5 M12 13.5a3 3 0 0 1 6 0V17',
  mail: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3.5 6.5l8.5 6 8.5-6',
  email: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3.5 6.5l8.5 6 8.5-6',
  instagram: 'M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z M12 8.2a3.8 3.8 0 1 0 0 7.6a3.8 3.8 0 1 0 0-7.6z M17.3 6.6v.1',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  web: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M3 12h18 M12 3c3 3.5 3 14.5 0 18 M12 3c-3 3.5-3 14.5 0 18',
  default: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z M10 9l-3 3 3 3 M14 9l3 3-3 3',
};

export function hasLogo(slug) {
  return bySlug.has(slug);
}

// An icon drawn in a size x size box at (x, y). Returns SVG markup with no transform on the outer element.
export function icon(slug, x, y, size, color) {
  const k = size / 24;
  const logo = bySlug.get(slug);
  if (logo) {
    return `<g transform="translate(${x} ${y}) scale(${k})"><path d="${logo.path}" fill="${color}"/></g>`;
  }
  const d = LINE[slug] ?? LINE.default;
  return `<g transform="translate(${x} ${y}) scale(${k})"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}
