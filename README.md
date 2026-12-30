# Agent Shadow Brain

**Keep a project’s next action, rules and important decisions available across coding sessions.** Save a checkpoint, switch assistants and request a short handoff with citations. Shadow Brain checks watched files before it hands the task back.

[![npm version](https://img.shields.io/npm/v/@theihtisham/agent-shadow-brain?logo=npm&label=npm)](https://www.npmjs.com/package/@theihtisham/agent-shadow-brain) [![Total npm downloads](https://img.shields.io/npm/dt/%40theihtisham%2Fagent-shadow-brain?label=Total%20Downloads&color=087f73)](https://www.npmjs.com/package/@theihtisham/agent-shadow-brain) [![Follow Ihtisham Ahmad on GitHub](https://img.shields.io/github/followers/theihtishaam?label=Follow%20%40theihtishaam&style=social)](https://github.com/theihtishaam) [![Star Agent Shadow Brain on GitHub](https://img.shields.io/github/stars/theihtishaam/agents-brain?style=social)](https://github.com/theihtishaam/agents-brain)

[**7.31.0-rc.1 on GitHub**](docs/launch/RELEASE_NOTES_v7.31.0-rc.1.md) · [Pin important decisions](docs/checkpoint-pins.md) · [Clients and VS Code](docs/checkpoint-clients.md) · [Correct old notes](docs/checkpoint-operations.md) · [Memory evaluation](docs/checkpoint-evaluation.md)

## Recall a task in a small context window

Use an official Node.js 22.13+ installation in the 22.x line, 24.x or 26+ with built-in SQLite and FTS5. From a fresh clone of this source revision, run the following.

~~~sh
npm ci --ignore-scripts
npm run build
node dist/cli.js project checkpoint --demo
~~~

The demo uses a disposable project. One agent saves `currency=cents`. A second agent takes over the receipt work. The short handoff cites the original decision, the new action and a historical note. Changing the watched file pauses the handoff. The demo also exercises ignore and restore without calling a model.

### Keep decisions across context resets

Use a **pin** for a fact that every new handoff for this task must include. Pin values survive new checkpoints and history restores until explicitly corrected or dropped. The local report shows who recorded them, when and which files need another look.

~~~sh
asb project checkpoint --task invoices --save --expect 0 --agent Codex --watch README.md --next "Test refunds" --pin currency=cents
asb project checkpoint --task invoices --save --expect 1 --agent "VS Code" --watch README.md --next "Check receipt totals" --rule "Use fixtures only"
asb project checkpoint --task invoices --brief
asb project checkpoint --task invoices --pins --json
~~~

Run this in a fresh task with an existing `README.md`. For real work, watch the files that support each decision. If the mandatory handoff will not fit, `--json` reports the minimum estimated tokens, characters and source count. An inaccessible pin source withholds the handoff from MCP clients. [See the correction and recovery guide](docs/checkpoint-pins.md) for `--replace-pin`, `--drop-pin` and revision checks.

Upgrade all readers before relying on pins. Separately entered notes and rules keep their own wording.

To use this source build from another checkout, run `node /absolute/path/to/agents-brain/dist/cli.js` in place of `asb`. These commands assume your project contains `src/cart.ts`.

~~~sh
asb project checkpoint --task checkout --session release --save --agent Codex --watch src/cart.ts --next "Verify receipt totals" --rule "Keep prices in cents" --note "Apply one coupon per invoice"
asb project checkpoint --task checkout --session release --query "coupon" --tokens 96 --chars 480 --brief
asb project checkpoint --task checkout --session release --history
~~~

| Need | How Shadow Brain handles it |
| --- | --- |
| Resume work after closing a chat | Stores approved checkpoints by project, task and session in local SQLite. |
| Limit the next prompt | Preserves the next action, active rules and pinned decisions together. If they do not fit, it holds the handoff. |
| Find an older decision | Searches indexed notes with FTS5 and includes short source references. Older matches are historical. |
| Correct stale information | Checks watched file fingerprints, supports ignoring old versions and restores a previous handoff without reverting code. |
| Switch agents | Offers a manual brief and a scoped, read-only MCP recall tool for permitted clients. |

**Privacy.** Checkpoint memory is saved locally in plaintext under `.shadow-brain/checkpoints/`. A local ignore file excludes new database files and journals from ordinary Git staging. Verify your own backup and workplace policies. Keep secrets out of notes and pins. No separate review product or cloud account is required.

**Limits.** The store knows what you save. A short brief cannot contain every detail. Token figures are estimates, and exact character limits apply to the brief. In the [synthetic evaluation](docs/checkpoint-evaluation.md), six queries recovered the intended historical source across 31 checkpoints. Across 48 budget pairs, 20 fit a complete handoff and 28 correctly withheld it. These checks measure the supplied examples.

## Earlier retry history release

The older 7.29.0-rc.2 package below is for the retry demo. Use the source instructions above for project checkpoints.

## Has another agent already tried this fix?

Suppose a checkout service generates a different request ID on every retry. One agent fixes the bug and changes a setting. Another gets the same test passing by editing only `retry.mjs`. Later, someone restores the failing version. **Retry history** holds the repeated check before it starts and points to the passing attempt that differs by just one file.

Use Node.js 22.13+ in the 22.x line, 24.x or 26+. Install the [GitHub prerelease](https://github.com/theihtishaam/agents-brain/releases/tag/v7.29.0-rc.2) directly, or [download the offline example](https://github.com/theihtishaam/agents-brain/releases/download/v7.29.0-rc.2/retry-history.html). Choose a new filename for the report.

```sh
npm install --global https://github.com/theihtishaam/agents-brain/releases/download/v7.29.0-rc.2/theihtisham-agent-shadow-brain-7.29.0-rc.2.tgz
asb project retry --demo --html retry-history.html
```

Open **retry-history.html** in a browser. The first check fails intentionally, two pass, and the fourth attempt is held. The demo exits 0 when it verifies that sequence. It uses a temporary project, scripted agent names and no model calls.

If the prerelease is unavailable on npm, [run the demo from a built checkout](docs/launch/RELEASE_NOTES_v7.29.0-rc.2.md#reproduce-a-held-retry).

![Retry history showing a repeat of the first failure and a closest pass on attempt 3 with only retry.mjs changed](docs/assets/7.29.0-retry.png)

## Set up a project

If you installed the GitHub archive above, go straight to the project commands. When the candidate is available on npm, you can also use the moving `next` tag or substitute `@7.29.0-rc.2` for `@next` to pin this version.

```sh
npm install --global @theihtisham/agent-shadow-brain@next
asb --version
```

In a trusted project, replace these paths and the test command with your own. The first command runs the check with your account's permissions. The second reads the history without launching the check.

```sh
asb project retry --task checkout --agent "Gemini CLI" --watch src/retry.mjs --check-file tests/checkout.test.mjs --run -- node tests/checkout.test.mjs
asb project retry --task checkout
```

Keep the task ID, watched paths and command consistent across agents. A held repeat exits 3. Use `--force` before `--` for an intentional rerun. A changed test or command starts a separate comparison. Mixed outcomes for the same state remain visible and allow a rerun. The closest pass is a starting point for inspection. Changes outside the declared files can also affect a test.

Keep `.shadow-brain/` out of version control. For a report without names, paths or dates, run `asb project retry --task checkout --share comparison.html`. Review it before sharing.

**Connect another agent.** With project sharing enabled, a named MCP client can call the read-only `project_retry_check` tool. Client names are labels supplied by the caller. [Set up stdio and check permissions](docs/launch/RELEASE_NOTES_v7.29.0-rc.2.md#let-another-client-inspect-eligible-results) or [serve only the lookup over authenticated loopback HTTP](docs/launch/RELEASE_NOTES_v7.29.0-rc.2.md#connect-over-loopback-http).

## Hit a limit? Find a session that can continue.

Choose an interrupted agent and leave room for the next reply. **Resume after a limit** checks the saved checkpoint against the available space in each destination. If the whole checkpoint fits, copy the task, completed work, rules and next steps together.

```sh
asb project rescue --demo
```

In the built-in example, 900 remaining tokens minus a 512-token reserve leave 388 for the handoff. All 14 items fit in 304 estimated tokens. The local comparison makes no model calls.

![Find a destination for a complete checkpoint and reserve space for a reply](docs/assets/7.28.0-rescue.png)

[Try it, add a context budget to MCP, or configure recovery after compaction](docs/launch/RELEASE_NOTES_v7.28.0.md)

## What will your next agent miss?

The first agent applied a migration and saved **Do not publish**. In the sample checkout, a standard brief delivered 5 of 14 items intact. Both the migration and the final rule were missing.

**Handoff Check** shows what each agent would receive before you switch. Open **Session relay** in Brain Hub, choose **Try a sample handoff** on an empty relay, or use the prerelease CLI.

```sh
asb project handoff-check --demo
```

![Handoff Check comparing standard and protected delivery for a synthetic checkout](docs/assets/7.27.0-handoff-check.png)

In this example, **Protect handoffs** keeps all 14 items together on three delivery paths. It holds the other two because of a deliberately small project budget. You can copy a ready handoff, share just the counts, or turn protection on for the project. No model calls are needed to run the check.

[Run the example and check your project](docs/launch/RELEASE_NOTES_v7.27.0.md) · [See the research and comparison with 15 projects](docs/launch/HANDOFF_RESEARCH_AND_PLAN.md)

## Explore Brain Hub

![Brain Hub with four agents, shared handoffs and the current context budget](docs/assets/7.26.0-overview.png)

*Version 7.26.0 running on a sample checkout project with four scripted MCP clients.* [Compare dashboards and inspect a handoff](docs/launch/RELEASE_NOTES_v7.26.0.md#dashboard-comparison)

## Give your agents better evidence

In **Brain controls**, choose **Evidence first** to hold conflicting decisions and skip unsourced memories. Pick an agent, enter a task and compare the saved brief with your proposed settings. You can set different token and entry ceilings for each receiver.

A handoff for `src/payments/retry.ts` can also point to an indexed regression test in `tests/payments/retry.spec.ts`. The agent still needs to check the file and run the test. [Explore recall presets and agent limits](docs/launch/RELEASE_NOTES_v7.26.0.md#tune-what-agents-recall)

## Pick up work in another agent

1. In **Setup**, connect the clients to the same project. In **Session relay**, choose **Relay checkpoints and notes** and save the project settings.
2. Ask Codex to save a shared checkpoint for checkout retries, including the source path and the next test. A short shared progress note can keep the handoff current between checkpoints.
3. Ask Claude Code to call `project_brief` for checkout retries. The brief can include the saved next step and a prior decision citing the same file, even when that decision uses different terms. Check the source before resuming.

Relay is opt-in for each project. It skips private chats, raw transcripts and completed sessions. Use **Preview brief** to see the selected context and token estimate. **Copy for agent** works with tools that cannot connect over MCP. [Automatic prompt lookup, permissions and setup](docs/launch/RELEASE_NOTES_v7.26.0.md)

Use **Customize** to reorder or hide panels, choose a landing page, adjust spacing and colors, or switch to Focus or Monitor. Layout preferences stay in your browser. Sharing settings belong to the project.

## Open Brain Hub

From your project directory, start the dashboard with the npm `next` prerelease.

```sh
npx --yes --package @theihtisham/agent-shadow-brain@next asb project workspace . --port 62595
```

For the **stable version**, use `latest`. Some prerelease features may be unavailable.

```sh
npx --yes --package @theihtisham/agent-shadow-brain@latest shadow-brain project workspace . --port 62595
```

1. Open the [local Brain Hub](http://127.0.0.1:62595/hub) and keep the terminal running.
2. In **Knowledge**, enter “The checkout service retries a failed payment with the same request ID.” Choose **Add to memory**.
3. In **Context**, ask “Which request ID should a retry use?” Open the cited passage to see the original note.
4. In **Setup → Host connections**, connect a supported agent and reload it if prompted. Ask it to use `project_brief` to answer the same question. Connect a second agent to the same folder and it can read the same source.

You can start with a single sentence. The project keeps its data in `.shadow-brain` and reopens it the next time you start the portal in that folder. [Install options and quickstart](docs/QUICKSTART.md)

## When a shared brain helps

| Task | With separate chat histories | With Shadow Brain |
| --- | --- | --- |
| Switch tools midway through a fix | You find the last useful turn and explain what to try next. | The next agent can open a saved checkpoint with the goal, constraints, evidence and next step. |
| Revisit a decision weeks later | You search old threads for the wording. | A project brief returns the matching note with its source. You can inspect the original. |
| Work on several projects | You choose which details to paste into each new chat. | Each folder has its own memory, chat-sharing settings and context budget. |
| Learn something from a passing test | The result stays in the chat unless someone writes it down. | A reported outcome with evidence can draft a lesson. You review it before promoting it into retrieval. |

### What changed in a measured example?

Four scripted clients asked the same question about a release checklist. Each started with one of four facts. With separate stores, each reply cited its own fact. With the facts in one shared store, every reply cited all four. A citation counted only when the reply included the expected text, source and memory ID.

![With separate stores the four clients cited one fact apiece. With one shared store each cited retry budget, migration approval, canary region and rollback owner.](docs/assets/7.25.0-citation-map.png)

That’s **4 of 16 possible citations** across separate stores and **16 of 16** in the shared store. Both setups completed four tool calls. This experiment measures how much known evidence reached the clients. [Receipts](docs/evaluation/SHARED_BRIEF_v7.25.0.json) · [Reproduce the comparison](docs/VISUAL_GUIDE_v7.25.0.md#four-facts-two-setups)

We also ran both retrieval profiles against 14 cases, including identifiers, duplicate notes, excluded records and a tight context budget.

| Retrieval check | Legacy | Adaptive |
| --- | ---: | ---: |
| Cases passing every check | 6 / 14 | 14 / 14 |
| Mean fraction of relevant records in the first five results | 0.679 | 1.000 |
| Context-budget violations | 0 | 0 |

These results come from the included fixtures. Model answer quality, token bills and time saved depend on the task and host. [Case-by-case results and method](docs/evaluation/CONTEXT_EVALUATION_v7.25.0.md)

## Continue where another agent stopped

Suppose you investigate a checkout failure in Codex and want to finish it in Claude Code. Ask Codex to save a checkpoint with the retry constraint, what it tested and the next failing case. In Claude Code, request the handoff for that task. The new session links back to the original, so you can check the earlier decision or take a different approach. **Copy handoff for any agent** also gives you a plain-text version.

![The Sessions screen recovers two shared updates from a checkout investigation. The next check is to retry the failed network request with the same request ID.](docs/assets/7.25.0-handoff-guide.png)

If work stops before a checkpoint, **Continue from last shared update** can recover progress the host already shared. For word-for-word history, enable **Exact shared conversation history** and enroll a compatible chat. Codex also lets you follow a selected native conversation for the duration of its local connection. Detection alone gives the dashboard no access to an app’s private chats. [Capture, limits and handoffs](docs/SESSIONS.md)

## Inside the Brain Hub

![Three registered test workspaces with distinct tool connections, latest shared chats and recorded outcomes](docs/assets/7.25.0-workspaces.png)

**Workspaces** shows which project a host reported to, its latest shared chat and any recorded outcomes. Open a workspace to browse its files, notes and sessions. On the brain graph, select a memory point to inspect its source or select a host to inspect recorded traffic.

![Context view showing what made it into a project briefing and its estimated budget](docs/assets/7.25.0-context.png)

**Context** shows what was selected for a brief and how much space it takes. **Usage** shows tokens when a host reports them. An empty token field means the host has supplied no measurement. [Dashboard tour](docs/VISUAL_GUIDE_v7.25.0.md) · [Capabilities and limits](docs/FEATURES_AND_LIMITS.md)

## Connect your agent

The local server speaks MCP (Model Context Protocol). Point participating clients at the same project directory. To print a configuration recipe for Codex, run the command below. Other targets include `claude-code`, `opencode`, `deepseek-harness`, `kilo-code`, `cline` and `portable`.

```sh
shadow-brain project config . --target codex
```

Use the `shadow-brain` command after a global install, or run it through `npx` as above. Project setup is available for Codex, Claude Code, OpenCode and supported VS Code/Copilot and Kilo Code configurations. Cline, OpenClaw and DeepSeek Harness have manual recipes. The integration guide lists what each host can share and where approval or a restart is needed. [Host compatibility](docs/INTEGRATIONS.md) · [Troubleshooting](docs/TROUBLESHOOTING.md)

## Project and maintainer

I’m Ihtisham Ahmad. If Shadow Brain helped you pick up unfinished work, you can star the repository. If a handoff lost something important, open an issue with the host name and the step where it happened. [Star Agent Shadow Brain](https://github.com/theihtishaam/agents-brain) · [Report an issue](https://github.com/theihtishaam/agents-brain/issues) · [Follow me on GitHub](https://github.com/theihtishaam) · [LinkedIn](https://www.linkedin.com/in/ihtishamdeveloper/)

[All guides](docs/README.md) · [7.29.0-rc.2 release notes](docs/launch/RELEASE_NOTES_v7.29.0-rc.2.md) · [Changelog](CHANGELOG.md) · [Downloads and coverage](docs/STATS.md) · [MIT license](LICENSE)
