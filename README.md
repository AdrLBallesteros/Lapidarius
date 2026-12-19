![Lapidarius — Every prompt is a strike. A marble athlete emerges from a rough block beside a timeline of prompts.](media/readme/hero.webp)

# Lapidarius for VS Code

**Find the Claude Code prompt behind a change.** Lapidarius connects what you asked, what Claude did, and the diff for each file in one visual history across sessions.

[Quick start](#quick-start) · [Explore the history](#explore-the-history) · [Privacy and sharing](#privacy-and-sharing) · [FAQ](#faq)

## Where did the shopping bag go?

It’s Monday’s design review. Someone points to **Cart (2)** in the corner of your storefront.

> “Wasn’t that a bag icon? Why did we change it?”

You open `Header.tsx` in VS Code. The CodeLens above the first line points you to Friday’s last prompt for that file.

> Replace the bag icon with Cart and the item count so shoppers can find their cart at a glance.

Then someone asks, “Will it fit on mobile?”

The same prompt shows a second diff. In `Header.css`, Claude replaced a fixed width with a minimum width, giving the label room to grow. Now you know exactly what to test on a narrow screen — **Cart (12)**.

![The storefront before and after the redesign, followed by Friday’s prompt and the changes to Header.tsx and Header.css.](media/readme/lapidarius.gif)

*Illustrative demo with fictional project data. [View the two headers side by side](media/readme/cart.png).*

## Quick start

You’ll need **VS Code 1.95+**, [Claude Code](https://claude.com/claude-code), and Node.js on your `PATH`.

1. Download the `.vsix` from **Releases** on this repository’s GitHub page.
2. In VS Code, open **Extensions → ⋯ → Install from VSIX…** and select the file.
3. Open your project. Run **Lapidarius: Enable in this workspace** from the Command Palette. This installs the Claude Code hooks and the `/lapidarius` skill.
4. Start a **new Claude Code session** to load the hooks. Ask a question about your project or make an edit.
5. Open **Lapidarius** in the VS Code sidebar to see the prompt. Type `/lapidarius` in Claude Code for a session recap.

## Explore the history

| Start with | What you can do |
| --- | --- |
| A file | Check its Explorer badge and first-line CodeLens for the latest prompt. Ask `/lapidarius` how the file evolved. |
| A session | Browse the timeline by day and session. Read the original prompt in the language you wrote it, a one-sentence summary, and each file’s diff. |
| A project | Browse a tree of the folders and files your prompts touched. Multi-root workspaces share one history. |
| A new conversation | Claude receives a project description and recent prompts at session start. To bring a specific change into another chat, right-click the prompt and choose **Copy prompt for AI**. |

### How to read the marks

The Roman *lapidarii* carved stone one strike at a time. In Lapidarius, the **Project** is your workspace, each folder is a **Block**, and each file is a **Piece**. A **Strike** connects a prompt to Claude’s actions. The diff is its **Trace**.

| Mark | Meaning | Example |
| --- | --- | --- |
| 📐 **Blueprint** | A prompt sent in plan mode (`/plan`). | “Plan a clearer cart button for mobile.” |
| ❓ **Question** | An informational prompt outside plan mode that changes no files. | “Where is the bag icon rendered?” |
| ⚒️ **Hammer** | The file that received the main, direct change. | `Header.tsx` replaces the icon with a label. |
| 💥 **Chisel** | A file that received a smaller, related change. | `Header.css` gives the label room to grow. |

A single prompt can leave both a **Hammer** and a **Chisel** mark on different files. Prompts that change files also carry an intent — **Create**, **Fix**, or **Adjust**.

## Privacy and sharing

Lapidarius stores history in `.lapidarius/` inside your project. It requires no separate Lapidarius account or server. Claude Haiku generates summaries in the background through your Claude Code setup (`claude -p`).

- **Exclude sensitive content.** Use `.lapidariusignore` with `.gitignore`-style patterns. Lapidarius records that a matching file changed but omits its contents.
- **Review before sharing.** Lapidarius masks recognized credentials. Prompts, paths, summaries, and diffs can still contain private information.
- **Choose who sees the history.** Add `.lapidarius/` to `.gitignore` to keep untracked history out of commits. To share it with teammates, review the contents before committing them.

## FAQ

<details>
<summary><strong>Does it cost anything?</strong></summary>

Lapidarius is free and open source. Background summaries use Claude Haiku through your Claude Code account. Usage counts toward your plan or billing arrangement.

</details>

<details>
<summary><strong>Can I use it with another AI assistant?</strong></summary>

Recording currently uses Claude Code hooks. You can share a prompt and its context with another assistant using **Copy prompt for AI**.

</details>

<details>
<summary><strong>Do I have to wait for summaries?</strong></summary>

No. The hooks append events to the history. A separate process generates summaries after Claude responds.

</details>

## Contributing

Found a missing change or a confusing mark? Open a GitHub issue with the steps to reproduce it and a sanitized example. For local builds and development, see the **Development** section in `docs/GUIDE.md`.

## License

MIT © 2026 Lapidarius contributors. Icons by [Tabler Icons](https://tabler.io/icons) (MIT).
