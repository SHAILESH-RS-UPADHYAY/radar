import { describe, expect, it } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { appliedTo, loadApplied, otherNames, repeatOf, type Applied, type Listing } from './applied';

const held = (apps: Applied[], company: string, title: string) => !!appliedTo(apps, company, title);

describe('appliedTo', () => {
  it('finds a role you applied to on another site, as Gmail named it', () => {
    // Emerson: applied on Indeed on 8 Dec, the receipt came from "Emerson Human Resources", the posting sat in the Vault.
    const emerson = [{ company: 'Emerson Human Resources', title: 'AI Agent Project Engineer', gmail: true }];
    expect(held(emerson, 'Emerson', 'AI Agent Project Engineer')).toBe(true);
    // Clara: the mail says "Clara" and a shorter role than the posting's.
    const clara = [{ company: 'Clara', title: 'AI-Native Engineer', gmail: true }];
    expect(held(clara, 'Clara Lending', 'AI-Native Engineer, New Grad (Hybrid)')).toBe(true);
    // Reaktor: one role, two places.
    const reaktor = [{ company: 'Reaktor', title: 'AI Developer (Helsinki)', gmail: true }];
    expect(held(reaktor, 'Reaktor', 'AI Developer - LLM Applications')).toBe(true);
  });

  it('holds a rejected application too: a no is not a reason to apply again', () => {
    const apps = [{ company: 'Checkly', title: 'Support Engineer', stage: 'rejected' }];
    expect(held(apps, 'Checkly GmbH', 'Support Engineer')).toBe(true);
  });

  it('matches a posting RADAR saw by its exact title only', () => {
    const apps = [{ company: 'Rubrik', title: 'Software Engineer - Winter Intern' }];
    expect(held(apps, 'Rubrik Inc', 'Software Engineer - Winter Intern')).toBe(true);
    expect(held(apps, 'Rubrik', 'Software Engineer - Data Protection')).toBe(false);
    const okta = [{ company: 'Okta', title: 'Senior Software Engineer' }];
    expect(held(okta, 'Okta', 'Senior Software Engineer - Android')).toBe(false);
  });

  it('keeps a mail role at its level and never matches part of a word', () => {
    const harvey = [{ company: 'Harvey', title: 'Research Engineer / Scientist, Data & Evals', gmail: true }];
    expect(held(harvey, 'Harvey', 'Lead Research Engineer / Scientist, Data & Evals')).toBe(false);
    const weekday = [{ company: 'Weekday', title: 'Founding Staff Engineer', gmail: true }];
    expect(held(weekday, 'Weekday', 'Staff Engineer')).toBe(false);
    const acme = [{ company: 'Acme', title: 'AI Platform Engineer', gmail: true }];
    expect(held(acme, 'Acme', 'KAI Platform Engineer, Berlin')).toBe(false);
  });

  it('tells companies apart that only share a first word', () => {
    const apps = [{ company: 'Scale AI', title: 'Software Engineer' }];
    expect(held(apps, 'Scale', 'Software Engineer')).toBe(true);
    expect(held(apps, 'Scale Venture Partners', 'Software Engineer')).toBe(false);
    const open = [{ company: 'Open Systems', title: 'Data Engineer' }];
    expect(held(open, 'Open', 'Data Engineer')).toBe(false);
  });

  it("knows a company by its board's handle (Indegene, Bosch, WNS on SmartRecruiters)", () => {
    const title = 'Lead Associate - Data Science';
    for (const [name, handle] of [
      ['Indegene', 'Indegenelimited'],
      ['Bosch', 'Boschgroup'],
      ['WNS', 'Wnsglobalservices144'],
    ]) {
      expect(held([{ company: name, title }], handle, 'Lead Associate-Data Science'), handle).toBe(true);
      expect(held([{ company: handle, title }], name, title), name).toBe(true);
    }
    expect(held([{ company: 'WNS', title }], 'Wnsglobalservices144', 'Lead Associate')).toBe(false);
    expect(held([{ company: 'Data Group', title }], 'Datasolutions', title)).toBe(false);
  });

  it('holds nothing for a mail that named no role, and keeps each micro1 job apart', () => {
    expect(held([{ company: 'Okta', title: 'Application', gmail: true }], 'Okta', 'Software Engineer')).toBe(false);
    const micro1 = [{ company: 'micro1:job-a', title: 'Software Engineer' }];
    expect(held(micro1, 'micro1:job-b', 'Software Engineer')).toBe(false);
    expect(held(micro1, 'micro1', 'Software Engineer')).toBe(false);
  });
});

