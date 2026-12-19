import { classifyPieces, guessIntent, type AggregatedEdit } from './classify.ts';
import { countChanges } from './diff.ts';
import { oneLine } from './model.ts';
import type { HookEvent, Hunk, Kind, Strike, Trace } from './types.ts';

/**
 * Builds the strike of a session's last prompt from its raw events. Summaries
 * stay provisional (the prompt and the AI reply, trimmed) and marked "pending"
 * until the summarizer replaces them.
 */
export function buildStrike(events: HookEvent[], sessionId: string): { strike: Strike; trace: Trace } | undefined {
  let start = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].t === 'prompt') {
      start = i;
      break;
    }
  }
  if (start < 0) return undefined;
  const prompt = events[start] as Extract<HookEvent, { t: 'prompt' }>;

  // Keyed by piece id "<block>/<path>"; the path inside the Block is what the prompt mentions.
  const hunksByPiece = new Map<string, { block: string; path: string; hunks: Hunk[] }>();
  const created = new Set<string>();
  let plan: string | undefined;
  let last: string | undefined;
  for (const ev of events.slice(start + 1)) {
    if (ev.t === 'edit') {
      const id = `${ev.block}/${ev.path}`;
      const entry = hunksByPiece.get(id) ?? { block: ev.block, path: ev.path, hunks: [] };
      entry.hunks.push(...ev.hunks);
      hunksByPiece.set(id, entry);
      if (ev.created) created.add(id);
    } else if (ev.t === 'plan') {
      plan = ev.plan;
    } else if (ev.t === 'stop') {
      last = ev.last;
    }
  }

  const edits: AggregatedEdit[] = [...hunksByPiece].map(([id, e]) => ({
    block: e.block,
    path: e.path,
    ...countChanges(e.hunks),
    created: created.has(id),
  }));
  const pieces = classifyPieces(prompt.prompt, edits);
  // Blueprint: plan mode was on when the prompt was sent, the plan was presented
  // (ExitPlanMode) or the prompt is the /plan command. It keeps any edits made
  // after the plan was accepted in the same turn.
  const blueprint = prompt.mode === 'plan' || plan !== undefined || /^\s*\/plan\b/i.test(prompt.prompt);
  const kind: Kind = blueprint ? 'blueprint' : pieces.length ? 'work' : 'question';
  const strike: Strike = {
    id: prompt.id,
    ts: prompt.ts,
    sessionId,
    block: prompt.block,
    model: prompt.model,
    mode: prompt.mode,
    kind,
    intent: pieces.length ? guessIntent(prompt.prompt, pieces) : undefined,
    prompt: prompt.prompt,
    asked: oneLine(prompt.prompt, 140),
    did: last ? oneLine(last, 180) : '',
    plan,
    pieces,
    summaryState: 'pending',
  };
  return { strike, trace: { strikeId: strike.id, pieces: Object.fromEntries([...hunksByPiece].map(([id, e]) => [id, e.hunks])) } };
}
