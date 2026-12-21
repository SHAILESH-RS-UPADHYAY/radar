// Builds data/ai-companies.json, the list of AI companies RADAR reads first on every run and tags in Discovery.
//   node scripts/ai-companies.mjs
// The JSON is the list: edit it by hand to add or drop a company. This script adds the candidates below whose ATS
// board is known to exist, and writes where that is known from. A candidate found in neither source is left out and
// printed, never guessed. Rows already in the JSON are kept as they are.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const OUT = 'data/ai-companies.json';
// MIT licence, lists of public ATS boards (Riley-Dorrington/job-board-aggregator). Pinned, so a rerun reads the same.
const JBA_SHA = '1c00b9b3e67745f6402f2cb73d617b42da4dd15e';
const JBA = (ats) =>
  `https://raw.githubusercontent.com/Riley-Dorrington/job-board-aggregator/${JBA_SHA}/data/${ats}_companies.json`;
const URL_OF = {
  ashby: (s) => `https://jobs.ashbyhq.com/${s}`,
  greenhouse: (s) => `https://job-boards.greenhouse.io/${s}`,
  lever: (s) => `https://jobs.lever.co/${s}`,
};

// [name, ats, board, where most of the team is]. A company whose board is a plain word (Runway, Warp, Gamma, Writer,
// Factory...) is left out: a list of board names cannot tell it from another company with the same word.
const CANDIDATES = [
  ['Anthropic', 'greenhouse', 'anthropic', 'US'],
  ['OpenAI', 'ashby', 'openai', 'US'],
  ['Google DeepMind', 'greenhouse', 'deepmind', 'UK'],
  ['xAI', 'greenhouse', 'xai', 'US'],
  ['Mistral AI', 'lever', 'mistral', 'France'],
  ['Cohere', 'ashby', 'cohere', 'Canada'],
  ['Perplexity', 'ashby', 'perplexity', 'US'],
  ['Scale AI', 'greenhouse', 'scaleai', 'US'],
  ['Together AI', 'greenhouse', 'togetherai', 'US'],
  ['ElevenLabs', 'ashby', 'elevenlabs', 'Global'],
  ['Cursor', 'ashby', 'cursor', 'US'],
  ['Cognition', 'ashby', 'cognition', 'US'],
  ['Harvey', 'ashby', 'harvey', 'US'],
  ['Sierra', 'ashby', 'sierra', 'US'],
  ['Decagon', 'ashby', 'decagon', 'US'],
  ['LangChain', 'ashby', 'langchain', 'US'],
  ['LlamaIndex', 'ashby', 'llamaindex', 'US'],
  ['Pinecone', 'ashby', 'pinecone', 'US'],
  ['Modal', 'ashby', 'modal', 'US'],
  ['Baseten', 'ashby', 'baseten', 'US'],
  ['Replit', 'ashby', 'replit', 'US'],
  ['Glean', 'greenhouse', 'gleanwork', 'US'],
  ['Character.AI', 'ashby', 'character', 'US'],
  ['Poolside', 'ashby', 'poolside', 'Global'],
  ['Suno', 'ashby', 'suno', 'US'],
  ['Pika', 'ashby', 'pika', 'US'],
  ['Ideogram', 'ashby', 'ideogram', 'Canada'],
  ['Deepgram', 'ashby', 'deepgram', 'US'],
  ['AssemblyAI', 'ashby', 'assemblyai', 'US'],
  ['Hebbia', 'ashby', 'hebbia', 'US'],
  ['Abridge', 'ashby', 'abridge', 'US'],
  ['Synthesia', 'ashby', 'synthesia', 'UK'],
  ['Mercor', 'ashby', 'mercor', 'US'],
  ['Weights & Biases', 'lever', 'wandb', 'US'],
  ['Hugging Face', 'ashby', 'huggingface', 'Global'],
  ['Anyscale', 'greenhouse', 'anyscale', 'US'],
  ['Fireworks AI', 'greenhouse', 'fireworksai', 'US'],
  ['Groq', 'greenhouse', 'groq', 'US'],
  ['Cerebras', 'greenhouse', 'cerebrassystems', 'US'],
  ['SambaNova', 'greenhouse', 'sambanovasystems', 'US'],
  ['Lambda', 'greenhouse', 'lambdalabs', 'US'],
  ['CoreWeave', 'greenhouse', 'coreweave', 'US'],
  ['Crusoe', 'ashby', 'crusoe', 'US'],
  ['Figure AI', 'greenhouse', 'figureai', 'US'],
  ['Physical Intelligence', 'ashby', 'physicalintelligence', 'US'],
  ['Skild AI', 'ashby', 'skild-ai', 'US'],
  ['World Labs', 'ashby', 'worldlabs', 'US'],
  ['Reflection AI', 'ashby', 'reflectionai', 'US'],
  ['Liquid AI', 'ashby', 'liquid-ai', 'US'],
  ['Thinking Machines Lab', 'greenhouse', 'thinkingmachines', 'US'],
  ['Imbue', 'greenhouse', 'imbue', 'US'],
  ['Augment Code', 'ashby', 'augmentcode', 'US'],
  ['Windsurf', 'ashby', 'windsurf', 'US'],
  ['Sourcegraph', 'ashby', 'sourcegraph', 'Global'],
  ['StackBlitz', 'ashby', 'stackblitz', 'Global'],
  ['Lovable', 'ashby', 'lovable', 'Sweden'],
  ['Vapi', 'ashby', 'vapi', 'US'],
  ['Retell AI', 'ashby', 'retell-ai', 'US'],
  ['Cartesia', 'ashby', 'cartesia', 'US'],
  ['Hume AI', 'ashby', 'hume-ai', 'US'],
  ['Tavus', 'ashby', 'tavus', 'US'],
  ['HeyGen', 'ashby', 'heygen', 'US'],
  ['Descript', 'greenhouse', 'descript', 'US'],
  ['Granola', 'ashby', 'granola', 'UK'],
  ['Clay', 'ashby', 'claylabs', 'US'],
  ['Rogo', 'ashby', 'rogo', 'US'],
  ['Braintrust', 'ashby', 'braintrust', 'US'],
  ['Vellum', 'ashby', 'vellum', 'US'],
  ['Arize AI', 'greenhouse', 'arizeai', 'US'],
  ['Galileo', 'ashby', 'galileo', 'US'],
  ['Weaviate', 'ashby', 'weaviate', 'Global'],
  ['Chroma', 'ashby', 'trychroma', 'US'],
  ['Unstructured', 'ashby', 'unstructured', 'US'],
  ['Labelbox', 'greenhouse', 'labelbox', 'US'],
  ['Snorkel AI', 'greenhouse', 'snorkelai', 'US'],
  ['Moveworks', 'greenhouse', 'moveworks', 'US'],
  ['DataRobot', 'greenhouse', 'datarobot', 'US'],
  ['Dataiku', 'greenhouse', 'dataiku', 'Global'],
  ['H2O.ai', 'greenhouse', 'h2oai', 'Global'],
  ['DeepL', 'ashby', 'deepl', 'Germany'],
  ['Black Forest Labs', 'greenhouse', 'blackforestlabs', 'Germany'],
  ['Aleph Alpha', 'ashby', 'aleph-alpha', 'Germany'],
  ['Photoroom', 'ashby', 'photoroom', 'France'],
  ['Dust', 'lever', 'dust', 'France'],
  ['PolyAI', 'greenhouse', 'polyai', 'UK'],
  ['Wayve', 'greenhouse', 'wayve', 'UK'],
  ['Stability AI', 'greenhouse', 'stabilityai', 'UK'],
  ['Inflection AI', 'greenhouse', 'inflectionai', 'US'],
  ['Adept', 'greenhouse', 'adept', 'US'],
  ['Contextual AI', 'ashby', 'contextual-ai', 'US'],
  ['Nomic AI', 'ashby', 'nomic', 'US'],
  ['Composio', 'ashby', 'composio', 'India'],
  ['Sarvam AI', 'ashby', 'sarvam', 'India'],
  ['Observe.AI', 'greenhouse', 'observeai', 'India'],
  ['Uniphore', 'greenhouse', 'uniphore', 'India'],
  ['Yellow.ai', 'lever', 'yellowai', 'India'],
  ['Level AI', 'ashby', 'levelai', 'India'],
  ['Atomicwork', 'ashby', 'atomicwork', 'India'],
  ['micro1', 'ashby', 'micro1', 'Global'],
];