describe('repeatOf', () => {
  const listing = (title: string, apply_url: string, over: Partial<Listing> = {}): Listing => ({
    ...{ title, employer: 'Acme', external_id: 'x', apply_url, resolved_url: null, companies: { name: 'Board' } },
    ...over,
  });
  /** Your applications as RADAR reads them from the database. */
  const sentTo = (...jobs: Listing[]) => {
    const { db } = fakeDb(() => ({ data: jobs.map((j, i) => ({ id: 'm' + i, job_id: 'j' + i, jobs: j })) }));
    return loadApplied(db, 'ua');
  };
  const acme = { companies: { name: 'Acme', ats_provider: 'greenhouse', ats_identifier: 'acme' }, employer: null };

  it('knows a posting by its link, whatever it is called and wherever it was found', async () => {
    const apps = await sentTo(
      listing('AI Engineer', 'https://acme.com/jobs?gh_jid=12345', { ...acme, external_id: '12345' }),
    );
    // A job board's listing, once HACK found the employer's own page for it.
    const found = { resolved_url: 'https://job-boards.greenhouse.io/acme/jobs/12345' };
    const remote = listing('AI Engineer (Remote)', 'https://board.example/1', { ...found, employer: 'Acme Inc.' });
    expect(repeatOf(apps, remote)).toMatchObject({ id: 'm0', title: 'AI Engineer' });
    expect(repeatOf(apps, { ...remote, resolved_url: null })).toBeNull();
    // Another posting of the same company, and the same role under any link.
    expect(repeatOf(apps, listing('Data Engineer', 'https://job-boards.greenhouse.io/acme/jobs/9'))).toBeNull();
    expect(repeatOf(apps, listing('AI Engineer', 'https://elsewhere.example/7'))?.id).toBe('m0');
  });

  it('does not take the roles of one Hacker News post for one job, unless its link is a posting', async () => {
    const hn = { companies: { name: 'Hacker News', ats_provider: 'hackernews' } };
    const page = 'https://acme.com/careers';
    const apps = await sentTo(listing('Backend Engineer', page, hn));
    expect(repeatOf(apps, listing('AI Engineer', page, hn))).toBeNull();
    expect(repeatOf(apps, listing('Backend Engineer (Remote)', page, hn))?.id).toBe('m0');
    const form = 'https://jobs.lever.co/acme/7e2a1b9c-0000-4000-8000-000000000001';
    const lever = await sentTo(listing('Backend Engineer', form, hn));
    expect(repeatOf(lever, listing('AI Engineer', form + '/apply', hn))?.id).toBe('m0');
  });

  it('knows an application read from a mail by its link once you filled that in', async () => {
    const mail = { external_id: 'mail:0a1b', companies: { name: 'Found by you', ats_provider: null } };
    const apps = await sentTo(listing('AI Developer', 'https://acme.com/careers/ai-developer', mail));
    expect(repeatOf(apps, listing('AI Dev (m/f/d)', 'https://www.acme.com/careers/ai-developer/apply'))?.id).toBe('m0');
    expect(repeatOf(apps, listing('AI Developer - Search', 'https://acme.com/careers/search'))).toBeNull();
  });

  it('holds nothing for an application known only from a mail that named no role', async () => {
    const mail = await sentTo(listing('Application', 'https://mail.google.com/'));
    expect(repeatOf(mail, listing('AI Engineer', 'https://acme.com/1'))).toBeNull();
  });
});

describe('one employer under two names', () => {
  const other = otherNames('Wexler = Spur; Acme = Acme Labs = Northwind\n = ; Lonely');
  it('reads the list of names from the Kit', () => {
    expect(other('Wexler')).toEqual(['Spur']);
    expect(other('Spur Inc.')).toEqual(['Wexler']);
    expect(other('Acme')).toEqual(['Northwind']);
    expect(other('Northwind')).toEqual(['Acme', 'Acme Labs']);
    expect(other('Lonely')).toEqual([]);
    expect(otherNames(null)('Wexler')).toEqual([]);
  });

  it('holds a role sent to one name when it comes back under the other', () => {
    const apps = [{ company: 'Wexler', title: 'AI Engineer', also: other('Wexler') }];
    expect(held(apps, 'Spur', 'AI Engineer')).toBe(true);
    expect(held(apps, 'Spur', 'Data Engineer')).toBe(false);
    expect(held(apps, 'Northwind', 'AI Engineer')).toBe(false);
    expect(held([{ company: 'Wexler', title: 'AI Engineer' }], 'Spur', 'AI Engineer')).toBe(false);
  });

  it('is read with your applications', async () => {
    const job = {
      title: 'AI Engineer',
      employer: null,
      external_id: '1',
      apply_url: 'https://jobs.ashbyhq.com/wexler/1',
      companies: { name: 'Wexler', ats_provider: 'ashby', ats_identifier: 'wexler' },
    };
    const { db } = fakeDb((q) =>
      q.table === 'user_profiles'
        ? { data: { application_kit: { same_employers: 'Wexler = Spur' } } }
        : { data: [{ id: 'm0', job_id: 'j0', jobs: job }] },
    );
    const apps = await loadApplied(db, 'ua');
    expect(apps).toHaveLength(1);
    expect(held(apps, 'Spur', 'AI Engineer')).toBe(true);
  });
});
