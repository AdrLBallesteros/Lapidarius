// Fixed texts for the hook and the CLI. Lapidarius is English-only; what the user
// wrote and what the AI answered keep their own language.

export const TX = {
  blocksTitle: (list: string) => `Lapidarius · workspace folders (top-level blocks; every subfolder is a block too): ${list}. Piece paths start with their workspace folder name.`,
  indexTitle: 'Lapidarius · memory of this project (what the user asked in earlier sessions, oldest to newest):',
  indexPieces: 'Most worked pieces (files):',
  indexHint: 'Session summary: /lapidarius. Full history of a file: /lapidarius <file>.',
  sessionTitle: 'Lapidarius · what the user asked in this session (oldest to newest):',
  sessionEmpty: 'This session has no recorded strikes yet. Latest strikes of the project:',
  pieceTitle: (p: string) => `Lapidarius · history of ${p} (user prompts that changed it):`,
  noPiece: (p: string) => `Lapidarius has no recorded strikes for "${p}".`,
  noStrike: (id: string) => `Strike "${id}" does not exist.`,
  noProject: 'Lapidarius is not enabled in this project (no .lapidarius folder).',
  asked: 'Asked',
  did: 'Did',
  plan: 'Plan',
  planFile: 'Plan file',
  planSteps: 'Plan steps',
  trace: 'Trace (diff)',
  fixes: 'fixes',
  kinds: { blueprint: 'blueprint (plan mode)', question: 'question (no file changes)', work: 'work' },
  usage: 'Usage: lapidarius [--memory <dir>] skill <session> [file] | piece <file> | strike <id> | latest [n]',
};
