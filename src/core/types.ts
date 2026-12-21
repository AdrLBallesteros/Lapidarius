// Lapidarius vocabulary (the Roman stonecutter metaphor):
//   Project = the VS Code workspace · Block = one workspace folder · Piece = a file ·
//   Strike = one user prompt · Trace = the diff of a strike.
// Strike kind: "blueprint" when plan mode (/plan) was used, "question" when no file changed,
// "work" when files changed.
// Role of a piece within a strike: "hammer" (direct target, big change) or "chisel" (side effect).

export type Kind = 'blueprint' | 'work' | 'question';
export type Role = 'hammer' | 'chisel';
export type Intent = 'create' | 'fix' | 'adjust';
export type SummaryState = 'pending' | 'done';

export interface PieceChange {
  block?: string; // Block (workspace folder) name; missing in data recorded before Blocks existed
  path: string; // on disk: relative to its Block, with "/". In loaded projects: the piece id "<block>/<path>"
  role: Role;
  added: number;
  removed: number;
  created: boolean;
  summary?: string; // what changed in this piece, one line
}

export interface Strike {
  id: string;
  ts: number; // epoch ms of the prompt
  sessionId: string;
  block?: string; // Block where the Claude session started
  model?: string;
  mode?: string; // permission_mode of the prompt (default, plan, acceptEdits…)
  kind: Kind;
  intent?: Intent; // only when files changed
  prompt: string; // full text the user wrote, in their language
  asked: string; // short summary of what the user asked, in the prompt's language
  did: string; // short summary of what the AI did, in the AI's reply language
  plan?: string; // plan text, if ExitPlanMode was used
  planFile?: string; // the plan as Markdown, relative to the memory folder ("plans/<date>-<slug>.md")
  planSteps?: string[]; // short bullets on the changes the plan proposes (from the summarizer)
  pieces: PieceChange[];
  summaryState: SummaryState;
}

/** A unified-format hunk: every line starts with " ", "-" or "+". */
export interface Hunk {
  oldStart: number;
  newStart: number;
  lines: string[];
}

export interface Trace {
  strikeId: string;
  pieces: Record<string, Hunk[]>;
}

/** Raw events the hook writes to .lapidarius/events/<session>.jsonl. */
export type HookEvent =
  | { t: 'prompt'; id: string; ts: number; prompt: string; block?: string; mode?: string; model?: string }
  | { t: 'edit'; ts: number; block: string; path: string; hunks: Hunk[]; created: boolean }
  | { t: 'pre'; ts: number; block: string; path: string; existed: boolean; content?: string } // snapshot before a Write
  | { t: 'plan'; ts: number; plan: string }
  | { t: 'stop'; ts: number; last?: string };
