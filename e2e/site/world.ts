// Invented API answers (pathname -> JSON) that give every signed-in page of RADAR full content in the page tests.
// Nothing in it is real: people, companies, links and figures are made up, and every date is fixed around NOW.

export const NOW = '2026-12-23T06:30:00Z';

type Row = Record<string, unknown>;

export const world: Record<string, unknown> = {};

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
// A day of December 2026 at a UTC time.
const at = (day: number, time = '10:00') => `2026-12-${String(day).padStart(2, '0')}T${time}:00Z`;
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const say = (...sentences: string[]) => sentences.join(' ');
const paras = (...parts: string[]) => parts.join('\n\n');
const lpa = (min: number, max: number) => ({
  ...{ salary_min: min * 100000, salary_max: max * 100000, salary_currency: 'INR', salary_period: 'year' },
});

// An invented posting on the company's ATS. Its host is what puts a card in the default GHOST MODE pile.
const link = (provider: string, company: string, n: number) => {
  const slug = company
    .toLowerCase()
    .split(' ')
    .slice(0, 2)
    .join('')
    .replace(/[^a-z]/g, '');
  const paths: Record<string, string> = {
    greenhouse: `boards.greenhouse.io/${slug}/jobs/${4100 + n}`,
    lever: `jobs.lever.co/${slug}/${id(n)}`,
    ashby: `jobs.ashbyhq.com/${slug}/${id(n)}`,
    workable: `apply.workable.com/${slug}/j/${4100 + n}`,
  };
  return 'https://' + paths[provider];
};

const about = (title: string, company: string, skills: string[]) =>
  [
    `${company} has an opening: ${title}.`,
    '',
    'What you will do',
    '- Build, test and run services that customers use every day',
    '- Review code and write short design notes',
    '- Join the on-call rota one week in six',
    '',
    'What we look for',
    '- 0 to 2 years of experience',
    `- ${skills.join(', ')}`,
    '',
    'The team has 12 engineers. The process is a take-home exercise and two calls.',
  ].join('\n');

const market = { p25: 900000, p50: 1300000, p75: 1800000, currency: 'INR', n: 42 };

// A dashboard match. The briefing its card opens is filed under /api/jobs/<job id>.
const match = (
  n: number,
  score: number,
  title: string,
  firm: [company: string, category: string, provider: string],
  more: { have: string[]; missing: string[]; why: string; job?: Row } & Row,
) => {
  const [company, category, provider] = firm;
  const { have, missing, why, job = {}, ...over } = more;
  const url = link(provider, company, n);
  const row = {
    ...{ id: id(n), score, reasoning: why, section: 'global', status: 'new', auto_saved: false },
    ...{ matching_skills: have, missing_skills: missing, status_changed_at: null },
    ...{ first_seen_at: job.posted_at ?? at(21), stage: null, stage_changed_at: null, applied_at: null },
    ...{ notes: null, resume_version_id: null, last_event: null, events: [] },
    ...over,
    job: {
      ...{ id: id(100 + n), title, location: 'Bengaluru, India', work_type: 'hybrid' },
      ...{ skills: [...have, ...missing], department: null, apply_url: url, form_url: url, resolved_url: null },
      ...{ posted_at: at(21), is_active: true, experience_required: '0-1', salary_min: null, salary_max: null },
      ...{ salary_currency: null as string | null, salary_period: null, offer: null },
      ...job,
      company: { name: company, source: null, category, provider },
    },
  };
  const post = row.job;
  world['/api/jobs/' + post.id] = {
    job: {
      ...{ id: post.id, title, company, via: null, category, fundingStage: null, source: null, provider },
      ...{ providerName: provider.charAt(0).toUpperCase() + provider.slice(1), location: post.location },
      ...{ workType: post.work_type, applyUrl: url, description: about(title, company, post.skills) },
      salary: { min: post.salary_min, max: post.salary_max, currency: post.salary_currency },
    },
    match: { score, matching: have, missing, status: row.status },
    you: { experienceYears: 1 },
    posting: { state: 'live', checkedAt: NOW, via: 'feed' },
    flags: [],
    market: post.salary_currency && post.salary_currency !== 'INR' ? null : market,
  };
  return row;
};

// A mail found for an application. The summary is "subject — sender".
const mail = (kind: string, when: string, summary: string, thread?: number) => ({
  ...{ source: 'gmail', kind, summary, occurred_at: when },
  url: thread ? 'https://mail.example.com/thread/' + thread : undefined,
});

// What an application adds to its match: the stage, when it was sent, when the stage changed, its mails.
const sent = (stage: string, on: string, moved: string, events: Row[]) => ({
  ...{ status: 'applied', stage, applied_at: on, status_changed_at: on, stage_changed_at: moved },
  ...{ events, last_event: events[events.length - 1] ?? null },
});

