import { describe, expect, it } from 'vitest';
import type { Entry } from './entry';
import { parseLog, toCsv } from './table';

const NOW = new Date('2026-12-25T10:00:00Z');
const read = (text: string) => parseLog(text, NOW).rows;
const one = (text: string) => {
  const rows = read(text);
  expect(rows).toHaveLength(1);
  expect(rows[0].error).toBeUndefined();
  return rows[0].entry!;
};
/** One row under the given header, as CSV. */
const cell = (header: string, value: string) => one(`Company,${header}\nAcme,"${value}"`);

describe('Markdown', () => {
  it('reads several tables with headings and prose around them', () => {
    const text = `# My outreach

Some words | with a pipe.

## LinkedIn DMs

| # | Name | Role | Company | Profile | Sent on | City |
|---|:---|---|---|---|---|---|
| 1 | **Asha Rao** | CTO | Acme | [profile](https://www.linkedin.com/in/asha-rao) | 24 Dec | Pune |
| 2 | [Ben Ode](https://linkedin.com/in/ben-ode) | Head \\| AI | Beta | search | | - |

### More of them

| Name | Company |
|---|---|
| Cy Lin | Gamma |

## Applied so far

| no. | applied on | company | role | link |
|---|---|---|---|---|
| 1 | 22 Dec 2026, 16:30 | Acme | AI Engineer | https://jobs.lever.co/acme/1 |

| 2 | 23 Dec 2026 | Beta | AI Engineer | https://www.linkedin.com/jobs/view/4012345678 |
| 3 | 23 Dec 2026 | Gamma | Founding Engineer | https://www.workatastartup.com/jobs/7 |
`;
    const rows = read(text);
    expect(rows.every((r) => r.entry)).toBe(true);
    expect(rows[0]).toEqual({
      line: 9,
      entry: {
        kind: 'linkedin_dm',
        status: 'sent',
        person_name: 'Asha Rao',
        person_role: 'CTO',
        company: 'Acme',
        person_profile_url: 'https://www.linkedin.com/in/asha-rao',
        sent_at: '2026-12-24',
        notes: 'City: Pune',
      },
    });
    // "Sent on" is empty: planned, not sent.
    expect(rows[1].entry).toMatchObject({
      status: 'planned',
      person_role: 'Head | AI',
      person_profile_url: 'https://linkedin.com/in/ben-ode',
      notes: 'Profile: search',
    });
    expect(rows[2].entry).toMatchObject({ kind: 'linkedin_dm', status: 'sent' });
    expect(rows[3].entry).toMatchObject({ status: 'applied', job_title: 'AI Engineer', sent_at: '2026-12-22' });
    expect(rows[3].entry!.notes).toBe('applied on: 22 Dec 2026, 16:30');
    expect(rows.slice(3).map((r) => r.entry!.kind)).toEqual(['careers_apply', 'linkedin_apply', 'yc_apply']);
  });

  it('keeps the cells beyond the last column, and says why a row has no entry', () => {
    const [a, b] = read('| Company | Notes |\n|---|---|\n| Acme | hi | there |\n| | only a note |');
    expect(a.entry!.notes).toBe('hi\nMore: there');
    expect(b).toEqual({ line: 4, error: expect.stringContaining('Say who') });
    expect(read('| field | answer |\n|---|---|\n| colour | red |')[0].error).toContain('No column here');
  });
});

describe('CSV and TSV', () => {
  it('reads a BOM, CRLF, quotes, commas and newlines inside quotes, and counts the lines', () => {
    const rows = read(
      '\uFEFFName,Email,Message\r\n"Rao, Asha",ASHA@acme.example,"a ""b""\r\nc"\r\nBen,ben@acme.example,x\r\n',
    );
    expect(rows[0].entry).toEqual({
      kind: 'cold_mail',
      status: 'sent',
      person_name: 'Rao, Asha',
      person_email: 'asha@acme.example',
      message_summary: 'a "b"\r\nc',
    });
    expect(rows[1].line).toBe(4);
  });
  it('reads tabs and semicolons', () => {
    expect(one('Name\tCompany\nAsha\tAcme, Inc.').company).toBe('Acme, Inc.');
    expect(one('Name;Company\nAsha;Acme').company).toBe('Acme');
  });
  it('loses no row to a quote nobody closed, and says when the columns have no names', () => {
    expect(read('Name,Company\n"Asha,Acme\nBen,Beta')).toHaveLength(2);
    expect(read('Asha,Acme\nBen,Beta').map((r) => !!r.error)).toEqual([true, true]);
    expect(read('  \n')).toEqual([]);
  });
});

