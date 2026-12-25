import { useState } from 'react';
import { KIND_LABEL, keysOf, type NewEntry } from '@/lib/outreach/entry';
import { parseLog } from '@/lib/outreach/table';
import { button, field, label, solid, statusLabel, whoOf, type Ask } from './shared';

type Result = 'created' | 'exists' | 'repeat';
interface Answer {
  created: number;
  merged: number;
  results: Result[];
}
interface Line {
  line: number;
  entry?: NewEntry;
  error?: string;
  result?: Result;
}
/** The most rows one call takes. */
const CHUNK = 500;
const SAYS: Record<Result, [text: string, tone: string]> = {
  created: ['WILL BE ADDED', 'text-phosphor'],
  exists: ['ALREADY LOGGED', 'text-dim'],
  repeat: ['TWICE IN THIS TEXT', 'text-dim'],
};

/** Paste or choose a log, see what each line becomes, then merge it. */
export function ImportLog({ ask, onDone }: { ask: Ask; onDone: (created: number, merged: number) => void }) {
  const [text, setText] = useState('');
  const [lines, setLines] = useState<Line[] | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const send = async (entries: NewEntry[], dryRun: boolean) => {
    const sum: Answer = { created: 0, merged: 0, results: [] };
    for (let i = 0; i < entries.length; i += CHUNK) {
      if (entries.length > CHUNK) setBusy(`${dryRun ? 'CHECKING' : 'MERGING'} ${i} OF ${entries.length}`);
      try {
        const a = await ask<Answer>('/import', 'POST', {
          entries: entries.slice(i, i + CHUNK),
          ...(dryRun && { dryRun }),
        });
        sum.created += a.created;
        sum.merged += a.merged;
        sum.results.push(...a.results);
      } catch (err) {
        const saved =
          !dryRun && i ? `The first ${i} rows are saved. Merge again for the rest, nothing is added twice. ` : '';
        throw new Error(saved + (err as Error).message);
      }
    }
    return sum;
  };
  const run = async (says: string, work: () => Promise<void>) => {
    setBusy(says);
    setError('');
    try {
      await work();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy('');
  };
  const preview = (log: string) =>
    run('READING', async () => {
      setLines(null);
      const read = parseLog(log);
      const good = read.rows.flatMap((r) => (r.entry ? [r.entry] : []));
      if (!read.rows.length)
        throw new Error('No rows found. Paste a Markdown table or CSV whose first line names the columns.');
      const { results } = await send(good, true);
      // A dry run saves nothing, so a later call cannot know the rows of an earlier one.
      const seen = new Set<string>();
      let i = 0;
      setLines(
        read.rows.map((r) => {
          if (!r.entry) return r;
          const key = keysOf(r.entry).dedupe_key;
          const result = seen.has(key) && results[i] === 'created' ? 'repeat' : results[i];
          i += 1;
          seen.add(key);
          return { ...r, result };
        }),
      );
      setColumns(read.columns);
    });

  const good = lines?.flatMap((l) => (l.entry ? [l.entry] : [])) ?? [];
  const count = (r?: Result) => lines?.filter((l) => l.result === r).length ?? 0;
  const failed = lines?.filter((l) => !l.entry) ?? [];

  if (!lines)
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void preview(text);
        }}
      >
        <p className="text-sm leading-relaxed text-dim">
          Paste your log as a Markdown table or CSV, or choose a .md, .csv or .txt file. Nothing is saved until you have
          seen the preview.
        </p>
        <label className="block">
          <span className={label + ' mb-1 block'}>YOUR LOG</span>
          <textarea
            data-autofocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={9}
            spellCheck={false}
            placeholder={'| date | kind | person | company | profile | status |'}
            className={field + ' whitespace-pre'}
          />
        </label>
        {error && (
          <p role="alert" className="border-l-2 border-hud-red pl-3 text-sm text-hud-red">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={!text.trim() || !!busy} className={solid}>
            {busy || 'PREVIEW'}
          </button>
          <label className={button + ' cursor-pointer focus-within:border-phosphor'}>
            CHOOSE A FILE
            <input
              type="file"
              accept=".md,.csv,.tsv,.txt,text/plain,text/csv,text/markdown"
              disabled={!!busy}
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const log = await file.text();
                setText(log);
                void preview(log);
              }}
            />
          </label>
        </div>
      </form>
    );

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 font-mono sm:grid-cols-4">
        {(
          [
            ['TO ADD', count('created'), 'text-phosphor'],
            ['ALREADY LOGGED', count('exists'), 'text-ink'],
            ['REPEATED', count('repeat'), 'text-ink'],
            ['NOT READ', failed.length, 'text-hud-red'],
          ] as const
        ).map(([name, n, tone]) => (
          <div key={name} className="border border-phosphor/20 bg-black/70 px-3 py-2">
            <dt className="text-label tracking-label text-dim">{name}</dt>
            <dd className={'text-2xl font-bold tabular-nums ' + (n ? tone : 'text-dim')}>{n}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm leading-relaxed text-dim">
        Columns read: {columns.join(', ') || 'none'}. A row that is already logged only gets its empty fields filled in.
      </p>
      <div
        tabIndex={0}
        role="region"
        aria-label="Preview"
        className="custom-scrollbar max-h-[42vh] overflow-y-auto border border-phosphor/20"
      >
        <table className="w-full table-fixed text-sm">
          <thead className="sticky top-0 bg-black font-mono text-label tracking-label text-dim">
            <tr>
              <th scope="col" className="w-14 px-3 py-2 text-right font-normal">
                LINE
              </th>
              <th scope="col" className="px-3 py-2 text-left font-normal">
                ROW
              </th>
              <th scope="col" className="w-36 px-3 py-2 text-left font-normal sm:w-48">
                RESULT
              </th>
            </tr>
          </thead>
          <tbody>
            {/* What needs a look comes first. */}
            {[...failed, ...lines.filter((l) => l.entry)].map((l) => (
              <tr key={l.line} className="border-t border-phosphor/10 align-top">
                <td className="px-3 py-2 text-right font-mono text-dim tabular-nums">{l.line}</td>
                {l.entry ? (
                  <>
                    <td className="px-3 py-2">
                      <span className="block truncate text-ink">{whoOf(l.entry)}</span>
                      <span className="block truncate text-dim">
                        {[
                          KIND_LABEL[l.entry.kind],
                          l.entry.status && statusLabel(l.entry.status).toLowerCase(),
                          l.entry.person_name && l.entry.company,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </td>
                    <td className={'px-3 py-2 font-mono text-label ' + (l.result ? SAYS[l.result][1] : 'text-dim')}>
                      {l.result && SAYS[l.result][0]}
                    </td>
                  </>
                ) : (
                  <td colSpan={2} className="px-3 py-2 break-words text-hud-red">
                    {l.error}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && (
        <p role="alert" className="border-l-2 border-hud-red pl-3 text-sm text-hud-red">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={!good.length || !!busy}
          onClick={() =>
            void run('MERGING', async () => {
              const { created, merged } = await send(good, false);
              onDone(created, merged);
            })
          }
          className={solid}
        >
          {busy || `MERGE ${good.length} ${good.length === 1 ? 'ROW' : 'ROWS'}`}
        </button>
        <button type="button" disabled={!!busy} onClick={() => (setLines(null), setError(''))} className={button}>
          BACK
        </button>
      </div>
    </div>
  );
}
