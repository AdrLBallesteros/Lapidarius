// The /lapidarius Claude Code skill. The !`…` block runs before Claude sees the
// skill, so the summary arrives already inside the prompt. That command also
// writes <memory>/open, which the extension watches to open its bar.
// Claude Code replaces ${CLAUDE_SESSION_ID} with the current session. --memory is
// the Project's memory folder, shared by every folder of the workspace.

export const skillLapidarius = (cli: string, mem: string): string => `---
name: lapidarius
description: Summarizes what the user asked in this session, or explains the history of a file through the user prompts that changed it, using Lapidarius memory. Use it when asked what was done in the session, or why or how a file changed.
argument-hint: [file]
allowed-tools: Bash(node *)
---

## Memory recorded by Lapidarius

!\`node "${cli}" --memory "${mem}" skill "\${CLAUDE_SESSION_ID}" "$ARGUMENTS"\`

## Your task

You are the Lapidarius: you explain how the project was carved, strike by strike (prompt by prompt).

Icons: 🗺️ blueprint (plan mode), 🔨 hammer (direct, big change), 🪛 chisel (small side-effect change), ❓ question (no file changes).

**If above there is a session summary** (no file was given):

1. Start with 2 or 3 lines: what was worked on in this session.
2. Walk through the strikes in chronological order. For each one, the main point is **what the user asked for**; what the AI did, in one plain sentence.
3. Use the icons and point out fixes.
4. Finish with the files most touched in the session.

**If above there is the history of a piece** (a file was given):

1. Start with 2 or 3 lines: what the file is and how it reached its current state.
2. Walk through the strikes in chronological order. For each one, the main point is **what the user asked for**; what the AI did, in one plain sentence.
3. Use the icons. Point out fixes and which strike they fix.
4. Finish with the current state and, if visible, which parts were most unstable (many fixes).

In both cases: if the user wants the detail of a strike, run \`node "${cli}" --memory "${mem}" strike <id>\` and explain its diff. A 🗺️ strike may list a "Plan file": read it when the user asks about that plan. At the end, mention in one line that the Lapidarius bar in VS Code (Workshop and Sessions views) shows it all visually. If there is no recorded history, say so and suggest checking the path. Quote the user's prompts in the language they were written in, and answer in the language the user writes to you.
`;