const fresh = [
  match(1, 96, 'AI Engineer, Document Search', ['Alder Labs', 'Startup', 'greenhouse'], {
    ...{ section: 'dream', ai: true },
    ...{ have: ['Python', 'FastAPI', 'RAG', 'PostgreSQL', 'Docker'], missing: ['Kubernetes'] },
    why: say(
      'You have built document search on FastAPI and PostgreSQL, which is most of this role.',
      'Kubernetes is the one listed skill you have not used.',
    ),
    job: { posted_at: at(22, '09:00'), ...lpa(12, 18) },
  }),
  match(2, 93, 'Machine Learning Engineer', ['Birch Health', 'Growth', 'lever'], {
    ...{ section: 'recommended', ai: true },
    ...{ have: ['Python', 'PyTorch', 'scikit-learn', 'SQL'], missing: ['Airflow', 'MLflow'] },
    why: say(
      'Your model training and evaluation work matches the Python and PyTorch stack here.',
      'The posting also asks for Airflow, which is not on your resume.',
    ),
    job: { location: 'Pune, India', posted_at: at(21, '11:30'), experience_required: '1-3' },
  }),
  match(3, 91, 'Backend Engineer, Search', ['Cedar Robotics', 'Startup', 'ashby'], {
    ...{ section: 'startup', have: ['Python', 'FastAPI', 'PostgreSQL', 'Redis'], missing: ['Elasticsearch'] },
    why: 'The work is Python services behind a search product. Elasticsearch is listed and missing.',
    job: { location: 'Remote, India', work_type: 'remote', posted_at: at(20, '08:15'), ...lpa(10, 14) },
  }),
  match(4, 88, 'Associate Full-Stack Engineer, Developer Tools and Platforms', ['Dogwood', 'MNC', 'greenhouse'], {
    ...{ section: 'recommended' },
    ...{ have: ['React', 'TypeScript', 'Node.js', 'PostgreSQL', 'Docker'], missing: ['GraphQL', 'Go'] },
    why: say(
      'React, TypeScript and PostgreSQL cover the listed stack.',
      'Two of the internal tools are written in Go, which you have not used.',
    ),
    job: { location: 'Hyderabad, India', work_type: 'in-office', posted_at: at(19, '14:00') },
  }),
  match(5, 84, 'Python Developer', ['Elm Street Software and Data Services Private Limited', 'Startup', 'workable'], {
    ...{ section: 'startup', have: ['Python', 'Django', 'REST APIs'], missing: ['Celery', 'AWS'] },
    why: 'API work in Python for first-year engineers. It lists Celery and AWS, which your projects do not show.',
    job: { location: 'Pune, India', posted_at: at(18, '05:30'), experience_required: 'fresher', ...lpa(8.5, 11) },
  }),
  match(6, 78, 'Junior Backend Engineer, Payments', ['Hazelmere Pay', 'Growth', 'lever'], {
    ...{ section: 'dream', have: ['Python', 'PostgreSQL', 'REST APIs'], missing: ['Java', 'Kafka', 'AWS'] },
    why: say(
      'Your API and PostgreSQL work fits, but the team writes most services in Java.',
      'Kafka and AWS are also listed and missing.',
    ),
    job: { posted_at: at(17, '10:00'), experience_required: '1-3', ...lpa(14, 20) },
  }),
  match(7, 75, 'Full-Stack Engineer', ['Tamarisk Energy', 'Growth', 'lever'], {
    ...{ section: 'recommended', have: ['React', 'TypeScript', 'Python'], missing: ['Next.js', 'AWS', 'Terraform'] },
    why: say(
      'React and Python cover the product work in this role.',
      'The employer sponsors a work visa and asks for AWS and Terraform, which you have not used.',
    ),
    job: {
      ...{ location: 'Dubai, United Arab Emirates', work_type: 'in-office', posted_at: at(22, '13:00') },
      ...{ experience_required: '1-3', salary_min: 180000, salary_max: 240000, salary_currency: 'AED' },
      ...{ salary_period: 'year', offer: 'visa' },
    },
  }),
  match(8, 71, 'ML Engineer, Computer Vision', ['Ironbark Systems', 'Startup', 'ashby'], {
    ...{ section: 'startup', ai: true },
    ...{ have: ['Python', 'PyTorch', 'OpenCV'], missing: ['C++', 'TensorRT', 'CUDA'] },
    why: say(
      'You have the Python and PyTorch base.',
      'Most of the role is C++ inference code for cameras, which your projects do not show.',
    ),
    job: {
      ...{ location: 'Hyderabad, India', work_type: 'in-office', posted_at: at(17, '06:00') },
      experience_required: 'fresher',
    },
  }),
  match(9, 82, 'Applied Machine Learning Engineer', ['Viburnum Labs', 'Startup', 'greenhouse'], {
    // A non-empty reason is what moves a match to the MAYBE lane.
    maybe: 'Hybrid in Berlin, Germany, sponsorship not mentioned',
    ...{ have: ['Python', 'PyTorch', 'FastAPI', 'Docker'], missing: ['German'] },
    why: 'The stack matches your projects. The posting does not say whether it sponsors a visa.',
    job: {
      ...{ location: 'Berlin, Germany', posted_at: at(20, '16:00') },
      ...{ salary_min: 55000, salary_max: 68000, salary_currency: 'EUR', salary_period: 'year' },
    },
  }),
];

const saved = [
  match(11, 95, 'Machine Learning Engineer, Recommendations', ['Jacaranda Cloud', 'MNC', 'greenhouse'], {
    ...{ status: 'saved', auto_saved: true, section: 'dream', status_changed_at: at(21, '17:50') },
    ...{ have: ['Python', 'PyTorch', 'SQL', 'FastAPI', 'Docker'], missing: ['Spark'] },
    why: 'Ranking models in Python and PyTorch are the core of this role. Spark is the one gap.',
    job: { posted_at: at(21, '07:00'), experience_required: '1-3', ...lpa(14, 20) },
  }),
  match(12, 90, 'Backend Engineer, Data Platform', ['Kauri Networks', 'Growth', 'lever'], {
    ...{ status: 'saved', auto_saved: true, section: 'recommended', status_changed_at: at(23, '05:52') },
    ...{ have: ['Python', 'PostgreSQL', 'Docker', 'Redis'], missing: ['Airflow', 'dbt'] },
    why: 'The team runs Python services on PostgreSQL, as you do now. Airflow and dbt are listed and missing.',
    job: { location: 'Pune, India', work_type: 'in-office', posted_at: at(23, '01:40') },
  }),
  match(13, 87, 'Full-Stack Engineer', ['Larchfield Foods', 'Startup', 'ashby'], {
    ...{ status: 'saved', section: 'startup', status_changed_at: at(20, '09:15') },
    ...{ have: ['React', 'TypeScript', 'Python', 'PostgreSQL'], missing: ['Next.js'] },
    why: say(
      'React with a Python API is the stack of your Shift Planner project.',
      'The posting lists Next.js, which your resume does not name.',
    ),
    job: { location: 'Remote, India', work_type: 'remote', posted_at: at(19, '12:00'), ...lpa(9, 13) },
  }),
  match(14, 83, 'Python Engineer, Document Processing', ['Mulberry Lane Learning', 'Startup', 'workable'], {
    ...{ status: 'saved', auto_saved: true, section: 'startup', status_changed_at: at(17, '05:50') },
    ...{ have: ['Python', 'FastAPI', 'RAG'], missing: ['OCR', 'Celery'] },
    why: 'Parsing and searching documents is what you did on Clause Finder. OCR and Celery are new to you.',
    job: { location: 'Hyderabad, India', posted_at: at(16, '10:00'), experience_required: 'fresher' },
  }),
];

