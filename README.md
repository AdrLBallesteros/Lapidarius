![Lapidarius — Every prompt is a strike. In a dark stone workshop, a hammer and chisel rest against a marble Ionic capital, crowned by a code sign, carved out of a rough block on a workbench, beside a timeline of prompts.](media/readme/Lapidarius-Workshop.webp)

# Lapidarius for VS Code

**See which AI prompt changed each file.** Lapidarius records every prompt you send to Claude Code and shows, file by file, what you asked and what the AI did, across every session of your project in VS Code workspace.

## What it does

**Every file keeps its history.** The Workshop view lists the files your prompts changed. Under each file are the prompts that touched it. Click one to see what you asked and what the AI did to that file.

![The Workshop view with app.js expanded, and a prompt open in the panel showing what the AI did to that file.](media/readme/workshop.png)

**One timeline for the whole project.** See what the project is about, browse your prompts by day and session, and filter them by type or intent.

![The Lapidarius timeline panel: prompt and session counts, a card about the project, the folders you worked on and a timeline of prompts by day and session.](media/readme/timeline.png)

**The story of one file.** Follow a file prompt by prompt, from the plan that created it to the latest change.

![The timeline of index.html: a Blueprint with its plan, two Chisel changes and a Hammer change.](media/readme/piece.png)

**Your sessions at a glance.** The Sessions view groups prompts by day and session. Hover a prompt to read it.

![The Sessions view with a tooltip showing what was asked and what the AI did.](media/readme/sessions.png)

## Install

You need **VS Code 1.95+**, [Claude Code](https://claude.com/claude-code), and Node.js on your `PATH`.

1. Download the `.vsix` from the [latest release](https://github.com/AdrLBallesteros/Lapidarius/releases/latest).
2. In VS Code, open **Extensions → ⋯ → Install from VSIX…** and select the file.
3. Open your project and run **Lapidarius: Enable in this workspace** from the Command Palette (`Ctrl+Shift+P`).
4. Start a **new** Claude Code session. From now on, every prompt is recorded.

## Use

- **Sidebar:** click the Lapidarius icon in the activity bar. **Workshop** shows files, **Sessions** shows days and sessions.
- **Timeline panel:** click the Project name folder in Workshop, or run **>Lapidarius: Open timeline**. 
- **From a file:** right-click it in the Explorer and choose **Show Lapidarius timeline**.
- **Copy:** right-click a prompt and choose **Copy** to paste its details into any AI chat.
- **In Claude Code:** type `/lapidarius` for a recap of the current session, or `/lapidarius <file>` for the history of a file.

Claude also gets a short project description and your recent prompts when a session starts.

## The marks

| Mark | Meaning |
| --- | --- |
| 🗺️ **Blueprint** | A prompt sent in plan mode (`/plan`). |
| 🔨 **Hammer** | The file the prompt was about: the main change. |
| 🪛 **Chisel** | A file changed along the way: a smaller, related change. |
| ❓ **Question** | A prompt that changed no files. |

Prompts that change files are also tagged **Create**, **Fix** or **Adjust**.

## Privacy

- The history stays in `.lapidarius/` inside your project. There is no Lapidarius account or server.
- Claude writes the short summaries in the background, through your own Claude Code. This counts toward your Claude plan.
- Known secrets (API keys, tokens, passwords) are masked. List files to keep out in `.lapidariusignore`. Review the history before you commit or share it.

Lapidarius only records Claude Code for now.

## Learn more

[docs/GUIDE.md](docs/GUIDE.md) explains how Lapidarius works, what it stores, its limits, and how to build it.

## License

MIT © 2026 Lapidarius contributors. Icons by [Tabler Icons](https://tabler.io/icons) (MIT).
