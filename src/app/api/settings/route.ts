import { AGE_DAYS } from '@/lib/discovery/age';
import { ANY_YEARS, MAX_YEARS } from '@/lib/discovery/max-years';
import { NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { resolveDreamCompanyIds } from '@/lib/discovery/dream-companies';
import { normalizeSkill } from '@/lib/scraper/utils';
import { loadSettingsProfile } from '@/lib/resume/profile';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { cleanKit, cleanPortfolio, MAX_DREAM_COMPANIES } from '@/lib/validate';
import { serverError, bodyOf } from '@/lib/api';
import { isReconLook, RECON_LOOKS, reconLook } from '@/lib/scout/look';
import { flagFor } from '@/lib/user-flags';
import { countryFrom, homeOf, tidyPlaces } from '@/lib/geo/city-companies';
import { freeCountryLimited } from '@/lib/pipeline/country';
import { syncVault } from '@/lib/pipeline/match';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const supabase = createServerClient();
    const [profile, { data: dream }, recon] = await Promise.all([
      loadSettingsProfile(supabase, userId),
      supabase.from('user_dream_companies').select('companies(name)').eq('user_id', userId),
      // Null where Recon is not switched on: there is no inbox to choose a look for.
      flagFor(supabase, userId, 'scout').then((on) => (on ? reconLook(supabase, userId) : null)),
    ]);
    const dreamCompanies = (dream || [])
      .map((d) => (Array.isArray(d.companies) ? d.companies[0] : d.companies) as { name: string } | null)
      .filter(Boolean)
      .map((c) => c!.name);
    return NextResponse.json({ profile, dreamCompanies, recon });
  } catch (err) {
    return serverError('API /settings', err);
  }
}

interface SettingsPatch {
  full_name?: unknown;
  target_roles?: unknown;
  location?: unknown;
  country?: unknown;
  is_fresher?: unknown;
  experience_years?: unknown;
  skills?: unknown;
  vault_min_score?: unknown;
  auto_vault?: unknown;
  posting_max_age_days?: unknown;
  max_exp_years?: unknown;
  recon_look?: unknown;
  auto_overclock?: unknown;
  overclock_daily_cap?: unknown;
  dream_companies?: unknown;
  portfolio?: unknown;
  application_kit?: unknown;
}

const strings = (v: unknown) =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim())
        .filter(Boolean)
    : null;