const applied = [
  match(21, 90, 'Backend Engineer', ['Nettlebank', 'Growth', 'greenhouse'], {
    ...{ have: ['Python', 'FastAPI', 'PostgreSQL'], missing: ['Kafka'] },
    why: 'Python services on PostgreSQL, as in your current job.',
    job: { posted_at: at(18, '10:00') },
    ...sent('applied', at(21, '09:40'), at(21, '09:40'), [
      mail('received', at(21, '09:42'), 'We received your application — Nettlebank Careers'),
    ]),
  }),
  match(22, 86, 'Machine Learning Engineer, Ranking', ['Oleander Works', 'Startup', 'lever'], {
    ...{ have: ['Python', 'PyTorch', 'SQL'], missing: ['Spark'] },
    why: 'Ranking models in PyTorch, close to your last project.',
    job: { location: 'Remote, India', work_type: 'remote', posted_at: at(14, '10:00') },
    ...sent('screening', at(16, '11:05'), at(19, '08:30'), [
      mail('received', at(16, '11:07'), 'Thanks for applying to Oleander Works — Oleander Works Hiring Team'),
      mail('assessment', at(19, '08:30'), 'Take-home exercise for the ranking role — Oleander Works Hiring Team', 1),
    ]),
    // The tailored resume that went out with this application.
    ...{ resume_version_id: id(203), notes: 'The take-home exercise is due on 26 December.' },
  }),
  match(23, 92, 'Full-Stack Engineer', ['Privet Mobility', 'Startup', 'ashby'], {
    ...{ have: ['React', 'TypeScript', 'Python', 'PostgreSQL'], missing: ['Kafka'] },
    why: 'React and Python on a tracking dashboard, the same stack as Shift Planner.',
    job: { location: 'Pune, India', posted_at: at(9, '10:00') },
    ...sent('interview', at(11, '07:20'), at(20, '12:10'), [
      mail('received', at(11, '07:22'), 'Your application to Privet Mobility — Privet Mobility Recruiting'),
      mail('interview', at(20, '12:10'), 'Interview on 24 December, 11:00 IST — Privet Mobility Recruiting', 2),
    ]),
    notes: 'First round is a 45 minute call about the vehicle tracking dashboard.',
  }),
  // Sent nine days ago with no reply, so it is due a follow-up.
  match(24, 81, 'Python Developer', ['Sorrel Studio', 'Startup', 'workable'], {
    ...{ have: ['Python', 'Django', 'PostgreSQL'], missing: ['AWS'] },
    why: 'Django and PostgreSQL work for a small product team.',
    job: { posted_at: at(12, '10:00') },
    ...sent('applied', at(14, '08:00'), at(14, '08:00'), []),
  }),
  match(25, 84, 'Data Engineer', ['Wisteria Freight', 'MNC', 'greenhouse'], {
    ...{ have: ['Python', 'SQL', 'PostgreSQL'], missing: ['Spark', 'Airflow'] },
    why: 'SQL and Python pipelines for shipment data.',
    job: { location: 'Hyderabad, India', work_type: 'in-office', posted_at: at(7, '10:00') },
    ...sent('rejected', at(9, '10:30'), at(17, '06:45'), [
      mail('received', at(9, '10:31'), 'Application received — Wisteria Freight Talent Team'),
      mail('rejection', at(17, '06:45'), 'Update on your application — Wisteria Freight Talent Team'),
    ]),
  }),
];

const letter = paras(
  'Dear Hiring Team,',
  say(
    'I am a software engineer in Pune with one year of experience in Python, FastAPI and PostgreSQL.',
    'At Thistledown Software I built search over 40,000 contracts.',
    'Median search time fell from 9 seconds to 2.',
  ),
  'I would like to do the same kind of work on your team. My resume is attached.',
  'Regards,\nAsha Rao',
);

const summary = say(
  'Software engineer with one year of experience building Python services and document search.',
  'Moved contract search at Thistledown Software from keyword matching to vector search.',
);
const reworded = 'building Python services and document search';

// What every tailored resume shows in its preview, next to its own scores.
const tailoredView = {
  model: 'llama-4-scout',
  resume: {
    name: 'Asha Rao',
    headline: 'Software Engineer · Python, FastAPI, PostgreSQL',
    contact: ['Pune, India', 'asha.rao@example.com', '+91 00000 00000', 'asharao.example.com'],
    summary,
    skills: [
      { group: 'Languages', items: ['Python', 'TypeScript', 'SQL'] },
      { group: 'Frameworks', items: ['FastAPI', 'React', 'PyTorch'] },
      { group: 'Data and tools', items: ['PostgreSQL', 'pgvector', 'Redis', 'Docker', 'Git'] },
    ],
    experience: [
      {
        ...{ title: 'Software Engineer', company: 'Thistledown Software', location: 'Pune, India' },
        dates: 'Jul 2025 – Present',
        bullets: [
          'Built search over 40,000 contracts with FastAPI, PostgreSQL and pgvector.',
          'Cut median search time from 9 seconds to 2 with a vector index and a Redis cache.',
          'Wrote 120 API tests that run on every pull request.',
        ],
      },
    ],
    projects: [
      {
        ...{ name: 'Clause Finder', stack: 'FastAPI, pgvector, React', link: 'https://clausefinder.example.com' },
        bullets: ['Answers plain questions over 1,200 sample rental agreements.'],
      },
      {
        ...{ name: 'Shift Planner', stack: 'React, FastAPI, PostgreSQL', link: 'https://shiftplanner.example.com' },
        bullets: ['Rota app used by a 30 person clinic.'],
      },
    ],
    education: [
      {
        ...{ degree: 'B.Tech, Computer Engineering', school: 'Example Institute of Technology, Pune' },
        ...{ dates: '2021 – 2025', details: 'CGPA 8.4 / 10' },
      },
    ],
    extras: ['Languages: English, Hindi, Marathi'],
  },
  gaps: [
    { requirement: 'Kubernetes', advice: 'Not in your resume, so it is left out. Say so if you are asked.' },
    { requirement: 'Kafka', advice: 'Your Redis queue work is the closest match and is named in its place.' },
  ],
  changes: [
    'Moved the contract search bullet to the top of your current job.',
    'Named Python services and document search in the summary, as the posting does.',
  ],
  // `at` is where the new wording starts in `text`.
  edits: [
    {
      ...{ where: 'Summary', from: 'building backend services', to: reworded },
      ...{ text: summary, at: summary.indexOf(reworded) },
    },
  ],
  moves: ['Skills: PostgreSQL moved ahead of React.'],
  skipped: [{ where: 'Skills', from: 'Docker', to: 'Docker, Kubernetes', why: 'Kubernetes is not in your resume.' }],
  cover_note: 'I build Python services and document search, and I would like to do that work on your team.',
  cover_letter: letter,
  ats: { pct: 82, missing: ['Kubernetes'] },
};

// A tailored resume: its row in the archive. Its preview is filed under /api/overclock/<id>.
const cv = (n: number, m: ReturnType<typeof match>, base: number, projected: number, created: string) => {
  const scores = { id: id(n), jobId: m.job.id, baseScore: base, projectedScore: projected, createdAt: created };
  world['/api/overclock/' + id(n)] = { ...scores, ...tailoredView };
  return {
    ...{ id: id(n), job_id: m.job.id, base_score: base, projected_score: projected, created_at: created },
    jobs: { title: m.job.title, employer: null, companies: { name: m.job.company.name } },
  };
};

const resumes = [
  cv(201, fresh[7], 71, 78, at(22, '14:05')),
  cv(202, saved[2], 87, 93, at(21, '09:30')),
  cv(203, applied[1], 80, 86, at(16, '10:50')),
  cv(204, saved[1], 90, 94, at(23, '05:58')),
];

// A row of today's ZERO-DAY queue.
const slot = (
  rank: number,
  status: string,
  score: number,
  company: string,
  title: string,
  provider: string,
  over: Row = {},
) => {
  const { location = 'Pune, India', ...rest } = over;
  const url = link(provider, company, 40 + rank);
  return {
    ...{ id: id(400 + rank), match_id: id(410 + rank), rank, status, reason: null, form_url: url },
    ...{ ats_provider: provider, tailored_id: null, started_at: null, finished_at: null },
    ...rest,
    match_scores: { score, jobs: { title, employer: null, location, apply_url: url, companies: { name: company } } },
  };
};

