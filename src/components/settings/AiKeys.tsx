'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AnimatePresence, motion, MotionConfig, Reorder, useDragControls } from 'framer-motion';
import { RadarDial } from '@/components/brand/RadarDial';
import { timeAgo } from '@/components/dashboard/types';
import { HudPanel } from '@/components/hud/Hud';
import { SwitchTrack } from '@/components/hud/SwitchTrack';
import type { Notice } from '@/components/hud/Toast';
import { keyName, PROVIDER_IDS, PROVIDERS, type KeyProvider, type SavedKey, type Task } from '@/lib/ai/providers';
import { oneByOne } from '@/lib/apply/turn';
import { useApi } from '@/lib/hooks/use-api';
import { ModelPicker } from './ModelPicker';
import { ProviderMark } from './ProviderMark';

const API = '/api/settings/ai-keys';
interface State {
  available: boolean;
  /** false until migration 048: Gemini and Anthropic only, one key each, no order. */
  full?: boolean;
  /** RADAR has a free AI of its own to fall back on. */
  shared?: boolean;
  keys?: SavedKey[];
}

/** Your saved keys and the calls that change them. `state` is null until the server has answered. */
export function useAiKeys(onNotice: (n: Notice) => void) {
  const api = useApi();
  const [state, setState] = useState<State | null>(null);
  const [inTurn] = useState(() => oneByOne(0));
  const send = useCallback(
    async (method: string, body?: object, query = '') => {
      const json = body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
      const r = await api(API + query, { method, ...json });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `That did not work (error ${r.status}). Try again.`);
      return d;
    },
    [api],
  );
  const load = useCallback(() => send('GET').then(setState, () => setState((s) => s ?? { available: false })), [send]);
  useEffect(() => void load(), [load]);

  /** Shows a change at once and saves it, one after another. Refused: says why, and the saved list comes back. */
  const change = (keys: SavedKey[], call: Parameters<typeof send>, done = '') => {
    setState((s) => s && { ...s, keys });
    void inTurn(async () => {
      try {
        await send(...call);
        if (done) onNotice({ tone: 'ok', text: done });
      } catch (err) {
        onNotice({ tone: 'alert', text: (err as Error).message });
        await load();
      }
      return false;
    });
  };
  /** Checks a new key, saves it and gives its id; throws what is wrong with it. */
  const add = async (key: object): Promise<string> => {
    const { id } = await send('POST', key);
    await load();
    return id;
  };
  return { state, change, add };
}
type Desk = ReturnType<typeof useAiKeys>;

/** CONFIG://14: your own AI keys, in the order RADAR asks them. */
export function AiKeys({ desk, onNotice }: { desk: Desk; onNotice: (n: Notice) => void }) {
  if (!desk.state?.available) return null;
  const on = (desk.state.keys ?? []).filter((k) => k.enabled).length;
  return (
    <HudPanel
      id="ai-keys"
      label="CONFIG://14 · AI KEYS"
      status={on ? on + (on > 1 ? ' KEYS ON' : ' KEY ON') : 'FREE AI'}
      tone={on ? 'ok' : 'info'}
      className="min-w-0 scroll-mt-24 xl:col-span-2"
    >
      <p className="-mt-1 mb-6 max-w-3xl text-sm leading-relaxed text-dim">
        RADAR asks your keys from the top down. When one is out of quota, busy or too slow, the next one answers. Keys
        are stored encrypted, and after saving only their last 4 characters are shown.
      </p>
      <AiKeyDesk desk={desk} onNotice={onNotice} />
    </HudPanel>
  );
}

const label = 'font-mono text-[10px] tracking-[0.25em] text-dim';
const field =
  'w-full border border-phosphor/25 bg-black/60 px-3.5 py-3 font-mono text-sm text-phosphor placeholder:text-dim focus:border-phosphor focus:outline-none';
const tool =
  'grid h-10 w-10 shrink-0 place-items-center text-dim transition-colors hover:bg-current/10 hover:text-phosphor aria-disabled:pointer-events-none aria-disabled:opacity-25';
