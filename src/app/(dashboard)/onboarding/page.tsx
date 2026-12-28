'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable react/no-unescaped-entities */

import { useState, useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { RadarLogo } from '@/components/hud/RadarLogo';
import { useUser } from '@clerk/nextjs';
import { useApi } from '@/lib/hooks/use-api';
import { keepResumeFile } from '@/lib/apply/client';
import { motion, AnimatePresence } from 'framer-motion';
import { TiltCard } from '@/components/onboarding/TiltCard';
import { LookWall } from '@/components/looks/LookWall';
import { Toast, type Notice } from '@/components/hud/Toast';
import { AiKeyDesk, useAiKeys } from '@/components/settings/AiKeys';
import { useExtension } from '@/lib/integrations/extension';
import { SENDS_ITSELF } from '@/lib/site';
import { CountrySelect } from '@/components/hud/CountrySelect';
import {
  TOP_CITIES,
  cityList,
  REMOTE_REGIONS,
  FIELDS_OF_STUDY,
  ROLES,
  ROLE_SKILLS,
  ORG_CULTURES,
} from '@/components/onboarding/constants';

/** The screen after the last step. */
const DONE = 9;

export default function OnboardingPage() {
  const { user } = useUser();
  const api = useApi();
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const extension = useExtension();
  const panel = useRef<HTMLDivElement>(null);
  // The AI keys step comes after the profile is saved (a key belongs to one), and only with the byo_keys flag.
  const [notice, setNotice] = useState<Notice | null>(null);
  const closeNotice = useCallback(() => setNotice(null), []);
  const aiKeys = useAiKeys(setNotice);
  const lastStep = aiKeys.state?.available ? 8 : 7;
  const hasKey = !!aiKeys.state?.keys?.some((k) => k.enabled);

  // 1. Career State
  const [careerStage, setCareerStage] = useState<'Fresher' | 'Experienced' | 'Intern' | null>(null);

  // 2. Target roles (everyone, several allowed) and, for the experienced, years
  const [experienceYears, setExperienceYears] = useState(1);
  const [roles, setRoles] = useState<string[]>([]);
  const [customRole, setCustomRole] = useState('');
  const MAX_ROLES = 5;
  /** The roles to look for: the chips picked, plus the one typed under OTHER. */
  const wantedRoles = [...roles.filter((r) => r !== 'Other'), roles.includes('Other') ? customRole.trim() : '']
    .filter(Boolean)
    .slice(0, MAX_ROLES);
  const toggleRole = (role: string) =>
    setRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : prev.length < MAX_ROLES ? [...prev, role] : prev,
    );
  /** Starter skills for the picked roles, offered when there is no resume. */
  const roleSkills = () => [...new Set(wantedRoles.flatMap((r) => ROLE_SKILLS[r] || []))].slice(0, 12);

  // 3. Academics
  const [educationLevel, setEducationLevel] = useState('');
  const [passingYear, setPassingYear] = useState('');
  const [fieldOfStudy, setFieldOfStudy] = useState('');
  const [customField, setCustomField] = useState('');

  // 4. Operating Base (Work Model + Location)
  const [workModel, setWorkModel] = useState('');
  /** The country you live in, by its two letters. */
  const [home, setHome] = useState('');
  /** The country whose cities are offered: the one you live in, until you choose another. */
  const [citiesOf, setCitiesOf] = useState('');
  const cityCountry = citiesOf || (home ? (cityList(home) ?? 'Other') : 'India');
  const [locations, setLocations] = useState<string[]>([]);
  const [customCity, setCustomCity] = useState('');
  const [showCustomCity, setShowCustomCity] = useState(false);

  // 5. Org Culture
  const [orgCultures, setOrgCultures] = useState<string[]>([]);

  // 6. Dream Stack
  const [dreamCompanies, setDreamCompanies] = useState<string[]>([]);

  // 7. Resume & Builder Console
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [manualSkills, setManualSkills] = useState<string[]>([]);
  const [skillInput, setSkillInput] = useState('');
  // Without a resume your roles stand in for it; their starter skills are offered until you edit them.
  const [skillsEdited, setSkillsEdited] = useState(false);
  const [manualProjects, setManualProjects] = useState('');
  const [manualBio, setManualBio] = useState('');

  const [companyResult, setCompanyResult] = useState<{
    key: string;
    list: { name: string; tier: string; openJobs: number; tracked: boolean; evidence: string }[];
  }>({ key: '', list: [] });
  const companyQuery = new URLSearchParams(
    workModel.toLowerCase().includes('remote') ? { remote: '1' } : { cities: locations.join(',') },
  ).toString();
  const cityCompanies = companyResult.list;
  const companiesLoading = step === 6 && companyResult.key !== companyQuery;

  useEffect(() => {
    if (step !== 6) return;
    let cancelled = false;
    api('/api/companies?' + companyQuery)
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setCompanyResult({ key: companyQuery, list: d.companies || [] });
      })
      .catch(() => {
        if (!cancelled) setCompanyResult({ key: companyQuery, list: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [api, step, companyQuery]);

  const toggleCulture = (cultureTitle: string) => {
    setOrgCultures((prev) => {
      if (prev.includes(cultureTitle)) return prev.filter((c) => c !== cultureTitle);
      return [...prev, cultureTitle];
    });
  };

  const toggleCompany = (companyName: string) => {
    setDreamCompanies((prev) => {
      if (prev.includes(companyName)) return prev.filter((c) => c !== companyName);
      if (prev.length >= 10) return prev; // max 10
      return [...prev, companyName];
    });
  };

  const toggleLocation = (loc: string) => {
    setLocations((prev) => {
      if (prev.includes(loc)) return prev.filter((l) => l !== loc);
      return [...prev, loc];
    });
  };

  const addCustomCity = () => {
    if (customCity && !locations.includes(customCity)) {
      setLocations([...locations, customCity]);
      setCustomCity('');
      setShowCustomCity(false);
    }
  };

  const addManualSkill = () => {
    if (skillInput.trim() && !manualSkills.includes(skillInput.trim())) {
      setManualSkills([...manualSkills, skillInput.trim()]);
      setSkillInput('');
      setSkillsEdited(true);
    }
  };

  const removeManualSkill = (skill: string) => {
    setManualSkills(manualSkills.filter((s) => s !== skill));
    setSkillsEdited(true);
  };

  const selectAndNext = (setter: any, val: any, skipLogic?: (val: any) => number) => {
    setter(val);
    setTimeout(() => {
      if (skipLogic) setStep(skipLogic(val));
      else setStep((s) => s + 1);
    }, 250);
  };

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);
  const onDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);
  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setResumeFile(e.dataTransfer.files[0]);
    }
  }, []);

  // A new step starts at its top. On a phone the page itself scrolls, on a wide screen the panel does.
  // Braces matter: newer Chrome and Edge return a Promise from scrollTo, and React calls whatever an effect returns
  // as its cleanup ("destroy is not a function" on the next step).
  useEffect(() => {
    window.scrollTo(0, 0);
    panel.current?.scrollTo(0, 0);
  }, [step]);

  const handleNext = () => {
    if (step === 1 && !careerStage) return setError('Please select your career stage.');
    if (step === 2 && wantedRoles.length === 0) return setError('Pick at least one role you want.');
    if (step === 3 && (!educationLevel || !passingYear || !fieldOfStudy || (fieldOfStudy === 'Other' && !customField)))
      return setError('Please fill all education details.');
    if (step === 4 && !home) return setError('Please choose the country you live in.');
    if (step === 4 && (!workModel || locations.length === 0))
      return setError('Please select your work model and at least one location.');
    if (step === 5 && orgCultures.length === 0) return setError('Please select at least one organizational culture.');
    if (step === 6 && companiesLoading) return;
    if (step === 6 && dreamCompanies.length < minDream)
      return setError('Please select at least ' + minDream + ' dream companies.');
    if (step === 7 && !resumeFile && !showManualEntry) return setError('Upload your resume, or continue without one.');

    setError('');
    setStep((s) => s + 1);
  };

  const handleBack = () => {
    setStep((s) => s - 1);
    setError('');
  };

  const handleSubmit = async () => {
    setLoading(true);
    setError('');

    try {
      const formData = new FormData();
      if (resumeFile) formData.append('resume', resumeFile);
      formData.append('career_stage', careerStage as string);
      if (careerStage === 'Experienced') formData.append('experience_years', String(experienceYears));
      if (wantedRoles.length) formData.append('current_role', wantedRoles[0]);
      formData.append('target_roles', JSON.stringify(wantedRoles));
      formData.append('education_level', educationLevel);
      formData.append('passing_year', passingYear);
      formData.append('field_of_study', fieldOfStudy === 'Other' ? customField : fieldOfStudy);
      formData.append('org_culture', JSON.stringify(orgCultures));
      formData.append('dream_companies', JSON.stringify(dreamCompanies));
      formData.append('work_model', workModel);
      formData.append('country', home);
      formData.append('location', JSON.stringify(locations));

      // No resume and nothing typed: the skills of the roles you picked stand in, so the first scan has something to match.
      if (!resumeFile && !showManualEntry) formData.append('manual_skills', roleSkills().join(', '));
      if (showManualEntry) {
        formData.append('manual_skills', manualSkills.join(', '));
        if (manualProjects) formData.append('manual_projects', manualProjects);
        if (manualBio) formData.append('manual_bio', manualBio);
      }

      const res = await api('/api/onboarding', { method: 'POST', body: formData });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not save your profile. Check your connection and try again.');
      }
      if (resumeFile) await keepResumeFile(resumeFile); // attached by one-click apply when there is no tailored PDF

      setLoading(false);
      setStep(lastStep === 8 ? 8 : DONE); // saved: your AI keys (8) or straight to the optional extras (DONE), then the dashboard
    } catch (err: any) {
      setError(err.message);
      setLoading(false);
    }
  };

  const currentYear = new Date().getFullYear();
  let passingYearsOptions: string[] = [];
  if (careerStage === 'Intern') {
    passingYearsOptions = Array.from({ length: 5 }).map((_, i) => (currentYear + i).toString());
  } else if (careerStage === 'Fresher') {
    // Freshers graduated recently - show last 5 years only
    passingYearsOptions = Array.from({ length: 5 }).map((_, i) => (currentYear - i).toString());
  } else {
    // Experienced - show last 15 years
    passingYearsOptions = Array.from({ length: 15 }).map((_, i) => (currentYear - i).toString());
  }

  // Companies really present in the chosen cities (live job evidence + known offices).
  // Culture picks narrow by tier: Titans → MNC, Rocketship/Establishment → Growth, Garage/DeepEnd → Startup.
  const cultureTiers = new Set(
    orgCultures.flatMap((title) => {
      const id = ORG_CULTURES.find((c) => c.title === title)?.id;
      return id === 'Titans'
        ? ['MNC']
        : id === 'Rocketship' || id === 'Establishment'
          ? ['Growth']
          : id
            ? ['Startup', 'Board']
            : [];
    }),
  );
  const tierFiltered = cityCompanies.filter((c) => cultureTiers.size === 0 || cultureTiers.has(c.tier));
  const displayedCompanies = tierFiltered.length >= 5 ? tierFiltered : cityCompanies;
  // Nothing listed for your cities (a small town, or Anywhere): the step is skippable, never a dead end.
  const minDream = Math.min(5, displayedCompanies.length);

  return (
    <main className="ob min-h-screen font-mono uppercase flex items-start md:items-center justify-center px-4 pt-24 pb-0 md:py-24 relative overflow-clip md:overflow-hidden bg-void">
      <div className="hud-grid pointer-events-none absolute inset-0" aria-hidden="true" />
      <header className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-4 py-4 normal-case sm:px-8">
        <Link href="/" aria-label="RADAR home" className="transition-opacity hover:opacity-85">
          <RadarLogo />
        </Link>
        <span className="font-mono text-label tracking-label text-phosphor-mid">
          {step === DONE ? (
            'READY'
          ) : (
            <>
              STEP <span className="text-phosphor">{step}</span>/{lastStep}
            </>
          )}
        </span>
      </header>
      <div
        className="absolute top-0 left-0 w-full h-full pointer-events-none"
        style={{
          background: 'radial-gradient(circle at 50% 0%, rgb(var(--glow) / 0.05) 0%, transparent 70%)',
        }}
      />

      <div className="w-full max-w-4xl relative z-10 flex flex-col min-h-[calc(100dvh-6rem)] md:min-h-0 md:max-h-[85vh]">
        <div className="flex items-center gap-2 mb-8 shrink-0">
          {Array.from({ length: lastStep }, (_, i) => i + 1).map((s) => (
            <div
              key={s}
              className="flex-1 h-1.5 rounded-none relative overflow-hidden"
              style={{ background: 'var(--color-phosphor-dark)' }}
            >
              <div
                className="absolute top-0 left-0 h-full w-full transition-transform duration-500 origin-left"
                style={{
                  background: 'var(--color-phosphor)',
                  transform: step > s ? 'scaleX(1)' : step === s ? 'scaleX(0.5)' : 'scaleX(0)',
                }}
              />
            </div>
          ))}
        </div>

        <div ref={panel} className="flex-1 md:overflow-y-auto custom-scrollbar pb-4 md:pr-2">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              transition={{ duration: 0.3 }}
            >
              {/* Step 1: Career Stage */}
              {step === 1 && (
                <div>
                  <h1 className="text-3xl md:text-3xl font-bold font-mono text-phosphor mb-2 tracking-tight">
                    CAREER STAGE
                  </h1>
                  <p className="text-sm mb-10" style={{ color: 'var(--color-phosphor-mid)' }}>
                    Are you entering the workforce or bringing experience?
                  </p>
                  <div className="grid sm:grid-cols-3 gap-4">
                    <button
                      onClick={() => selectAndNext(setCareerStage, 'Intern')}
                      className="p-4 text-left rounded-none transition-all hover:-translate-y-1"
                      style={{
                        border: `2px solid ${careerStage === 'Intern' ? 'var(--color-phosphor)' : 'var(--color-phosphor-deep)'}`,
                        background: careerStage === 'Intern' ? 'rgb(var(--glow) / 0.1)' : 'var(--color-black)',
                      }}
                    >
                      <div className="text-2xl mb-3">🌱</div>
                      <h3 className="text-phosphor font-bold mb-1">Intern</h3>
                      <p className="text-sm" style={{ color: 'var(--color-phosphor-mid)' }}>
                        Still studying
                      </p>
                    </button>
                    <button
                      onClick={() => selectAndNext(setCareerStage, 'Fresher')}
                      className="p-4 text-left rounded-none transition-all hover:-translate-y-1"
                      style={{
                        border: `2px solid ${careerStage === 'Fresher' ? 'var(--color-phosphor)' : 'var(--color-phosphor-deep)'}`,
                        background: careerStage === 'Fresher' ? 'rgb(var(--glow) / 0.1)' : 'var(--color-black)',
                      }}
                    >
                      <div className="text-2xl mb-3">🎓</div>
                      <h3 className="text-phosphor font-bold mb-1">Fresher</h3>
                      <p className="text-sm" style={{ color: 'var(--color-phosphor-mid)' }}>
                        Recent graduate
                      </p>
                    </button>
                    <button
                      onClick={() => selectAndNext(setCareerStage, 'Experienced')}
                      className="p-4 text-left rounded-none transition-all hover:-translate-y-1"
                      style={{
                        border: `2px solid ${careerStage === 'Experienced' ? 'var(--color-phosphor)' : 'var(--color-phosphor-deep)'}`,
                        background: careerStage === 'Experienced' ? 'rgb(var(--glow) / 0.1)' : 'var(--color-black)',
                      }}
                    >
                      <div className="text-2xl mb-3">💼</div>
                      <h3 className="text-phosphor font-bold mb-1">Experienced</h3>
                      <p className="text-sm" style={{ color: 'var(--color-phosphor-mid)' }}>
                        Mid/Senior level
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {/* Step 2: Experience Details */}
              {step === 2 && (
                <div>
                  <h1 className="text-3xl md:text-3xl font-bold font-mono text-phosphor mb-2 tracking-tight">
                    TARGET ROLES
                  </h1>
                  <p className="text-sm mb-10" style={{ color: 'var(--color-phosphor-mid)' }}>
                    Which roles do you want? Pick up to {MAX_ROLES}. RADAR looks for all of them.
                  </p>

                  <div className="mb-10">
                    <div className="mb-3 flex items-center justify-between">
                      <label
                        className="block text-xs uppercase tracking-wider font-bold"
                        style={{ color: 'var(--color-phosphor-mid)' }}
                      >
                        Roles you want
                      </label>
                      <span className="text-xs font-bold text-phosphor">
                        {wantedRoles.length}/{MAX_ROLES}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
                      {ROLES.map((role) => {
                        const on = roles.includes(role);
                        return (
                          <button
                            key={role}
                            type="button"
                            aria-pressed={on}
                            onClick={() => toggleRole(role)}
                            className="px-3 py-3 rounded-none text-sm font-bold transition-all text-center"
                            style={{
                              border: `1px solid ${on ? 'var(--color-phosphor)' : 'var(--color-phosphor-deep)'}`,
                              background: on ? 'rgb(var(--glow) / 0.1)' : 'var(--color-black)',
                              color: on ? 'var(--color-phosphor)' : 'var(--color-phosphor-mid)',
                            }}
                          >
                            {on ? '✓ ' : ''}
                            {role}
                          </button>
                        );
                      })}
                    </div>
                    <AnimatePresence>
                      {roles.includes('Other') && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                        >
                          <input
                            type="text"
                            placeholder="Type the role you want..."
                            value={customRole}
                            onChange={(e) => setCustomRole(e.target.value)}
                            className="w-full bg-black border border-phosphor-deep rounded-none px-4 py-3 text-phosphor focus:outline-none focus:border-phosphor transition-colors focus:ring-1 focus:ring-phosphor"
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {careerStage === 'Experienced' && (
                    <div>
                      <div className="flex justify-between items-center mb-3">
                        <label
                          className="text-xs uppercase tracking-wider font-bold"
                          style={{ color: 'var(--color-phosphor-mid)' }}
                        >
                          Years of Experience
                        </label>
                        <span className="text-phosphor font-bold">
                          {experienceYears} {experienceYears === 1 ? 'year' : 'years'}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="1"
                        max="20"
                        value={experienceYears}
                        onChange={(e) => setExperienceYears(parseInt(e.target.value))}
                        className="-my-1 h-6 w-full accent-phosphor"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Step 3: Education */}
              {step === 3 && (
                <div>
                  <h1 className="text-3xl md:text-3xl font-bold font-mono text-phosphor mb-2 tracking-tight">
                    ACADEMICS
                  </h1>
                  <p className="text-sm mb-10" style={{ color: 'var(--color-phosphor-mid)' }}>
                    Tell us about your educational background.
                  </p>

                  <div className="grid sm:grid-cols-2 gap-4 mb-6">
                    {[
                      (careerStage === 'Intern' ? 'Graduating' : 'Graduate') + ' (B.Tech, B.Sc, etc.)',
                      (careerStage === 'Intern' ? 'Postgraduating' : 'Postgraduate') + ' (M.Tech, MBA, etc.)',
                    ].map((lvl) => (
                      <button
                        key={lvl}
                        onClick={() => setEducationLevel(lvl)}
                        className="p-4 text-center rounded-none border transition-all text-sm font-bold"
                        style={{
                          borderColor: educationLevel === lvl ? 'var(--color-phosphor)' : 'var(--color-phosphor-deep)',
                          background: educationLevel === lvl ? 'rgb(var(--glow) / 0.1)' : 'var(--color-black)',
                          color: educationLevel === lvl ? 'var(--color-phosphor)' : 'var(--color-phosphor-mid)',
                        }}
                      >
                        {lvl.split(' ')[0]}
                      </button>
                    ))}
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        className="block text-xs uppercase tracking-wider font-bold mb-3"
                        style={{ color: 'var(--color-phosphor-mid)' }}
                      >
                        Field of Study
                      </label>
                      <div className="relative mb-3">
                        <select
                          value={fieldOfStudy}
                          onChange={(e) => {
                            setFieldOfStudy(e.target.value);
                            setCustomField('');
                          }}
                          className="w-full bg-black border border-phosphor-deep rounded-none px-4 py-3 text-phosphor focus:outline-none focus:border-phosphor transition-colors appearance-none focus:ring-1 focus:ring-phosphor"
                        >
                          <option value="" disabled>
                            Select Field
                          </option>
                          {FIELDS_OF_STUDY.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                        <div className="absolute inset-y-0 right-0 flex items-center px-4 pointer-events-none text-phosphor-mid">
                          ▼
                        </div>
                      </div>

                      <AnimatePresence>
                        {fieldOfStudy === 'Other' && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                          >
                            <input
                              type="text"
                              placeholder="Specify your field"
                              value={customField}
                              onChange={(e) => setCustomField(e.target.value)}
                              className="w-full bg-black border border-phosphor-deep rounded-none px-4 py-3 text-phosphor focus:outline-none focus:border-phosphor transition-colors focus:ring-1 focus:ring-phosphor"
                            />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                    <div>
                      <label
                        className="block text-xs uppercase tracking-wider font-bold mb-3"
                        style={{ color: 'var(--color-phosphor-mid)' }}
                      >
                        Passing Year
                      </label>
                      <div className="relative">
                        <select
                          value={passingYear}
                          onChange={(e) => setPassingYear(e.target.value)}
                          className="w-full bg-black border border-phosphor-deep rounded-none px-4 py-3 text-phosphor focus:outline-none focus:border-phosphor transition-colors appearance-none focus:ring-1 focus:ring-phosphor"
                        >
                          <option value="" disabled>
                            Select Year
                          </option>
                          {passingYearsOptions.map((yr) => (
                            <option key={yr} value={yr}>
                              {yr}
                            </option>
                          ))}
                        </select>
                        <div className="absolute inset-y-0 right-0 flex items-center px-4 pointer-events-none text-phosphor-mid">
                          ▼
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Step 4: Work Model & Location */}
              {step === 4 && (
                <div>
                  <h1 className="text-3xl md:text-3xl font-bold font-mono text-phosphor mb-2 tracking-tight">
                    OPERATING BASE
                  </h1>
                  <p className="text-sm mb-10" style={{ color: 'var(--color-phosphor-mid)' }}>
                    Define where and how you prefer to work.
                  </p>

                  <div className="mb-10">
                    <label
                      className="block text-xs uppercase tracking-wider font-bold mb-4"
                      style={{ color: 'var(--color-phosphor-mid)' }}
                    >
                      1. Country you live in
                    </label>
                    <div className="relative">
                      <CountrySelect
                        value={home}
                        onChange={({ code }) => setHome(code)}
                        className="w-full bg-black border border-phosphor-deep rounded-none px-4 py-3 text-phosphor focus:outline-none focus:border-phosphor transition-colors appearance-none focus:ring-1 focus:ring-phosphor"
                      />
                      <div className="absolute inset-y-0 right-0 flex items-center px-4 pointer-events-none text-phosphor-mid">
                        ▼
                      </div>
                    </div>
                    <p className="mt-2 text-sm" style={{ color: 'var(--color-phosphor-mid)' }}>
                      Jobs anywhere else count as abroad, and forms are answered for this country.
                    </p>
                  </div>

                  <div className="mb-10">
                    <label
                      className="block text-xs uppercase tracking-wider font-bold mb-4"
                      style={{ color: 'var(--color-phosphor-mid)' }}
                    >
                      2. Work Model
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      {['Remote', 'In-Office', 'Hybrid', 'Anywhere (Omnipresent)'].map((model) => (
                        <button
                          key={model}
                          onClick={() => {
                            setWorkModel(model);
                            setLocations([]);
                          }}
                          className="p-4 rounded-none transition-all text-center"
                          style={{
                            border: `1px solid ${workModel === model ? 'var(--color-phosphor)' : 'var(--color-phosphor-deep)'}`,
                            background: workModel === model ? 'rgb(var(--glow) / 0.1)' : 'var(--color-black)',
                          }}
                        >
                          <span className="font-bold text-sm text-phosphor">{model}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <AnimatePresence>
                    {workModel && (
                      <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}>
                        <label
                          className="block text-xs uppercase tracking-wider font-bold mb-4"
                          style={{ color: 'var(--color-phosphor-mid)' }}
                        >
                          3. Preferred Geography (Select Multiple)
                        </label>
                        {workModel.includes('Remote') || workModel.includes('Anywhere') ? (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
                            {REMOTE_REGIONS.map((reg) => (
                              <button
                                key={reg}
                                onClick={() => toggleLocation(reg)}
                                className="px-4 py-4 rounded-none text-sm font-bold transition-all text-center hover:scale-105"
                                style={{
                                  border: `1px solid ${locations.includes(reg) ? 'var(--color-phosphor)' : 'var(--color-phosphor-deep)'}`,
                                  background: locations.includes(reg) ? 'rgb(var(--glow) / 0.1)' : 'var(--color-black)',
                                  color: locations.includes(reg)
                                    ? 'var(--color-phosphor)'
                                    : 'var(--color-phosphor-mid)',
                                }}
                              >
                                {reg}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div>
                            <div className="mb-6">
                              <label
                                className="block text-xs uppercase tracking-wider font-bold mb-2"
                                style={{ color: 'var(--color-phosphor-mid)' }}
                              >
                                Cities in
                              </label>
                              <div className="relative">
                                <select
                                  aria-label="Cities in"
                                  value={cityCountry}
                                  onChange={(e) => {
                                    setCitiesOf(e.target.value);
                                    setLocations([]);
                                    setShowCustomCity(false);
                                  }}
                                  className="w-full bg-black border border-phosphor-deep rounded-none px-4 py-3 text-phosphor focus:outline-none focus:border-phosphor transition-colors appearance-none focus:ring-1 focus:ring-phosphor"
                                >
                                  {Object.keys(TOP_CITIES).map((c) => (
                                    <option key={c} value={c}>
                                      {c}
                                    </option>
                                  ))}
                                  <option value="Other">Other</option>
                                </select>
                                <div className="absolute inset-y-0 right-0 flex items-center px-4 pointer-events-none text-phosphor-mid">
                                  ▼
                                </div>
                              </div>
                            </div>
                            {TOP_CITIES[cityCountry] ? (
                              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 [overflow-wrap:anywhere]">
                                {TOP_CITIES[cityCountry].map((city) => (
                                  <button
                                    key={city}
                                    onClick={() => toggleLocation(city)}
                                    className="px-4 py-3 rounded-none text-sm font-bold transition-all text-center hover:scale-105"
                                    style={{
                                      border: `1px solid ${locations.includes(city) ? 'var(--color-phosphor)' : 'var(--color-phosphor-deep)'}`,
                                      background: locations.includes(city)
                                        ? 'rgb(var(--glow) / 0.1)'
                                        : 'var(--color-black)',
                                      color: locations.includes(city)
                                        ? 'var(--color-phosphor)'
                                        : 'var(--color-phosphor-mid)',
                                    }}
                                  >
                                    {city}
                                  </button>
                                ))}
                                {locations
                                  .filter((loc) => !TOP_CITIES[cityCountry].includes(loc))
                                  .map((custom) => (
                                    <button
                                      key={custom}
                                      onClick={() => toggleLocation(custom)}
                                      className="px-4 py-3 rounded-none text-sm font-bold transition-all text-center border-phosphor bg-phosphor/10 text-phosphor"
                                    >
                                      {custom}
                                    </button>
                                  ))}
                                {!showCustomCity ? (
                                  <button
                                    onClick={() => setShowCustomCity(true)}
                                    className="px-4 py-3 rounded-none text-sm font-bold transition-all text-center border border-dashed border-phosphor-deep hover:border-phosphor text-phosphor-mid"
                                  >
                                    + Other
                                  </button>
                                ) : (
                                  <div className="col-span-2 sm:col-span-3 md:col-span-4 flex gap-2">
                                    <input
                                      type="text"
                                      placeholder="Type city name..."
                                      value={customCity}
                                      onChange={(e) => setCustomCity(e.target.value)}
                                      onKeyDown={(e) => e.key === 'Enter' && addCustomCity()}
                                      className="flex-1 min-w-0 bg-black border border-phosphor-deep rounded-none px-3 py-2 text-phosphor text-sm focus:outline-none focus:border-phosphor"
                                    />
                                    <button
                                      onClick={addCustomCity}
                                      className="px-4 py-2 bg-phosphor text-black rounded-none text-sm font-bold hover:bg-phosphor-hi"
                                    >
                                      Add
                                    </button>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div>
                                <div className="flex flex-wrap gap-2 mb-3">
                                  {locations.map((loc) => (
                                    <div
                                      key={loc}
                                      className="px-3 py-1.5 rounded-none text-sm font-bold flex items-center gap-2 border-phosphor bg-phosphor/10 border text-phosphor"
                                    >
                                      <span>{loc}</span>
                                      <button
                                        onClick={() => toggleLocation(loc)}
                                        className="relative text-phosphor after:absolute after:-inset-3 after:content-[''] hover:text-phosphor"
                                      >
                                        ×
                                      </button>
                                    </div>
                                  ))}
                                </div>
                                <div className="flex gap-2">
                                  <input
                                    type="text"
                                    placeholder="e.g. New York, London, Dubai"
                                    value={customCity}
                                    onChange={(e) => setCustomCity(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && addCustomCity()}
                                    className="flex-1 min-w-0 bg-black border border-phosphor-deep rounded-none px-4 py-3 text-phosphor focus:outline-none focus:border-phosphor transition-colors focus:ring-1 focus:ring-phosphor"
                                  />
                                  <button
                                    onClick={addCustomCity}
                                    className="px-6 py-3 bg-phosphor text-black rounded-none text-sm font-bold hover:bg-phosphor-hi"
                                  >
                                    Add
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {/* Step 5: Organization Culture */}
              {step === 5 && (
                <div>
                  <h1 className="text-3xl md:text-3xl font-bold font-mono text-phosphor mb-2 tracking-tight">
                    THE BATTLEGROUND
                  </h1>
                  <p className="text-sm mb-10" style={{ color: 'var(--color-phosphor-mid)' }}>
                    Select the corporate environments where you thrive. (Select all that apply)
                  </p>
                  <div className="grid sm:grid-cols-2 gap-4">
                    {ORG_CULTURES.map((culture, index) => (
                      <TiltCard
                        key={culture.id}
                        onClick={() => toggleCulture(culture.title)}
                        active={orgCultures.includes(culture.title)}
                        className={`p-5 rounded-none text-left flex flex-col gap-1 w-full ${index === 4 ? 'sm:col-span-2 sm:w-[calc(50%-0.5rem)] sm:mx-auto' : ''}`}
                        style={{
                          background: orgCultures.includes(culture.title)
                            ? 'rgb(var(--glow) / 0.1)'
                            : 'var(--color-black)',
                          border: `1px solid ${orgCultures.includes(culture.title) ? 'var(--color-phosphor)' : 'var(--color-phosphor-deep)'}`,
                        }}
                      >
                        <div className="text-3xl mb-1 pointer-events-none">{culture.icon}</div>
                        <span className="font-bold text-lg text-phosphor tracking-tight pointer-events-none">
                          {culture.title}
                        </span>
                        <span className="text-xs font-medium text-phosphor-mid pointer-events-none">
                          {culture.desc}
                        </span>
                      </TiltCard>
                    ))}
                  </div>
                </div>
              )}

              {/* Step 6: Dream Companies */}
              {step === 6 && (
                <div>
                  <div className="flex justify-between items-end mb-10">
                    <div>
                      <h1 className="text-3xl md:text-3xl font-bold font-mono text-phosphor mb-2 tracking-tight">
                        DREAM STACK
                      </h1>
                      <p className="text-sm" style={{ color: 'var(--color-phosphor-mid)' }}>
                        Companies actually in{' '}
                        {workModel.toLowerCase().includes('remote')
                          ? 'remote hiring'
                          : locations.join(', ') || 'your cities'}
                        .{minDream > 0 ? ` Select at least ${minDream}.` : ''}
                      </p>
                      <p className="mt-1 text-label text-phosphor-mid">
                        ● = RADAR tracks their live jobs · number = open roles there right now
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-2xl font-bold text-phosphor">{dreamCompanies.length}</span>
                      <span className="text-sm block" style={{ color: 'var(--color-phosphor-mid)' }}>
                        Selected
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                    {companiesLoading && (
                      <p className="pulse-quiet col-span-full text-sm text-phosphor-low">SCANNING SECTOR...</p>
                    )}
                    {!companiesLoading && displayedCompanies.length === 0 && (
                      <p className="col-span-full text-sm text-phosphor-mid">
                        No tracked companies for this choice yet. That is fine: press Continue and RADAR searches every
                        source for your roles. You can add dream companies later in Preferences.
                      </p>
                    )}
                    {displayedCompanies.map((company) => (
                      <TiltCard
                        key={company.name}
                        onClick={() => toggleCompany(company.name)}
                        active={dreamCompanies.includes(company.name)}
                        className="px-3 py-3 rounded-none text-sm font-bold text-center"
                        style={{
                          background: dreamCompanies.includes(company.name)
                            ? 'rgb(var(--glow) / 0.1)'
                            : 'var(--color-black)',
                          border: `1px solid ${dreamCompanies.includes(company.name) ? 'var(--color-phosphor)' : 'var(--color-phosphor-deep)'}`,
                          color: dreamCompanies.includes(company.name)
                            ? 'var(--color-phosphor)'
                            : 'var(--color-phosphor-mid)',
                        }}
                      >
                        <span className="pointer-events-none block truncate">
                          {company.tracked ? '● ' : ''}
                          {company.name}
                        </span>
                        {company.openJobs > 0 && (
                          <span className="pointer-events-none block text-label font-normal">
                            {company.openJobs} open
                          </span>
                        )}
                      </TiltCard>
                    ))}
                  </div>
                </div>
              )}

              {/* Step 7: Resume Upload / Manual Entry */}
              {step === 7 && (
                <div>
                  <h1 className="text-3xl md:text-3xl font-bold font-mono text-phosphor mb-2 tracking-tight">
                    UPLOAD CONTEXT
                  </h1>
                  <p className="text-sm mb-10" style={{ color: 'var(--color-phosphor-mid)' }}>
                    Provide your resume or enter details manually for AI matching.
                  </p>

                  <AnimatePresence mode="wait">
                    {!showManualEntry ? (
                      <motion.div
                        key="upload"
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -20 }}
                      >
                        <label
                          onDragOver={onDragOver}
                          onDragLeave={onDragLeave}
                          onDrop={onDrop}
                          className={`w-full flex flex-col items-center justify-center p-12 border-2 border-dashed rounded-none cursor-pointer transition-all ${isDragging ? 'border-phosphor bg-phosphor/5' : 'border-phosphor-deep bg-black hover:border-phosphor/50'}`}
                        >
                          <input
                            type="file"
                            className="hidden"
                            accept="application/pdf,.pdf"
                            onChange={(e) => e.target.files && setResumeFile(e.target.files[0])}
                          />
                          <div
                            className="w-16 h-16 rounded-none flex items-center justify-center mb-4"
                            style={{ background: 'rgb(var(--glow) / 0.1)' }}
                          >
                            <span className="text-2xl">📄</span>
                          </div>
                          {resumeFile ? (
                            <div className="text-center">
                              <p className="text-phosphor font-bold text-lg mb-1">{resumeFile.name}</p>
                              <p className="text-sm" style={{ color: 'var(--color-phosphor-mid)' }}>
                                {(resumeFile.size / 1024 / 1024).toFixed(2)} MB
                              </p>
                            </div>
                          ) : (
                            <div className="text-center">
                              <p className="text-phosphor font-bold text-lg mb-2">Drop your resume here</p>
                              <p className="text-sm" style={{ color: 'var(--color-phosphor-mid)' }}>
                                PDF up to 4 MB
                              </p>
                              <p className="text-sm mt-6" style={{ color: 'var(--color-phosphor)' }}>
                                Optional · a resume gives the sharpest matches
                              </p>
                            </div>
                          )}
                        </label>

                        <div className="mt-8 text-center border-t border-phosphor-dark pt-8">
                          <p className="text-sm text-phosphor-mid mb-4">
                            No resume yet? No problem. RADAR starts from the roles you picked; add one later.
                          </p>
                          <button
                            onClick={() => {
                              setShowManualEntry(true);
                              if (!skillsEdited && manualSkills.length === 0) setManualSkills(roleSkills());
                            }}
                            className="px-6 py-2.5 border-2 border-phosphor text-phosphor rounded-none text-sm font-bold hover:bg-phosphor hover:text-black transition-all shadow-[0_0_15px_rgb(var(--glow)/0.15)]"
                          >
                            Continue without a resume →
                          </button>
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="manual"
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        className="bg-black border border-phosphor-deep rounded-none p-4 shadow-2xl relative"
                      >
                        <button
                          onClick={() => setShowManualEntry(false)}
                          className="absolute top-2 right-2 px-2 py-2 text-phosphor-mid hover:text-phosphor transition-colors text-sm font-bold"
                        >
                          ✕ Cancel
                        </button>

                        <h2 className="text-xl font-bold text-phosphor mb-6 flex items-center gap-2 pr-24">
                          <span className="text-phosphor">↯</span> No resume? Your roles are enough
                        </h2>
                        <p className="mb-6 text-sm normal-case text-phosphor-mid">
                          Looking for: <span className="font-bold text-phosphor">{wantedRoles.join(' · ')}</span>.
                          Everything below is optional and can be changed later.
                        </p>

                        {/* Skills */}
                        <div className="mb-6">
                          <label className="block text-xs uppercase tracking-wider font-bold mb-2 text-phosphor-mid">
                            Skills (suggested for your role · edit freely)
                          </label>
                          <div className="flex flex-wrap gap-2 mb-3">
                            <AnimatePresence>
                              {manualSkills.map((skill) => (
                                <motion.div
                                  initial={{ scale: 0 }}
                                  animate={{ scale: 1 }}
                                  exit={{ scale: 0 }}
                                  key={skill}
                                  className="px-3 py-1.5 rounded-none text-sm font-bold flex items-center gap-2 bg-phosphor/10 border border-phosphor text-phosphor shadow-[0_0_10px_rgb(var(--glow)/0.2)]"
                                >
                                  {skill}
                                  <button
                                    onClick={() => removeManualSkill(skill)}
                                    className="relative text-phosphor transition-colors after:absolute after:-inset-3 after:content-[''] hover:text-hud-red"
                                  >
                                    ×
                                  </button>
                                </motion.div>
                              ))}
                            </AnimatePresence>
                          </div>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              placeholder="e.g. React, Python, Product Strategy..."
                              value={skillInput}
                              onChange={(e) => setSkillInput(e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && addManualSkill()}
                              className="flex-1 min-w-0 bg-black border border-phosphor-deep rounded-none px-4 py-3 text-phosphor focus:outline-none focus:border-phosphor transition-colors focus:ring-1 focus:ring-phosphor"
                            />
                            <button
                              onClick={addManualSkill}
                              className="shrink-0 px-6 py-3 bg-phosphor-deep text-phosphor rounded-none font-bold hover:bg-phosphor hover:text-black transition-colors"
                            >
                              Add
                            </button>
                          </div>
                        </div>

                        {/* Projects */}
                        <div className="mb-6">
                          <label className="block text-xs uppercase tracking-wider font-bold mb-2 text-phosphor-mid">
                            Top Projects (Optional)
                          </label>
                          <textarea
                            placeholder="Briefly describe 1-2 impactful projects you've built or contributed to..."
                            rows={3}
                            value={manualProjects}
                            onChange={(e) => setManualProjects(e.target.value)}
                            className="w-full bg-black border border-phosphor-deep rounded-none px-4 py-3 text-phosphor focus:outline-none focus:border-phosphor transition-colors focus:ring-1 focus:ring-phosphor resize-none"
                          />
                        </div>

                        {/* Bio / Other */}
                        <div>
                          <label className="block text-xs uppercase tracking-wider font-bold mb-2 text-phosphor-mid">
                            The X-Factor / Bio (Optional)
                          </label>
                          <textarea
                            placeholder="What makes you unique? Hackathons, open-source, blogs, or just your drive..."
                            rows={2}
                            value={manualBio}
                            onChange={(e) => setManualBio(e.target.value)}
                            className="w-full bg-black border border-phosphor-deep rounded-none px-4 py-3 text-phosphor focus:outline-none focus:border-phosphor transition-colors focus:ring-1 focus:ring-phosphor resize-none"
                          />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {/* Step 8 (after the profile is saved): your own AI keys. The same panel as in Settings. */}
              {step === 8 && (
                <div className="font-sans normal-case">
                  <h1 className="text-3xl font-bold font-mono text-phosphor mb-2 tracking-tight uppercase">AI keys</h1>
                  <p className="text-sm mb-8 max-w-2xl" style={{ color: 'var(--color-phosphor-mid)' }}>
                    RADAR's AI runs on a key of your own. Groq and Google Gemini give you one for free. Without a key
                    you can look around, but scans, resume tailoring and written form answers stay off until you add one
                    in Settings.
                  </p>
                  <AiKeyDesk desk={aiKeys} onNotice={setNotice} />
                </div>
              )}

              {/* Everything is saved: optional extras. Nothing here is required. */}
              {step === DONE && (
                <div className="normal-case">
                  <h1 className="text-3xl font-bold font-mono text-phosphor mb-2 tracking-tight uppercase">
                    You're in.
                  </h1>
                  <p className="text-sm mb-8" style={{ color: 'var(--color-phosphor-mid)' }}>
                    Your profile is saved and RADAR is ready. These three are optional. Skip any of them; they all wait
                    for you in Preferences.
                  </p>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="hud-panel border border-phosphor/25 p-5">
                      <p className="font-mono text-label tracking-label text-phosphor-mid">OPTIONAL · 01</p>
                      <h2 className="mt-2 font-mono text-lg font-bold text-white">Connect Gmail</h2>
                      <p className="mt-2 text-sm leading-relaxed text-dim">
                        Read-only. RADAR spots interview invites and rejections and moves your applications along by
                        itself. It never sends or deletes mail.
                      </p>
                      <a
                        href="/api/gmail/connect"
                        target="_blank"
                        rel="noreferrer"
                        className="mt-4 inline-block border border-phosphor/50 px-4 py-2 font-mono text-label font-bold tracking-label text-phosphor transition-colors hover:bg-phosphor/10"
                      >
                        CONNECT GMAIL ↗
                      </a>
                    </div>
                    <div className="hud-panel border border-phosphor/25 p-5">
                      <p className="font-mono text-label tracking-label text-phosphor-mid">OPTIONAL · 02</p>
                      <h2 className="mt-2 font-mono text-lg font-bold text-white">The RADAR extension</h2>
                      <p className="mt-2 text-sm leading-relaxed text-dim">
                        For Chrome on a computer. Application forms open already filled with your answers and resume.{' '}
                        {SENDS_ITSELF}
                      </p>
                      {extension ? (
                        <p className="mt-4 font-mono text-label font-bold tracking-label text-phosphor">
                          ● CONNECTED · v{extension}
                        </p>
                      ) : (
                        <a
                          href="/install"
                          target="_blank"
                          rel="noreferrer"
                          className="mt-4 inline-block border border-phosphor/50 px-4 py-2 font-mono text-label font-bold tracking-label text-phosphor transition-colors hover:bg-phosphor/10"
                        >
                          GET THE EXTENSION ↗
                        </a>
                      )}
                    </div>
                  </div>
                  <p className="mt-8 font-mono text-label tracking-label text-phosphor-mid">OPTIONAL · 03</p>
                  <h2 className="mt-2 font-mono text-lg font-bold text-white">Pick your look</h2>
                  <LookWall />
                </div>
              )}

              {error && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-6 text-hud-red text-sm text-center font-bold bg-hud-red/10 py-3 rounded-none border border-hud-red shadow-[0_0_15px_rgba(239,68,68,0.2)]"
                >
                  {typeof error === 'string' ? error : JSON.stringify(error)}
                </motion.div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Navigation Buttons */}
        <div
          className="flex justify-between items-center gap-3 pt-4 pb-4 md:pt-6 md:pb-0 shrink-0 mt-4 sticky bottom-0 z-10 bg-void md:static md:bg-transparent"
          style={{ borderTop: '1px solid var(--color-phosphor-deep)' }}
        >
          {step > 1 && step < 8 ? (
            <button
              onClick={handleBack}
              className="px-6 py-2.5 text-sm font-bold uppercase tracking-wider rounded-none transition-colors hover:bg-phosphor-dark"
              style={{ color: 'var(--color-phosphor-mid)', border: '1px solid var(--color-phosphor-deep)' }}
            >
              Back
            </button>
          ) : (
            <div />
          )}

          {/* Hide Continue button on auto-continue steps */}
          {step === 8 ? (
            <button
              onClick={() => setStep(DONE)}
              className="px-6 py-2.5 text-sm font-bold uppercase tracking-wider rounded-none transition-all hover:-translate-y-0.5"
              style={
                hasKey
                  ? { background: 'var(--color-phosphor)', color: 'var(--color-black)' }
                  : { border: '1px solid var(--color-phosphor)', color: 'var(--color-phosphor)' }
              }
            >
              {hasKey ? 'Continue' : 'Look around without AI'}
            </button>
          ) : step === DONE ? (
            <button
              onClick={() => router.push('/dashboard?tour=1')}
              className="px-8 py-2.5 text-sm font-bold uppercase tracking-wider rounded-none text-black transition-all hover:-translate-y-0.5 shadow-[0_0_30px_rgb(var(--glow)/0.5)]"
              style={{ background: 'var(--color-phosphor)' }}
            >
              Enter dashboard →
            </button>
          ) : step < 7 ? (
            step !== 1 && (
              <button
                onClick={handleNext}
                className="px-8 py-2.5 text-sm font-bold uppercase tracking-wider rounded-none text-black transition-all hover:-translate-y-0.5 shadow-[0_0_20px_rgb(var(--glow)/0.3)] hover:shadow-[0_0_30px_rgb(var(--glow)/0.5)]"
                style={{ background: 'var(--color-phosphor)' }}
              >
                Continue
              </button>
            )
          ) : (
            <button
              onClick={handleSubmit}
              disabled={loading}
              className="px-8 py-2.5 text-sm font-bold uppercase tracking-wider rounded-none text-black transition-all hover:-translate-y-0.5 shadow-[0_0_30px_rgb(var(--glow)/0.5)] disabled:opacity-50 disabled:hover:translate-y-0"
              style={{ background: 'var(--color-phosphor)' }}
            >
              {loading ? 'INITIALIZING...' : 'LAUNCH RADAR'}
            </button>
          )}
        </div>
      </div>
      <div className="normal-case">
        <Toast notice={notice} onClose={closeNotice} raised={step === 8} />
      </div>
    </main>
  );
}