const queue = [
  slot(1, 'submitted', 94, 'Quince & Rowan Analytics', 'Machine Learning Engineer', 'greenhouse', {
    ...{ location: 'Bengaluru, India', started_at: at(23, '04:31'), finished_at: at(23, '04:36') },
  }),
  slot(2, 'ready', 91, 'Borealis', 'Backend Engineer, Platform', 'lever', {
    ...{ started_at: at(23, '04:31'), finished_at: at(23, '04:38') },
  }),
  slot(3, 'ready', 89, 'Cobalt', 'Full-Stack Engineer', 'ashby', {
    ...{ location: 'Remote, India', started_at: at(23, '04:36'), finished_at: at(23, '04:42') },
  }),
  slot(4, 'needs_you', 88, 'Acme', 'AI Engineer', 'greenhouse', {
    ...{ reason: 'a required question is empty', started_at: at(23, '04:38') },
  }),
  slot(5, 'failed', 86, 'Dune', 'Python Developer', 'workable', {
    ...{ location: 'Bengaluru, India', reason: 'the tab could not open', started_at: at(23, '04:42') },
    finished_at: at(23, '04:43'),
  }),
  slot(6, 'skipped', 84, 'Umbel Health', 'Data Engineer', 'ashby', {
    ...{ location: 'Bengaluru, India', reason: 'the posting closed before its turn' },
  }),
  slot(7, 'queued', 82, 'Yarrow Commerce', 'Software Engineer, Backend', 'lever'),
  // Under the bar of 80: an OVERCLOCK slot that still needs its resume tailored.
  slot(8, 'queued', 74, 'Zelkova Data', 'Junior Machine Learning Engineer', 'greenhouse', {
    location: 'Bengaluru, India',
  }),
];

// A job Recon found: its inbox row. The panel beside it reads /api/match/<match id>, filed here too.
const find = (
  n: number,
  score: number,
  title: string,
  employer: string,
  more: { have: string[]; missing: string[]; summary: string; ai?: boolean; job?: Row } & Row,
) => {
  const { have, missing, summary, ai = false, job = {}, ...over } = more;
  world['/api/match/' + id(n)] = { have, missing, postedAt: job.posted_at ?? at(21), ai, summary };
  return {
    ...{ id: id(n), status: 'new', coverage: 80, flags: [], saved_searches: { name: 'AI roles' } },
    ...{ match_id: id(n), created_at: at(22), out: null },
    ...over,
    match_scores: {
      ...{ score, missing_skills: missing },
      jobs: {
        ...{ title, employer, location: 'Bengaluru, India', work_type: 'hybrid', salary_min: null },
        ...{ salary_max: null, experience_required: '0-1', posted_at: at(21), companies: { name: employer } },
        ...job,
      },
    },
  };
};

const inbox = [
  find(301, 94, 'AI Engineer', 'Alder Labs', {
    ...{ coverage: 86, ai: true, have: ['Python', 'FastAPI', 'RAG'], missing: ['Kubernetes'] },
    summary: 'You build and run the services behind our document search.',
    job: { posted_at: at(22, '08:00') },
  }),
  find(302, 91, 'Machine Learning Engineer', 'Birch Health', {
    ...{ coverage: 81, ai: true, have: ['Python', 'PyTorch', 'SQL'], missing: ['Airflow'] },
    summary: 'You train and ship the models that sort incoming lab reports.',
    job: { location: 'Pune, India', experience_required: '1-3' },
  }),
  find(303, 88, 'Backend Engineer, Search', 'Cedar Robotics', {
    ...{ coverage: 78, flags: ['repost'], saved_searches: { name: 'Backend, remote' } },
    ...{ have: ['Python', 'PostgreSQL', 'Redis'], missing: ['Elasticsearch', 'Go'] },
    summary: 'You own the APIs that warehouse robots call to find parts.',
    job: { location: 'Remote, India', work_type: 'remote', experience_required: 'fresher' },
  }),
  find(304, 84, 'Python Developer', 'Dogwood', {
    ...{ status: 'later', coverage: 74, flags: ['exp not stated'] },
    ...{ have: ['Python', 'SQL'], missing: ['Celery', 'AWS'] },
    summary: 'You write the Python jobs that move billing data between two systems each night.',
    job: { location: 'Hyderabad, India', work_type: 'in-office', experience_required: null },
  }),
  find(305, 82, 'LLM Engineer', 'Elm Street Software', {
    ...{ status: 'later', coverage: 70, have: ['Python', 'RAG', 'FastAPI'], missing: ['LangGraph', 'Kubernetes'] },
    summary: 'You build prompt pipelines and evaluation sets for a support product.',
    job: { posted_at: at(19, '10:00') },
  }),
];

// The yes pile: one resume tailored and ready, one still in work.
const locked = [
  find(306, 90, 'Full-Stack Engineer, Internal Tools', 'Fernhill Analytics', {
    ...{ status: 'yes', tailor_state: 'ready', tailor_at: at(22, '15:20'), tailor_tries: 1, tailor_error: null },
    ...{ coverage: 88, have: ['React', 'TypeScript', 'Python'], missing: ['GraphQL'] },
    summary: 'You build the internal dashboards our analysts use every day, in React and Python.',
    job: { form_url: link('greenhouse', 'Fernhill Analytics', 306) },
  }),
  find(307, 86, 'Data Engineer, Pipelines', 'Gorse Logistics', {
    ...{ status: 'yes', tailor_state: 'running', tailor_at: at(23, '06:29'), tailor_tries: 1, tailor_error: null },
    ...{ coverage: 79, have: ['Python', 'SQL', 'PostgreSQL'], missing: ['Airflow', 'Spark'] },
    summary: 'You keep the pipelines that load shipment data running and tested.',
    job: { location: 'Pune, India', form_url: link('lever', 'Gorse Logistics', 307) },
  }),
];

const question = (key: string, text: string, over: Row = {}) => ({
  ...{ key, hash: '', question: text, type: 'text', options: null, required: false, asked: 1 },
  ...{ companies: ['Cobalt'], lastAskedAt: at(22) },
  ...over,
});

const skills = ['Python', 'FastAPI', 'PostgreSQL', 'React', 'TypeScript', 'Docker', 'PyTorch', 'RAG'];

const portfolio = {
  ...{ portfolio: 'https://asharao.example.com', github: 'https://code.example.com/asharao' },
  ...{ linkedin: 'https://social.example.com/in/asharao', website: '' },
  projects: [
    {
      ...{ name: 'Clause Finder', url: 'https://clausefinder.example.com' },
      note: 'Answers plain questions over 1,200 sample rental agreements',
    },
    {
      ...{ name: 'Shift Planner', url: 'https://shiftplanner.example.com' },
      note: 'Rota app in React and FastAPI, used by a 30 person clinic',
    },
  ],
};

