import { describe, expect, it } from 'vitest';
import { micro1Posting } from './adapters';
import { parseAlertEmail } from './alert-email';
import { postingKey } from '@/lib/apply/lane';

describe('micro1 post page', () => {
  it('reads the JobPosting out of the Next.js payload', () => {
    const posting = {
      '@context': 'https://schema.org/',
      '@type': 'JobPosting',
      title: 'Full-Stack Engineer',
      description: '<p>Build {things} with "quotes"</p>',
      applicantLocationRequirements: [{ '@type': 'Country', name: 'India' }],
    };
    const flight = '14:T1,' + JSON.stringify(posting) + '\n15:["$","div"]';
    // The payload is split across chunks, each a JSON string literal.
    const html = [flight.slice(0, 40), flight.slice(40)]
      .map((part) => `<script>self.__next_f.push([1,${JSON.stringify(part)}])</script>`)
      .join('');
    expect(micro1Posting(html)).toEqual(posting);
    expect(micro1Posting('<html></html>')).toBeNull();
  });
});

describe('OpenTrain alert email', () => {
  const link =
    'https://www.opentrain.ai/app/job-detail/cmr0f6bpa002vgf3l5zjkmtgi?utm_source=email_match&utm_medium=email';
  const html = `<div>OpenTrain AI</div><div>A new job matches your skills</div><div>Job overview</div>
    <div>OpenTrain AI</div><div>OpenTrain AI</div><h2>Fullstack Engineer</h2>
    <p>Build, test, and deploy scalable frontend and backend solutions.</p>
    <div>Pay</div><div>$30-$80/hr</div><div>Project type</div><div>Code</div>
    <a href="https://www.opentrain.ai/app/api/out/cmr0f6bpa002vgf3l5zjkmtgi">View job</a><div>Unsubscribe</div>`;

  it('turns the one job in the mail into a job, pay kept out of salary', () => {
    const [job] = parseAlertEmail('opentrain_email', { html, text: '', date: '2026-12-01T00:30:00.000Z' });
    expect(job.external_id).toBe('opentrain:cmr0f6bpa002vgf3l5zjkmtgi');
    expect(job.title).toBe('Fullstack Engineer');
    expect(job.apply_url).toBe('https://www.opentrain.ai/app/job-detail/cmr0f6bpa002vgf3l5zjkmtgi');
    expect(job.description).toContain('$30-$80/hr');
    expect(job.salary_min).toBeNull();
  });

  it('gives the same posting key with or without tracking, so it is never applied twice', () => {
    expect(postingKey(link)).toBe(postingKey('https://www.opentrain.ai/app/job-detail/cmr0f6bpa002vgf3l5zjkmtgi'));
    expect(
      postingKey(
        'https://jobs.micro1.ai/post/43008047-95cf-492d-84de-5ea1cb04b779?referralCode=x&utm_source=opentrain',
      ),
    ).toBe('jobs.micro1.ai/post/43008047-95cf-492d-84de-5ea1cb04b779');
  });
});
