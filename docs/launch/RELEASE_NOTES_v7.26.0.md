# Agent Shadow Brain 7.26.0

## Continue work across coding agents

A project brief can now include unfinished work and one memory that cites the same file. For example, a Codex checkpoint might cite `src/payments/retry.ts:48`. Claude Code can ask for “checkout retries” and retrieve both the checkpoint and an earlier decision citing `src/payments/retry.ts:12`, even if the decision uses different words.

| Where work was getting lost | What changed |
| --- | --- |
| Work stops before the next checkpoint | A project can include the latest shared progress note. Later user and assistant turns leave that note available. |
| Two investigations use similar terms | A query naming a file path or an issue such as `PAY-142` or `#9` requires a matching reference. A line number alone cannot satisfy an issue lookup. A tie between different goals asks for a more specific query. |
| Earlier evidence uses different terminology | A brief can cross-reference one eligible memory by its exact repository path, ignoring line and column numbers. Same-named files in different folders remain separate. |
| A new agent receives a stale next step | A newer note carries forward eligible decisions and constraints without repeating the earlier next step. Completing a linked continuation retires the unchanged source checkpoint from relay suggestions. |
| A host loses permission | The next lookup rechecks project, host, chat and feature settings. The dashboard checks again before copying a handoff. Text already delivered to another application remains there. |
| Windows folders reject hard links | Presence, usage and connection storage can initialize with exclusive file creation. Existing configurations are preserved. |

## Open the upgraded dashboard

From a source checkout with installed dependencies, run the following commands.

```sh
npm run build
node dist/cli.js project workspace . --port 62595
```