const kit = {
  ...{ phone: '+91 00000 00000', current_company: 'Thistledown Software', current_title: 'Software Engineer' },
  ...{ notice_period: '30 days', current_ctc: '7.5 LPA', expected_ctc: '12 LPA', currency: 'INR' },
  ...{ expected_eur: '45000', expected_usd: '42000', work_authorization: 'Authorized to work in India' },
  ...{ needs_sponsorship: 'no', willing_to_relocate: 'yes', flexible_shifts: 'no', remote_ok: 'yes' },
  ...{ ai_consent: 'yes', gender: 'Woman', pronouns: 'she/her', veteran_status: 'Not a veteran' },
  ...{ disability_status: 'Decline to self-identify', deal_breakers: 'night shift, unpaid trial' },
  ...{ languages: 'English, Hindi, Marathi', education_start: '2021-08', education_end: '2025-05' },
  voice_notes: say(
    'I build backend services in Python and I like work where I can measure the result.',
    'At Thistledown Software I moved contract search from keyword matching to vector search.',
    'Median search time fell from 9 seconds to 2.',
  ),
  my_story: say(
    'I started by automating my own college timetable.',
    'Then I built Clause Finder, which answers plain questions over rental agreements.',
    'I enjoy turning a slow manual task into one request.',
  ),
  cover_letter: letter,
};

const profile = {
  ...{ posting_max_age_days: 14, max_exp_years: 2, max_exp_ready: true, full_name: 'Asha Rao' },
  ...{ location: 'Pune, Bengaluru, Remote', is_fresher: false, experience_years: 1, has_resume: true },
  skills,
  target_roles: ['AI Engineer', 'Machine Learning Engineer', 'Backend Engineer'],
  resume_skills: [...skills, 'Redis', 'pgvector', 'scikit-learn', 'Git'],
  resume_audit: {
    score: 82,
    checks: [
      { ok: true, label: 'Contact details', detail: 'Email, phone and a link are at the top.' },
      { ok: true, label: 'Numbers in bullets', detail: '7 of 11 bullets carry a number.' },
      { ok: true, label: 'Bullet openers', detail: 'Every bullet opens with a verb.' },
      { ok: false, label: 'Summary length', detail: 'The summary runs to 6 lines. Keep it under 4.' },
      { ok: true, label: 'Sections', detail: 'Experience, projects, skills and education are all present.' },
    ],
  },
  ...{ vault_min_score: 80, auto_vault: true, auto_overclock: true, overclock_daily_cap: 10 },
  last_matched_at: at(23, '05:52'),
  portfolio,
  application_kit: kit,
};

const key = (n: number, provider: string, over: Row = {}) => ({
  ...{ id: id(500 + n), provider, label: null, base_url: null, model: null, enabled: true, pin_tailor: false },
  ...{ pin_quick: false, last4: 'x7Qa', last_used_at: null, last_error: null, last_error_at: null },
  ...over,
});

const answer = (n: number, text: string, value: string, type: string, used: number, source = 'form') => ({
  ...{ id: id(510 + n), question: text, answer: value, field_type: type, times_used: used, source, site: null },
  ...{ last_used_at: at(22 - n, '09:10'), created_at: at(n, '08:00') },
});

// boards is [known, active]; reads is [done, failed].
const source = (
  provider: string,
  name: string,
  boards: number[],
  reads: number[],
  jobs: number,
  ok: string | null,
  bad: string | null = null,
  error: string | null = null,
) => ({
  ...{ provider, name, boards: boards[0], active: boards[1], reads: reads[0], failed: reads[1], jobs_found: jobs },
  ...{ last_ok: ok, last_failed: bad, last_error: error },
});

const flags = [
  ...['jsearch', 'ai_feeds', 'more_sources', 'board_import', 'plans', 'byo_keys', 'answer_memory', 'scout'],
  'mail_drafts',
];

// today is [form fills, AI calls, Recon runs].
const user = (n: number, email: string, plan: string, on: string[], today: number[], over: Row = {}) => ({
  ...{ id: 'user_' + n, email, full_name: null, plan, plan_requested_at: null, flags: on },
  ...{ today: { fill: today[0], ai: today[1], scout: today[2] }, created_at: at(n, '08:00') },
  keys: n === 2 ? [] : ['groq', 'gemini'],
  ...over,
});

const field = (name: string, label: string, value: string | string[], by = 'profile', over: Row = {}) => ({
  ...{ name, label, type: 'text', required: true, value, by },
  ...over,
});

// One invented application, for the first card of the feed: /assist/<its match id>.
const form = link('greenhouse', 'Alder Labs', 1);

const coach = {
  plan: [
    {
      ...{ skill: 'Kubernetes', hours: 12, why: 'Most backend roles in your feed list it.' },
      steps: [
        'Run a FastAPI service on a local cluster',
        'Add a Deployment, a Service and a readiness probe',
        'Roll out a new image, then roll it back',
      ],
      proof_project: 'Deploy Clause Finder to a local cluster and publish the manifests.',
    },
    {
      ...{ skill: 'Airflow', hours: 8, why: 'Both machine learning roles in your feed ask for it.' },
      steps: [
        'Install it with Docker Compose',
        'Write a DAG that loads and cleans a CSV each day',
        'Add a retry and a failure alert',
      ],
      proof_project: 'Schedule the nightly re-index of Clause Finder as a DAG.',
    },
    {
      ...{ skill: 'Elasticsearch', hours: 6, why: 'The search role lists it next to PostgreSQL.' },
      steps: ['Index 1,000 documents', 'Write a query with filters and highlights', 'Compare results with pgvector'],
      proof_project: 'Add a keyword search mode to Clause Finder.',
    },
  ],
  headline: 'Software Engineer · Python, FastAPI, PostgreSQL · Search',
  about: say(
    'I build Python services and document search.',
    'At Thistledown Software I cut median contract search time from 9 seconds to 2.',
    'I am looking for a backend or machine learning role in Pune, Bengaluru or remote.',
  ),
  skills: ['Python', 'FastAPI', 'PostgreSQL', 'PyTorch', 'Docker'],
  featured: [
    'Clause Finder: plain questions over 1,200 rental agreements',
    'Shift Planner: rota app for a 30 person clinic',
  ],
  open_to_work: ['AI Engineer', 'Machine Learning Engineer', 'Backend Engineer'],
  company_brief: say(
    'A product company of about 40 people.',
    'Engineering ships a web dashboard and the Python services behind it.',
  ),
  role_focus: ['Python services on PostgreSQL', 'Search quality and response time', 'Tests on every pull request'],
  questions: [
    {
      question: 'Tell us about a slow query you fixed.',
      why_they_ask: 'The product reads large tables on every page.',
      story: {
        situation: 'Contract search took 9 seconds at Thistledown Software.',
        task: 'Bring it under 3 seconds.',
        action: 'I added a vector index and cached the most common queries in Redis.',
        result: 'Median search time fell to 2 seconds.',
      },
    },
    {
      question: 'How do you test an API endpoint?',
      why_they_ask: 'The team merges only with passing tests.',
      story: {
        situation: 'Our search API had no tests when I joined.',
        task: 'Cover the endpoints before a schema change.',
        action: 'I wrote 120 tests and ran them on every pull request.',
        result: 'The schema change shipped with no rollback.',
      },
    },
  ],
  ask_them: ['How large is the data the search runs over?', 'Who reviews code on this team?'],
  watch_out: ['The posting lists Kafka. Say you have not used it and describe your Redis queue.'],
  send_after: '7 days',
  subject: 'Following up on my application',
  body: paras(
    'Hello,',
    'I applied on 14 December and I am still interested in the role. I can share more about my search work.',
    'Thank you,\nAsha Rao',
  ),
  people: [
    {
      ...{ who: 'An engineer on the hiring team', why: 'They know what the team needs this quarter.' },
      search: 'backend engineer Pune',
    },
    {
      ...{ who: 'Someone who joined in the last year', why: 'They went through the same interviews.' },
      search: 'software engineer joined 2026',
    },
  ],
  connection_note: 'Hello, I applied for the backend role on your team and have two short questions about the work.',
  referral_ask: 'Would you be willing to refer me for the role? My resume and the posting link are below.',
  cold_email: {
    subject: 'Question about the backend role',
    body: paras(
      'Hello,',
      'I applied for the backend role last week. Could you tell me which services the new hire will own first?',
      'Thank you,\nAsha Rao',
    ),
  },
  next_question: 'Walk me through how a request moves through your search service.',
  feedback: 'You named the index and the cache. Add the response time before and after.',
  score: 7,
  read: 'The offer is at the lower end of the posted range.',
  counter: 'Ask for 13.5 LPA and point to the posted range of 12 to 18 LPA.',
  walk_away: 'Under 11 LPA the move does not raise your pay enough.',
  levers: ['Joining bonus', 'A salary review after 6 months', 'Two remote days a week'],
  email: {
    subject: 'Offer for the Backend Engineer role',
    body: paras(
      'Hello,',
      'Thank you for the offer. Based on the posted range of 12 to 18 LPA, I would like to ask for 13.5 LPA.',
      'Regards,\nAsha Rao',
    ),
  },
  call_script: ['Thank them for the offer.', 'State 13.5 LPA and the posted range.', 'Ask when they can confirm.'],
};

