import { describe, expect, it } from 'vitest';
import { appliedTo, type Applied } from './applied';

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