describe('everyday words', () => {
  it.each([
    ['DM', 'linkedin_dm'],
    ['LinkedIn message', 'linkedin_dm'],
    ['Connection request', 'linkedin_connect'],
    ['invite', 'linkedin_connect'],
    ['email', 'cold_mail'],
    ['Gmail draft', 'gmail_draft'],
    ['Follow-up', 'followup'],
    ['Easy Apply', 'linkedin_apply'],
    ['YC', 'yc_apply'],
    ['careers page', 'careers_apply'],
    ['cold_mail', 'cold_mail'],
    ['WhatsApp', 'other'],
  ])('kind %s is %s', (word, kind) => expect(cell('Type', word).kind).toBe(kind));

  it.each([
    ['Sent', 'sent'],
    ['\u2705', 'sent'],
    ['no response', 'no_reply'],
    ['ghosted', 'no_reply'],
    ['Rejected', 'rejected'],
    ['interview on Monday', 'interview'],
    ['replied', 'replied'],
    ['waiting for reply', 'sent'],
    ['draft', 'drafted'],
    ['to do', 'planned'],
    ['not sent yet', 'planned'],
    ['skipped: I applied to another role there', 'closed'],
    ['filled, not sent', 'drafted'],
  ])('status %s is %s', (word, status) => expect(cell('Type,Status', `DM","${word}`).status).toBe(status));

  it('keeps what a status says beyond its word, and takes its date', () => {
    expect(cell('Job,Status', 'AI Engineer","submitted 22 Dec')).toEqual({
      kind: 'careers_apply',
      status: 'applied',
      company: 'Acme',
      job_title: 'AI Engineer',
      sent_at: '2026-12-22',
    });
    expect(cell('Status', 'skipped: page removed').notes).toBe('Status: skipped: page removed');
  });
});

describe('dates', () => {
  it.each([
    ['2026-12-05', '2026-12-05'],
    ['25 Dec 2026', '2026-12-25'],
    ['Dec 25', '2026-12-25'],
    ['26th December', '2025-12-26'],
    ['05/12/2026', '2026-12-05'],
    ['12/25/26', '2026-12-25'],
    ['December 5th, 2026', '2026-12-05'],
    ['5-Dec-2026', '2026-12-05'],
  ])('%s is %s', (word, day) =>
    // 26 December may be today somewhere, so the year-less one is asked a day earlier.
    expect(parseLog(`Company,Date\nAcme,"${word}"`, new Date('2026-12-25T01:00:00Z')).rows[0].entry!.sent_at).toBe(day),
  );
  it('takes the nearest day for a follow-up, and keeps a day that does not exist as a note', () => {
    expect(cell('Follow up', '2 Jan').followup_due).toBe('2027-01-02');
    expect(cell('Date', '31/02/2026').notes).toBe('Date: 31/02/2026');
  });
});

describe('links and bad values', () => {
  it('knows a LinkedIn link in any column', () => {
    expect(cell('Notes', 'see https://in.linkedin.com/in/asha-rao.')).toMatchObject({
      person_profile_url: 'https://in.linkedin.com/in/asha-rao',
      notes: 'see https://in.linkedin.com/in/asha-rao.',
    });
    expect(cell('Where', 'linkedin.com/jobs/view/4012345678')).toMatchObject({
      kind: 'linkedin_apply',
      job_url: 'https://linkedin.com/jobs/view/4012345678',
    });
  });
  it('moves a broken link, a broken address and a second value to the notes', () => {
    expect(cell('Job link', 'https://')).toMatchObject({ company: 'Acme', notes: 'Job link: https://' });
    expect(cell('Email', 'asha@acme')).toMatchObject({ notes: 'person email: asha@acme' });
    expect(cell('Company name', 'Beta').notes).toBe('Company name: Beta');
  });
  it('cuts a whole message to a summary and says so', () => {
    const e = cell('Message', 'x'.repeat(900));
    expect(e.message_summary).toHaveLength(500);
    expect(e.notes).toContain('cut to 500');
  });
});