// A row of the outreach log.
const act = (n: number, kind: string, status: string, over: Row = {}): Row => ({
  ...{ id: id(600 + n), kind, status, person_name: null, person_role: null, person_profile_url: null },
  ...{ person_email: null, company: null, company_domain: null, company_careers_url: null, job_title: null },
  ...{ job_url: null, message_summary: null, message_hash: null, sent_at: at(22), followup_due: null },
  ...{ last_reply_at: null, notes: null, tags: [], done_by: 'me', created_at: at(22), updated_at: at(22) },
  ...over,
});
// The page counts days where the reader is (dayOf in components/outreach/shared.tsx), so this day is the machine's own
// too. Taken from UTC it was a day behind from midnight to 05:30 in India, and the page said "4 DAYS LATE" for 3.
const dueOn = (daysAgo: number) => {
  const day = new Date();
  day.setDate(day.getDate() - daysAgo);
  return day.toLocaleDateString('en-CA');
};
export const outreach: Row[] = [
  act(1, 'linkedin_dm', 'sent', {
    ...{ person_name: 'Asha Menon', person_role: 'Engineering Manager', company: 'Acme' },
    ...{ person_profile_url: 'https://www.linkedin.com/in/asha-menon-example', followup_due: dueOn(3) },
    ...{ message_summary: 'Asked about the backend opening', done_by: 'laptop agent' },
  }),
  act(2, 'cold_mail', 'replied', {
    ...{ person_name: 'Ravi Iyer', person_email: 'ravi@example.com', company: 'Birch Health' },
    ...{ sent_at: at(21), last_reply_at: at(22) },
  }),
  act(3, 'linkedin_apply', 'applied', {
    ...{ company: 'Cedar Robotics', job_title: 'Backend Engineer, Search', sent_at: at(20) },
    job_url: 'https://www.linkedin.com/jobs/view/4000000001',
  }),
  act(4, 'yc_apply', 'interview', {
    ...{ company: 'Dogwood', job_title: 'Founding Engineer', sent_at: at(19) },
    job_url: 'https://jobs.example.com/dogwood/founding-engineer',
  }),
  act(5, 'careers_apply', 'rejected', {
    ...{ company: 'Elm Street Software and Data Services Private Limited', sent_at: at(18) },
    ...{ job_title: 'Associate Full-Stack Engineer, Developer Tools and Platforms', done_by: 'desktop agent two' },
    job_url: 'https://jobs.example.com/elm/associate',
  }),
  act(6, 'linkedin_connect', 'planned', {
    ...{ person_name: 'Meera Joshi', company: 'Hazelmere Pay', sent_at: null },
    // Not a web address: it must never become a link.
    person_profile_url: 'javascript:alert(1)',
  }),
  act(7, 'careers_apply', 'applied', {
    ...{ company: 'Alder Labs', job_title: 'AI Engineer', sent_at: at(12), followup_due: dueOn(0) },
    job_url: 'https://jobs.example.com/alder/ai-engineer',
  }),
];
const tally = (today: number, week: number, total: number) => ({ today, week, total });
export const outreachStats = {
  ...tally(3, 21, 148),
  byKind: {
    ...{ dm: tally(2, 9, 64), mail: tally(1, 4, 23), linkedin_apply: tally(0, 5, 31) },
    ...{ yc_apply: tally(0, 1, 8), careers_apply: tally(0, 2, 19) },
  },
  ...{ replies: 12, due: 2 },
};

