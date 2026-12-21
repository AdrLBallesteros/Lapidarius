# Lapidarius · Guide

How Lapidarius works, what it stores, its limits and how to build it. For the overview, see the README.

## The words

| Word | Meaning |
| --- | --- |
| **Project** | Your VS Code workspace. |
| **Block** | A folder of the workspace, at any level. |
| **Piece** | A file. |
| **Strike** | One prompt: what you asked, what the AI did and the diff. |
| 🗺️ **Blueprint** | A prompt sent in plan mode (`/plan`). |
| 🔨 **Hammer** | The file the prompt was about: the main change. |
| 🪛 **Chisel** | A file changed along the way: a smaller, related change. |
| ❓ **Question** | A prompt that changed no files. |

A file is a hammer when your prompt names it. If the prompt names none, the file with the most changed lines is the hammer. Prompts that change files are also tagged **Create**, **Fix** or **Adjust**.

## How it works

1. **Enable it.** Run **Lapidarius: Enable in this workspace** from the Command Palette (`Ctrl+Shift+P`). Every folder of the workspace gets the Claude Code hooks, the `/lapidarius` skill and a `.lapidariusignore`. A workspace with several folders must be saved first.
2. **One memory.** The history of the whole workspace lives in one `.lapidarius/` folder: next to the `.code-workspace` file, or inside the folder when only one is open.
3. **Recording.** The hooks record every prompt and every file Claude Code edits in the workspace. Files outside the workspace are ignored.
4. **Summaries.** After each prompt, Claude Haiku writes a short summary in the background, through your own Claude Code. If it fails, the prompt stays *pending*. Run **Lapidarius: Retry pending summaries** to try again.
5. **Project description.** Haiku also writes a short description of the project in `.lapidarius/project.md` and refreshes it in the background at the start of every session. Text you add outside the `lapidarius:auto` markers is never touched.
6. **What Claude gets.** When a session starts, Claude gets the project description and your latest prompts. When it reads a file, it gets that file's history.

## Use

- **Sessions:** days → sessions → prompts. Hover a prompt to read it.
- **Workshop:** only the folders and files your prompts changed, and under each file the prompts that touched it.
- **Filter:** the filter button in Workshop and Sessions shows only some types.
- **Timeline panel:** click the chart button in Workshop, or run **Lapidarius: Open timeline**. It has four levels: Project, Block (folder), Piece (file) and Strike (prompt). A Blueprint shows an **Open plan** link and a short list of its changes.
- **From a file:** right-click it in the Explorer or on its editor tab and choose **Show Lapidarius timeline**.
- **Copy:** right-click a prompt and choose **Copy** to paste its details into any AI chat.
- **In Claude Code:** `/lapidarius` recaps the current session (or the last 10 prompts if it has none yet). `/lapidarius <file>` explains the history of a file. Both open the Lapidarius side bar.

## What it stores

- `.lapidarius/strikes.jsonl`: your prompts and what the AI did.
- `.lapidarius/traces/`: the diffs.
- `.lapidarius/plans/`: one Markdown file per plan.
- `.lapidarius/project.md`: the project description.

You can commit these to share the history. The rest of `.lapidarius/` is ignored by git.

## Privacy

- The history stays in `.lapidarius/` inside your project. There is no Lapidarius account or server.
- Haiku gets your prompts, the diffs and a few project files to write the summaries and the description, through your own Claude Code. This counts toward your Claude plan.
- Known secrets are replaced with `********` before anything is stored or sent: API keys, tokens, JWTs, private keys and values of names like `password` or `secret`. Other formats are not detected, so review the history before you commit it.
- Files listed in `.lapidariusignore` (`.gitignore` syntax, at each folder's root) are recorded by name and line counts only, never their content. The defaults cover `.env`, keys, certificates, `secrets/` and `credentials*`.

## Limitations

- Only **Claude Code** is recorded, and only edits made with its edit tools. Changes made through the terminal or by hand do not appear.
- Claude Code loads the hooks of the folder where the session starts. Sessions started outside the workspace folders are not recorded.
- A folder in several workspaces records into the last one that enabled it.
- Only the `.lapidariusignore` at each folder's root is read.
- The hooks use the `node` on your `PATH`. If it is somewhere else, set `lapidarius.nodePath`.

## Development

Everything lives in `.venv/`: a portable Node and the libraries. Nothing is installed globally.

```powershell
.\scripts\setup-venv.ps1      # downloads Node 24 LTS and installs the libraries in .venv
. .\.venv\activate.ps1        # adds .venv to this terminal's PATH
npm run build                 # bundles into dist/
npm test                      # runs the tests
npm run typecheck             # checks the types
npm run package               # builds lapidarius-<version>.vsix
```

Press **F5** in VS Code to open a window with the extension loaded.

## Credits

Icons by [Tabler Icons](https://tabler.io/icons) (MIT). Their license ships in `media/icons/LICENSE-tabler.txt`.
