// Renders a tailored resume as a clean, single-column, ATS-readable PDF (real text, standard fonts).

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { TailoredResume } from '@/lib/ai/tailor';

const PAGE = { width: 595.28, height: 841.89 }; // A4
const MARGIN = { x: 50, top: 48, bottom: 48 };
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

const ACCENT = rgb(0.09, 0.27, 0.55); // one quiet navy: headings, name, links

/** One page when it fits: the type shrinks a step at a time (never under 85%) before a second page starts. */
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

export async function renderResumePdf(resume: TailoredResume): Promise<Uint8Array> {
  let doc = await draw(resume, 1);
  for (const k of [0.94, 0.89, 0.85]) {
    if (doc.getPageCount() === 1) break;
    doc = await draw(resume, k);
  }
  return doc.save();
}

async function draw(resume: TailoredResume, k: number): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  doc.setTitle(pdfSafe(resume.name + ' - Resume'));
  doc.setAuthor(pdfSafe(resume.name));
  doc.setCreator('RADAR');

  const BODY = 9.5 * k;
  const LH = 1.32;
  const contentWidth = PAGE.width - MARGIN.x * 2;
  let page: PDFPage = doc.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - MARGIN.top;

  const ensure = (height: number) => {
    if (y - height >= MARGIN.bottom) return;
    page = doc.addPage([PAGE.width, PAGE.height]);
    y = PAGE.height - MARGIN.top;
  };
  const text = (s: string, x: number, size: number, font = regular, color = INK) =>
    page.drawText(s, { x, y, size, font, color });

  const paragraph = (
    raw: string,
    opts: { size?: number; font?: PDFFont; color?: typeof INK; center?: boolean } = {},
  ) => {
    const { size = BODY, font = regular, color = INK, center = false } = opts;
    for (const line of wrap(pdfSafe(raw), font, size, contentWidth)) {
      ensure(size * LH);
      y -= size * LH;
      const x = center ? (PAGE.width - font.widthOfTextAtSize(line, size)) / 2 : MARGIN.x;
      text(line, x, size, font, color);
    }
  };
  /** "Label: rest" with the label bold, wrapped as one paragraph (skills). */
  const labelled = (label: string, rest: string) => {
    const head = pdfSafe(label) + ': ';
    const indent = bold.widthOfTextAtSize(head, BODY);
    wrap(pdfSafe(rest), regular, BODY, contentWidth - indent).forEach((line, i) => {
      ensure(BODY * LH);
      y -= BODY * LH;
      if (i === 0) text(head, MARGIN.x, BODY, bold);
      text(line, MARGIN.x + indent, BODY);
    });
  };
  const bullet = (raw: string) => {
    wrap(pdfSafe(raw), regular, BODY, contentWidth - 12).forEach((line, i) => {
      ensure(BODY * LH);
      y -= BODY * LH;
      if (i === 0) text('•', MARGIN.x + 3, BODY, bold, ACCENT);
      text(line, MARGIN.x + 12, BODY);
    });
  };
  const heading = (label: string) => {
    ensure(30 * k);
    y -= 15 * k;
    text(pdfSafe(label.toUpperCase()), MARGIN.x, 10.5 * k, bold, ACCENT);
    y -= 4.5 * k;
    page.drawLine({ start: { x: MARGIN.x, y }, end: { x: PAGE.width - MARGIN.x, y }, thickness: 0.8, color: ACCENT });
    y -= 1.5 * k;
  };
  /** Bold title, a muted second part after it, and dates right-aligned on the same line. */
  const entry = (title: string, sub: string, right: string) => {
    const size = 10 * k;
    const r = pdfSafe(right);
    const rw = r ? italic.widthOfTextAtSize(r, 9 * k) : 0;
    const t = pdfSafe(title);
    const s = sub ? '  |  ' + pdfSafe(sub) : '';
    ensure(size * 1.6);
    y -= size * 1.55;
    if (r) text(r, PAGE.width - MARGIN.x - rw, 9 * k, italic, MUTED);
    const room = contentWidth - rw - 12;
    if (bold.widthOfTextAtSize(t, size) + regular.widthOfTextAtSize(s, size) <= room) {
      text(t, MARGIN.x, size, bold);
      if (s) text(s, MARGIN.x + bold.widthOfTextAtSize(t, size), size, regular, MUTED);
    } else {
      const lines = wrap(t + s, bold, size, room);
      text(lines[0], MARGIN.x, size, bold);
      for (const l of lines.slice(1)) {
        y -= size * LH;
        text(l, MARGIN.x, size, bold);
      }
    }
  };

  // Header: centred name, headline, contact line.
  y -= 22 * k;
  const name = pdfSafe(resume.name);
  text(name, (PAGE.width - bold.widthOfTextAtSize(name, 21 * k)) / 2, 21 * k, bold, ACCENT);
  y -= 4 * k;
  if (resume.headline) paragraph(resume.headline, { size: 10.5 * k, color: INK, center: true });
  if (resume.contact.length) paragraph(resume.contact.join('  •  '), { size: 8.8 * k, color: MUTED, center: true });

  if (resume.summary) {
    heading('Summary');
    paragraph(resume.summary);
  }
  if (resume.skills.length) {
    heading('Skills');
    for (const g of resume.skills) labelled(g.group, g.items.join(', '));
  }
  if (resume.experience.length) {
    heading('Experience');
    for (const e of resume.experience) {
      entry(e.title, [e.company, e.location].filter(Boolean).join(', '), e.dates);
      e.bullets.forEach(bullet);
    }
  }
  if (resume.projects.length) {
    heading('Projects');
    for (const p of resume.projects) {
      entry(p.name, p.stack, p.link);
      p.bullets.forEach(bullet);
    }
  }
  if (resume.education.length) {
    heading('Education');
    for (const e of resume.education) {
      entry(e.degree, e.school, e.dates);
      if (e.details) paragraph(e.details, { size: 9 * k, color: MUTED });
    }
  }
  for (const extra of resume.extras) {
    if (!extra.items.length) continue;
    heading(extra.heading);
    extra.items.forEach(bullet);
  }
  return doc;
}
