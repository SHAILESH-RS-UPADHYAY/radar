import { describe, expect, it } from 'vitest';
import { formatDescription, GIST_MAX, headerLines, jdLines, jobGist, salaryFromText, sectionLine } from './jd';

describe('formatDescription', () => {
  it('turns the escaped HTML older scrapes stored into paragraphs, headings and bullets', () => {
    expect(
      formatDescription(
        '&lt;h2&gt;&lt;strong&gt;Who we are&lt;/strong&gt;&lt;/h2&gt; &lt;p&gt;We build payments.&lt;/p&gt; &lt;ul&gt;&lt;li&gt;Go&lt;/li&gt;&lt;li&gt;Kafka&lt;/li&gt;&lt;/ul&gt;',
      ),
    ).toBe('Who we are\n\nWe build payments.\n\n• Go\n• Kafka');
  });

  it('splits a description flattened onto one line back into its sections', () => {
    const flat =
      "About the Team The Communications team shapes the story of the company. It works with leadership on every launch. What you'll do Lead media relations across India. Own the press calendar and every announcement.";
    expect(formatDescription(flat)).toBe(
      "About the Team\nThe Communications team shapes the story of the company. It works with leadership on every launch.\n\nWhat you'll do\nLead media relations across India. Own the press calendar and every announcement.",
    );
  });

  it('gives single-spaced prose paragraph breaks, but keeps bullets together', () => {
    expect(formatDescription('First paragraph ends here.\nSecond one too.\n• one\n• two')).toBe(
      'First paragraph ends here.\n\nSecond one too.\n• one\n• two',
    );
  });
});

const JD = `About the role
We are building the payments platform on Postgres.

Requirements:
• 3+ years with TypeScript and Node.js
• Experience running Kubernetes in production
• Python and Kubernetes both
- Go-to-market experience is a plus
Salary: €70k – €90k. Apply at https://acme.io/jobs
`;

describe('jdLines', () => {
  const lines = jdLines(JD, ['typescript', 'node.js', 'python'], ['kubernetes', 'go'], { years: 2 });
  const text = (i: number) => lines[i].segs.map((s) => s.text).join('');
  const marked = (i: number) => lines[i].segs.filter((s) => s.hl).map((s) => s.text);

  it('keeps sections and paragraphs', () => {
    expect(lines.map((l) => l.kind)).toEqual([
      'head',
      'text',
      'blank',
      'head',
      'bullet',
      'bullet',
      'bullet',
      'bullet',
      'text',
    ]);
    expect(text(0)).toBe('## About the role');
    expect(text(3)).toBe('## Requirements');
  });

  it('bands lines red when they ask for something you lack (skills or years), green only when you have it all', () => {
    // 3+ years asked, you have 2: a gap even though you know TypeScript and Node.js.
    // What you have keeps its (green) box on a red line.
    expect(lines[4].mark).toBe('-');
    expect(marked(4)).toEqual(['3+ years', 'TypeScript', 'Node.js']);
    expect(lines[5].mark).toBe('-');
    expect(marked(5)).toEqual(['Kubernetes']);
    expect(lines[6].mark).toBe('-');
    expect(marked(6)).toEqual(['Python', 'Kubernetes']);
    // "Go-to-market" is not the Go language: a plain bullet, so the blue band.
    expect(lines[7].mark).toBe('~');
    expect(lines[7].segs.some((s) => s.tone === 'gap')).toBe(false);
    // A paragraph carrying a detail (tech here) gets the blue band too.
    expect(lines[1].mark).toBe('~');
    const enough = jdLines('• 3+ years with TypeScript', ['typescript'], [], { years: 5 });
    expect(enough[0].mark).toBe('+');
    expect(enough[0].segs.filter((s) => s.hl).map((s) => s.text)).toEqual(['3+ years', 'TypeScript']);
  });

  it('keeps plain paragraphs white, and a blank line inside a block of one colour banded', () => {
    const plain = jdLines('We are a small team that loves shipping.', [], []);
    expect(plain[0].mark).toBeNull();
    expect(plain[0].segs.every((s) => s.tone === 'plain')).toBe(true);
    const block = jdLines('• Use Python daily\n\n• Write Python tests', ['python'], []);
    expect(block.map((l) => l.mark)).toEqual(['+', '+', '+']);
  });

  it('syntax-colours banded lines like code in a diff', () => {
    const tones = (i: number) => lines[i].segs.filter((s) => s.tone !== 'plain').map((s) => [s.text, s.tone]);
    expect(tones(5)).toEqual([
      ['• ', 'kw'],
      ['Experience', 'bold'],
      ['running', 'verb'],
      ['Kubernetes', 'gap'],
      ['in', 'conj'],
    ]);
    expect(tones(1)).toEqual([
      ['building', 'verb'],
      ['on', 'conj'],
      ['Postgres', 'tech'],
    ]);
    // "Salary:" is a key, like a property in code.
    expect(tones(8)).toEqual([
      ['Salary', 'fn'],
      ['€70k – €90k', 'str'],
      ['Apply', 'verb'],
      ['at', 'conj'],
      ['https://acme.io/jobs', 'link'],
    ]);
    // A capital mid-sentence is a name; the one opening the sentence is not.
    const names = jdLines('• Travel to Berlin twice a year.', [], [])[0].segs;
    expect(names.filter((s) => s.tone === 'name').map((s) => s.text)).toEqual(['Berlin']);
  });
});