const picture = 'grid h-10 w-10 shrink-0 place-items-center border border-phosphor/20 bg-phosphor/[0.07] ';

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <path d={d} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** The keys in their order with everything to change them, and the form for a new one. Settings and onboarding show it. */
export function AiKeyDesk({ desk, onNotice }: { desk: Desk; onNotice: (n: Notice) => void }) {
  const { state, change, add } = desk;
  const keys = state?.keys ?? [];
  const full = !!state?.full;
  const list = useRef<HTMLElement>(null);
  const [said, setSaid] = useState('');
  const [fresh, setFresh] = useState('');
  const [picking, setPicking] = useState<SavedKey | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const at = (id: string) => keys.findIndex((k) => k.id === id);
  const patch = (id: string, fields: { enabled: boolean } | { model: string | null }) =>
    change(
      // Another model starts without the last one's error, here as on the server.
      keys.map((k) => (k.id === id ? { ...k, ...fields, ...('model' in fields && { last_error: null }) } : k)),
      ['PATCH', { id, ...fields }],
    );
  const saveOrder = (list: SavedKey[]) => change(list, ['PATCH', { order: list.map((k) => k.id) }]);
  const move = (id: string, by: number) => {
    const next = [...keys];
    const from = at(id);
    next.splice(from + by, 0, ...next.splice(from, 1));
    saveOrder(next);
    setSaid(`${keyName(keys[from])} is now number ${from + by + 1}.`);
  };
  // While a card is dragged the list on screen moves with it; the order is saved once, when it is let go.
  const [dragged, setDragged] = useState<string[] | null>(null);
  const shown = dragged ? dragged.map((id) => keys[at(id)]).filter(Boolean) : keys;
  const drop = () => {
    if (shown.some((k, i) => k.id !== keys[i].id)) saveOrder(shown);
    setDragged(null);
  };

  const rank = new Map(shown.filter((k) => k.enabled).map((k, i) => [k.id, i + 1]));
  const pin = (task: Task) => {
    const column = task === 'tailor' ? 'pin_tailor' : 'pin_quick';
    return {
      value: keys.find((k) => k[column])?.id ?? '',
      set: (id: string) =>
        change(
          keys.map((k) => ({ ...k, [column]: k.id === id })),
          ['PATCH', { pin: task, id: id || null }],
        ),
    };
  };

  return (
    <MotionConfig reducedMotion="user" transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
      <div className="@container">
        <div className="grid gap-9 @4xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @4xl:gap-10">
          <section ref={list} tabIndex={-1} aria-label="Your order" className="@container outline-none">
            <p className={label + ' mb-3'}>WHO ANSWERS FIRST</p>
            <Reorder.Group
              as="ol"
              axis="y"
              values={shown.map((k) => k.id)}
              onReorder={setDragged}
              className="space-y-4 @md:space-y-3"
            >
              <AnimatePresence initial={false}>
                {shown.map((k, i) => (
                  <KeyCard
                    key={k.id}
                    k={k}
                    rank={rank.get(k.id)}
                    linked={i < shown.length - 1 || !!state?.shared}
                    full={full}
                    fresh={k.id === fresh}
                    onUp={i > 0 ? () => move(k.id, -1) : undefined}
                    onDown={i < shown.length - 1 ? () => move(k.id, 1) : undefined}
                    onDrop={drop}
                    onSwitch={() => patch(k.id, { enabled: !k.enabled })}
                    onModel={() => {
                      setPicking(k);
                      setPickerOpen(true);
                    }}
                    onDelete={() => {
                      list.current?.focus();
                      change(
                        keys.filter((x) => x.id !== k.id),
                        ['DELETE', undefined, '?id=' + encodeURIComponent(k.id)],
                        `${keyName(k)} key deleted.`,
                      );
                    }}
                  />
                ))}
              </AnimatePresence>
            </Reorder.Group>
            {!keys.length && (
              <div className={PLACE}>
                <Node>+</Node>
                <p className="border border-dashed border-phosphor/25 p-3 pl-9 text-xs leading-relaxed text-dim @md:p-3.5">
                  <span className="block text-sm font-semibold text-ink">Your first key goes here</span>
                  It answers before RADAR&apos;s free AI does.
                </p>
              </div>
            )}
            {state?.shared && (
              <motion.div layout="position" className={PLACE + ' mt-4 @md:mt-3'}>
                <Node>{rank.size + 1}</Node>
                <div className="flex min-w-0 items-center gap-3 border border-dashed border-phosphor/35 p-3 @md:p-3.5">
                  <RadarDial className="h-10 w-10" />
                  <p className="min-w-0 text-xs leading-relaxed text-dim">
                    <span className="block text-sm font-semibold text-white">RADAR&apos;s free AI</span>
                    {rank.size ? 'Answers when none of your keys can.' : 'Answers everything until you add a key.'}
                  </p>
                </div>
              </motion.div>
            )}
            {full && keys.length > 1 && (
              <div className="mt-7 grid gap-4 @md:grid-cols-2">
                <Pin title="First for resumes and cover letters" keys={keys} {...pin('tailor')} />
                <Pin title="First for quick answers" keys={keys} {...pin('quick')} />
              </div>
            )}
            <p role="status" className="sr-only">
              {said}
            </p>
          </section>
          <AddKey
            keys={keys}
            full={full}
            onAdd={async (key, name) => {
              setFresh(await add(key));
              onNotice({ tone: 'ok', text: `${name} key checked and saved.` });
            }}
          />
        </div>
      </div>
      <ModelPicker
        k={picking}
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(model) => {
          setPickerOpen(false);
          if (picking && model !== picking.model) patch(picking.id, { model });
        }}
      />
    </MotionConfig>
  );
}

