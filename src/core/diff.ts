import type { Hunk } from './types.ts';

const CONTEXT = 2;
// Above this many cells the LCS table would take too much memory, so a single
// "all out / all in" hunk is returned. Exact diffs of huge files would need a
// switch to Myers O(ND).
const MAX_CELLS = 4_000_000;

function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * Line diff between `before` and `after`, as unified hunks with 2 lines of context.
 * `startOld`/`startNew` shift the numbering when the text is a fragment of a file.
 */
export function diffLines(before: string, after: string, startOld = 1, startNew = 1): Hunk[] {
  const a = splitLines(before);
  const b = splitLines(after);
  const n = a.length;
  const m = b.length;

  // Operations in order: ' ' equal, '-' removed, '+' added.
  const ops: string[] = [];
  if ((n + 1) * (m + 1) > MAX_CELLS) {
    for (const l of a) ops.push('-' + l);
    for (const l of b) ops.push('+' + l);
  } else {
    const w = m + 1;
    const lcs = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * w + j] = a[i] === b[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) {
        ops.push(' ' + a[i++]);
        j++;
      } else if (i < n && (j === m || lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) {
        // On a tie, the removed line goes first (unified diff convention).
        ops.push('-' + a[i++]);
      } else {
        ops.push('+' + b[j++]);
      }
    }
  }

  // Group changes into hunks with context. nextChange[k] = index of the next change at k or later.
  const nextChange = new Int32Array(ops.length + 1).fill(-1);
  for (let k = ops.length - 1; k >= 0; k--) nextChange[k] = ops[k][0] !== ' ' ? k : nextChange[k + 1];
  const hunks: Hunk[] = [];
  let oldLine = startOld;
  let newLine = startNew;
  let current: Hunk | null = null;
  let trailing = 0; // context lines since the last change
  for (let k = 0; k < ops.length; k++) {
    const op = ops[k];
    if (op[0] !== ' ') {
      if (!current) {
        const back = Math.min(CONTEXT, k, oldLine - startOld);
        current = { oldStart: oldLine - back, newStart: newLine - back, lines: ops.slice(k - back, k) };
        hunks.push(current);
      }
      current.lines.push(op);
      trailing = 0;
    } else if (current) {
      // If another change comes soon, the context in between stays in the same hunk.
      const next = nextChange[k];
      if (trailing < CONTEXT || (next !== -1 && next - k <= CONTEXT)) {
        current.lines.push(op);
        trailing++;
      } else {
        current = null;
      }
    }
    if (op[0] !== '+') oldLine++;
    if (op[0] !== '-') newLine++;
  }
  return hunks;
}

export function countChanges(hunks: Hunk[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const h of hunks) {
    for (const l of h.lines) {
      if (l[0] === '+') added++;
      else if (l[0] === '-') removed++;
    }
  }
  return { added, removed };
}

/** Line number (1-based) where `fragment` starts within `text`, or 1 if it is not there. */
export function lineOf(text: string, fragment: string): number {
  const idx = fragment ? text.indexOf(fragment) : -1;
  return idx < 0 ? 1 : text.slice(0, idx).split('\n').length;
}
