// Lapidarius panel: four levels of detail with breadcrumbs.
//   Project (workspace) → Block (folder) → Piece (file) → Strike (prompt).
// Prompt text is always rendered as text (Preact escapes it), never as HTML.
import { Fragment, render, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { CLASS_DESCRIPTION, CLASS_LABEL, KLASSES, blockName, blockOfPiece, classCounts, fixedStrike, inBlock, indexByPiece, roleIn, strikeClass, subBlocks, timeAgo, workedPieces, type Klass } from '../src/core/model.ts';
import type { Intent, Strike } from '../src/core/types.ts';
import type { Route } from '../src/extension/panel.ts';
import './styles.css';

declare function acquireVsCodeApi(): { postMessage(msg: unknown): void; getState(): unknown; setState(s: unknown): void };
const vscode = acquireVsCodeApi();

interface Data {
  strikes: Strike[];
  description: string | null;
  blocks: Array<{ name: string; root: string }>;
  icons: Record<Klass, string>;
}

const INTENTS: Intent[] = ['create', 'fix', 'adjust'];
const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function Icon({ d, klass, size = 18 }: { d: Data; klass: Klass; size?: number }) {
  return <img class="icon" src={d.icons[klass]} width={size} height={size} alt={CLASS_LABEL[klass]} title={CLASS_LABEL[klass]} />;
}

function IntentChip({ s }: { s: Strike }) {
  return s.intent ? <span class={`chip i-${s.intent}`}>{capitalize(s.intent)}</span> : null;
}

const longDate = (ts: number) => new Date(ts).toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// ──────────────── Levels 1 and 2: Project and Block (same overview, different strikes) ────────────────

interface Filters {
  klasses: Set<Klass>;
  intents: Set<Intent>;
  q: string;
}

function passesFilters(s: Strike, f: Filters): boolean {
  if (!f.klasses.has(strikeClass(s)) && !s.pieces.some(p => f.klasses.has(p.role))) return false;
  if (s.intent && !f.intents.has(s.intent)) return false;
  if (!f.q) return true;
  const q = f.q.toLowerCase();
  return [s.prompt, s.asked, s.did, ...s.pieces.map(p => p.path)].some(x => x.toLowerCase().includes(q));
}

/** Strikes that started in a Block or changed one of its files. */
/** Strikes that changed a file inside a Block (a folder at any level); for a workspace folder, also those that started in it. */
const blockStrikes = (d: Data, id: string): Strike[] =>
  d.strikes.filter(s => s.pieces.some(p => inBlock(p.path, id)) || (s.block === id && d.blocks.some(b => b.name === id)));

function Overview({ d, strikes, go, block, lead, children }: { d: Data; strikes: Strike[]; go: (r: Route) => void; block?: string; lead: string; children?: ComponentChildren }) {
  const [f, setF] = useState<Filters>({ klasses: new Set(KLASSES), intents: new Set(INTENTS), q: '' });
  const [hover, setHover] = useState<Strike | null>(null);
  const shown = useMemo(() => strikes.filter(s => passesFilters(s, f)), [strikes, f]);
  const pieces = useMemo(() => workedPieces(strikes).filter(p => !block || inBlock(p.path, block)), [strikes, block]);
  const sessions = new Set(strikes.map(s => s.sessionId)).size;
  const counts = classCounts(strikes);

  // Timeline: days → sessions → strikes.
  const days = useMemo(() => {
    const out: Array<{ day: string; sessions: Array<{ id: string; strikes: Strike[] }> }> = [];
    for (const s of shown) {
      const day = new Date(s.ts).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
      let entry = out[out.length - 1];
      if (!entry || entry.day !== day) out.push((entry = { day, sessions: [] }));
      let ses = entry.sessions[entry.sessions.length - 1];
      if (!ses || ses.id !== s.sessionId) entry.sessions.push((ses = { id: s.sessionId, strikes: [] }));
      ses.strikes.push(s);
    }
    return out;
  }, [shown]);

  const toggle = <K,>(set: Set<K>, k: K): Set<K> => {
    const n = new Set(set);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  };
  const maxPiece = Math.max(1, ...pieces.map(p => p.hammer + p.chisel));
  const preview = hover ?? shown[shown.length - 1];

  if (!strikes.length)
    return (
      <div>
        {children}
        <p class="empty">No prompts recorded yet. Ask Claude Code something here and it will appear.</p>
      </div>
    );

  return (
    <div>
      <p class="lead">{lead}</p>
      <div class="stats">
        <div class="stat">
          <div class="num">{strikes.length}</div>
          <div class="lbl">Prompts</div>
          <div class="breakdown">
            {KLASSES.map(k => (
              <span key={k} title={k === 'hammer' || k === 'chisel' ? 'File changes' : 'Prompts'}>
                <Icon d={d} klass={k} size={14} /> {counts[k]}
              </span>
            ))}
          </div>
        </div>
        <div class="stat">
          <div class="num">{pieces.length}</div>
          <div class="lbl">Pieces</div>
        </div>
        <div class="stat">
          <div class="num">{sessions}</div>
          <div class="lbl">Sessions</div>
        </div>
      </div>

      {children}

      <div class="filters">
        {KLASSES.map(k => (
          <button key={k} class={`toggle ${f.klasses.has(k) ? 'on' : ''}`} aria-pressed={f.klasses.has(k)} title={CLASS_DESCRIPTION[k]} onClick={() => setF({ ...f, klasses: toggle(f.klasses, k) })}>
            <Icon d={d} klass={k} size={16} /> {CLASS_LABEL[k]}
          </button>
        ))}
        <span class="sep" />
        {INTENTS.map(i => (
          <button key={i} class={`toggle chip i-${i} ${f.intents.has(i) ? 'on' : ''}`} aria-pressed={f.intents.has(i)} onClick={() => setF({ ...f, intents: toggle(f.intents, i) })}>
            {capitalize(i)}
          </button>
        ))}
        <input class="search" type="search" placeholder="Search prompts or files…" value={f.q} onInput={e => setF({ ...f, q: (e.target as HTMLInputElement).value })} />
      </div>

      <h2>Timeline</h2>
      {shown.length === 0 ? (
        <p class="empty">No prompts match the filters.</p>
      ) : (
        <div class="timeline">
          {days.map(day => (
            <div class="day" key={day.day}>
              <div class="day-label">{day.day}</div>
              <div class="day-sessions">
                {day.sessions.map((s, i) => (
                  <div class="session" key={s.id + i} title={`Session ${s.id.slice(0, 8)}`}>
                    {s.strikes.map(st => (
                      <button
                        key={st.id}
                        class={`node c-${strikeClass(st)} ${st.intent ? 'i-' + st.intent : ''} ${preview?.id === st.id ? 'active' : ''}`}
                        aria-label={st.asked}
                        onMouseEnter={() => setHover(st)}
                        onFocus={() => setHover(st)}
                        onClick={() => go({ view: 'strike', id: st.id })}
                      >
                        <Icon d={d} klass={strikeClass(st)} size={20} />
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {preview && (
        <button class="preview card" onClick={() => go({ view: 'strike', id: preview.id })}>
          <div class="meta">
            <Icon d={d} klass={strikeClass(preview)} size={16} /> {longDate(preview.ts)} <IntentChip s={preview} />
          </div>
          <div class="asked">{preview.asked}</div>
          {preview.did && <div class="did">AI did: {preview.did}</div>}
          <div class="pieces-mini">
            {preview.pieces.map(p => (
              <span key={p.path}>
                <Icon d={d} klass={p.role} size={12} /> {p.path}
              </span>
            ))}
          </div>
        </button>
      )}

      <h2>Most worked pieces</h2>
      <div class="map">
        {pieces.map(p => (
          <button key={p.path} class="row" onClick={() => go({ view: 'piece', path: p.path })}>
            <span class="path">{block ? p.path.slice(block.length + 1) : p.path}</span>
            <span class="bar" title={`Hammer ${p.hammer} · Chisel ${p.chisel}`}>
              <span class="seg hammer" style={{ width: `${(p.hammer / maxPiece) * 100}%` }} />
              <span class="seg chisel" style={{ width: `${(p.chisel / maxPiece) * 100}%` }} />
            </span>
            <span class="count">
              {p.hammer}·{p.chisel}
            </span>
            <span class="last">
              {p.last.asked} · {timeAgo(p.last.ts)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** One row per Block: its prompts, its hammer/chisel bar and its last prompt. Click → that Block. */
function BlockRows({ d, ids, go, label }: { d: Data; ids: string[]; go: (r: Route) => void; label: (id: string) => string }) {
  const rows = ids.map(id => {
    const strikes = blockStrikes(d, id);
    const pieces = workedPieces(strikes).filter(p => inBlock(p.path, id));
    return { id, strikes, hammer: pieces.reduce((t, p) => t + p.hammer, 0), chisel: pieces.reduce((t, p) => t + p.chisel, 0), last: strikes[strikes.length - 1] };
  });
  rows.sort((a, b) => (b.last?.ts ?? 0) - (a.last?.ts ?? 0));
  const max = Math.max(1, ...rows.map(b => b.hammer + b.chisel));
  return (
    <div class="map">
      {rows.map(b => (
        <button key={b.id} class="row" title={b.id} onClick={() => go({ view: 'block', name: b.id })}>
          <span class="path">{label(b.id)}</span>
          <span class="bar" title={`Hammer ${b.hammer} · Chisel ${b.chisel}`}>
            <span class="seg hammer" style={{ width: `${(b.hammer / max) * 100}%` }} />
            <span class="seg chisel" style={{ width: `${(b.chisel / max) * 100}%` }} />
          </span>
          <span class="count">{b.strikes.length}</span>
          <span class="last">{b.last ? `${b.last.asked} · ${timeAgo(b.last.ts)}` : 'No prompts yet'}</span>
        </button>
      ))}
    </div>
  );
}

function ProjectView({ d, go }: { d: Data; go: (r: Route) => void }) {
  return (
    <Overview d={d} strikes={d.strikes} go={go} lead="Everything you asked the AI in this workspace. Hover a strike to preview it; click it to see the detail.">
      {d.description && (
        <details class="card" open>
          <summary>Project description</summary>
          <pre class="text">{d.description}</pre>
        </details>
      )}
      <h2>Blocks</h2>
      <BlockRows d={d} ids={d.blocks.map(b => b.name)} go={go} label={id => id} />
    </Overview>
  );
}

/** A folder at any level: its own overview and its direct subfolders. */
function BlockView({ d, name, go }: { d: Data; name: string; go: (r: Route) => void }) {
  const root = d.blocks.find(b => b.name === name);
  const strikes = blockStrikes(d, name);
  const subs = subBlocks(name, workedPieces(strikes).map(p => p.path));
  return (
    <div>
      <h1 class="path-big">{name}</h1>
      {root && <p class="dim">{root.root}</p>}
      <Overview d={d} strikes={strikes} go={go} block={name} lead="Every prompt that changed a file in this folder or its subfolders.">
        {subs.length > 0 && (
          <>
            <h2>Blocks</h2>
            <BlockRows d={d} ids={subs} go={go} label={blockName} />
          </>
        )}
      </Overview>
    </div>
  );
}

// ───────────────────────── Level 3: Piece ─────────────────────────

function Piece({ d, path, go }: { d: Data; path: string; go: (r: Route) => void }) {
  const list = indexByPiece(d.strikes).get(path) ?? [];
  const hammers = list.filter(s => roleIn(s, path) === 'hammer').length;
  const fixes = list.filter(s => s.intent === 'fix').length;
  return (
    <div>
      <div class="heading">
        <h1 class="path-big">{path}</h1>
        <button class="btn" onClick={() => vscode.postMessage({ type: 'openFile', path })}>
          Open file
        </button>
      </div>
      <p class="lead">Every prompt that changed this file, oldest first.</p>
      <div class="stats">
        <div class="stat">
          <div class="num">{list.length}</div>
          <div class="lbl">Prompts</div>
        </div>
        <div class="stat">
          <div class="num">
            <Icon d={d} klass="hammer" size={20} /> {hammers}
          </div>
          <div class="lbl">Hammer</div>
        </div>
        <div class="stat">
          <div class="num">
            <Icon d={d} klass="chisel" size={20} /> {list.length - hammers}
          </div>
          <div class="lbl">Chisel</div>
        </div>
        <div class="stat">
          <div class="num fix-text">{fixes}</div>
          <div class="lbl">Fix</div>
        </div>
      </div>
      <ol class="vertical">
        {list.map(s => {
          const p = s.pieces.find(x => x.path === path)!;
          const fixed = fixedStrike(s, d.strikes);
          return (
            <li key={s.id} class={`step c-${p.role}`}>
              <div class="rail">
                <Icon d={d} klass={p.role} size={22} />
              </div>
              <button class="card step-card" onClick={() => go({ view: 'strike', id: s.id })}>
                <div class="meta">
                  {longDate(s.ts)} <IntentChip s={s} />
                  {s.kind === 'blueprint' && <Icon d={d} klass="blueprint" size={14} />}
                  <span class="lines">
                    <span class="add">+{p.added}</span> <span class="del">-{p.removed}</span>
                  </span>
                  {p.created && <span class="chip">new</span>}
                </div>
                <div class="asked">{s.asked}</div>
                {(p.summary || s.did) && <div class="did">AI did: {p.summary || s.did}</div>}
                {fixed && <div class="fixes">↩ Fixes: {fixed.asked}</div>}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// ───────────────────────── Level 4: Strike ─────────────────────────

/** Only what matters about one prompt: what you asked and what the AI did. */
function StrikeView({ d, id }: { d: Data; id: string }) {
  const s = d.strikes.find(x => x.id === id);
  const [fullPrompt, setFullPrompt] = useState(false);
  if (!s) return <p class="empty">This prompt no longer exists.</p>;
  const long = s.prompt.length > 600;

  return (
    <div>
      <div class="strike-head">
        <Icon d={d} klass={strikeClass(s)} size={40} />
        <div>
          <h1>{s.asked}</h1>
          <div class="meta">
            {CLASS_LABEL[strikeClass(s)]} · {longDate(s.ts)} <IntentChip s={s} />
            {s.mode && s.mode !== 'default' && <span class="dim">Mode: {s.mode}</span>}
            {s.summaryState === 'pending' && <span class="chip pending">Summary pending</span>}
          </div>
        </div>
      </div>

      <section class="card highlight">
        <h3>You asked</h3>
        <pre class="text">{long && !fullPrompt ? s.prompt.slice(0, 600) + '…' : s.prompt}</pre>
        {long && (
          <button class="link" onClick={() => setFullPrompt(!fullPrompt)}>
            {fullPrompt ? 'Show less' : 'Show full prompt'}
          </button>
        )}
      </section>

      {s.did && (
        <section class="card">
          <h3>AI did</h3>
          <p>{s.did}</p>
        </section>
      )}
    </div>
  );
}

// ───────────────────────── App ─────────────────────────

function App() {
  const [data, setData] = useState<Data | null>(null);
  const saved = vscode.getState() as Route | undefined;
  // A saved route from an older version may use view names that no longer exist.
  const [route, setRoute] = useState<Route>(
    saved && ['project', 'piece', 'strike'].includes(saved.view) ? saved : saved?.view === 'block' && 'name' in saved ? saved : { view: 'project' },
  );

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'data') {
        setData(m as Data);
      } else if (m.type === 'route') go(m.route);
    };
    window.addEventListener('message', onMsg);
    vscode.postMessage({ type: 'ready' });
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const go = (r: Route) => {
    setRoute(r);
    vscode.setState(r);
    window.scrollTo(0, 0);
  };

  if (!data) return null;
  const strike = route.view === 'strike' ? data.strikes.find(s => s.id === route.id) : undefined;
  // The "Piece" crumb of a strike uses its hammer piece; the "Block" crumb, that piece's folder.
  const pieceCrumb = route.view === 'piece' ? route.path : strike?.pieces.find(p => p.role === 'hammer')?.path;
  const blockCrumb = route.view === 'block' ? route.name : pieceCrumb ? blockOfPiece(pieceCrumb) : strike?.block;
  // Every folder from the workspace folder down to the current Block, each one clickable.
  const blockTrail = blockCrumb ? blockCrumb.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/')) : [];

  return (
    <div class="app">
      <header>
        <div class="brand">
          <Icon d={data} klass="hammer" size={22} /> Lapidarius
        </div>
        <nav class="crumbs" aria-label="breadcrumb">
          <button class={`link ${route.view === 'project' ? 'current' : ''}`} onClick={() => go({ view: 'project' })}>
            Project
          </button>
          {blockTrail.map(id => (
            <Fragment key={id}>
              <span>›</span>
              <button class={`link ${route.view === 'block' && route.name === id ? 'current' : ''}`} onClick={() => go({ view: 'block', name: id })}>
                {blockName(id)}
              </button>
            </Fragment>
          ))}
          {pieceCrumb && (
            <>
              <span>›</span>
              <button class={`link ${route.view === 'piece' ? 'current' : ''}`} onClick={() => go({ view: 'piece', path: pieceCrumb })}>
                {blockName(pieceCrumb)}
              </button>
            </>
          )}
          {strike && (
            <>
              <span>›</span>
              <span class="current">Strike: {strike.asked.slice(0, 40)}</span>
            </>
          )}
        </nav>
        <div class="legend">
          {KLASSES.map(k => (
            <span key={k} title={CLASS_DESCRIPTION[k]}>
              <Icon d={data} klass={k} size={14} /> {CLASS_LABEL[k]}
            </span>
          ))}
        </div>
      </header>
      <main>
        {route.view === 'project' && <ProjectView d={data} go={go} />}
        {route.view === 'block' && <BlockView d={data} name={route.name} go={go} />}
        {route.view === 'piece' && <Piece d={data} path={route.path} go={go} />}
        {route.view === 'strike' && <StrikeView d={data} id={route.id} />}
      </main>
    </div>
  );
}

render(<App />, document.getElementById('app')!);