// One place in the order. On a wide panel its number stands on a line left of the card; on a narrow one it sits on the
// corner of the card's picture, and the line runs from card to card.
const PLACE = 'relative @md:grid @md:grid-cols-[1.75rem_minmax(0,1fr)] @md:gap-3.5';

/** The number in the order. Lit for a key that is on. */
function Node({ children }: { children?: ReactNode }) {
  return (
    <span
      className={
        'absolute left-1.5 top-1.5 z-10 grid h-5 w-5 place-items-center border bg-void font-mono text-[10px] @md:static @md:mt-5 @md:h-7 @md:w-7 @md:text-[11px] ' +
        (children ? 'border-phosphor/60 text-phosphor' : 'border-phosphor/25 text-dim')
      }
    >
      {children ?? <span aria-label="off">·</span>}
    </span>
  );
}

// Where the parts of a card go, narrow and wide.
const CARD =
  "grid grid-cols-[auto_minmax(0,1fr)_auto_auto] gap-x-3 p-3 [grid-template-areas:'logo_name_name_switch''error_error_error_error''model_model_model_model''used_used_tools_tools'] " +
  "@md:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto] @md:p-3.5 @md:[grid-template-areas:'grip_logo_name_name_switch''grip_logo_used_used_switch''grip_logo_error_error_error''model_model_model_tools_tools'] ";

