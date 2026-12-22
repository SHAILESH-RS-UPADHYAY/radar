// Job posts, web pages, mails and resumes are text from strangers, and every account shares one server: a text made to
// slow a pattern down must not hold it. Each reader gets long runs of what once made it slow: until 22 Dec 2026 its time
// grew with the square of the length, and none of these came back within 14 seconds.
import { expect, it } from 'vitest';
import { formatDescription, jobGist, salaryFromText } from '@/lib/apply/jd';
import { noAiRule } from '@/lib/apply/answers';
import { extractSecurityCode } from '@/lib/apply/security-code';
import { words } from '@/lib/apply/sources';
import { parseJsonReply } from '@/lib/ai/tailor';
import { hnName } from '@/lib/discovery/lists';
import { parseRobots } from '@/lib/discovery/polite';
import { requiredYears } from '@/lib/experience';
import { classifyPosting } from '@/lib/pipeline/verify';
import { auditResume } from '@/lib/resume/audit';
import { parseAlertEmail } from '@/lib/scraper/alert-email';
import { hnRoles, parseHnPost } from '@/lib/scraper/boards';
import { htmlToText } from '@/lib/scraper/utils';

const LENGTH = 120_000;
const LIMIT_MS = 3_000;
const page = 'https://jobs.example.com/a/b';
const mail = (html: string) => parseAlertEmail('indeed_email', { html, text: html, date: null });
const aiReply = (text: string) => {
  for (const reply of [text, `{"a":"${text}`, `{"a":"${text}"}`])
    try {
      parseJsonReply(reply);
    } catch {}
};

const readers: [string, (text: string) => unknown, string[]][] = [
  ['a posting page', (s) => classifyPosting(200, s, page, page), ['<', '<script', '<template>', '<title>']],
  ['a robots.txt', (s) => parseRobots('User-agent: *\nDisallow: ' + s), [' ', '\t', 'a*']],
  ['a portfolio', words, ['<', '<svg>', '![', '![a](']],
  ['a job description in HTML', htmlToText, ['<', '<li', '<p', '<style>']],
  ['the years a job asks for', (s) => requiredYears('AI Engineer', s), ['<', ' ', '5 years ', '|']],
  ['a job description on one line', formatDescription, [' ', '\t', '<p', 'a ']],
  ['the gist of a job', jobGist, [';', ',', '\t', 'a\n']],
  ['the pay in a job', salaryFromText, ['salary 1,1,1,1,', '1,', '\t']],
  ['the rule against AI', noAiRule, ['.', '?', ' \n']],
  ['a Hacker News post', parseHnPost, ['<', '\t', '(']],
  ['the roles in a Hacker News post', hnRoles, ['<', 'A', 'Aa ']],
  ['the name in a Hacker News post', (s) => hnName(s, 'acme'), ['<', ' ', '(']],
  ['a job alert', mail, ['<a ', '<', '<a href="x">']],
  ['a mail with a code', (s) => extractSecurityCode('Your code', s), ['<', 'code ']],
  ['a resume', auditResume, ['\n', 'a', '1 ']],
  ['a reply of an AI', aiReply, [' ', '\n', '`', '"', '"\n', '\\', '{"a":"\n']],
];

it.each(readers)('%s made to be slow is read at once', (_, read, units) => {
  for (const unit of units)
    for (const [before, after] of [
      ['', ''],
      ['a', 'z'],
    ]) {
      const text = before + unit.repeat(LENGTH / unit.length) + after;
      const started = performance.now();
      read(text);
      expect(performance.now() - started, JSON.stringify(unit)).toBeLessThan(LIMIT_MS);
    }
});

it('a robots.txt cannot slow down the check of a page against it', () => {
  const rules = parseRobots('User-agent: *\nDisallow: /' + 'a*'.repeat(200) + 'b');
  const started = performance.now();
  expect(rules.allows('/' + 'a'.repeat(5_000))).toBe(true);
  expect(performance.now() - started).toBeLessThan(LIMIT_MS);
});
