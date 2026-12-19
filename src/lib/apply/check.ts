// Small check questions a form asks to see whether you read it ("How many E's are in 17?", Ivanti 2026-12-19). Solved
// here, never by the AI, which counts letters badly. Anything not certain is left for you, and so is every CAPTCHA.

const ONES =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

/** 17 → "seventeen", 342 → "three hundred forty two". 0 to 9999. */
function inWords(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return [TENS[Math.floor(n / 10) - 2], n % 10 ? ONES[n % 10] : ''].filter(Boolean).join(' ');
  const [unit, name] = n < 1000 ? [100, 'hundred'] : [1000, 'thousand'];
  return [inWords(Math.floor(n / unit)), name, n % unit ? inWords(n % unit) : ''].filter(Boolean).join(' ');
}
const WORD_NUMBERS = new Map(Array.from({ length: 100 }, (_, n) => [inWords(n), String(n)]));
const NUMBER_WORD = new RegExp(
  `\\b(?:(?:${TENS.join('|')})[ -](?:${ONES.slice(1, 10).join('|')})|${[...TENS, ...ONES].sort((a, b) => b.length - a.length).join('|')})\\b`,
  'g',
);

/** "7 + 5 x 2" → 17; null when it is no plain sum of whole numbers. */
function sum(text: string): number | null {
  const e = text
    .replace(NUMBER_WORD, (w) => WORD_NUMBERS.get(w.replace('-', ' ')) ?? w)
    .replace(/\bplus\b|\badded to\b/g, '+')
    .replace(/\bminus\b|[−–]/g, '-')
    .replace(/\b(times|multiplied by)\b|[×x]/g, '*')
    .replace(/\bdivided by\b|÷/g, '/')
    .replace(/\s+/g, '');
  if (!/^\d{1,6}([-+*/]\d{1,6}){1,5}$/.test(e)) return null;
  const parts = e.split(/([-+])/);
  let total = 0;
  for (let i = 0; i < parts.length; i += 2) {
    const term = parts[i].split(/([*/])/);
    let v = Number(term[0]);
    for (let j = 1; j < term.length; j += 2) v = term[j] === '*' ? v * Number(term[j + 1]) : v / Number(term[j + 1]);
    total += parts[i - 1] === '-' ? -v : v;
  }
  return Number.isInteger(total) ? total : null;
}

/** The answer to a check question, '' for one RADAR is not sure of, null when the label is no check question. Pure. */
export function checkAnswer(label: string): string | null {
  const q = label
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[\s*?.:]+$/, '')
    .trim();
  if (/captcha|not a robot|human verification|verify (that )?you('re| are) (a )?human/.test(q)) return '';

  const count =
    /\bhow many\s+(?:times\s+do(?:es)?\s+)?(?:the\s+)?(?:(letters?|vowels?)|(?:letters?\s+)?["']?([a-z])["']?(?:'?s)?["']?(?:\s+letters?)?)\s+(?:(?:are|is)\s+)?(?:there\s+)?(?:appears?\s+|occurs?\s+)?in\s+(?:the\s+)?(?:(?:word|name|number)\s+)?(?:"([^"]+)"|'([^']+)'|([a-z]+|\d{1,4}))$/.exec(
      q,
    );
  if (count) {
    const [, kind, letter, ...targets] = count;
    const target = targets.find(Boolean)!;
    const n = /^\d{1,4}$/.test(target) ? Number(target) : null;
    // "One hundred (and) one": past a hundred the spelling is a matter of taste.
    if (n !== null && n > 100) return '';
    const word = (n !== null ? inWords(n) : target).replace(/[^a-z]/g, '');
    const wanted = !kind ? letter : kind.startsWith('v') ? 'aeiou' : word;
    return word ? String([...word].filter((c) => wanted.includes(c)).length) : '';
  }
  if (
    /\bhow many\s+(?:the\s+)?(?:letters?|vowels?|consonants?|["']?[a-z]["']?'?s?)\s+(?:(?:are|is)\s+)?(?:there\s+)?in\b/.test(
      q,
    )
  )
    return '';

  const asked = /^(?:please\s+)?(?:what(?:'s| is)|calculate|compute|solve|how much is)\b[:\s]*(.+?)(?:\s*=)?$/.exec(q);
  const bare = /^(.+?)\s*=$/.exec(q);
  const expression = (asked || bare)?.[1];
  if (expression) {
    const total = sum(expression);
    if (total !== null) return String(total);
    if (/^[\d\s.()+\-*/×÷x^]+$/.test(expression) && /\d\D+\d/.test(expression)) return '';
  }

  const typed = /\b(?:type|write|enter)\s+(?:the\s+word\s+)?["']([a-z]+)["'](\s+(?:backwards?|in reverse))?$/.exec(q);
  if (typed && !/\bif\b/.test(q)) return typed[2] ? [...typed[1]].reverse().join('') : typed[1];
  return /\b(backwards?|in reverse|riddle|what comes next|next number in)\b/.test(q) && q.length < 200 ? '' : null;
}