function KeyCard({
  k,
  rank,
  linked,
  full,
  fresh,
  onUp,
  onDown,
  onDrop,
  onSwitch,
  onModel,
  onDelete,
}: {
  k: SavedKey;
  rank?: number;
  /** Another key or RADAR's own AI comes after it. */
  linked: boolean;
  full: boolean;
  /** Saved a moment ago: it lights up and comes into view. */
  fresh: boolean;
  onUp?: () => void;
  onDown?: () => void;
  onDrop: () => void;
  onSwitch: () => void;
  onModel: () => void;
  onDelete: () => void;
}) {
  const controls = useDragControls();
  const item = useRef<HTMLLIElement>(null);
  /** "Delete for good?" is open. null: it never was, so nothing takes the focus back. */
  const [asking, setAsking] = useState<boolean | null>(null);
  useEffect(() => {
    if (fresh) item.current?.focus();
  }, [fresh]);
  const name = keyName(k);
  const title = `${name} key ending in ${k.last4}`;
  const model = k.model ?? (k.provider === 'custom' ? '' : PROVIDERS[k.provider].model);
  const many = full && !!(onUp || onDown);
  const failing = k.enabled && !!k.last_error && +new Date(k.last_error_at ?? 0) > +new Date(k.last_used_at ?? 0);
  return (
    <Reorder.Item
      as="li"
      ref={item}
      tabIndex={-1}
      value={k.id}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDrop}
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.15 } }}
      whileDrag={{ scale: 1.015 }}
      className={'scroll-mt-28 outline-none ' + PLACE}
    >
      {linked && (
        <span
          aria-hidden="true"
          className={
            'absolute -bottom-4 left-8 h-4 w-px @md:-bottom-8 @md:left-3.5 @md:top-12 @md:h-auto ' +
            (k.enabled ? 'relay-flow' : 'bg-phosphor/25')
          }
        />
      )}
      <Node>{rank}</Node>
      <div
        className={
          'min-w-0 border bg-black/40 transition-colors ' +
          CARD +
          (k.enabled ? 'border-phosphor/35' : 'border-phosphor/15') +
          (fresh ? ' key-fresh' : '')
        }
      >
        {many && (
          <span
            title="Drag to change the order"
            onPointerDown={(e) => controls.start(e)}
            className="-ml-1 -mr-1 hidden h-10 w-5 cursor-grab touch-none place-items-center text-dim transition-colors [grid-area:grip] hover:text-phosphor active:cursor-grabbing @md:grid"
          >
            <svg viewBox="0 0 8 14" className="h-3.5 w-2" fill="currentColor" aria-hidden="true">
              {[1.5, 7, 12.5].flatMap((y) => [1.5, 6.5].map((x) => <circle key={x + '-' + y} cx={x} cy={y} r="1.2" />))}
            </svg>
          </span>
        )}
        <span className={picture + '[grid-area:logo] ' + (k.enabled ? 'text-phosphor' : 'text-dim')}>
          <ProviderMark provider={k.provider} />
        </span>
        <p className="flex min-w-0 flex-col self-center [grid-area:name] @md:flex-row @md:items-baseline @md:gap-x-2.5">
          <span className={'truncate text-sm font-semibold ' + (k.enabled ? 'text-white' : 'text-dim')}>{name}</span>
          <span className="shrink-0 font-mono text-xs text-dim">••••{k.last4}</span>
        </p>
        {full && (
          <button
            type="button"
            role="switch"
            aria-checked={k.enabled}
            aria-label={'Use the ' + title}
            onClick={onSwitch}
            className="grid h-10 place-items-center self-start [grid-area:switch]"
          >
            <SwitchTrack on={k.enabled} />
          </button>
        )}
        <p
          className={
            'mt-2 self-center text-xs text-dim [grid-area:used] @md:mt-0 @md:block @md:self-start' +
            (asking ? ' hidden' : '')
          }
        >
          {!k.enabled
            ? 'Off. RADAR skips it.'
            : k.last_used_at
              ? 'Last used ' + timeAgo(k.last_used_at)
              : failing
                ? 'Has not answered yet'
                : 'Not used yet'}
        </p>
        {k.last_error && (
          <p
            className={
              'mt-2 text-xs leading-relaxed break-words [grid-area:error] @md:mt-1 ' +
              (failing ? 'text-hud-amber' : 'text-dim')
            }
          >
            Last error {timeAgo(k.last_error_at)}: {k.last_error}
          </p>
        )}
        {asking ? (
          <div
            role="group"
            aria-label={`Delete the ${title}?`}
            className="mt-3 flex flex-wrap items-center gap-2 [grid-column:1/-1] @md:mt-3.5"
          >
            <p className="basis-full text-xs text-ink @md:flex-1 @md:basis-auto">Delete this key for good?</p>
            <button
              type="button"
              autoFocus
              onClick={() => setAsking(false)}
              className="h-10 flex-1 border border-phosphor/25 px-4 text-xs text-ink transition-colors hover:border-phosphor/60 @md:flex-none"
            >
              Keep
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="h-10 flex-1 border border-hud-red/60 px-4 text-xs font-semibold text-hud-red transition-colors hover:bg-hud-red/10 @md:flex-none"
            >
              Delete
            </button>
          </div>
        ) : (
          <>
            {full && (
              <button
                type="button"
                onClick={onModel}
                title={model}
                className="mt-3 flex h-10 min-w-0 items-center gap-2 border border-phosphor/20 bg-black/40 px-3 text-left transition-colors [grid-area:model] hover:border-phosphor/60 @md:mt-3.5"
              >
                <span className="sr-only">Model of the {title}:</span>
                <span className="truncate font-mono text-xs tracking-normal text-phosphor">{model}</span>
                {!k.model && <span className="shrink-0 font-mono text-[9px] tracking-[0.15em] text-dim">AUTO</span>}
                <span className="ml-auto text-dim">
                  <Icon d="M4 6.5 8 10.5 12 6.5" />
                </span>
              </button>
            )}
            <div className={'flex justify-end ' + (full ? 'mt-2 [grid-area:tools] @md:mt-3.5' : '[grid-area:switch]')}>
              {many && (
                <>
                  <button
                    type="button"
                    aria-disabled={!onUp} // not `disabled`: that would drop the focus of whoever just moved it here
                    onClick={onUp}
                    aria-label={`Move the ${title} up`}
                    className={tool}
                  >
                    <Icon d="M8 13V3M4 7l4-4 4 4" />
                  </button>
                  <button
                    type="button"
                    aria-disabled={!onDown}
                    onClick={onDown}
                    aria-label={`Move the ${title} down`}
                    className={tool}
                  >
                    <Icon d="M8 3v10M4 9l4 4 4-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                autoFocus={asking === false}
                onClick={() => setAsking(true)}
                aria-label={`Delete the ${title}`}
                className={tool + ' hover:text-hud-red'}
              >
                <Icon d="M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.6 9h5.8l.6-9M6.8 7v4M9.2 7v4" />
              </button>
            </div>
          </>
        )}
      </div>
    </Reorder.Item>
  );
}

