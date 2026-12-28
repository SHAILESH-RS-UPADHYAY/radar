import { NextRequest, NextResponse, after } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { extractSkills } from '@/lib/scraper/utils';
import { resolveDreamCompanyIds } from '@/lib/discovery/dream-companies';
import { runScrape } from '@/lib/pipeline/scrape';
import { extractPdfText } from '@/lib/resume/resume';
import { resumeProblem } from '@/lib/validate';
import { onboardingResume, splitList } from '@/lib/resume/profile';
import { serverError } from '@/lib/api';
import { countryFrom, homeOf, tidyPlaces } from '@/lib/geo/city-companies';
import { movedHome } from '@/lib/pipeline/country';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

function parseJsonArray(value: FormDataEntryValue | null): string[] {
  if (!value || typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return value ? [value] : [];
  }
}

export async function POST(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const formData = await req.formData();
    const resumeFile = formData.get('resume') as File | null;
    const locations = parseJsonArray(formData.get('location'));
    const location = tidyPlaces(locations).join(', ');
    const country = countryFrom(formData.get('country'))?.name ?? 'India';
    const careerStage = (formData.get('career_stage') as string) || 'Experienced';
    const isFresher = careerStage === 'Fresher' || careerStage === 'Intern';
    const experienceYears = parseInt((formData.get('experience_years') as string) || '0', 10) || 0;
    const currentRole = (formData.get('current_role') as string) || '';
    const targetRoles = parseJsonArray(formData.get('target_roles'))
      .map((r) => r.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 5);
    const educationLevel = (formData.get('education_level') as string) || '';
    const passingYear = (formData.get('passing_year') as string) || '';
    const fieldOfStudy = (formData.get('field_of_study') as string) || '';
    const dreamCompanies = parseJsonArray(formData.get('dream_companies'));
    const manualSkillsRaw = (formData.get('manual_skills') as string) || '';
    const manualProjects = (formData.get('manual_projects') as string) || '';
    const manualBio = (formData.get('manual_bio') as string) || '';

    const supabase = createServerClient();
    let resumeText = '';

    if (resumeFile && resumeFile.size > 0) {
      const problem = resumeProblem(resumeFile);
      if (problem) return NextResponse.json({ error: problem }, { status: 400 });
      try {
        resumeText = await extractPdfText(resumeFile);
      } catch (err) {
        console.error('[ONBOARDING] PDF read failed:', err instanceof Error ? err.message : err);
        return NextResponse.json(
          { error: 'This PDF could not be read. Save it again as a PDF (File → Save as PDF) and retry.' },
          { status: 422 },
        );
      }
    }

    // Onboarding again never erases: an existing resume stays unless a new PDF came, and skills only grow.
    const { data: existing, error: existingErr } = await supabase
      .from('user_profiles')
      .select('resume_text, skills, current_role, country')
      .eq('id', userId)
      .maybeSingle();
    if (existingErr) return serverError('API /onboarding', existingErr);
    const wanted = targetRoles.length ? targetRoles : currentRole ? [currentRole] : [];
    // No PDF: the role and education you gave stand in for a resume, so matching has something to read.
    const noResume = !resumeText && !existing?.resume_text;
    const manual = [
      noResume && wanted.length > 0 && `TARGET ROLES: ${wanted.join(', ')}`,
      noResume && educationLevel && `EDUCATION: ${educationLevel} in ${fieldOfStudy} (${passingYear})`,
      manualSkillsRaw && `SKILLS: ${manualSkillsRaw}`,
      manualProjects && `PROJECTS: ${manualProjects}`,
      manualBio && `ADDITIONAL BIO: ${manualBio}`,
    ]
      .filter(Boolean)
      .map((line) => line + '\n')
      .join('');
    const parsedManualSkills = manualSkillsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const kept = onboardingResume(existing, { text: resumeText, manual, skills: parsedManualSkills });
    resumeText = kept.resumeText;
    const skills = [...new Set([...kept.skills, ...extractSkills(resumeText)])];

    const { error: upsertErr } = await supabase.from('user_profiles').upsert(
      {
        id: userId,
        location,
        country,
        is_fresher: isFresher,
        experience_years: experienceYears,
        // Roles live in current_role, comma-separated (the column Preferences and the matcher read). The roles you
        // picked join the ones already saved: onboarding again never erases.
        ...(wanted.length
          ? {
              current_role: [
                ...new Map(
                  [...splitList(existing?.current_role), ...wanted.map((r) => r.replace(/,/g, ' '))].map((r) => [
                    r.toLowerCase(),
                    r,
                  ]),
                ).values(),
              ]
                .slice(0, 8)
                .join(', '),
            }
          : {}),
        skills,
        resume_text: resumeText || null,
        resume_embedding_v2: null, // rebuilt from this resume by the next match
      },
      { onConflict: 'id' },
    );

    if (upsertErr) {
      console.error('[ONBOARDING] DB Error:', upsertErr);
      return serverError('API /onboarding', upsertErr);
    }
    if (existing && homeOf(existing.country) !== homeOf(country)) await movedHome(supabase, userId, homeOf(country));

    // Your dream companies are replaced only by a new choice, never cleared by a run that brought none.
    const dreamIds = await resolveDreamCompanyIds(supabase, dreamCompanies);
    if (dreamIds.length > 0) {
      await supabase.from('user_dream_companies').delete().eq('user_id', userId);
      const { error: dreamErr } = await supabase
        .from('user_dream_companies')
        .insert(dreamIds.map((company_id) => ({ user_id: userId, company_id })));
      if (dreamErr) console.error('[ONBOARDING] Dream companies error:', dreamErr.message);
    }

    // Refresh the user's dream companies after the response is sent, so a slow ATS can't
    // time out onboarding. Runs within the same maxDuration; the cron picks up anything cut off.
    if (dreamIds.length > 0) {
      after(async () => {
        try {
          const summary = await runScrape(supabase, { budgetMs: 45_000, companyIds: dreamIds });
          console.log('[ONBOARDING] Dream-company scrape:', summary.scraped, 'companies,', summary.totalJobs, 'jobs');
        } catch (scrapeErr) {
          console.warn(
            '[ONBOARDING] Dream-company scrape failed:',
            scrapeErr instanceof Error ? scrapeErr.message : scrapeErr,
          );
        }
      });
    }

    return NextResponse.json({
      success: true,
      hasResume: !!resumeText,
      skillCount: skills.length,
      dreamCompanyCount: dreamIds.length,
    });
  } catch (error: unknown) {
    const err = error as { message?: string };
    console.error('[ONBOARDING] General Error:', err);
    return serverError('API /onboarding', err);
  }
}