const seeds = new Set(
  [
    ...readFileSync('src/lib/scraper/companies.ts', 'utf8').matchAll(
      /c\(\s*'[^']+',\s*'[^']+',\s*'(\w+)',\s*'([^']+)'/g,
    ),
  ].map((m) => m[1] + ':' + m[2]),
);
const lists = {};
for (const ats of Object.keys(URL_OF)) {
  const res = await fetch(JBA(ats));
  if (!res.ok) throw new Error(`${ats} list: HTTP ${res.status}`);
  lists[ats] = new Set((await res.json()).map((s) => String(s).toLowerCase()));
}

const rows = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : [];
const have = new Set(rows.map((r) => r.ats + ':' + r.slug));
const left = [];
for (const [name, ats, slug, hq] of CANDIDATES) {
  if (have.has(ats + ':' + slug)) continue;
  const source = seeds.has(ats + ':' + slug)
    ? 'RADAR seed list (src/lib/scraper/companies.ts), read on every run'
    : lists[ats].has(slug.toLowerCase())
      ? `Riley-Dorrington/job-board-aggregator@${JBA_SHA.slice(0, 7)} data/${ats}_companies.json (MIT)`
      : null;
  if (!source) {
    left.push(`${name} (${ats}:${slug})`);
    continue;
  }
  rows.push({ name, ats, slug, careers_url: URL_OF[ats](slug), hq, source });
}
rows.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(OUT, JSON.stringify(rows, null, 2) + '\n');
console.log(`${rows.length} companies in ${OUT}`);
if (left.length) console.log('Not found on a known board, left out:', left.join(', '));