Object.assign(world, {
  '/api/outreach': { ready: true, entries: outreach, total: outreach.length, stats: outreachStats },
  '/api/settings/agent-keys': {
    available: true,
    keys: [{ id: id(701), name: 'laptop agent', last4: 'x7Qa', created_at: at(20), last_used_at: hoursAgo(2) }],
  },
  '/api/dashboard': {
    // The loop ran two hours ago and a job came an hour ago, whenever the tests run: no stale or quiet banner.
    ...{ hasProfile: true, pipelineRunAt: hoursAgo(2), years: 1, tooSenior: 212, alreadyApplied: 5 },
    fresh: {
      ...{ bar: 80, total: 14, newest: hoursAgo(1) },
      sources: [
        { name: 'Ashby', day: 6 },
        { name: 'Greenhouse', day: 5 },
        { name: 'Jobs by Workable', day: 2 },
        { name: 'Lever', day: 1 },
      ],
    },
    ...{ opsReady: true, recon: { waiting: 3 } },
    matches: [...fresh, ...saved, ...applied],
    // No cursors: with one, the feed asks this map for the next page again and again.
    more: { discovery: null, alerts: null },
    hidden: {
      ...{ applied: 5, ancient: 38, tooSenior: 212, overMaxYears: 64, internship: 9, belowPayFloor: 17 },
      ...{ notAJobPage: 3, sales: 21, abroad: 46, citizensOnly: 4, remoteElsewhere: 29 },
    },
    settings: {
      ...{ vault_min_score: 80, auto_vault: true, last_matched_at: at(23, '05:52') },
      location: 'Pune, Bengaluru, Remote',
    },
  },
  // One answer for the Vault's read, the dismissed list (?dismissedSince=) and a PATCH.
  '/api/vault': {
    // What each saved posting says about experience, by job id.
    experience: {
      [id(111)]: { text: '1 to 3 years', min: 1 },
      [id(112)]: { text: '0 to 1 year', min: 0 },
      [id(113)]: { text: '0 to 1 year', min: 0 },
      [id(114)]: { text: 'Freshers welcome', min: 0 },
    },
    dismissed: [
      {
        ...{ id: id(31), status_changed_at: at(22, '18:20'), notes: null },
        jobs: { title: 'Support Engineer', employer: null, companies: { name: 'Acme' } },
      },
      {
        ...{ id: id(32), status_changed_at: at(21, '07:05'), notes: 'Hidden: asks for 4 years of experience' },
        jobs: { title: 'Platform Engineer', employer: null, companies: { name: 'Borealis' } },
      },
      {
        ...{ id: id(33), status_changed_at: at(19, '13:40'), notes: null },
        jobs: { title: 'QA Engineer', employer: null, companies: { name: 'Cobalt' } },
      },
    ],
    updated: 1,
  },
  '/api/overclock': {
    ...{ ready: true, items: resumes },
    engine: { provider: 'custom', name: 'Home server', model: 'llama-4-scout' },
  },
  '/api/ops': { ok: true },
  // Every kind of coaching in one output, since the kind is in the request body.
  '/api/coach': { output: coach, cached: true },
  '/api/apply/sent': {
    answers: [
      { q: 'First Name', a: 'Asha' },
      { q: 'Last Name', a: 'Rao' },
      { q: 'Email', a: 'asha.rao@example.com' },
      { q: 'Are you legally authorized to work in India?', a: 'Yes' },
      { q: 'What is your notice period?', a: '30 days' },
      { q: 'Why do you want this role?', a: 'I build Python services and search, which is the work of this team.' },
    ],
  },
  // Read by /zero-day in full and by the dashboard for `parked` alone.
  '/api/autopilot': {
    settings: {
      ...{ enabled: false, cities: ['Pune', 'Bengaluru'], remote: true, countryOnly: false, vault: 10 },
      ...{ overclock: 10, concurrency: 2, schedule: '10:00', dryRun: true, perCompany: 2 },
      consents: ['privacy', 'accurate'],
    },
    ...{ cities: ['Pune', 'Bengaluru'], country: 'India', bar: 80, day: '2026-12-23', queue, ready: true },
    supply: {
      Pune: { open: 31, today: 4, week: 12 },
      Bengaluru: { open: 58, today: 7, week: 23 },
      Remote: { open: 19, today: 2, week: 8 },
    },
    parked: queue.filter((q) => q.status === 'needs_you' || q.status === 'failed'),
  },
  '/api/settings/questions': {
    available: true,
    questions: [
      question('which city do you live in', 'Which city do you live in?', {
        ...{ required: true, asked: 4, companies: ['Acme', 'Borealis', 'Cobalt', 'Dune'] },
      }),
      question('do you hold a valid driving licence', 'Do you hold a valid driving licence?', {
        ...{ hash: '0123456789abcdef', type: 'select', options: ['Yes', 'No'], asked: 2 },
        ...{ companies: ['Borealis', 'Dune'], lastAskedAt: at(21, '15:30') },
      }),
      question('describe the largest system you have run', 'Describe the largest system you have run.', {
        ...{ type: 'textarea', lastAskedAt: at(19, '09:00') },
      }),
    ],
  },
  '/api/scout/inbox': { available: true, items: inbox, yes: locked },
  '/api/scout/searches': {
    ...{ available: true, filters: true },
    searches: [
      {
        ...{ id: id(321), user_id: 'user_e2e', name: 'AI roles', terms: ['AI engineer', 'ML engineer'] },
        ...{ places: ['Bengaluru', 'Pune'], min_score: 75, max_years: 2, remote: 'any', visa: false },
        ...{ pay_floor: 1000000, pay_currency: 'INR', ai_only: true },
      },
      {
        ...{ id: id(322), user_id: 'user_e2e', name: 'Backend, remote' },
        ...{ terms: ['backend engineer', 'full-stack engineer'], places: ['India'], min_score: 70, max_years: 1 },
        ...{ remote: 'remote', visa: false, pay_floor: null, pay_currency: 'INR', ai_only: false },
      },
    ],
  },
  '/api/settings': {
    profile,
    dreamCompanies: ['Alder Labs', 'Hazelmere Pay', 'Jacaranda Cloud'],
    recon: { look: null, ready: true },
  },
  '/api/settings/resume': { profile },
  '/api/companies': {
    companies: [
      { name: 'Alder Labs', tier: 'Startup', openJobs: 6, tracked: true, evidence: 'both' },
      { name: 'Birch Health', tier: 'Growth', openJobs: 11, tracked: true, evidence: 'live' },
      { name: 'Cedar Robotics', tier: 'Startup', openJobs: 4, tracked: true, evidence: 'both' },
      { name: 'Elm Street Software', tier: 'Startup', openJobs: 3, tracked: false, evidence: 'live' },
      { name: 'Fernhill Analytics', tier: 'Startup', openJobs: 2, tracked: false, evidence: 'known' },
      { name: 'Hazelmere Pay', tier: 'Growth', openJobs: 9, tracked: true, evidence: 'both' },
      { name: 'Ironbark Systems', tier: 'Startup', openJobs: 5, tracked: true, evidence: 'live' },
      { name: 'Jacaranda Cloud', tier: 'MNC', openJobs: 27, tracked: true, evidence: 'known' },
    ],
  },
  '/api/settings/ai-keys': {
    ...{ available: true, full: true },
    keys: [
      key(1, 'custom', {
        ...{ label: 'Home server', base_url: 'https://llm.example.com/v1', model: 'llama-4-scout' },
        ...{ pin_tailor: true, last_used_at: at(23, '04:30') },
      }),
      key(2, 'groq', {
        ...{ pin_quick: true, last4: 'm3Zt', last_used_at: at(22, '16:10') },
        ...{ last_error: 'Rate limit reached. Try again in 20 seconds.', last_error_at: at(22, '18:40') },
      }),
    ],
  },
  '/api/settings/ai-keys/models': { models: ['openrouter/free', 'llama-4-scout', 'openai/gpt-oss-20b'] },
  '/api/settings/answers': {
    available: true,
    answers: [
      answer(1, 'What is your notice period?', '30 days', 'text', 14, 'import'),
      answer(2, 'Are you legally authorized to work in India?', 'Yes', 'select', 22),
      answer(3, 'How many years of professional Python experience do you have?', '1', 'text', 9),
      answer(
        4,
        'Why do you want to work on search systems?',
        say(
          'I built contract search at my current job and measured the time it saved the support team.',
          'I want to keep working on search quality and response time.',
        ),
        'textarea',
        3,
      ),
    ],
  },
  '/api/settings/learn': { learned: 1 },
  '/api/gmail': { configured: true, ready: true, link: null, alerts: [], drafts: null },
  '/api/plan': { ok: true },
  '/api/usage': {
    ...{ available: true, plan: 'free' },
    limits: { fill: 10, ai: 30, hack_tabs: 3, saved_search: 2, scout: 1 },
    left: { fill: 6, ai: 18, scout: 0 },
  },
  '/api/discovery': {
    ready: true,
    totals: {
      startupmap: { pending: 240, linked: 1320, no_feed: 410, failed: 12 },
      yc: { pending: 35, linked: 610, no_feed: 180, failed: 4 },
      import: { pending: 0, linked: 48, no_feed: 9, failed: 1 },
    },
    startupmap: { syncedAt: at(23, '02:10'), pagesLeft: 18, paused: false, lastError: null },
  },
  '/api/sources/jsearch': {
    ...{ available: true, keySet: true, enabled: true, searches: 4 },
    settings: { terms: ['AI engineer', 'backend engineer'], places: ['Pune', 'Bengaluru'], posted: '3days' },
    ...{ caps: { user: 20, total: 200 }, used: { mine: 8, everyone: 64 } },
  },
  '/api/onboarding': { ok: true },
  '/api/admin/sources': {
    ready: true,
    sources: [
      source('greenhouse', 'Greenhouse', [412, 398], [398, 0], 5214, at(23, '05:55')),
      source('lever', 'Lever', [188, 176], [176, 3], 1630, at(23, '05:52'), at(23, '05:51'), 'HTTP 429 from 3 boards'),
      source('ashby', 'Ashby', [143, 140], [140, 0], 1284, at(23, '05:53')),
      // More than half of its reads failed.
      source(
        'workable',
        'Workable',
        [96, 90],
        [90, 61],
        212,
        at(22, '23:50'),
        at(23, '05:54'),
        'HTTP 403 from the board',
      ),
      // No good read for more than two days.
      source('smartrecruiters', 'SmartRecruiters', [54, 54], [54, 0], 730, at(20, '04:10')),
      source('workablejobs', 'Jobs by Workable', [1, 1], [24, 2], 318, at(23, '05:40'), at(22, '11:20'), 'Timed out'),
      source('hackernews', 'Hacker News', [1, 1], [1, 0], 46, at(23, '03:00')),
      source('personio', 'Personio', [22, 0], [0, 0], 0, null),
    ],
    waiting: [
      {
        name: 'Northwind Robotics',
        source: 'Workable',
        failed: 3,
        until: new Date(Date.now() + 5 * 3600_000).toISOString(),
      },
      { name: 'Acme Health', source: 'Lever', failed: 5, until: new Date(Date.now() + 40 * 3600_000).toISOString() },
    ],
    fresh: {
      ...{ bar: 80, total: 14, newest: hoursAgo(1) },
      sources: [
        { name: 'Ashby', day: 6, near: 5, before: 4 },
        { name: 'Greenhouse', day: 5, near: 3, before: 7 },
        { name: 'Jobs by Workable', day: 2, near: 2, before: 0 },
        { name: 'Lever', day: 1, near: 0, before: 2 },
        { name: 'Hacker News', day: 0, near: 0, before: 1 },
      ],
    },
  },
  '/api/admin/users': {
    ...{ ready: true, flags },
    users: [
      user(1, 'asha.rao@example.com', 'free', ['plans', 'byo_keys', 'answer_memory', 'scout'], [4, 12, 1], {
        ...{ id: 'user_e2e', full_name: 'Asha Rao' },
      }),
      user(2, 'reader.one@example.com', 'free', ['plans'], [10, 30, 1], { plan_requested_at: at(22, '15:20') }),
      user(3, 'tester.two@example.com', 'overclock', flags.slice(0, 6), [23, 85, 4]),
      user(4, 'owner@example.com', 'admin', flags, [0, 2, 0]),
    ],
  },
  '/api/apply/prepare': {
    ...{ source: 'greenhouse', applyUrl: form, formUrl: form, tailoredId: null, kitReady: true, years: 1 },
    ...{ aiConsent: 'yes', history: null, noAi: false, model: 'llama-4-scout', aiError: null, humanized: null },
    ...{ coverLetter: letter, coverPdf: null },
    fields: [
      field('first_name', 'First Name', 'Asha'),
      field('last_name', 'Last Name', 'Rao'),
      field('email', 'Email', 'asha.rao@example.com'),
      field('phone', 'Phone', kit.phone),
      field('resume', 'Resume/CV', '', 'profile', { type: 'file' }),
      field('question_1', 'Portfolio or profile link', portfolio.portfolio, 'profile', { required: false }),
      field('question_2', 'Are you legally authorized to work in India?', 'Yes', 'profile', { type: 'select' }),
      field('question_3', 'Which languages have you used at work?', ['Python', 'TypeScript', 'SQL'], 'profile', {
        type: 'select',
      }),
      field('question_4', 'How many years of Python experience do you have?', '1'),
      field(
        'question_5',
        'Why do you want to work at Alder Labs?',
        say(
          'I built search over 40,000 contracts at Thistledown Software.',
          'Alder Labs works on the same problem for legal teams, at a larger scale.',
          'I want to keep working on search quality and response time.',
        ),
        'ai',
        { type: 'textarea' },
      ),
      // An empty value is a question left to the user.
      field('question_6', 'What is your current salary?', '', 'you', { note: 'Pay questions are yours to answer.' }),
    ],
  },
});

// `ready` is a text each page shows only once its data is on screen.
export const pages: { name: string; path: string; ready: string }[] = [
  { name: 'dashboard', path: '/dashboard', ready: 'AI Engineer, Document Search' },
  { name: 'zero-day', path: '/zero-day', ready: 'Quince & Rowan Analytics' },
  { name: 'outreach', path: '/outreach', ready: 'Cedar Robotics' },
  { name: 'recon', path: '/recon', ready: 'Backend Engineer, Search' },
  { name: 'settings', path: '/settings', ready: '3 WAITING' },
  { name: 'onboarding', path: '/onboarding', ready: 'STEP 1/8' },
  { name: 'admin-sources', path: '/admin/sources', ready: 'Hacker News' },
  { name: 'admin-users', path: '/admin/users', ready: 'tester.two@example.com' },
  { name: 'assist', path: '/assist/' + id(1), ready: 'OPEN THE FORM' },
  {
    name: 'share',
    path: '/share?url=https%3A%2F%2Fjobs.example.com%2Froles%2Fml-engineer',
    ready: 'RADAR has no match for',
  },
];
