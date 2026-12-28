/* eslint-disable @typescript-eslint/no-explicit-any */

import { cleanKit } from '@/lib/validate';
import { foundFacts, ownSources } from '@/lib/apply/sources';
import { NextResponse, type NextRequest } from 'next/server';
import { auth, currentUser } from '@clerk/nextjs/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/client';
import { isUuid } from '@/lib/validate';
import { loadSettingsProfile, splitList } from '@/lib/resume/profile';
import { applicationFormUrl, readApplicationForm, type ApplicationForm } from '@/lib/apply/form';
import { answerForm, isCoverLetter, isOwner, noAiRule, type Candidate } from '@/lib/apply/answers';
import { cityOf } from '@/lib/apply/home';
import { usdRates } from '@/lib/apply/fx';
import { renderLetterPdf } from '@/lib/resume/pdf';
import { Resume, resumeToText, type TailorOutput } from '@/lib/ai/tailor';
import { historyOf } from '@/lib/apply/history';
import { keyHeader, serverError } from '@/lib/api';
import { guard } from '@/lib/guard';
import { withAccount } from '@/lib/ai/route';
import { recallAnswers, usedAnswer } from '@/lib/apply/answer-bank';
import { keepOpenQuestions } from '@/lib/apply/open-questions';
import { notNow } from '@/lib/apply/start';

// Drafting plus HUMANIZE's validate → fix rounds on a slow model can take a few minutes.
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// Questions the extension read on the open form (a third-party page): plain data, size-capped.
const PageField = z.object({
  name: z.string().min(1).max(80),
  label: z.string().trim().min(1).max(600),
  // 'file': only a cover-letter upload is sent from the page, for RADAR to write the letter and attach it.
  type: z.enum(['text', 'email', 'tel', 'url', 'textarea', 'select', 'multiselect', 'file']),
  required: z.boolean(),
  options: z.array(z.string().max(300)).max(200).optional(),
  help: z.string().max(300).optional(),
});
const Body = z.object({
  matchId: z.string().refine(isUuid),
  /** false = profile facts only, no AI: the instant first fill. */
  draft: z.boolean().optional(),
  /** Questions of a form that is open already. Without them the call starts one, and notNow can refuse it. */
  fields: z.array(PageField).min(1).max(80).optional(),
  /** Only the question whether the form may be started: HACK asks before it opens a tab. */
  check: z.boolean().optional(),
});

/** The answer when notNow said no, or could not tell: then nothing is started either. */
const refusal = (no: string | Error | null) =>
  no instanceof Error
    ? serverError('API /apply/prepare', no)
    : no
      ? NextResponse.json({ error: no }, { status: 409 })
      : null;

