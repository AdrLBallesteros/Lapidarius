// project.md in the memory folder: the description of the Project (the workspace).
// Lapidarius only rewrites the part between its markers; everything else belongs to the user.

const START_RE = /^<!-- lapidarius:auto:start(?: work=(\d+))? -->$/m;
const END = '<!-- lapidarius:auto:end -->';
const MARKER_LINE_RE = /^<!-- lapidarius:auto:(start[^>]*|end) -->\r?\n?/gm;

/** Inserts or replaces the automatic section, keeping the user's text around it. */
export function withAutoSection(md: string | undefined, auto: string, work: number): string {
  const section = `<!-- lapidarius:auto:start work=${work} -->\n${auto.trim()}\n${END}`;
  const text = md ?? '';
  const start = START_RE.exec(text);
  const end = start ? text.indexOf(END, start.index) : -1;
  if (start && end >= 0) return text.slice(0, start.index) + section + text.slice(end + END.length);
  // No section yet (missing or handwritten file): it goes at the end.
  return text.trim() ? `${text.trimEnd()}\n\n${section}\n` : `${section}\n`;
}

/** Number of work strikes when the section was generated, or undefined if there is no section. */
export function autoWork(md: string | undefined): number | undefined {
  const m = md ? START_RE.exec(md) : null;
  return m ? Number(m[1] ?? 0) : undefined;
}

/** True when there is no section yet, or at least `every` work strikes happened since it was generated. */
export function needsRefresh(md: string | undefined, workCount: number, every = 10): boolean {
  const last = autoWork(md);
  return last === undefined || workCount - last >= every;
}

/** The description as people and Claude should read it: without the marker lines. */
export const visibleDescription = (md: string | undefined): string | undefined => md?.replace(MARKER_LINE_RE, '').trim() || undefined;
