import { readEnv } from '@/lib/env';
import { createServerClient } from '@/lib/supabase/client';

// One vector space: gemini-embedding-001 (free tier), 768 dims, the JD up to JD_CHARS characters. Job vectors live in
// job_vectors as halfvec(768) (migration 021); a resume's vector is user_profiles.resume_embedding_v2.
// The first space (llama-text-embed-v2 through Pinecone, `jobs.embedding`) was removed on 2026-12-02: it had not been
// the active one since 2026-10-28 and held 121 MB of a 500 MB database.

/** A missing or rejected key is a deployment problem, not the user's: name the variable to fix. */
export function explainVectorError(err: unknown): string | null {
  const message = (err as { message?: string } | null)?.message || '';
  if (/GEMINI_API_KEY is not set|API key not valid|API_KEY_INVALID/i.test(message))
    return "Job search is offline: the server's GEMINI_API_KEY is missing or rejected. Set it in Vercel → Settings → Environment Variables → Production, then redeploy.";
  return null;
}

export function toVectorLiteral(values: number[]): string {
  return '[' + values.join(',') + ']';
}

export function parseEmbedding(value: unknown): number[] | null {
  if (Array.isArray(value) && value.every((n) => typeof n === 'number')) {
    return value as number[];
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed as number[];
    } catch {
      return null;
    }
  }
  return null;
}

export const GEMINI_EMBED_MODEL = 'gemini-embedding-001';
/** How much of a job description is embedded. */
export const JD_CHARS = 8000;

/** One job's text for its vector. Pure. */
export function jobText(
  j: {
    title: string;
    company_name: string;
    skills: string[];
    location: string | null;
    description: string | null;
  },
  chars = JD_CHARS,
): string {
  const parts = [j.title, j.company_name];
  if (j.skills.length) parts.push('Skills: ' + j.skills.join(', '));
  if (j.location) parts.push('Location: ' + j.location);
  if (j.description) parts.push(j.description.replace(/\s+/g, ' ').trim().substring(0, chars));
  return parts.join(' | ');
}

// ---------- Similarity → the score formula's scale ----------
// The score formula (matcher.ts SIM_FLOOR..SIM_CEIL = 0.32..0.64) was tuned on the first model's similarities.
// Gemini's sit in another band, so they are mapped onto it: fitted on 975 jobs with both vectors (2026-10-28, one
// profile), quantiles 10/50/90/99% line up within 0.007.
const SCORE_BAND = [0.32, 0.64];
const SIM_BAND = [Number(process.env.RADAR_SIM_FLOOR_V2 || 0.59), Number(process.env.RADAR_SIM_CEIL_V2 || 0.76)];

/** A raw similarity on the score formula's scale, after the resume's own shift (resumeShift). Pure. */
export function calibrate(similarity: number, shift = 0): number {
  const t = (similarity + shift - SIM_BAND[0]) / (SIM_BAND[1] - SIM_BAND[0]);
  return SCORE_BAND[0] + t * (SCORE_BAND[1] - SCORE_BAND[0]);
}

// That band was fitted on one resume, whose similarity to the open jobs has its median at 0.612. Other resumes sit
// lower as a whole (two senior engineers at 0.589 and 0.590, measured 2026-12-02) with the same spread above the
// median (0.105 to 0.111), so the same fit read as 143 "good" jobs instead of 1,030. Each resume is moved by the gap
// between its median and the reference, up to MAX_SHIFT: a resume from another field (a product manager among
// engineering jobs, median 0.528) is far from the jobs for a real reason and must not be lifted all the way.
// ponytail: the median moves a little when the mix of open jobs changes; anchor on fixed reference texts if scores
// are seen drifting with the pool.
const REFERENCE_MEDIAN = 0.612;
const MAX_SHIFT = 0.03;

/** How far to move a resume's similarities so its median sits where the fitted band expects it. Pure. */
export function resumeShift(similarities: Iterable<number>): number {
  const sorted = [...similarities].sort((a, b) => a - b);
  // Too few jobs say nothing about the resume.
  if (sorted.length < 200) return 0;
  const median = sorted[Math.floor(sorted.length / 2)];
  return Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, REFERENCE_MEDIAN - median));
}

// ---------- Gemini embeddings ----------
// The free tier allows 30,000 tokens a minute per project and model (Google's 429 said so, 2026-10-28). Tokens are
// estimated as characters / 4, and calls are paced to stay under the limit.
const GEMINI_TPM = 27_000;
const sent: { at: number; tokens: number }[] = [];
const tokensOf = (text: string) => Math.ceil(text.length / 4);