describe('the export', () => {
  const blank: Entry = {
    id: '1',
    kind: 'other',
    status: 'sent',
    person_name: null,
    person_role: null,
    person_profile_url: null,
    person_email: null,
    company: 'Acme',
    company_domain: null,
    company_careers_url: null,
    job_title: null,
    job_url: null,
    message_summary: null,
    message_hash: null,
    sent_at: null,
    followup_due: null,
    last_reply_at: null,
    notes: null,
    tags: [],
    done_by: '',
    created_at: '2026-12-25T00:00:00+00:00',
    updated_at: '2026-12-25T00:00:00+00:00',
  };
  it('comes back the same, whatever the cells hold', () => {
    const entries: Entry[] = [
      {
        ...blank,
        kind: 'linkedin_apply',
        status: 'planned',
        person_name: '=1+1',
        person_role: "'=already guarded",
        person_email: 'asha@acme.example',
        person_profile_url: 'https://linkedin.com/in/asha',
        company: '@Acme, "Inc."; Pune',
        company_domain: 'acme.example',
        job_title: '-',
        message_summary: "+91 'quoted'",
        sent_at: '2026-12-24T19:01:00+00:00',
        followup_due: '2027-01-02',
        notes: 'see https://linkedin.com/in/someone-else\r\n| a | b |\n|---|---|\n| 1 | **2** |',
        tags: ['ai', '-remote'],
        done_by: 'agent 1',
      },
      { ...blank, status: 'sent', kind: 'yc_apply' },
      { ...blank, kind: 'gmail_draft', status: 'sent', notes: "'plain" },
    ];
    const csv = toCsv(entries);
    expect(csv).toContain(",'=1+1,''=already guarded,");
    expect(csv).toContain('"\'@Acme, ""Inc.""; Pune"');
    const same = entries.map((e) => {
      const kept = Object.entries(e).filter(([k, v]) => v?.length && !/^(id|created_at|updated_at)$/.test(k));
      return Object.fromEntries(kept);
    });
    expect(read(csv).map((r) => r.entry)).toEqual(same);
    expect(read(toCsv([]))).toEqual([]);
  });
  it('is still read after a spreadsheet has rewritten its dates', () => {
    const csv = toCsv([{ ...blank, sent_at: '2026-12-24' }]).replace('2026-12-24', '24-12-2026 00:00');
    expect(one(csv).sent_at).toBe('2026-12-24');
  });
});

// The slowest of these takes about a second alone, and five beside a build. A pattern that goes back over the text for
// every character takes far longer than this on 200 KB.
const LIMIT = 10_000;
it('takes time in proportion on 200 KB of anything', () => {
  const n = 200_000;
  const cells = [
    '[',
    '(',
    ')',
    '"',
    '""',
    "'",
    '*',
    '`',
    'a',
    '1',
    ' ',
    '\t',
    ';',
    '@',
    ':',
    '1/',
    'dec ',
    '[a](',
    'https://x),',
    '<br',
    '#',
    '\\|',
  ];
  for (const c of cells) {
    const long = c.repeat(n / c.length);
    for (const text of [
      long,
      `Name,Company\n${long},Acme`,
      `| Name | Status | Date | Notes |\n|---|---|---|---|\n| ${long} | ${long} | ${long} | ${long} |`,
    ]) {
      const start = performance.now();
      parseLog(text, NOW);
      expect(performance.now() - start, c).toBeLessThan(LIMIT);
    }
  }
  for (const text of ['|\n', '|-|\n', 'a,b\n', '| a |\n|---|\n', '# YC\n'].map((s) => s.repeat(n / s.length))) {
    const start = performance.now();
    parseLog(text, NOW);
    expect(performance.now() - start, text.slice(0, 9)).toBeLessThan(LIMIT);
  }
}, 60_000);