export async function PATCH(req: Request) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = ((await bodyOf(req, {})) ?? {}) as SettingsPatch;
  const update: Record<string, unknown> = {};
  if (typeof body.full_name === 'string') update.full_name = body.full_name.trim().slice(0, 120) || null;
  if (typeof body.location === 'string')
    update.location = tidyPlaces(body.location.slice(0, 300).split(',')).join(', ') || null;
  if (body.country !== undefined) {
    const country = countryFrom(body.country);
    if (!country) return NextResponse.json({ error: 'Choose a country from the list.' }, { status: 400 });
    update.country = country.name;
  }
  if (typeof body.is_fresher === 'boolean') update.is_fresher = body.is_fresher;
  if (typeof body.experience_years === 'number')
    update.experience_years = Math.max(0, Math.min(50, Math.round(body.experience_years)));
  const roles = strings(body.target_roles);
  if (roles) {
    const unique = [...new Map(roles.map((r) => [r.toLowerCase(), r.replace(/,/g, ' ').slice(0, 60)])).values()];
    update.current_role = unique.slice(0, 8).join(', ') || null;
  }
  const skills = strings(body.skills);
  if (skills) update.skills = [...new Set(skills.map(normalizeSkill))].slice(0, 100);
  if (typeof body.vault_min_score === 'number')
    update.vault_min_score = Math.max(0, Math.min(100, Math.round(body.vault_min_score)));
  if (typeof body.auto_vault === 'boolean') update.auto_vault = body.auto_vault;
  if (body.posting_max_age_days !== undefined) {
    if (!AGE_DAYS.includes(body.posting_max_age_days as never))
      return NextResponse.json({ error: 'posting_max_age_days: ' + AGE_DAYS.join(' | ') }, { status: 400 });
    update.posting_max_age_days = body.posting_max_age_days;
  }
  if (body.max_exp_years !== undefined) {
    if (body.max_exp_years !== null && !MAX_YEARS.includes(body.max_exp_years as never))
      return NextResponse.json(
        { error: 'max_exp_years: ' + MAX_YEARS.join(', ') + ' or null for any' },
        { status: 400 },
      );
    update.max_exp_years = body.max_exp_years ?? ANY_YEARS;
  }
  if (body.recon_look !== undefined) {
    if (!isReconLook(body.recon_look))
      return NextResponse.json({ error: 'recon_look: ' + RECON_LOOKS.join(', ') }, { status: 400 });
    update.recon_look = body.recon_look;
  }
  if (typeof body.auto_overclock === 'boolean') update.auto_overclock = body.auto_overclock;
  if (typeof body.overclock_daily_cap === 'number')
    update.overclock_daily_cap = Math.max(0, Math.min(20, Math.round(body.overclock_daily_cap)));
  if (body.portfolio !== undefined) {
    const portfolio = cleanPortfolio(body.portfolio);
    if (typeof portfolio === 'string') return NextResponse.json({ error: portfolio }, { status: 400 });
    update.portfolio = portfolio;
  }
  if (body.application_kit !== undefined) update.application_kit = cleanKit(body.application_kit);
  const dream = strings(body.dream_companies);

  if (!Object.keys(update).length && !dream) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });

  try {
    const supabase = createServerClient();
    if (Object.keys(update).length) {
      // Skills/location feed the resume embedding when there is no resume text; force a recompute.
      if (update.skills || update.location) {
        const { data: p } = await supabase.from('user_profiles').select('resume_text').eq('id', userId).maybeSingle();
        if (!p?.resume_text) update.resume_embedding_v2 = null;
      }
      const { error } = await supabase.from('user_profiles').update(update).eq('id', userId);
      if (isSchemaMissing(error))
        return NextResponse.json(
          {
            error:
              'posting_max_age_days' in update
                ? 'The posting age window needs migration 031. Run supabase/migrations/031_posting_age_window.sql.'
                : 'max_exp_years' in update
                  ? 'Max experience required needs migration 046. Run supabase/migrations/046_max_experience.sql.'
                  : 'recon_look' in update
                    ? 'The Recon look needs migration 047. Run supabase/migrations/047_recon_look.sql.'
                    : update.application_kit
                      ? 'The Application Kit needs migration 009. Run supabase/migrations/009_sources_apply_kit.sql.'
                      : update.portfolio
                        ? 'Portfolio needs migration 008. Run supabase/migrations/008_portfolio.sql.'
                        : 'This setting needs migration 007. Run supabase/migrations/007_discovery_verify_autopilot.sql.',
          },
          { status: 503 },
        );
      if (error) return serverError('API /settings', error);
    }

    if (dream) {
      const ids = await resolveDreamCompanyIds(supabase, dream.slice(0, MAX_DREAM_COMPANIES));
      await supabase.from('user_dream_companies').delete().eq('user_id', userId);
      if (ids.length) {
        const { error } = await supabase
          .from('user_dream_companies')
          .insert(ids.map((company_id) => ({ user_id: userId, company_id })));
        if (error) return serverError('API /settings', error);
      }
    }
    // A new bar, maximum or country (or auto-vault switched on) moves the jobs now, not at the next scan.
    let vault: { added: number; removed: number } | null = null;
    if ('country' in update) await freeCountryLimited(supabase, userId, homeOf(update.country as string));
    if (['vault_min_score', 'auto_vault', 'max_exp_years', 'country'].some((k) => k in update)) {
      const { data: p } = await supabase
        .from('user_profiles')
        .select('vault_min_score, auto_vault, is_fresher, experience_years')
        .eq('id', userId)
        .single();
      if (p) vault = await syncVault(supabase, userId, p);
    }
    // Echo the saved profile so the page shows exactly what was stored (e.g. normalised skills).
    return NextResponse.json({ ok: true, profile: await loadSettingsProfile(supabase, userId), vault });
  } catch (err) {
    return serverError('API /settings', err);
  }
}