/** Ms to wait before `tokens` more fit in the last minute's budget (0 = now). */
function paceDelay(tokens: number, now = Date.now()): number {
  while (sent.length && now - sent[0].at >= 60_000) sent.shift();
  let used = sent.reduce((s, x) => s + x.tokens, 0);
  for (const x of sent) {
    if (used + tokens <= GEMINI_TPM) return 0;
    used -= x.tokens;
    if (used + tokens <= GEMINI_TPM) return x.at + 60_000 - now;
  }
  return used + tokens <= GEMINI_TPM ? 0 : 60_000;
}

export class EmbedQuotaError extends Error {}

/**
 * Gemini vectors for texts, in order. `wait: false` (the scrape) gives up at once when the minute's budget is spent or
 * Google answers 429, leaving those jobs to the backfill; `wait: true` paces and retries a 429 up to three times.
 * `paced: false` skips the minute's budget: a few short texts fit in the room it leaves under Google's own limit.
 */
export async function embedGemini(
  texts: string[],
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY',
  { wait = true, paced = true, signal }: { wait?: boolean; paced?: boolean; signal?: AbortSignal } = {},
): Promise<number[][]> {
  const key = readEnv('GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const out: number[][] = [];
  for (let i = 0; i < texts.length;) {
    // One request: at most 100 texts and about 12,000 tokens.
    const group: string[] = [];
    let tokens = 0;
    while (i < texts.length && group.length < 100 && (group.length === 0 || tokens + tokensOf(texts[i]) <= 12_000)) {
      tokens += tokensOf(texts[i]);
      group.push(texts[i++]);
    }
    for (let attempt = 0; ; attempt++) {
      const delay = paced ? paceDelay(tokens) : 0;
      if (delay && !wait) throw new EmbedQuotaError('Gemini embedding budget for this minute is spent');
      if (delay) await new Promise((r) => setTimeout(r, delay));
      sent.push({ at: Date.now(), tokens });
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBED_MODEL}:batchEmbedContents`,
        {
          method: 'POST',
          signal,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            requests: group.map((text) => ({
              model: 'models/' + GEMINI_EMBED_MODEL,
              content: { parts: [{ text }] },
              taskType,
              outputDimensionality: 768,
            })),
          }),
        },
      );
      if (res.ok) {
        const body = (await res.json()) as { embeddings: { values: number[] }[] };
        out.push(...body.embeddings.map((e) => e.values));
        break;
      }
      const text = await res.text();
      if (res.status !== 429 || !wait || attempt >= 3) {
        if (res.status === 429) throw new EmbedQuotaError('Gemini embedding quota: ' + text.slice(0, 200));
        throw new Error(`Gemini embedding failed (HTTP ${res.status}): ${text.slice(0, 200)}`);
      }
      // Google says how long to wait: seconds when the minute's tokens are used ("retryDelay": "23s"), hours when the
      // free tier's 1,000 requests of the day are ("60017s", 2026-12-23). Asking again in a minute gains nothing then,
      // and three such waits held every caller for 195 s.
      const seconds = Number(/"retryDelay":\s*"(\d+)/.exec(text)?.[1] || 30);
      if (seconds > 60)
        throw new EmbedQuotaError(
          `Gemini embedding quota for today is spent: Google asks to wait ${Math.ceil(seconds / 3600)} h`,
        );
      await new Promise((r) => setTimeout(r, (seconds + 1) * 1_000));
    }
  }
  return out;
}

const queryText = (text: string) => text.replace(/\s+/g, ' ').trim().substring(0, 8000);

/** A resume's (or any query text's) vector. */
export async function embedText(text: string): Promise<number[]> {
  return (await embedGemini([queryText(text)], 'RETRIEVAL_QUERY'))[0];
}

/**
 * Vectors for the short texts a page is waiting on (a form's questions), in order: one request for all of them, no
 * wait for any quota, and `ms` at most (a first connection took 3.4 s, later ones 0.5 to 1.2 s, 2026-12-23). It throws
 * when Google says no or is slow, and the caller goes on without.
 */
export function embedQueries(texts: string[], ms = 5_000): Promise<number[][]> {
  return embedGemini(texts.map(queryText), 'RETRIEVAL_QUERY', {
    wait: false,
    paced: false,
    signal: AbortSignal.timeout(ms),
  });
}

/** A job's stored vector, or null if it has none yet. */
export async function fetchJobVector(id: string): Promise<number[] | null> {
  const { data, error } = await createServerClient()
    .from('job_vectors')
    .select('embedding')
    .eq('job_id', id)
    .maybeSingle();
  if (error) throw new Error('Reading the job vector failed: ' + error.message);
  return parseEmbedding(data?.embedding);
}

type JobForVector = {
  id: string;
  title: string;
  description: string | null;
  company_name: string;
  skills: string[];
  location: string | null;
};

/** Store vectors, 25 rows a request; a failed save is retried once (writing the same vector twice is harmless). */
async function saveVectors(rows: { id: string; values: number[] }[]) {
  const supabase = createServerClient();
  for (let k = 0; k < rows.length; k += 25) {
    const chunk = rows.slice(k, k + 25).map((r) => ({ job_id: r.id, embedding: toVectorLiteral(r.values) }));
    for (let attempt = 0; ; attempt++) {
      const { error } = await supabase.from('job_vectors').upsert(chunk, { onConflict: 'job_id' });
      if (!error) break;
      if (attempt >= 1) throw new Error('Saving job vectors failed: ' + error.message);
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
}

/** Embed jobs and store the vectors. Returns the ids that got one; `wait: false` stops at the first quota answer. */
async function embedJobs(jobs: JobForVector[], wait: boolean): Promise<string[]> {
  const done: string[] = [];
  for (let i = 0; i < jobs.length; i += 50) {
    const batch = jobs.slice(i, i + 50);
    let vectors: number[][];
    try {
      vectors = await embedGemini(
        batch.map((j) => jobText(j)),
        'RETRIEVAL_DOCUMENT',
        { wait },
      );
    } catch (err) {
      if (err instanceof EmbedQuotaError && (done.length || !wait)) return done; // the backfill does the rest
      throw err;
    }
    await saveVectors(batch.map((j, idx) => ({ id: j.id, values: vectors[idx] })));
    done.push(...batch.map((j) => j.id));
    console.log('[EMBED] stored', done.length, 'of', jobs.length);
  }
  return done;
}

/**
 * New or changed jobs from a scrape: embedded as far as this minute's Gemini budget goes, without waiting. Returns
 * the ids that got a vector; the backfill embeds the rest. A failure other than the quota is logged, not thrown: a
 * scrape must still save its jobs.
 */
export async function upsertJobVectors(jobs: JobForVector[]): Promise<string[]> {
  return embedJobs(jobs, false).catch((e) => {
    console.error('[EMBED] skipped:', e instanceof Error ? e.message : e);
    return [];
  });
}

/**
 * Embed open jobs that have no vector yet (jobs_to_embed: newest first). Returns
 * how many were embedded; `max` keeps one call inside the function time limit.
 */
export async function backfillEmbeddings(max = 100): Promise<number> {
  const { data, error } = await createServerClient().rpc('jobs_to_embed', { max_count: max });
  if (error) throw new Error('Reading jobs to embed failed: ' + error.message);
  return (await embedJobs((data || []) as JobForVector[], true)).length;
}

/** Pages of job_vectors one similarity call reads: about 2,150 vectors, 0.6 s on a slow day (2026-12-13). */
const SIMILARITY_PAGES = 500;

/**
 * A resume's raw similarity to every open job that has a vector (a closed job has none, migration 026). Each call
 * returns one range of pages as two arrays in one row, so PostgREST's 1,000-row cap does not apply, and the next
 * call starts where it ended until the whole table is read (job_similarities, migration 027). One call over the whole
 * table took 6.2 s of the 8 s statement limit on 2026-12-13.
 */
export async function similarityAll(embedding: number[]): Promise<Map<string, number>> {
  const supabase = createServerClient();
  const query = toVectorLiteral(embedding);
  const out = new Map<string, number>();
  for (let from = 0, pages = 1; from < pages; from += SIMILARITY_PAGES) {
    const { data, error } = await supabase.rpc('job_similarities', {
      query_embedding: query,
      from_page: from,
      to_page: from + SIMILARITY_PAGES,
    });
    if (error) throw new Error('job_similarities failed: ' + error.message);
    const row = (Array.isArray(data) ? data[0] : data) as { ids: string[]; sims: number[]; pages: number } | null;
    (row?.ids || []).forEach((id, i) => out.set(id, row!.sims[i]));
    pages = row?.pages ?? 0;
  }
  return out;
}
