import { describe, expect, it } from 'vitest';
import type { TailoredResume } from '@/lib/ai/tailor';
import { applyPlan, numbered, plain, resumeToText, unmatched, type Plan } from './master';

const master: TailoredResume = {
  name: 'Asha Rao',
  headline: 'AI Engineer · LLMs · RAG',
  contact: ['asha@example.com'],
  summary: 'I build **LLM** agents and RAG search for support teams.',
  skills: [
    { group: 'AI', items: ['LLMs (OpenAI, Gemini)', 'RAG', 'AI agents'] },
    { group: 'Backend', items: ['Python', 'FastAPI', 'Docker'] },
  ],
  experience: [
    {
      title: 'AI Engineer',
      company: 'Acme',
      location: '',
      dates: '2025 – Present',
      bullets: [
        'Built **AgentHub**, where staff run AI agents with approval steps.',
        'Shipped a RAG assistant over 12,000 documents; p95 latency fell to 660ms.',
        'Own the Docker images and the GitHub Actions pipeline.',
      ],
    },
  ],
  projects: [
    { name: 'Vettly', stack: 'Python, Deepgram', link: '', bullets: ['Runs mock interviews over WebSockets.'] },
    { name: 'RADAR', stack: 'Next.js, Supabase, Slack', link: '', bullets: ['Collects jobs from 30+ sources.'] },
  ],
  education: [{ degree: 'B.E. CSE', school: 'CU', dates: '2022 – 2026', details: 'Coursework: Machine Learning, NLP' }],
  extras: [],
};
const empty: Plan = { project_order: [], bullet_order: [], skill_order: [], swaps: [] };
const ctx = {
  posting: 'Senior AI Engineer at Northwind. Build agentic workflows and REST APIs with Python. Kubernetes a plus.',
  company: 'Northwind',
  skills: ['python'],
};

