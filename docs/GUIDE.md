# Lapidarius · Guide

The technical guide: how Lapidarius works, its data and privacy, how to build it and its limits. The overview is in the README at the root of the repository.

Lapidarius is a VS Code extension that remembers **what you asked Claude Code** in each workspace and shows it visually: every prompt, the files it changed and how, across every session and every folder of the workspace.

The *lapidarii* were the Roman craftsmen who cut and carved stone. Lapidarius uses that metaphor:

| Concept | What it is |
|---|---|
| **Project** | The whole VS Code workspace |
| **Block** | A folder, at any level. The workspace folders are the top Blocks; every subfolder is a Block too |
| **Piece** | A file inside a Block |
| **Strike** | One of your prompts: what you asked, what the AI did and the diff (the **trace**) |
| 📐 **Blueprint** | A prompt sent in plan mode (`/plan`) |
| ⚒️ **Hammer** | The file the prompt targeted: big, direct change |
| 💥 **Chisel** | A file changed as a side effect: small change (a ricochet impact) |
| ❓ **Question** | An informational prompt: no file changes and no plan |
| Create / Fix / Adjust | The intent of a prompt that changed files |

A file is a **hammer** if the prompt mentions it (`@src/a.ts`, `src/a.ts` or `a.ts`). If the prompt mentions none of the edited files, the hammer is the one with the most changed lines. The rest are **chisels**. A blueprint that went on to edit files in the same turn keeps its hammers and chisels.

Lapidarius itself is in English. Your prompts are stored and shown in the language you wrote them in, and the summary of what the AI did keeps the language the AI answered in.

## How it works