/** Which key a kind of work goes to first. */
function Pin({
  title,
  keys,
  value,
  set,
}: {
  title: string;
  keys: SavedKey[];
  value: string;
  set: (id: string) => void;
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-xs text-dim">{title}</span>
      <select
        value={value}
        onChange={(e) => set(e.target.value)}
        className="h-11 w-full border border-phosphor/25 bg-black px-3 font-mono text-xs text-phosphor"
      >
        <option value="">The order above</option>
        {keys
          .filter((k) => k.enabled || k.id === value)
          .map((k) => (
            <option key={k.id} value={k.id}>
              {keyName(k)} ••••{k.last4}
            </option>
          ))}
      </select>
    </label>
  );
}

/** The providers to choose from; the chosen one opens into its form, and its mark travels along. */
function AddKey({
  keys,
  full,
  onAdd,
}: {
  keys: SavedKey[];
  full: boolean;
  onAdd: (key: object, name: string) => Promise<void>;
}) {
  const id = useId();
  const [adding, setAdding] = useState<KeyProvider | null>(null);
  /** The form that was open last: closing it puts the focus back on its tile. */
  const [last, setLast] = useState<KeyProvider | null>(null);
  // A saved key moves the page, so the marks of the list that comes back start in place, under new ids.
  const [round, setRound] = useState(0);
  const mark = (p: KeyProvider) => (
    <motion.span layoutId={`${id}-${round}-${p}`} className={picture + 'text-phosphor'}>
      <ProviderMark provider={p} />
    </motion.span>
  );
  const offered: KeyProvider[] = full ? [...PROVIDER_IDS, 'custom'] : ['gemini', 'anthropic'];
  return (
    <section aria-label="Add a key">
      <p className={label + ' mb-3'}>ADD A KEY</p>
      {full && !keys.length && !adding && (
        <p className="mb-3 text-sm leading-relaxed text-dim">
          Groq and Google Gemini both have free keys. Either one is a good start.
        </p>
      )}
      <AnimatePresence mode="popLayout" initial={false}>
        {adding ? (
          <KeyForm
            key={adding}
            provider={adding}
            mark={mark(adding)}
            replaces={full ? undefined : keys.find((k) => k.provider === adding)?.last4}
            onBack={() => setAdding(null)}
            onAdd={async (key, name) => {
              await onAdd(key, name);
              setRound(round + 1);
              setLast(null); // the new key takes the focus
              setAdding(null);
            }}
          />
        ) : (
          <motion.ul
            key="all"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            // An app drawer when narrow, two columns of rows when wide.
            className="grid grid-cols-3 gap-2 @lg:grid-cols-4 @4xl:grid-cols-2"
          >
            {offered.map((p) => (
              <li key={p} className={'min-w-0' + (p === 'custom' ? ' col-span-2' : '')}>
                <button
                  type="button"
                  autoFocus={p === last}
                  onClick={() => {
                    setAdding(p);
                    setLast(p);
                  }}
                  className={
                    'group flex h-full min-h-14 w-full items-center gap-2 border border-phosphor/20 bg-black/30 p-2 transition-colors hover:border-phosphor/60 hover:bg-phosphor/[0.06] @4xl:gap-2.5 ' +
                    (p === 'custom'
                      ? 'pl-3 text-left @4xl:pl-2'
                      : 'flex-col pt-3 text-center @4xl:flex-row @4xl:pt-2 @4xl:text-left')
                  }
                >
                  {mark(p)}
                  <span className="min-w-0 tracking-normal">
                    <span className="block text-xs font-medium leading-tight text-ink group-hover:text-white @4xl:text-[13px]">
                      {p === 'custom' ? 'Your own server' : PROVIDERS[p].name}
                    </span>
                    {p === 'custom' ? (
                      <span className="mt-1 block text-[11px] leading-tight text-dim">Any OpenAI-style API</span>
                    ) : (
                      'free' in PROVIDERS[p] && (
                        <span className="mt-1 block font-mono text-[9px] tracking-[0.15em] text-phosphor">FREE</span>
                      )
                    )}
                  </span>
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </section>
  );
}

function KeyForm({
  provider,
  mark,
  replaces,
  onBack,
  onAdd,
}: {
  provider: KeyProvider;
  mark: ReactNode;
  /** The saved key this one takes the place of, by its last 4 characters. */
  replaces?: string;
  onBack: () => void;
  onAdd: (key: object, name: string) => Promise<void>;
}) {
  const p = provider === 'custom' ? null : PROVIDERS[provider];
  const free = p && 'free' in p ? p.free : '';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.focus(), []);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const typed = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      await onAdd({ provider, ...typed }, p?.name ?? typed.label);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <motion.form
      ref={form}
      tabIndex={-1}
      aria-label={'Add a key for ' + (p?.name ?? 'your own server')}
      onSubmit={submit}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      className="relative scroll-mt-24 space-y-4 overflow-hidden border border-phosphor/40 bg-black/40 p-4 outline-none @lg:p-5"
    >
      {busy && <span aria-hidden="true" className="hud-flow absolute inset-x-0 top-0 h-px" />}
      <div className="flex items-center gap-3">
        {mark}
        <p className="min-w-0 flex-1 text-base font-semibold text-white">{p?.name ?? 'Your own server'}</p>
        <button
          type="button"
          onClick={busy ? undefined : onBack}
          aria-disabled={busy}
          aria-label="Back to all providers"
          className={tool}
        >
          <Icon d="M4 4l8 8M12 4l-8 8" />
        </button>
      </div>
      {p ? (
        <>
          <p className="text-sm leading-relaxed text-dim">
            Make a key on {p.name}&apos;s page, then paste it here.{' '}
            {free || `${p.name} bills the calls to your account there.`}
          </p>
          <a
            href={p.keyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-11 w-full items-center justify-center gap-2 border border-phosphor/50 text-sm font-semibold text-phosphor transition-colors hover:bg-phosphor/10"
          >
            {free ? 'Get a free key' : 'Get a key'}
            <Icon d="M6 3h7v7M13 3 4 12" />
          </a>
        </>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-dim">
            Any server with an OpenAI-style API: vLLM, Ollama or a gateway. It needs a public https address.
          </p>
          <Field name="label" title="NAME" placeholder="Home server" maxLength={40} />
          <Field
            name="baseUrl"
            title="ADDRESS"
            placeholder="https://llm.example.com/v1"
            inputMode="url"
            maxLength={200}
          />
          <Field name="model" title="MODEL" placeholder="qwen3-32b" maxLength={120} />
        </>
      )}
      <Field
        name="key"
        type="password"
        title={p ? `YOUR ${p.name.toUpperCase()} KEY` : 'KEY'}
        placeholder={p?.starts ? p.starts + '…' : 'Paste the key'}
        minLength={p ? 20 : 8}
        maxLength={500}
      />
      {replaces && <p className="text-xs text-dim">It takes the place of the key ending in {replaces}.</p>}
      {error && (
        <p role="alert" className="border-l-2 border-hud-red pl-3 text-sm leading-relaxed text-hud-red">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="flex h-12 w-full items-center justify-center gap-3 border border-phosphor bg-phosphor font-mono text-xs font-bold tracking-[0.2em] text-black transition-colors hover:bg-phosphor-hi disabled:cursor-wait"
      >
        {busy && <RadarDial className="h-6 w-6" />}
        {busy ? 'CHECKING…' : 'CHECK AND SAVE'}
      </button>
      <p className="text-xs leading-relaxed text-dim">
        {p ? 'RADAR checks it with one free call first.' : 'RADAR asks it one tiny question first.'} A key that fails is
        not saved.
      </p>
    </motion.form>
  );
}

function Field({ title, ...input }: { title: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className={label + ' mb-1.5 block'}>{title}</span>
      <input required autoComplete="off" autoCapitalize="none" spellCheck={false} className={field} {...input} />
    </label>
  );
}