describe('headerLines / sectionLine', () => {
  it('writes the facts as code, with gaps (red) and strengths (green) as a diff pair', () => {
    const lines = headerLines({
      title: 'Backend Engineer',
      company: 'Pleo',
      companyNote: 'Series C',
      where: 'London · HYBRID',
      salary: null,
      salaryNote: 'not disclosed',
      score: 86,
      have: ['python', 'react'],
      missing: ['kubernetes'],
      posting: 'CLOSED',
      postingNote: 'taken down',
    });
    const render = lines.map((l) => (l.mark ?? ' ') + l.segs.map((s) => s.text).join(''));
    expect(render).toEqual([
      ' const job = {',
      '   title: "Backend Engineer",',
      '   company: "Pleo",  // Series C',
      '   where: "London · HYBRID",',
      '   salary: null,  // not disclosed',
      '   match: 86,',
      '-  gaps: ["kubernetes"],',
      '+  yours: ["python", "react"],',
      '-  posting: "CLOSED",  // taken down',
      ' };',
    ]);
    expect(lines[0].segs[0]).toEqual({ text: 'const', tone: 'decl' });
    expect(sectionLine('Read briefing.md', '(+3 -2)').segs).toEqual([
      { text: 'Read briefing.md', tone: 'plain' },
      { text: ' (+3 -2)', tone: 'dim' },
    ]);
  });
});

describe('salaryFromText', () => {
  it('reads the pay a JD states, and ignores funding and plain numbers', () => {
    expect(salaryFromText('Compensation\n\nThe base salary range is $140,000 - $180,000 per year.')).toBe(
      '$140,000 - $180,000',
    );
    expect(salaryFromText('• CTC: ₹25–35 LPA plus ESOPs')).toBe('₹25–35 LPA');
    expect(salaryFromText('Salary: 18-24 LPA')).toBe('18-24 LPA');
    expect(salaryFromText('Pay: €60k – €80k')).toBe('€60k – €80k');
    expect(salaryFromText('• ₹28L – ₹40L base plus equity')).toBe('₹28L – ₹40L');
    expect(salaryFromText('We raised a $25M Series B. Competitive salary.')).toBeNull();
    expect(salaryFromText('3+ years building payments at scale.')).toBeNull();
  });
});