Open [Brain Hub](http://127.0.0.1:62595/hub) and choose **Setup**. Connect each client to the same project root. Follow the host's approval or reload steps. A connected server reports its presence independently of whether an agent has saved any progress.

In **Session relay**, choose **Relay recent checkpoints** or **Relay checkpoints and notes**, select 1, 7 or 30 days and save. Existing installations keep standard checkpoint matching until someone enables relay for that project. This window controls which updates are suggested. It does not delete stored work.

1. Ask the first agent to open a shared session and save a checkpoint with a summary, evidence and next step. Between checkpoints it can post a short `session_record` message with role `note`.
2. Ask a second agent to call `project_brief` with the task, issue ID or file path. A client that follows the server's startup instructions can do this automatically. The server selects at most one handoff. The initiating MCP connection skips its own sessions.
3. Check the source and constraints before resuming. For a checkpoint, call `session_resume` with its session ID, checkpoint ID and SHA-256. For a note, call `session_recover` with its session ID, expected revision and note ID. Include a fresh operation key for either action and reuse that key for an identical retry.
4. Use **Needs detail** to find handoffs missing a next step or evidence. **Open source** lets you add a checkpoint. **Preview brief** shows the exact Markdown for the portal query, with the estimated token cost. **Copy for agent** works even when the receiving tool has no MCP connection.

Only explicitly shared work enters the relay. Native imports, exact transcripts, completed sessions, private chats and blocked hosts are excluded. Common credential patterns are screened before clipping. This is a heuristic. Keep secrets and private messages out of notes and checkpoints. Saved task text is untrusted reference material. A source match is a reason to check the current file, never proof that a claim is correct.

## Tune what agents recall

Open **Brain controls** from the project dashboard. A useful first experiment is to pick **Evidence first**, choose a receiving agent and enter a task such as "checkout retries". Choose **Preview brief**. The two previews use the same project data, task and receiver. The saved settings and the draft can have different limits. Review the results before choosing **Save brain controls**.

![Project filters and per-agent preview](../assets/7.26.0-brain-controls.png)

| Preset | What changes | When to use it |
| --- | --- | --- |
| Balanced | Keeps the original ranking and review rules. | General project work, including older decisions and notes without a recorded source. |
| Evidence first | Requires source references, holds explicit contradictions, looks for matching tests and favors distinct evidence. | Debugging, sensitive changes and reviews. |
| Recent work | Uses a 30-day creation window, a 50% importance floor, conflict checks, test matching and evidence diversity. | Short iterations where older project history can distract. |

### Understand a selection

- The dashboard shows how many active, shareable project memories were screened before ranking. Each excluded record contributes to one reason, in order of conflict, age, missing source and importance. Counts apply to the whole project. The selected evidence list is specific to the task.
- Mark two decisions as contradicting with the existing memory relationship tools. When both remain active, the conflict filter holds both. Expand **Compare conflicting evidence** for up to five pairs. Review the sources before marking an obsolete entry archived or contested. The remaining active entry can qualify again on the next lookup.
- A source is a recorded reference. The brain does not open the referenced file or verify a claim. Creation age is measured from the time the memory was saved. Repeated access never refreshes it. With an age limit on, missing and future dates are withheld.
- Evidence diversity keeps the best direct hit and discounts overlapping text and repeated files among the first 40 direct matches. It only reorders candidates in adaptive retrieval. Related evidence can still appear near the top.
- With relay and test matching enabled, a checkpoint citing `src/payments/retry.ts:48` can surface an eligible record citing `tests/payments/retry.spec.ts:18`. A different module's `retry.spec.ts` will not be linked. More than one matching test path disables the hint. This check never runs a test or interprets a citation as a passing result.
- The token and entry ceilings for each receiver can only tighten a request and the project's limits. A standard brief requests 900 estimated tokens and six entries. **Use project limits** clears the selected override. Changing the project preset preserves the agent settings. To reset all controls, select Balanced, clear each custom receiver and save.
- **Include handoffs** governs automatic suggestions and prompt hooks. It does not revoke explicit access to the session tools. Use **Setup** to disable a host or make a chat private. Agent labels are configuration or client-provided identifiers. They do not authenticate clients.

These filters apply to project context packs and briefs. They leave original records and raw memory tools unchanged. Handoffs use the separate sharing rules and relay window. An active connection can exclude its own work, so its brief may differ from a preview of a new connection.

[Compare conflicting decisions](../assets/7.26.0-conflicts.png) · [Mobile controls](../assets/7.26.0-controls-mobile.png)

## Host setup

Run `node dist/cli.js project config . --target codex` from the checkout to print a recipe. Substitute another target below as needed. For a different project, replace the directory argument with its absolute path. The command prints the configuration without writing host settings.

| Client | Target | Where the connection goes |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/mcp/) | `codex` | Trusted project configuration |
| [Claude Code](https://code.claude.com/docs/en/mcp) | `claude-code` | Project MCP configuration |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/mcp/mcp-client/README.md) | `deepseek-harness` | MCP client plugin in the active profile |
| [OpenCode](https://opencode.ai/docs/mcp-servers/) | `opencode` | OpenCode v2 local server. Setup also checks for v1. |
| [Kilo Code](https://kilo.ai/docs/automate/mcp/using-in-kilo-code) | `kilo-code` | Project `kilo.json` or `kilo.jsonc` |
| [Cline](https://docs.cline.bot/mcp/mcp-overview) | `cline` | Configure MCP Servers in the extension or CLI settings |
| Other MCP clients | `portable` | Use the local command and arguments in the client's own configuration format. |

### Optional prompt lookup

[Codex](https://developers.openai.com/codex/hooks/) and [Claude Code](https://code.claude.com/docs/en/hooks) can run a `UserPromptSubmit` command hook. The following example assumes this version of `shadow-brain` is on PATH and the command runs at the trusted project root. For Claude Code change the target to `claude-code`. Merge the hook with the host's existing configuration only after reviewing the shared content. No hook is installed automatically.

```json
{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          { "type": "command", "command": "shadow-brain project relay-hook . --target codex" }
        ]
      }
    ]
  }
}
```

For a local checkout use the absolute paths to Node, the built CLI and the trusted project directory, quoted for the host shell. The event directory must resolve to the configured project root. The hook reads the event from standard input, never opens a transcript and does not save the prompt. It returns a matching reference of at most 450 estimated tokens, subject to the project limit. Missing, malformed, oversized, mismatched or ambiguous inputs yield no added context. The receiving host can retain injected context under its own settings.

## Dashboard comparison

The screenshots use a synthetic checkout project with four scripted MCP clients. No model calls or user conversations were used. The upgraded view includes a brief preview and enabled relay.

| Before | After |
| --- | --- |
| ![Previous Brain Hub](../assets/7.26.0-before.png) | ![New overview with a handoff list](../assets/7.26.0-overview.png) |

**Customize** saves the landing page, panel visibility, panel order, density and accent in this browser at the dashboard address. Reuse the same port for the same preferences. **Focus** puts the graph first. **Monitor** puts agent activity and live signals first. These preferences do not change project sharing.

[Brief and evidence preview](../assets/7.26.0-relay.png) · [Layout controls](../assets/7.26.0-layout.png) · [Phone layout](../assets/7.26.0-mobile.png)

## Reproduce the checks

After building, run `npm run test:relay`, `npm run test:workspace-memory` and `npm run test:context-eval`. The relay suite exercises scripted MCP identities, the portal, the CLI hook and connection recipes. The workspace suite launches independent stdio processes and checks persistence and project isolation. The retrieval benchmark uses 14 synthetic cases. These checks measure retrieval and handoff behavior. They do not measure coding quality or performance inside installed third-party applications.

## Verify before publishing

Use a clean checkout with access to the npm registry. Run `npm ci` and `npm run verify`. Use `npm run test:pack` to verify the tarball contents and SHA-512 integrity offline after building. A full release also needs `npm run test:context-eval`, `npm run test:workspace-memory` and `npm run test:package`. The last check installs the packed artifact into an isolated consumer and requires the registry.

On Windows, `./publish.ps1` checks the account and version, runs release checks and requests confirmation before uploading to npm. Sign in with `npm login` in your own terminal. Never share an npm token or one-time code in a project note.
