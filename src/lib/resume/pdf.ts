// Renders resumes and cover letters as PDFs. The resume looks like the owner's LaTeX resume (shailesh_upadhyay.tex):
// Lato, one green accent, hairline section rules, icons and clickable links, justified text. For ATS parsers every
// word is real text followed by a real space, nothing is a ligature, and icons are drawings, so they never turn
// into stray characters.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFString, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import type { TailoredResume } from '@/lib/ai/tailor';

const PAGE = { width: 595.28, height: 841.89 }; // A4
const INK = rgb(0.08, 0.08, 0.08);
const MUTED = rgb(0.38, 0.38, 0.38);

// Characters outside WinAnsi (what the standard PDF fonts can encode) that have a sensible stand-in.
const SWAPS: Record<string, string> = { '₹': 'INR ', '→': '->', '←': '<-', '✓': '', '✔': '', '★': '*' };
const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

/** Keep only what the standard fonts can draw, so a stray emoji or symbol never breaks the render. */
export function pdfSafe(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFKC')) {
    const c = SWAPS[ch] ?? ch;
    for (const d of c) {
      const code = d.charCodeAt(0);
      if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WIN_ANSI_EXTRA.has(d)) out += d;
      else if (d === '\t' || d === '\n') out += ' ';
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Greedy word wrap by measured width; words longer than a line are broken by character. */
export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width;
  for (const word of text.split(' ').filter(Boolean)) {
    const next = line ? line + ' ' + word : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    if (fits(word)) {
      line = word;
      continue;
    }
    line = '';
    for (const ch of word) {
      if (!fits(line + ch)) {
        lines.push(line);
        line = '';
      }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** A cover letter as a one-column A4 PDF: name, one contact line, then the letter's paragraphs. */
export async function renderLetterPdf(name: string, contact: string[], letter: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(pdfSafe(name + ' - Cover Letter'));
  doc.setAuthor(pdfSafe(name));
  doc.setCreator('RADAR');
  const x = 64;
  const width = PAGE.width - x * 2;
  let page = doc.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - 64;
  const line = (s: string, size: number, font = regular, color = INK) => {
    if (y - size * 1.5 < 56) {
      page = doc.addPage([PAGE.width, PAGE.height]);
      y = PAGE.height - 64;
    }
    y -= size * 1.5;
    page.drawText(s, { x, y, size, font, color });
  };
  line(pdfSafe(name), 18, bold);
  for (const l of wrap(pdfSafe(contact.filter(Boolean).join('  |  ')), regular, 9, width)) line(l, 9, regular, MUTED);
  y -= 18;
  for (const para of letter.split(/\n\s*\n/)) {
    // A sign-off keeps its own lines ("Thank you for your time," then the name).
    for (const part of para.split('\n')) for (const l of wrap(pdfSafe(part), regular, 11, width)) line(l, 11);
    y -= 9;
  }
  return doc.save();
}

// ---- resume ----------------------------------------------------------------------------------------------------
// Every length is the .tex's: TeX points (72.27 to the inch) turned into PDF points, margins in inches.
const PT = 72 / 72.27;
const EDGE = { x: 0.6 * 72, top: 0.45 * 72, bottom: 0.42 * 72 };
const TEXT_W = PAGE.width - 2 * EDGE.x;
const hex = (h: string) =>
  rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
const C = { accent: hex('047857'), ink: hex('111827'), muted: hex('4B5563'), hair: hex('C3CEC8') };
// Sizes in pt. Every \fontsize in the .tex sits in a group that closes before \par, so TeX spaces all lines by the
// body's 11.3pt leading.
const SIZE = { body: 9.05, small: 8.45, name: 24, headline: 10.2, heading: 9.6 };
const LEAD = 11.3;
// Lato's interword glue in TeX (its .tfm): 0.256em, stretching by 0.128em and shrinking by 0.0853em.
const GLUE = { space: 0.256, stretch: 0.128, shrink: 0.0853 };

// Font Awesome Free 5 glyphs (fonts: SIL OFL 1.1, icons: CC BY 4.0, fontawesome.com), the ones the LaTeX resume
// uses. Paths are in a 1000-unit em, y down from the ascent line, so the baseline sits at y = 875.
const ICONS = {
  envelope: {
    w: 1000,
    d: 'M981 373C937 407 879 450 680 595C640 624 570 689 500 688C431 688 361 625 320 595C121 450 63 407 19 373C11 367 0 372 0 382L0 781C0 833 42 875 94 875L906 875C958 875 1000 833 1000 781L1000 382C1000 372 989 367 981 373ZM500 625C545 626 610 568 643 544C902 356 922 340 982 293C993 284 1000 270 1000 256L1000 219C1000 167 958 125 906 125L94 125C42 125 0 167 0 219L0 256C0 270 7 284 18 293C78 340 98 356 357 544C390 568 455 626 500 625Z',
  },
  phone: {
    w: 1000,
    d: 'M964 48L761 1C739 -4 716 7 707 28L613 247C605 266 611 289 627 302L745 399C675 549 552 673 399 745L302 626C289 610 266 605 247 613L29 707C8 716 -4 739 1 761L48 964C53 985 72 1000 94 1000C594 1000 1000 595 1000 94C1000 72 985 53 964 48Z',
  },
  marker: {
    w: 750,
    d: 'M336 980C355 1007 395 1007 414 980C698 569 750 526 750 375C750 168 582 0 375 0C168 0 0 168 0 375C0 526 52 569 336 980ZM375 531C289 531 219 461 219 375C219 289 289 219 375 219C461 219 531 289 531 375C531 461 461 531 375 531Z',
  },
  globe: {
    w: 968,
    d: 'M657 313C629 139 562 16 484 16C406 16 340 139 312 313ZM297 500C297 543 299 585 303 625L665 625C669 585 672 543 672 500C672 457 669 415 665 375L303 375C299 415 297 457 297 500ZM931 313C875 180 762 77 622 36C670 102 703 202 720 313ZM346 36C207 77 94 180 38 313L249 313C266 202 298 102 346 36ZM952 375L728 375C732 416 734 458 734 500C734 542 732 584 728 625L952 625C963 585 969 543 969 500C969 457 963 415 952 375ZM234 500C234 458 237 416 241 375L17 375C6 415 0 457 0 500C0 543 6 585 17 625L241 625C237 584 234 542 234 500ZM312 687C340 861 406 984 484 984C562 984 629 861 657 687ZM623 964C762 923 875 820 931 687L720 687C703 798 671 898 623 964ZM38 687C94 820 206 923 346 964C298 898 266 798 249 687Z',
  },
  link: {
    w: 1000,
    d: 'M844 625L781 625C764 625 750 639 750 656L750 875L125 875L125 250L406 250C423 250 438 236 438 219L438 156C438 139 423 125 406 125L94 125C42 125 0 167 0 219L0 906C0 958 42 1000 94 1000L781 1000C833 1000 875 958 875 906L875 656C875 639 861 625 844 625ZM953 0L703 0C661 0 641 51 670 80L740 150L264 626C255 634 250 646 250 659C250 672 255 684 264 692L308 736C316 745 328 750 341 750C354 750 366 745 374 736L850 260L920 330C949 359 1000 339 1000 297L1000 47C1000 21 979 0 953 0Z',
  },
  github: {
    w: 968,
    d: 'M324 776C324 772 319 768 313 769C307 769 303 772 303 776C303 780 308 784 314 783C320 783 324 780 324 776ZM263 767C262 771 266 776 272 777C277 779 283 777 284 773C285 769 281 765 275 763C270 762 264 763 263 767ZM350 764C344 765 340 770 341 774C342 778 346 780 352 779C358 778 362 774 361 770C360 766 356 763 350 764ZM478 16C207 16 0 221 0 492C0 709 136 894 331 959C356 963 365 949 365 936C365 924 364 857 364 816C364 816 228 845 199 758C199 758 177 701 145 686C145 686 100 655 148 656C148 656 196 660 223 706C266 781 337 760 365 747C369 716 383 694 397 681C288 669 177 654 177 466C177 412 192 385 223 351C218 338 202 286 229 218C270 205 363 271 363 271C402 260 444 254 486 254C528 254 570 260 609 271C609 271 702 205 743 218C770 286 753 338 748 351C779 386 799 412 799 466C799 654 684 669 575 681C593 696 608 726 608 772C608 838 607 919 607 935C607 948 616 963 641 959C836 894 969 709 969 492C969 221 749 16 478 16ZM190 689C187 691 188 695 191 699C194 702 198 704 201 701C204 699 203 695 200 691C197 688 193 686 190 689ZM169 673C168 676 169 679 173 681C176 683 181 683 182 680C183 677 181 674 177 672C173 671 170 671 169 673ZM232 743C229 746 231 751 235 755C239 759 244 760 247 757C250 754 249 749 245 745C241 741 235 740 232 743ZM210 714C207 716 207 722 210 726C213 730 218 732 221 730C224 727 224 722 221 718C218 714 213 711 210 714Z',
  },
  linkedin: {
    w: 875,
    d: 'M812 63L62 63C28 63 0 91 0 126L0 874C0 909 28 937 62 937L812 937C846 937 875 909 875 874L875 126C875 91 846 63 812 63ZM264 813L135 813L135 395L265 395L265 813ZM200 338C158 338 124 304 124 263C124 222 158 187 200 187C241 187 275 222 275 263C275 305 242 338 200 338ZM751 813L621 813L621 609C621 561 620 499 554 499C486 499 476 552 476 606L476 813L346 813L346 395L470 395L470 452L472 452C489 419 532 385 595 385C726 385 751 472 751 584Z',
  },
} as const;
type Icon = keyof typeof ICONS;
type Kerner = ReturnType<typeof fontkit.create>;
interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  has: Set<number>;
  /** The same faces read by fontkit, for widths with kerning (see toWords). */
  kerned: [Kerner, Kerner];
}
interface Piece {
  text: string;
  bold: boolean;
  color: RGB;
}
interface Word {
  pieces: Piece[];
  /** Width as drawn: no kerning, so a parser never sees a word split at a kern ("PyT orch"). */
  width: number;
  /** Width with kerning, as TeX measures it: line breaks use this, so they fall where the LaTeX resume's do. */
  fit: number;
}

const FONT_DIR = path.join(process.cwd(), 'src/lib/resume/fonts');
let latoFiles: Promise<Buffer[]> | undefined;

/** Lato without ligatures: a parser reads "fi" as one odd character, so "workflows" stops matching. */
async function embedLato(doc: PDFDocument, subset = true): Promise<Fonts> {
  latoFiles ??= Promise.all(['Lato-Regular.ttf', 'Lato-Bold.ttf'].map((f) => readFile(path.join(FONT_DIR, f))));
  const [r, b] = await latoFiles;
  doc.registerFontkit(fontkit);
  const features = { liga: false, clig: false, kern: false };
  const regular = await doc.embedFont(r, { subset, features });
  const bold = await doc.embedFont(b, { subset, features });
  return { regular, bold, has: new Set(regular.getCharacterSet()), kerned: [fontkit.create(r), fontkit.create(b)] };
}

const face = (f: Fonts, bold: boolean) => (bold ? f.bold : f.regular);

/** Only characters Lato can draw; line breaks and tabs become spaces. */
const latoSafe = (f: Fonts, text: string) =>
  [...text.normalize('NFKC')]
    .map((ch) => (/\s/.test(ch) ? ' ' : f.has.has(ch.codePointAt(0)!) ? ch : (SWAPS[ch] ?? '')))
    .join('')
    .replace(/ {2,}/g, ' ')
    .trim();

/** Text with **bold** runs as words; one word can mix runs ("**AgentHub**,"). */
function toWords(f: Fonts, text: string, size: number, color: RGB = C.ink, bold = false): Word[] {
  const words: Word[] = [];
  let pieces: Piece[] = [];
  const flush = () => {
    if (!pieces.length) return;
    const kern = (p: Piece) => {
      const font = f.kerned[p.bold ? 1 : 0];
      return (font.layout(p.text, { kern: true, liga: false }).advanceWidth / font.unitsPerEm) * size;
    };
    words.push({
      pieces,
      width: pieces.reduce((w, p) => w + face(f, p.bold).widthOfTextAtSize(p.text, size), 0),
      fit: pieces.reduce((w, p) => w + kern(p), 0),
    });
    pieces = [];
  };
  latoSafe(f, text)
    .split('**')
    .forEach((run, i) =>
      run.split(' ').forEach((w, j) => {
        if (j) flush();
        if (w) pieces.push({ text: w, bold: bold || i % 2 === 1, color });
      }),
    );
  flush();
  return words;
}

/**
 * TeX's line breaking without hyphenation (Knuth and Plass): the breaks with the least total demerits, trying
 * lines no worse than \pretolerance (100) first, then \tolerance (200), then anything.
 */
function breakLines(words: Word[], width: number, size: number): Word[][] {
  const n = words.length;
  const [space, stretch, shrink] = [GLUE.space * size, GLUE.stretch * size, GLUE.shrink * size];
  for (const tolerance of [100, 200, Infinity]) {
    const best = [0, ...Array<number>(n).fill(Infinity)];
    const from = Array<number>(n + 1).fill(0);
    for (let i = 0; i < n; i++) {
      if (best[i] === Infinity) continue;
      let used = 0;
      for (let j = i + 1; j <= n; j++) {
        used += words[j - 1].fit;
        const gaps = j - i - 1;
        const natural = used + gaps * space;
        let bad: number;
        if (natural > width) {
          const ratio = gaps ? (natural - width) / (gaps * shrink) : Infinity;
          if (ratio > 1 && gaps) break;
          bad = gaps ? 100 * ratio ** 3 : 10000; // one word wider than the line: allowed only as a last resort
        } else if (j === n)
          bad = 0; // the last line is set ragged
        else bad = gaps ? Math.min(10000, 100 * ((width - natural) / (gaps * stretch)) ** 3) : 10000;
        if (bad <= tolerance && best[i] + (10 + bad) ** 2 < best[j]) {
          best[j] = best[i] + (10 + bad) ** 2;
          from[j] = i;
        }
        if (natural > width) break;
      }
    }
    if (best[n] === Infinity) continue;
    const lines: Word[][] = [];
    for (let j = n; j > 0; j = from[j]) lines.unshift(words.slice(from[j], j));
    return lines;
  }
  return [words];
}

/** What a contact line shows: an icon, the text, and where it links. */
function contactOf(c: string): { icon: Icon; text: string; url: string } {
  const text = c.trim().replace(/^https?:\/\//, '');
  if (/@/.test(text)) return { icon: 'envelope', text, url: 'mailto:' + text };
  if (/^\+?[\d\s().-]{7,}$/.test(text)) return { icon: 'phone', text, url: 'tel:' + text.replace(/[^\d+]/g, '') };
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text))
    return {
      icon: /github\.com/i.test(text) ? 'github' : /linkedin\.com/i.test(text) ? 'linkedin' : 'globe',
      text,
      url: 'https://' + text,
    };
  return { icon: 'marker', text, url: '' };
}

type Entry = TailoredResume['experience'][number] | TailoredResume['projects'][number];
const linksOf = (e: Entry) =>
  e.links?.length ? e.links : 'link' in e && e.link ? [{ label: e.link.replace(/^https?:\/\//, ''), url: e.link }] : [];

interface Part {
  t: string;
  color?: RGB;
  bold?: boolean;
  /** Space after this part; TeX's interword space when left out. */
  gap?: number;
}

/**
 * Lays the resume out at scale k (1 = the sizes in the .tex). With a document it draws; without one it only
 * measures, so the one-page check and the drawing never disagree. Returns the page count and how many lines each
 * part took (H, S, K1, E1.2, P3.1).
 */
function layout(r: TailoredResume, f: Fonts, k: number, doc?: PDFDocument) {
  const pt = (v: number) => v * PT * k;
  const lines: Record<string, number> = {};
  let page: PDFPage | undefined = doc?.addPage([PAGE.width, PAGE.height]);
  let pages = 1;
  let y = EDGE.top; // from the top of the page: the baseline of the last line
  let pending = 0; // vertical space asked for before the next line
  const gap = (v: number) => (pending += pt(v));
  /** Moves down to the next baseline and returns it in pdf-lib's terms (from the bottom of the page). */
  const next = (lead = LEAD) => {
    y += pending + pt(lead);
    pending = 0;
    if (y > PAGE.height - EDGE.bottom) {
      pages += 1;
      y = EDGE.top + pt(LEAD);
      if (doc) page = doc.addPage([PAGE.width, PAGE.height]);
    }
    return PAGE.height - y;
  };
  const space = (size: number) => GLUE.space * size;
  /**
   * Words from x. A justified line is spread over `fill`; a paragraph's last line keeps natural spaces unless it has
   * to shrink to fit. A real space follows each word that has a next one, for parsers.
   */
  const draw = (line: Word[], x: number, py: number, size: number, fill = 0, last = true, tail = false) => {
    const total = line.reduce((t, w) => t + w.width, 0);
    const natural = total + (line.length - 1) * space(size);
    const even =
      fill && line.length > 1 && (!last || natural > fill) ? (fill - total) / (line.length - 1) : space(size);
    let cx = x;
    line.forEach((w, i) => {
      w.pieces.forEach((p, j) => {
        const more = j === w.pieces.length - 1 && (i < line.length - 1 || tail) ? ' ' : '';
        page?.drawText(p.text + more, { x: cx, y: py, size, font: face(f, p.bold), color: p.color });
        cx += face(f, p.bold).widthOfTextAtSize(p.text, size);
      });
      if (i < line.length - 1) cx += even;
    });
    return cx - x;
  };
  const measure = (t: string, size: number, bold = false) => {
    const ws = toWords(f, t, size, C.ink, bold);
    return ws.reduce((w, x) => w + x.width, 0) + Math.max(0, ws.length - 1) * space(size);
  };
  const text = (t: string, x: number, py: number, size: number, bold = false, color = C.ink, tail = false) =>
    draw(toWords(f, t, size, color, bold), x, py, size, 0, true, tail);
  const row = (parts: Part[], x: number, py: number, size: number) =>
    parts.reduce((cx, p, i) => {
      const last = i === parts.length - 1;
      return cx + text(p.t, cx, py, size, p.bold, p.color, !last) + (last ? 0 : (p.gap ?? space(size)));
    }, x) - x;
  const rowWidth = (parts: Part[], size: number) =>
    parts.reduce((w, p, i) => w + measure(p.t, size, p.bold) + (i < parts.length - 1 ? (p.gap ?? space(size)) : 0), 0);
  const link = (url: string, x: number, py: number, w: number, size: number) => {
    if (!page || !doc || !url) return;
    const annot = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [x, py - size * 0.25, x + w, py + size * 0.85],
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
    });
    page.node.addAnnot(doc.context.register(annot));
  };
  /** A Font Awesome glyph at the current font size, in the accent colour; returns its advance. */
  const icon = (name: Icon, x: number, py: number, size: number) => {
    const scale = size / 1000;
    page?.drawSvgPath(ICONS[name].d, { x, y: py + 875 * scale, scale, color: C.accent });
    return ICONS[name].w * scale;
  };
  /** A justified paragraph, its last line ragged as TeX sets it. */
  const paragraph = (
    t: string,
    x: number,
    w: number,
    o: { id?: string; size?: number; color?: RGB; first?: (py: number) => void } = {},
  ) => {
    const size = pt(o.size ?? SIZE.body);
    const broken = breakLines(toWords(f, t, size, o.color), w, size);
    if (o.id) lines[o.id] = broken.length;
    broken.forEach((line, i) => {
      const py = next();
      if (i === 0) o.first?.(py);
      draw(line, x, py, size, w, i === broken.length - 1);
    });
  };
  const en = (size: number) => size * 0.5; // \enspace
  const right = (t: string, py: number, size: number, color = C.ink) =>
    text(t, PAGE.width - EDGE.x - measure(t, size), py, size, false, color);
  /** Links flush right: icon, a 0.38em kern, the label; 1em between links (\lnk, \lsep). */
  const linksRight = (list: { label: string; url: string }[], py: number) => {
    const size = pt(SIZE.small);
    const glyph = (url: string): Icon => (/github\.com/i.test(url) ? 'github' : 'link');
    const total = list.reduce(
      (w, l, i) => w + ICONS[glyph(l.url)].w * (size / 1000) + size * 0.38 + measure(l.label, size) + (i ? size : 0),
      0,
    );
    let x = PAGE.width - EDGE.x - total;
    list.forEach((l, i) => {
      if (i) x += size;
      const start = x;
      x += icon(glyph(l.url), x, py, size) + size * 0.38;
      x += text(l.label, x, py, size, false, C.ink, i < list.length - 1);
      link(l.url, start, py, x - start, size);
    });
  };
  /** Accent caps, then a hairline to the right margin (\sect). */
  const section = (title: string, after = 3.6) => {
    gap(7.4);
    const size = pt(SIZE.heading);
    const py = next();
    const t = title.toUpperCase();
    const x0 = EDGE.x + text(t, EDGE.x, py, size, true, C.accent) + pt(7);
    const ry = py + pt(3);
    page?.drawLine({
      start: { x: x0, y: ry },
      end: { x: PAGE.width - EDGE.x, y: ry },
      thickness: pt(0.5),
      color: C.hair,
    });
    gap(after);
  };
  const indent = pt(SIZE.body) * 1.05; // leftmargin 1.05em
  const bullets = (list: string[], id: string) =>
    list.forEach((b, j) => {
      if (j) gap(0.9);
      const size = pt(SIZE.body);
      const dot = face(f, false).widthOfTextAtSize('•', size);
      paragraph(b, EDGE.x + indent, TEXT_W - indent, {
        id: `${id}.${j + 1}`,
        first: (py) => text('•', EDGE.x + indent - size * 0.45 - dot, py, size, false, C.accent, true),
      });
    });

  // Header: name, headline, contact lines (personal, then web), all centred.
  const nameSize = pt(SIZE.name);
  y = EDGE.top + pt(18.09);
  text(r.name, (PAGE.width - measure(r.name, nameSize, true)) / 2, PAGE.height - y, nameSize, true);
  if (r.headline) {
    const size = pt(SIZE.headline);
    const parts: Part[] = r.headline
      .split(/\s+[·•|]\s+/)
      .flatMap((t, i) => [
        ...(i ? [{ t: '·', color: C.accent, gap: en(size) }] : []),
        { t, color: C.accent, gap: en(size) },
      ]);
    const w = rowWidth(parts, size);
    gap(16.35 - LEAD); // the name's descenders push the headline down: TeX falls back to \lineskip here
    if (w <= TEXT_W) {
      lines.H = 1;
      row(parts, (PAGE.width - w) / 2, next(), size);
    } else paragraph(r.headline, EDGE.x, TEXT_W, { id: 'H', size: SIZE.headline, color: C.accent });
  }
  const contacts = r.contact.filter((c) => c.trim()).map(contactOf);
  const web = (c: { icon: Icon }) => ['globe', 'github', 'linkedin'].includes(c.icon);
  [contacts.filter((c) => !web(c)), contacts.filter(web)]
    .filter((l) => l.length)
    .forEach((items, li) => {
      const size = pt(SIZE.small);
      const sep = size * 0.85; // \csep: 0.85em, a 0.5pt hairline, 0.85em
      const itemW = (c: (typeof items)[number]) => ICONS[c.icon].w * (size / 1000) + size * 0.4 + measure(c.text, size);
      const total = items.reduce((w, c, i) => w + itemW(c) + (i ? 2 * sep + pt(0.5) : 0), 0);
      gap(li ? 2 : 5.5);
      const py = next();
      let x = (PAGE.width - Math.min(total, TEXT_W)) / 2;
      items.forEach((c, i) => {
        if (i) {
          const ex = size * 0.5065;
          page?.drawLine({
            start: { x: x + sep, y: py - 0.35 * ex },
            end: { x: x + sep, y: py + 1.55 * ex },
            thickness: pt(0.5),
            color: C.hair,
          });
          x += 2 * sep + pt(0.5);
        }
        const start = x;
        x += icon(c.icon, x, py, size) + size * 0.4;
        x += text(c.text, x, py, size, false, C.ink, i < items.length - 1);
        link(c.url, start, py, x - start, size);
      });
    });
  gap(10 - 4); // the centre block's \topsep and \partopsep, then the .tex's \vspace{-4pt}

  if (r.summary) {
    section('Summary');
    paragraph(r.summary, EDGE.x, TEXT_W, { id: 'S' });
  }
  if (r.skills.length) {
    // A tabular hangs from its top: the first row sits \lineskip (1pt) and a strut (0.7 of the leading) down.
    section('Technical Skills', 3.6 + 1 + 0.7 * LEAD - LEAD);
    const size = pt(SIZE.body);
    const label = Math.max(...r.skills.map((g) => measure(g.group, size, true)));
    const x = EDGE.x + label + pt(12);
    r.skills.forEach((g, i) =>
      paragraph(g.items.join(', '), x, PAGE.width - EDGE.x - x, {
        id: 'K' + (i + 1),
        first: (py) => text(g.group, EDGE.x, py, size, true, C.ink, true),
      }),
    );
  }
  if (r.experience.length) {
    section('Experience');
    r.experience.forEach((e, i) => {
      gap(4.2);
      let py = next();
      text(e.title, EDGE.x, py, pt(SIZE.body), true, C.ink, true);
      right(e.dates, py, pt(SIZE.small), C.accent);
      gap(0.4);
      py = next();
      const size = pt(SIZE.small);
      const org = [e.company, e.location].filter(Boolean).join(', ');
      row(
        e.blurb
          ? [
              { t: org, gap: en(size) },
              { t: '·', color: C.muted, gap: en(size) },
              { t: e.blurb, color: C.muted },
            ]
          : [{ t: org }],
        EDGE.x,
        py,
        size,
      );
      linksRight(linksOf(e), py);
      gap(1.3);
      bullets(e.bullets, 'E' + (i + 1));
    });
  }
  if (r.projects.length) {
    section('Projects');
    r.projects.forEach((p, i) => {
      gap(4.2);
      let py = next();
      const size = pt(SIZE.body);
      row(
        p.blurb
          ? [{ t: p.name, bold: true, gap: en(size) }, { t: '·', color: C.muted, gap: en(size) }, { t: p.blurb }]
          : [{ t: p.name, bold: true }],
        EDGE.x,
        py,
        size,
      );
      linksRight(linksOf(p), py);
      if (p.stack) {
        gap(0.4);
        py = next();
        text(p.stack, EDGE.x, py, pt(SIZE.small), false, C.muted);
      }
      gap(1.3);
      bullets(p.bullets, 'P' + (i + 1));
    });
  }
  if (r.education.length) {
    section('Education');
    r.education.forEach((e, i) => {
      if (i) gap(4.2);
      let py = next();
      text(e.degree, EDGE.x, py, pt(SIZE.body), true, C.ink, true);
      if (e.dates) right(e.dates, py, pt(SIZE.small), C.accent);
      if (!e.school && !e.details) return;
      gap(0.4);
      py = next();
      const size = pt(SIZE.small);
      row(
        [
          ...(e.school ? [{ t: e.school, gap: en(size) }] : []),
          ...(e.school && e.details ? [{ t: '·', color: C.muted, gap: en(size) }] : []),
          ...(e.details ? [{ t: e.details, color: C.muted }] : []),
        ],
        EDGE.x,
        py,
        size,
      );
    });
  }
  for (const x of r.extras) {
    if (!x.items.length) continue;
    section(x.heading);
    bullets(x.items, 'X');
  }
  return { pages, lines };
}

/** The resume as a PDF: one page at the .tex sizes when it fits, else the type steps down (never under 88%). */
export async function renderResumePdf(resume: TailoredResume): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const f = await embedLato(doc);
  const k = [1, 0.97, 0.94, 0.91, 0.88].find((v) => layout(resume, f, v).pages === 1) ?? 0.88;
  layout(resume, f, k, doc);
  const name = latoSafe(f, resume.name);
  doc.setTitle(name + ' - ' + (latoSafe(f, resume.headline) || 'Resume'));
  doc.setAuthor(name);
  doc.setSubject(latoSafe(f, resume.headline) || 'Resume');
  doc.setKeywords(resume.skills.flatMap((g) => g.items).map((i) => latoSafe(f, i)));
  doc.setCreator('RADAR');
  doc.setProducer('RADAR');
  return doc.save();
}

/** How many lines a part of this resume takes (H, S, K1, E1.2, P3.1), measured exactly the way it is drawn. */
export async function lineCounter(r: TailoredResume): Promise<(id: string, text: string) => number> {
  const doc = await PDFDocument.create();
  const f = await embedLato(doc, false);
  const body = SIZE.body * PT;
  const headline = SIZE.headline * PT;
  const label = Math.max(
    0,
    ...r.skills.map((g) => toWords(f, g.group, body, C.ink, true).reduce((w, x) => w + x.width, 0)),
  );
  const widths: Record<string, number> = {
    S: TEXT_W,
    K: TEXT_W - label - 12 * PT,
    E: TEXT_W - body * 1.05,
    P: TEXT_W - body * 1.05,
  };
  return (id, text) => {
    if (id !== 'H') return breakLines(toWords(f, text, body), widths[id[0]] ?? TEXT_W, body).length;
    // The headline is one centred line, with an en space either side of each dot.
    const words = toWords(f, text, headline);
    const dots = words.filter((w) => /^[·•|]$/.test(w.pieces[0]?.text)).length;
    const wide =
      words.reduce((t, w) => t + w.width, 0) +
      (words.length - 1) * GLUE.space * headline +
      dots * 2 * (0.5 - GLUE.space) * headline;
    return wide <= TEXT_W ? 1 : breakLines(words, TEXT_W, headline).length;
  };
}