describe('jobGist: what the job is, in two or three lines', () => {
  const ROLE =
    'You will own the retrieval service behind our support agents. You will work with two backend engineers and ship every week.';

  it('takes what the JD says about the role, whatever stands above it', () => {
    expect(
      jobGist(
        `About us\nAcme was founded in 2019 and has raised money from great people.\n\nAbout the role\n${ROLE}\n\nBenefits\nLunch.`,
      ),
    ).toBe(ROLE);
    expect(jobGist(`<h2>Who we are</h2><p>We are Acme, a company.</p><h2>The Role</h2><p>${ROLE}</p>`)).toBe(ROLE);
  });

  it('joins the first points when that part is a list', () => {
    expect(
      jobGist(
        "About Acme\nAcme builds robots for warehouses all over the world.\n\nWhat you'll do\n• Build the picking planner\n• Own its tests;\n• Talk to customers.",
      ),
    ).toBe('Build the picking planner. Own its tests. Talk to customers.');
    expect(jobGist('What you will do\n1. Build APIs\n2) 3+ of them a month')).toBe('Build APIs. 3+ of them a month.');
  });

  it('skips label lines, and without a role heading takes the first paragraph that is not about the company', () => {
    expect(jobGist(`Job Title: AI Engineer\nLocation: Pune\nExperience: 1-2 years\n\n${ROLE}`)).toBe(ROLE);
    expect(
      jobGist(`Who we are\nAcme is a company that has been here for a while now.\n\nThe day to day\n${ROLE}`),
    ).toBe(ROLE);
  });

  it('keeps to whole sentences within about three lines, and cuts a longer one between words', () => {
    const long = jobGist('The role\n' + `${ROLE} `.repeat(4))!;
    expect(long).toBe(`${ROLE} You will own the retrieval service behind our support agents.`);
    const one = jobGist('The role\nYou will ' + 'design and build reliable services '.repeat(20) + '.')!;
    expect(one.length).toBeLessThanOrEqual(GIST_MAX + 1);
    expect(one).toMatch(/ (?:design|and|build|reliable|services)…$/);
    expect(jobGist('The role\nYou will build ' + 'search, '.repeat(40) + 'and more.')).toMatch(/[a-z]…$/);
  });

  it('starts at the sentence that speaks of the job, past the talk before it', () => {
    expect(jobGist(`About the role\nAI is changing the world. Acme is part of that change. ${ROLE}`)).toBe(ROLE);
    expect(jobGist('The role\nWork has changed. We are hiring an engineer for our search team in Pune.')).toBe(
      'We are hiring an engineer for our search team in Pune.',
    );
    // An action is about the job already, and so is a list.
    const act = 'Design and ship ranking models. We give you the data for it, and time.';
    expect(jobGist('The role\n' + act)).toBe(act);
    expect(jobGist("What you'll do\n• Ranking models: build and test them\n• Data your work needs")).toBe(
      'Ranking models: build and test them. Data your work needs.',
    );
  });

  it('says nothing when the posting has no text', () => {
    expect(jobGist('')).toBeNull();
    expect(jobGist('Location: Pune')).toBeNull();
  });

  it('takes the part about the role, whatever the company says of itself in one that sounds like it', () => {
    const company = 'We make banking fair for everyone in the world.';
    expect(jobGist(`Our mission\n${company}\n\nAbout the role\n${ROLE}`)).toBe(ROLE);
    expect(jobGist(`Overview\n${company}\n\nResponsibilities\n${ROLE}`)).toBe(ROLE);
    expect(jobGist(`Job Title: AI Engineer\n\nAbout us\n${company}\n\nThe role\n${ROLE}`)).toBe(ROLE);
  });

  it('reads the duties under subheadings, and those of a list that was stored without its bullets', () => {
    const intro = '<p>Acme is a company that builds warehouse robots across the whole world today.</p>';
    const li = (...points: string[]) => '<ul>' + points.map((p) => `<li><p>${p}</p></li>`).join('') + '</ul>';
    const duties = li(
      'Build data pipelines',
      'Own the model evaluation suite',
      'Work with the research team on new ranking models every week',
    );
    expect(jobGist(`${intro}<h3>What you will do</h3>${duties}<h3>Requirements</h3>${li('Python')}`)).toBe(
      'Build data pipelines. Own the model evaluation suite. Work with the research team on new ranking models every week.',
    );
    expect(jobGist(`${intro}<h3>What you will do</h3><h4>Customer impact</h4><p>${ROLE}</p>`)).toBe(ROLE);
  });

  it('goes on with the list a sentence leads into, and never ends on its colon', () => {
    const lead = 'As an engineer on the search team in Pune you will be responsible for these things:';
    expect(jobGist(`The role\n${lead}\n• Build APIs!\n• • Own the tests`)).toBe(`${lead} Build APIs! Own the tests.`);
    expect(jobGist(`The role\n${ROLE}\n${lead}\n• ${'Build reliable services '.repeat(8)}`)).toMatch(/things…$/);
  });
});