1. **One memory per workspace.** Lapidarius keeps a single memory folder, `.lapidarius/`, for the whole Project:
   - in a saved multi-folder workspace, next to the `.code-workspace` file;
   - when a single folder is open, inside that folder (or, if the folder already belongs to a workspace, that workspace's memory).

   A multi-folder workspace must be saved before it can be enabled.
2. **Enable in this workspace** enables every folder at once. Each folder gets:
   - Claude Code hooks in `.claude/settings.local.json`, pointing to the shared memory;
   - the `/lapidarius` skill in `.claude/skills/lapidarius/`;
   - a `.lapidariusignore` with safe defaults.

   Folders added to the workspace later are offered once.
3. **What the hooks record.**
   - The hooks record every prompt and every edit, whichever workspace folder the Claude session started in. A single prompt can change files in several Blocks.
   - Files outside the workspace folders are ignored, such as the plans Claude writes to `~/.claude/plans`.
   - The IDE context that the Claude Code extension adds to a prompt (`<ide_opened_file>`, `<ide_selection>`…) is not stored.
4. **Summaries.** At the end of each turn, a background process asks Claude Haiku (through `claude -p`, which uses your subscription) for a short summary. If it is not available, the trimmed prompt is kept and the strike stays *pending*.
5. **Project description.** Lapidarius keeps a description of the Project in `.lapidarius/project.md`.
   - Haiku writes it when you enable the workspace and refreshes it in the background every 10 prompts that change files.
   - It looks at the files of every Block, the key files at each Block's root (`README`, `package.json`, `CLAUDE.md`…), the start of the most worked files and your recent prompts.
   - Only the part between `<!-- lapidarius:auto:start -->` and `<!-- lapidarius:auto:end -->` is rewritten. Anything you write outside those markers is yours and is never touched.
6. **What Claude receives.** When a session starts, in any folder, Claude receives:
   - the Project description,
   - the list of workspace folders (the top Blocks),
   - a short index of the latest prompts of the whole workspace.

   When Claude reads a file, it receives that file's history.

## Usage

- **Lapidarius side bar**:
  - **Sessions**: days → sessions → prompts, newest day first. Each day and session shows its number of prompts and a count per type (📐 ⚒️ 💥 ❓), so you can follow the timeline at a glance. With several Blocks, each session shows the folder it started in.
  - **Workshop**: a tree like the explorer, with only the folders and files that prompts changed: Blocks (folders, nested) → Pieces (files) → the prompts that changed each file. Inside a folder, subfolders come first, then files, each from the most recently changed. Every folder and file shows its ⚒️/💥 counts and how long ago it changed.
  - Filter by blueprint, hammer, chisel and question.
  - Right-click a prompt and choose **Copy prompt for AI** to copy its details (type, date, what you asked, what the AI did and the files it changed) and paste them into any AI chat.
- **Timeline panel** (graph icon or *Lapidarius: Open timeline*), with four levels:
  1. **Project**: the Project description, stats, the general timeline by day and session, filters, search, the Blocks and a map of the most worked pieces.
  2. **Block**: the same overview for one folder (any level), with its subfolders as Blocks. The breadcrumb shows every folder down to it.
  3. **Piece**: the file's vertical timeline, prompt by prompt, with fixes linked.
  4. **Strike**: just what you asked (your full prompt) and what the AI did. The diff of a strike is still available to Claude through `/lapidarius`.
- **Explorer**: a badge with each file's number of strikes, colored by the role in the last strike.
- **Editor**: a CodeLens on the first line with the counts and the last prompt.
- **In Claude Code**, the `/lapidarius` skill:
  - `/lapidarius` summarizes what you asked in the current session. If the session has no recorded prompts yet, it shows the Project's last 10.
  - `/lapidarius <file>` explains that file's history through your prompts, whichever folder it is in.
  - Both open the Lapidarius bar in VS Code (Workshop and Sessions views). If the Claude Code panel is in that same side bar, Lapidarius takes its place; move Claude Code to the secondary side bar to see both.

## Data and privacy

- **Secrets are masked before anything is stored.** Known secret formats are replaced with `********` in your prompt, the AI's reply, the plan and every diff. This also covers what is sent to Haiku.
  - It masks API keys (`sk-…`, `AKIA…`, `ghp_…`, `xox…-`, `AIza…`), `Bearer` tokens, JWTs, private keys and values assigned to names like `password`, `secret`, `token` or `api_key`.
  - Code such as `password: string` or `token = getToken()` is left alone.
- **`.lapidariusignore`** at the root of each folder uses the `.gitignore` syntax. For the files it lists, Lapidarius records that they changed (name, role, `+/-` lines) but never their content: every diff line is stored as `********`, and no snapshot is kept. The defaults cover `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, `secrets/` and `credentials*`.
- **What you can commit.** `.lapidarius/strikes.jsonl`, `.lapidarius/traces/` and `.lapidarius/project.md` store your prompts, the diffs and the Project description, and can be committed to share the history.
  - Secret masking only recognizes known formats. Check them before committing.
  - Data recorded before this masking existed is not rewritten.
- **What git ignores.** The memory folder's own `.gitignore` excludes `events/` (raw events), `open` (the skill's signal) and `blocks.json` (this machine's folder paths).
- **Description input.** To write the Project description, Lapidarius sends Haiku the file list and redacted fragments of some project files, through the same `claude -p` it uses for the summaries.
- **Machine files.** `~/.lapidarius/` holds the hook, the CLI, the machine config and an error log (`logs/errors.jsonl`).

## Palette

Colors of a Roman stonecutter's workshop. Each one has its own step for light, dark and high-contrast themes (VS Code theme colors `lapidarius.*`, so they can be overridden in `workbench.colorCustomizations`). The icons use one middle step that reads on light and dark side bars.

| Color | Used for | Light | Dark | Icon |
|---|---|---|---|---|
| Slate blue | 📐 Blueprint | `#2E6BB0` | `#5C93D6` | `#3F7CC0` |
| Terracotta | ⚒️ Hammer | `#B4502A` | `#D7683D` | `#C25B32` |
| Bronze verdigris | 💥 Chisel | `#0E8A70` | `#2EA88A` | `#1A957A` |
| Stone | ❓ Question | `#756D64` | `#A39A8F` | `#8C847A` |
| Laurel green | Intent: create | `#4C8C3C` | `#749A30` | |
| Pompeian red | Intent: fix | `#A6273A` | `#E86C8E` | |
| Imperial purple | Intent: adjust | `#6E5AA8` | `#8A86E2` | |

Every color has at least 3:1 contrast on its background. The three type hues stay apart for the common kinds of color blindness, and so do the three intents. Question is a neutral stone on purpose: it changed nothing. Color is never the only cue: icons, names and labels always go with it.

## Development

Everything needed for development is isolated in `.venv/`: a portable Node and every library. Nothing is installed globally and there is no `node_modules` at the root.

```powershell
.\scripts\setup-venv.ps1      # downloads Node 24 LTS (verified with SHA-256) and installs the libraries in .venv
. .\.venv\activate.ps1        # adds .venv to this terminal's PATH ("deactivate" to leave)
npm run build                 # bundles into dist/
npm test                      # tests (node --test)
npm run typecheck             # tsc
npm run package               # builds lapidarius-<version>.vsix
```

Press **F5** in VS Code to open a development window with the extension loaded.

## Limitations

- **What is recorded.** Only **Claude Code** is recorded, and only changes made with its edit tools (`Edit`, `MultiEdit`, `Write`, `NotebookEdit`) are attributed. Changes made through `Bash` (for example `sed`) or by hand do not appear.
- **Blueprint detection.** Blueprints are detected from plan mode, the `ExitPlanMode` tool or a prompt starting with `/plan`.
- **Where sessions must start.** Claude Code loads the hooks of the folder where a session starts. Sessions started outside the workspace folders (for example, in the folder of the `.code-workspace` file when it is not one of them) are not recorded.
- **Folders in several workspaces.** A folder that belongs to several workspaces records into the memory of the last one that enabled it.
- **`.lapidariusignore` scope.** Only the file at the folder root is read, not nested ones.
- **Node path.** The hooks run the system `node`. If it is not on `PATH`, set its path in the `lapidarius.nodePath` setting.

## Credits

Icons: [Tabler Icons](https://tabler.io/icons) (MIT). Their license ships with the extension in `media/icons/LICENSE-tabler.txt`.
