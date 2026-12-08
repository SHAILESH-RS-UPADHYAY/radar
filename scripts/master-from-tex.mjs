// Reads a resume written with the owner's LaTeX template (\sect, \role, \proj, a tabularx skills table) into the
// master resume OVERCLOCK tailors from: every bullet, skill and link exactly as in the .tex, bold kept as **x**.
//
//   node scripts/master-from-tex.mjs resume.tex                 prints the JSON
//   node scripts/master-from-tex.mjs resume.tex --save <userId>  also stores it in user_profiles.master_resume
//
// Run it again after editing the .tex, so tailoring starts from the resume as it is now.
import { readFileSync } from 'node:fs';

const [file, flag, userId] = process.argv.slice(2);
if (!file) throw new Error('usage: node scripts/master-from-tex.mjs resume.tex [--save <userId>]');
const src = readFileSync(file, 'utf8')
  .split(/\r?\n/)
  .map((l) => l.replace(/(^|[^\\])%.*$/, '$1')) // comments
  .join('\n');
const body = src.slice(src.indexOf('\\begin{document}'), src.indexOf('\\end{document}'));

/** n brace groups starting at i (whitespace skipped), and the index after them. */
function args(s, i, n) {
  const out = [];
  for (let a = 0; a < n; a++) {
    while (/\s/.test(s[i])) i++;
    if (s[i] !== '{') throw new Error('expected { near: ' + s.slice(i, i + 40));
    let depth = 0;
    let j = i;
    for (; j < s.length; j++) {
      if (s[j] === '\\') j++;
      else if (s[j] === '{') depth++;
      else if (s[j] === '}' && --depth === 0) break;
    }
    out.push(s.slice(i + 1, j));
    i = j + 1;
  }
  return [out, i];
}

/** Replaces every \name{a}{b}.. (n groups) with fn(a, b, ..). */
function each(s, name, n, fn) {
  let out = '';
  let i = 0;
  for (let at = s.indexOf(name, i); at >= 0; at = s.indexOf(name, i)) {
    const [a, end] = args(s, at + name.length, n);
    out += s.slice(i, at) + fn(...a);
    i = end;
  }
  return out + s.slice(i);
}

const ACCENTS = { '"': '̈', "'": '́', '`': '̀', '^': '̂', '~': '̃' };
/** LaTeX → the text the PDF shows: TeX's quotes and dashes, accents, bold as **x**. */
function tex(s) {
  s = s.replace(/\\[vh]space\*?\{[^}]*\}/g, '');
  s = each(s, '\\textbf', 1, (x) => '**' + tex(x) + '**');
  s = each(s, '\\href', 2, (_, t) => t);
  return s
    .replace(/\\([~"'`^])\{?([A-Za-z])\}?/g, (_, a, c) => (c + ACCENTS[a]).normalize('NFC'))
    .replace(/\\(?:tsep)\b\s*/g, ' · ')
    .replace(/\\([%&$#_])/g, '$1')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/``/g, '“')
    .replace(/''/g, '”')
    .replace(/`/g, '‘')
    .replace(/'/g, '’')
    .replace(/~/g, ' ')
    .replace(/\\[a-zA-Z]+\*?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const links = (s) => {
  const out = [];
  each(s, '\\lnk', 3, (_, url, label) => out.push({ label: tex(label), url }) || '');
  return out;
};
const itemsOf = (s) =>
  s
    .slice(s.indexOf('\\begin{itemize}') + 15, s.indexOf('\\end{itemize}'))
    .split('\\item')
    .map(tex)
    .filter(Boolean);
/** "A (x, y), B, C" → ["A (x, y)", "B", "C"]: commas inside brackets stay. */
const splitTop = (s) => {
  const out = [''];
  let depth = 0;
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && !depth) out.push('');
    else out[out.length - 1] += ch;
  }
  return out.map((x) => x.trim()).filter(Boolean);
};
const section = (name) => {
  const at = body.indexOf('\\sect{' + name + '}');
  if (at < 0) return '';
  const end = body.indexOf('\\sect{', at + 6);
  return body.slice(at + name.length + 7, end < 0 ? undefined : end);
};

// Header: name, headline, contact items between the separators.
const center = body.slice(body.indexOf('\\begin{center}'), body.indexOf('\\end{center}'));
const name = tex(/\\bfseries ([^}]+)\}/.exec(center)[1]);
const headline = tex(/\\color\{accent\}(.+?)\}\\par/.exec(center)[1]);
const contact = center
  .slice(center.indexOf('\\ic{'))
  .split(/\\csep|\\par/)
  .map((c) => tex(c.replace(/\\ic\{[^}]*\}/g, ' ')))
  .filter(Boolean);

const summary = tex(section('Summary'));
const table = section('Technical Skills');
const skills = table
  .slice(table.indexOf('X@{}}') + 5, table.indexOf('\\end{tabularx}'))
  .split('\\\\')
  .map((row) => row.split('&'))
  .filter((r) => r.length === 2)
  .map(([group, items]) => ({ group: tex(group), items: splitTop(tex(items)) }));

const blocks = (s, cmd) =>
  s
    .split(cmd)
    .slice(1)
    .map((b) => b);
const experience = blocks(section('Experience'), '\\role').map((b) => {
  const [[title, dates, company, blurb, l], end] = args(b, 0, 5);
  return {
    title: tex(title),
    company: tex(company),
    location: '',
    dates: tex(dates),
    blurb: tex(blurb),
    links: links(l),
    bullets: itemsOf(b.slice(end)),
  };
});
const projects = blocks(section('Projects'), '\\proj').map((b) => {
  const [[pname, blurb, l, stack], end] = args(b, 0, 4);
  const list = links(l);
  return {
    name: tex(pname),
    blurb: tex(blurb),
    stack: tex(stack),
    link: list[0]?.url || '',
    links: list,
    bullets: itemsOf(b.slice(end)),
  };
});
const edu = section('Education');
const education = [
  ...edu.matchAll(
    /\\bfseries ([^}]+)\}\\hfill\{\\sm\\color\{accent\}([^}]+)\}[\s\S]*?\\sm ([^{]+)\{\\color\{muted\}\\tsep ([^}]+)\}/g,
  ),
].map((m) => ({ degree: tex(m[1]), dates: tex(m[2]), school: tex(m[3]), details: tex(m[4]) }));

const master = { name, headline, contact, summary, skills, experience, projects, education, extras: [] };
console.log(JSON.stringify(master, null, 2));

if (flag === '--save') {
  if (!userId) throw new Error('--save needs the user id');
  process.loadEnvFile('.env.local');
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/user_profiles?id=eq.${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        authorization: 'Bearer ' + process.env.SUPABASE_SERVICE_ROLE_KEY,
        'content-type': 'application/json',
        prefer: 'return=minimal',
      },
      body: JSON.stringify({ master_resume: master }),
    },
  );
  if (!res.ok) throw new Error('save failed: ' + res.status + ' ' + (await res.text()));
  console.error('saved to user_profiles.master_resume for', userId);
}