// POST { matchId, draft?, fields? } — FORM://INTERCEPT for one of your matches: read the posting's application form
// (or take the questions the extension read on the open form), fill what your profile and Application Kit say, draft
// the rest with the AI in your voice, then HUMANIZE it (validate → fix until nothing reads AI-written). Nothing is
// sent to the employer from here: INFILTRATE shows the answers and the extension (or the RADAR FILL bookmark) fills the
// form in your own browser, where HACK sends a complete one after its fuse unless you press HOLD.
async function handlePost(req: NextRequest) {
  const startedAt = Date.now();
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Expected { matchId, draft?, fields? }' }, { status: 400 });
  const body = parsed.data;

  const supabase = createServerClient();
  const start = body.fields ? null : notNow(supabase, userId, body.matchId).catch((e: Error) => e);
  if (body.check) return refusal(await start) ?? NextResponse.json({ ok: true });
  const [{ data: match, error }, profile, { data: resume }, user, no] = await Promise.all([
    supabase
      .from('match_scores')
      .select(
        'id, job_id, jobs!inner(id, external_id, title, description, location, apply_url, employer, salary_min, salary_max, salary_currency, companies!inner(name, ats_provider, ats_identifier))',
      )
      .eq('user_id', userId)
      .eq('id', body.matchId)
      .maybeSingle(),
    loadSettingsProfile(supabase, userId),
    supabase.from('user_profiles').select('resume_text, master_resume').eq('id', userId).maybeSingle(),
    currentUser(),
    start,
  ]);
  if (error) return serverError('API /apply/prepare', error);
  if (!match || !profile) return NextResponse.json({ error: 'Match not found' }, { status: 404 });
  const refused = refusal(no);
  if (refused) return refused;
  // A fill is counted once the match is known to be yours: a bad id costs nothing.
  const limited = await guard(userId, 'fill', 30);
  if (limited) return limited;
  const job = (Array.isArray(match.jobs) ? match.jobs[0] : match.jobs) as any;
  const company = Array.isArray(job.companies) ? job.companies[0] : job.companies;
  // A page you added yourself ("Your finds") has no location, so "authorised to work in the country you are applying
  // to?" got "No" for a Mistral role open in Mumbai (2026-12-10). The feed copy of the same posting has it.
  if (!job.location) {
    const id = String(job.apply_url || '')
      .split('?')[0]
      .match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\/jobs\/(\d{6,})/i);
    const ext = id && (id[1] || id[0]);
    if (ext) {
      const { data: feed } = await supabase
        .from('jobs')
        .select('location')
        .eq('external_id', ext)
        .not('location', 'is', null)
        .limit(1)
        .maybeSingle();
      if (feed?.location) job.location = feed.location;
    }
  }

  // The tailored resume for this job, if OVERCLOCK made one (table from migration 005).
  const { data: tailored } = await supabase
    .from('tailored_resumes')
    .select('id, content')
    .eq('user_id', userId)
    .eq('job_id', job.id)
    .maybeSingle();
  let tailoredText: string | null = null;
  try {
    tailoredText = tailored ? resumeToText((JSON.parse(tailored.content) as TailorOutput).resume) : null;
  } catch {
    tailoredText = null;
  }

  const form: ApplicationForm = body.fields
    ? { source: 'page', fields: body.fields }
    : await readApplicationForm({
        provider: company.ats_provider,
        identifier: company.ats_identifier,
        externalId: job.external_id,
        applyUrl: job.apply_url,
      });

  const kit = cleanKit(profile.application_kit);
  const links = profile.portfolio;
  const master = Resume.safeParse(resume?.master_resume).data ?? null;
  const email = user?.primaryEmailAddress?.emailAddress || '';
  const owner = isOwner({ email });
  const places = splitList(profile.location);
  const candidate: Candidate = {
    fullName: profile.full_name || user?.fullName || '',
    email,
    phone: kit?.phone || '',
    // Where you live (a taught answer), not the first of the cities you would work in: that one stands in for the
    // owner's own city only.
    city: owner
      ? ['city', 'location city', 'where is your current location', 'current city']
          .map((k) => kit?.learned?.[k])
          .find(Boolean) ||
        places.find((c) => c.toLowerCase() !== 'remote') ||
        ''
      : cityOf({
          learned: kit?.learned,
          places,
          contact: master?.contact || [],
          resumeText: resume?.resume_text || '',
        }),
    country: profile.country,
    languages: kit?.languages || '',
    linkedin: links?.linkedin || '',
    github: links?.github || '',
    portfolio: links?.portfolio || '',
    website: links?.website || '',
    currentCompany: kit?.current_company || '',
    currentTitle: kit?.current_title || '',
    noticePeriod: kit?.notice_period || '',
    currentCtc: kit?.current_ctc || '',
    expectedCtc: kit?.expected_ctc || '',
    currency: kit?.currency || '',
    expectedEur: kit?.expected_eur || '',
    expectedUsd: kit?.expected_usd || '',
    coverLetter: kit?.cover_letter || '',
    workAuthorization: kit?.work_authorization || '',
    needsSponsorship: kit?.needs_sponsorship || '',
    willingToRelocate: kit?.willing_to_relocate || '',
    flexibleShifts: kit?.flexible_shifts || '',
    remoteOk: kit?.remote_ok || '',
    aiConsent: kit?.ai_consent || '',
    gender: kit?.gender || '',
    pronouns: kit?.pronouns || '',
    veteranStatus: kit?.veteran_status || '',
    disabilityStatus: kit?.disability_status || '',
    educationStart: kit?.education_start || '',
    educationEnd: kit?.education_end || '',
    voiceNotes: kit?.voice_notes || '',
    story: kit?.my_story || '',
    learned: kit?.learned || {},
    experienceYears: profile.is_fresher ? 0 : profile.experience_years,
    skills: profile.skills.length ? profile.skills : profile.resume_skills,
    targetRoles: profile.target_roles,
    projects: links?.projects || [],
  };

  // Your own pages are read only when the AI answers: the first, instant fill waits for nothing.
  const sources =
    body.draft === false ? '' : await ownSources({ portfolio: candidate.portfolio, github: candidate.github }, owner);
  const result = await answerForm(form.fields, candidate, {
    job: {
      title: job.title,
      company: job.employer || company.name,
      location: job.location,
      description: job.description || '',
      salary: { min: job.salary_min ?? null, max: job.salary_max ?? null, currency: job.salary_currency ?? null },
      rates: await usdRates(),
    },
    resumeText: resume?.resume_text || '',
    tailoredText,
    sources,
    // Leaves a margin under maxDuration; the form tab waits for the answers meanwhile.
    deadline: startedAt + 240_000,
    draft: body.draft,
  });

  // NEEDS YOU, from memory (answer_memory flag): an empty field you answered before on another form, by meaning.
  // 0.90 and up fills it; 0.78 to 0.90 is offered for a one-tap confirm and the field stays yours.
  const yours = result.fields.filter((x) => x.by === 'you' && !x.value && x.type !== 'file');
  (await recallAnswers(supabase, userId, yours.slice(0, 15))).forEach((hit, i) => {
    if (!hit) return;
    if (hit.mode === 'fill') {
      Object.assign(yours[i], { value: hit.answer, by: 'profile', note: 'from memory' });
      void usedAnswer(supabase, hit.id, userId);
    } else Object.assign(yours[i], { suggest: hit.answer, note: 'from memory: confirm it' });
  });

  // What is still yours on this form goes to Preferences > Open questions (migration 051), where one answer fills
  // every later form. Not from the instant first fill, whose written answers are still to come, nor when the AI
  // failed, nor for RADAR's own standard questions, which no form asked. A question past the fifteenth was not
  // looked up in memory above, so nobody knows yet whether it is open: it waits for a form that asks it sooner.
  const unchecked = new Set(yours.slice(15));
  if (body.draft !== false && form.source !== 'standard' && !result.aiError)
    await keepOpenQuestions(
      supabase,
      userId,
      result.fields.filter((f) => !unchecked.has(f)),
      { id: job.id, company: job.employer || company.name || '' },
    ).catch((e: Error) => console.error('[OPEN QUESTIONS] not kept:', e.message));

  // A fact found in your own pages or resume is kept for the next form. An answer you already taught is never replaced.
  const found = foundFacts(
    result.fields,
    `${resume?.resume_text || ''}\n${sources}`,
    kit.learned,
    job.employer || company.name,
  );
  if (Object.keys(found).length) {
    const { data: now } = await supabase.from('user_profiles').select('application_kit').eq('id', userId).maybeSingle();
    const latest = cleanKit(now?.application_kit);
    const { error: e } = now
      ? await supabase
          .from('user_profiles')
          .update({ application_kit: cleanKit({ ...latest, learned: { ...found, ...latest.learned } }) })
          .eq('id', userId)
      : { error: null };
    if (e) console.error('[SOURCES] found facts not kept:', e.message);
  }

  const answer = {
    source: form.source,
    applyUrl: job.apply_url,
    formUrl: applicationFormUrl({
      provider: company.ats_provider,
      identifier: company.ats_identifier,
      externalId: job.external_id,
      applyUrl: job.apply_url,
    }),
    tailoredId: tailored?.id ?? null,
    kitReady: !!kit,
    years: candidate.experienceYears ?? null,
    aiConsent: kit.ai_consent === 'yes',
    // Experience and Education entries for a form that takes them one by one, from the stored master resume.
    history: historyOf(master, {
      start: kit.education_start,
      end: kit.education_end,
    }),
    noAi: noAiRule([...form.fields.map((f) => `${f.label}. ${f.help || ''}`), job.description || ''].join('\n')),
    ...result,
    // The form has an upload for the letter: the same text as a PDF, for the extension to attach.
    coverPdf:
      result.coverLetter && result.fields.some((f) => f.type === 'file' && isCoverLetter(f))
        ? {
            name: `${candidate.fullName || 'Cover Letter'} - Cover Letter - ${job.employer || company.name}.pdf`.replace(
              /[\\/:*?"<>|]/g,
              ' ',
            ),
            data: Buffer.from(
              await renderLetterPdf(
                candidate.fullName,
                [candidate.email, candidate.phone, candidate.city, candidate.linkedin, candidate.portfolio],
                result.coverLetter,
              ),
            ).toString('base64'),
          }
        : null,
  };
  return NextResponse.json(answer, { headers: keyHeader(result.aiCode) });
}

// Each AI call inside runs on this account's own key (byo_keys flag; route.ts).
export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return handlePost(req);
  return withAccount(createServerClient(), userId, () => handlePost(req));
}
