// Merges the Lapidarius hooks into the Claude Code settings (.claude/settings.local.json).

const HOOK_EVENTS: Array<{ event: string; matcher?: string; timeout: number }> = [
  { event: 'SessionStart', timeout: 10 },
  { event: 'UserPromptSubmit', timeout: 10 },
  { event: 'PreToolUse', matcher: 'Write', timeout: 10 },
  { event: 'PostToolUse', matcher: 'Edit|MultiEdit|Write|NotebookEdit|ExitPlanMode|Read', timeout: 10 },
  { event: 'Stop', timeout: 15 },
];

type HookGroup = { matcher?: string; hooks?: Array<{ args?: unknown }> };

/** A group is ours if any of its commands runs .lapidarius/bin/hook.cjs. */
const isOurs = (g: HookGroup): boolean =>
  (g.hooks ?? []).some(h => Array.isArray(h.args) && h.args.some(a => typeof a === 'string' && /[\\/]\.lapidarius[\\/]bin[\\/]hook\.cjs$/.test(a)));

/**
 * Returns the settings with our hooks added (or updated), leaving the other
 * hooks and every other key untouched.
 */
export function mergeHooks(settings: Record<string, unknown>, node: string, hook: string, mem?: string): Record<string, unknown> {
  // --memory points the hook at the Project's memory folder, which may live outside this folder.
  const args = mem ? [hook, '--memory', mem] : [hook];
  const hooks = { ...((settings.hooks as Record<string, HookGroup[]>) ?? {}) };
  for (const { event, matcher, timeout } of HOOK_EVENTS) {
    const others = (hooks[event] ?? []).filter(g => !isOurs(g));
    const group: HookGroup & Record<string, unknown> = { hooks: [{ type: 'command', command: node, args, timeout } as { args: unknown }] };
    if (matcher) group.matcher = matcher;
    hooks[event] = [...others, group];
  }
  return { ...settings, hooks };
}
