'use client';

// The radar dial turns in the browser tab. Chrome shows an SVG favicon but plays none of its motion, so the tab gets
// pictures: ten a second, drawn from the dial's own file. After one turn every picture is known and nothing is drawn
// any more.

import { useEffect } from 'react';

const TURN_MS = 3200;
const FRAME_MS = 100;
const FRAMES = TURN_MS / FRAME_MS;
const SIZE = 32;
// A tab strip to look at (no phone, no installed app) and no wish for less motion.
const ALLOWED = '(prefers-reduced-motion: no-preference) and (any-pointer: fine) and (display-mode: browser)';

type Listens = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/**
 * Calls `tick` every `ms` while the page is on screen and `allowed` holds, and `rest` each time that ends. Returns the
 * clean-up.
 */
export function whileWatched(
  page: Listens & { hidden: boolean },
  allowed: Listens & { matches: boolean },
  ms: number,
  tick: () => void,
  rest: () => void,
): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const set = (run: boolean) => {
    if (run === !!timer) return;
    if (run) timer = setInterval(tick, ms);
    else {
      clearInterval(timer);
      timer = undefined;
      rest();
    }
  };
  const look = () => set(!page.hidden && allowed.matches);
  page.addEventListener('visibilitychange', look);
  allowed.addEventListener('change', look);
  look();
  return () => {
    page.removeEventListener('visibilitychange', look);
    allowed.removeEventListener('change', look);
    set(false);
  };
}

/** The dial in the order it is painted: the still parts under the beam, the beam at north, the job dot, the hub. */
async function layers(): Promise<HTMLImageElement[]> {
  const text = await (await fetch('/brand/radar-dial.svg')).text();
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  svg.setAttribute('width', String(SIZE));
  svg.setAttribute('height', String(SIZE));
  svg.querySelector('#beam')!.removeAttribute('transform');
  const at = (id: string) => [...svg.children].findIndex((el) => el.id === id);
  const [beam, job] = [at('beam'), at('job')];
  const part = async (from: number, to: number) => {
    const copy = svg.cloneNode(true) as Element;
    // The first child holds the gradients: every part needs them.
    [...copy.children].forEach((el, i) => i > 0 && (i < from || i >= to) && el.remove());
    const img = new Image(SIZE, SIZE);
    img.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
    await img.decode();
    return img;
  };
  return Promise.all([part(1, beam), part(beam, job), part(job, job + 1), part(job + 1, Infinity)]);
}

/** One picture of the turn, as a data address. The beam meets the dot 0.34 s in: it lights up, sends a ring, and fades. */
function draw(canvas: HTMLCanvasElement, [under, beam, job, hub]: HTMLImageElement[], i: number): string {
  const c = canvas.getContext('2d')!;
  const since = ((i * FRAME_MS - 340 + TURN_MS) % TURN_MS) / TURN_MS;
  c.clearRect(0, 0, SIZE, SIZE);
  c.drawImage(under, 0, 0, SIZE, SIZE);
  c.save();
  c.translate(SIZE / 2, SIZE / 2);
  c.rotate((i / FRAMES) * 2 * Math.PI);
  c.drawImage(beam, -SIZE / 2, -SIZE / 2, SIZE, SIZE);
  c.restore();
  const unit = SIZE / 24;
  if (since < 0.4) {
    const out = 1 - (1 - since / 0.4) ** 2;
    c.strokeStyle = `rgb(250 204 21 / ${0.9 * (1 - out)})`;
    c.lineWidth = 0.5 * unit * (1 + 2.2 * out);
    c.beginPath();
    c.arc(15.8 * unit, 7.2 * unit, 1.1 * unit * (1 + 2.2 * out), 0, 2 * Math.PI);
    c.stroke();
  }
  c.globalAlpha = 0.35 + 0.65 * Math.max(0, 1 - since / 0.7) ** 2;
  c.drawImage(job, 0, 0, SIZE, SIZE);
  c.globalAlpha = 1;
  c.drawImage(hub, 0, 0, SIZE, SIZE);
  return canvas.toDataURL('image/png');
}

/** The page's icon links: one shows the pictures, the others are out of use until `back` puts all of them back. */
function iconLinks() {
  const was = new Map<HTMLLinkElement, [rel: string, type: string, sizes: string, href: string]>();
  const live = () => document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"]');
  let shown: HTMLLinkElement | undefined;
  return {
    show(href: string) {
      if (!shown?.isConnected) shown = undefined;
      // Next writes new links on a navigation, so they are looked for each time.
      for (const l of live()) {
        if (l === shown) continue;
        was.set(l, [l.rel, l.type, l.getAttribute('sizes') || '', l.getAttribute('href') || '']);
        if (shown) l.rel = 'icon-at-rest';
        else {
          shown = l;
          l.type = 'image/png';
          l.setAttribute('sizes', `${SIZE}x${SIZE}`);
        }
      }
      if (shown) shown.href = href;
    },
    back() {
      for (const [l, [rel, type, sizes, href]] of was)
        Object.entries({ type, sizes, href, rel }).forEach(([k, v]) => l.setAttribute(k, v));
      was.clear();
      shown = undefined;
    },
  };
}

/** Rendered once, from the root layout. */
export function LiveFavicon() {
  useEffect(() => {
    const links = iconLinks();
    const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
    const pictures: string[] = [];
    let parts: HTMLImageElement[] | undefined;
    let asked = false;
    let i = 0;
    const tick = () => {
      if (parts) links.show((pictures[i % FRAMES] ??= draw(canvas, parts, i % FRAMES)));
      // The still icon stays if the dial cannot be read.
      else if (!asked)
        void layers().then(
          (p) => (parts = p),
          () => {},
        );
      asked = true;
      i++;
    };
    return whileWatched(document, matchMedia(ALLOWED), FRAME_MS, tick, links.back);
  }, []);
  return null;
}