describe('applyPlan', () => {
  it('lets a swap in only when every new word is the posting’s and it adds no fact', () => {
    const swaps = [
      { id: 'E1.1', from: 'AI agents', to: 'agentic workflows' },
      { id: 'E1.2', from: '12,000 documents', to: '15,000 documents' },
      { id: 'E1.2', from: 'p95 latency', to: 'p95 throughput' },
      { id: 'E1.3', from: 'Docker images', to: 'Kubernetes images' },
      { id: 'E1.3', from: 'the Docker images', to: 'the Docker' },
      { id: 'S', from: 'RAG search', to: 'agentic search' },
      { id: 'S', from: 'support teams', to: 'Northwind teams' },
      { id: 'S', from: 'build', to: 'design' },
      { id: 'P1.1', from: 'mock interviews', to: 'Python practice interviews' },
      // Quoted context is trimmed: only the end of the line changes.
      {
        id: 'P1.1',
        from: 'Runs mock interviews over WebSockets',
        to: 'Runs mock interviews over WebSockets with Python',
      },
      { id: 'S', from: 'nothing like this', to: 'REST APIs' },
      { id: 'S', from: '**LLM**', to: 'LLM' },
      { id: 'S', from: 'LLM agents', to: 'AI agents' },
      // The model left out the ** around AgentHub; the swap is still read as "Built" to "Developed".
      { id: 'E1.1', from: 'Built AgentHub', to: 'Developed AgentHub' },
      { id: 'E9.1', from: 'a', to: 'b' },
    ];
    const out = applyPlan(master, { ...empty, swaps }, ctx);
    expect(out.edits).toEqual([
      {
        where: 'AI Engineer at Acme, bullet 1',
        from: 'AI agents',
        to: 'agentic workflows',
        text: 'Built **AgentHub**, where staff run agentic workflows with approval steps.',
        at: 36,
      },
      {
        where: 'Vettly, bullet 1',
        from: 'WebSockets',
        to: 'WebSockets with Python',
        text: 'Runs mock interviews over WebSockets with Python.',
        at: 26,
      },
    ]);
    expect(out.skipped.map((s) => `${s.from} → ${s.to}: ${s.why}`)).toEqual([
      '12,000 → 15,000: it adds a number',
      'latency → throughput: it would change the words around a number',
      'Docker → Kubernetes: your resume does not show Kubernetes',
      'Docker images → Docker: it brings in none of the posting’s skills',
      'RAG → agentic: it drops RAG',
      'support → Northwind: it names the company',
      'build → design: it brings in none of the posting’s skills',
      'mock → Python practice: the posting does not say "practice"',
      'nothing like this → REST APIs: those words are not in that line',
      '**LLM** → LLM: it would change bold text',
      'LLM → AI: it would change bold text',
      'Built → Developed: it brings in none of the posting’s skills',
      'a → b: there is no such line',
    ]);
    expect(out.resume.summary).toBe(master.summary);
    expect(out.resume.experience[0].bullets.slice(1)).toEqual(master.experience[0].bullets.slice(1));
  });

  it('needs a skill new to the line, not another form of one it already names', () => {
    const m = structuredClone(master);
    m.projects[0].bullets = ['Answers questions with an LLM over WebSockets.'];
    const swaps = [{ id: 'P1.1', from: 'questions with an LLM', to: 'questions with LLMs' }];
    const out = applyPlan(m, { ...empty, swaps }, { ...ctx, posting: ctx.posting + ' LLMs' });
    expect(out.skipped.map((s) => s.why)).toEqual(['it brings in none of the posting’s skills']);
  });

  it('keeps a swap out when it would push the line onto another one', () => {
    const swaps = [{ id: 'E1.3', from: 'pipeline', to: 'pipeline for FastAPI' }];
    const fits = (_id: string, before: string, after: string) => after.length <= before.length + 4;
    const out = applyPlan(master, { ...empty, swaps }, { ...ctx, posting: ctx.posting + ' FastAPI', fits });
    expect(out.edits).toEqual([]);
    expect(out.skipped[0].why).toBe('it would add a line to a full page');
  });

  it('reorders bullets, projects and skills, never dropping anything', () => {
    const plan: Plan = {
      ...empty,
      project_order: [2, 1],
      bullet_order: [
        { entry: 'E1', order: [3, 1, 2] },
        { entry: 'P1', order: [1, 1] }, // not a permutation: ignored
      ],
      skill_order: [
        { group: 'K2 Backend', items: ['Docker', 'Slack', 'Terraform'] },
        { group: 'AI', items: ['AI agents', 'Machine Learning'] },
      ],
    };
    const out = applyPlan(master, plan, ctx);
    expect(out.resume.experience[0].bullets[0]).toBe(master.experience[0].bullets[2]);
    expect(out.resume.experience[0].bullets).toHaveLength(3);
    expect(out.resume.projects.map((p) => p.name)).toEqual(['RADAR', 'Vettly']);
    // Slack is in a project's stack and Machine Learning in the coursework, so they may join; Terraform is nowhere.
    expect(out.resume.skills[1].items).toEqual(['Docker', 'Slack', 'Python', 'FastAPI']);
    expect(out.resume.skills[0].items).toEqual(['AI agents', 'Machine Learning', 'LLMs (OpenAI, Gemini)', 'RAG']);
    expect(out.skipped).toEqual([
      { where: 'Skills · Backend', from: '', to: 'Terraform', why: 'it is not on your resume' },
    ]);
    expect(out.moves).toEqual([
      'AI Engineer at Acme: "Own the Docker images and the…" now comes first',
      'Projects in this order: RADAR, Vettly',
      'Skills · Backend: Docker moved up; added Slack (already in your resume)',
      'Skills · AI: AI agents moved up; added Machine Learning (already in your resume)',
    ]);
  });

  it('changes nothing for an empty plan', () => {
    const out = applyPlan(master, empty, ctx);
    expect(out.resume).toEqual(master);
    expect(out.changes).toEqual([]);
  });
});

describe('unmatched', () => {
  const pdfText = resumeToText(master)
    .replace('approval steps', 'approval\nsteps')
    .replace('2025 – Present', '2025 - Present');
  it('accepts the resume across line breaks and punctuation, and names any reworded part', () => {
    expect(unmatched(master, pdfText)).toEqual([]);
    const reworded = structuredClone(master);
    reworded.experience[0].bullets[1] = 'Shipped a retrieval assistant over 12,000 documents.';
    expect(unmatched(reworded, pdfText)).toEqual(['Shipped a retrieval assistant over 12,000 documents.']);
  });
});

describe('numbered', () => {
  it('names every part a plan can point at', () => {
    const view = numbered(master);
    for (const id of ['H: ', 'S: ', 'K1 AI: ', 'E1.3: ', 'P2.1: ']) expect(view).toContain(id);
    expect(plain('**x** and **y**')).toBe('x and y');
  });
});
