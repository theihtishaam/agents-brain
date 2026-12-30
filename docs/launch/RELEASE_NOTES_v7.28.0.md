# Agent Shadow Brain 7.28.0

## Resume after a limit

An agent hit its quota, your context window filled up, or you interrupted a long task. Pick the first allowed destination that fits a complete shared checkpoint while leaving space for an answer. The result is a preview. You control which client receives it.

![Session relay compares available space with a complete checkpoint](../assets/7.28.0-rescue.png)

### Try it now

From a built checkout, run `npm run demo:rescue`. For a fresh checkout install dependencies with `npm ci` and build with `npm run build`. The demo runs in its own temporary project.

- A synthetic Codex session has hit a limit. The first eligible alternative is Claude Code.
- The destination has 900 estimated tokens left. Reserving 512 for its reply leaves 388.
- Compact formatting takes 304 estimated tokens, compared with 337 for the same protected checkpoint in its ordinary standalone format. All 14 items fit, including the final rule and both completed steps. That leaves another 84 estimated tokens.
- These are local format estimates on a fixed example. Actual context, pricing, quota availability and provider tokenization vary. There is no model call in this demo.

### Check a real project

Open **Brain Hub → Session relay → Resume after a limit**. On an empty relay, **Try a rescue** uses synthetic data. In a project that already shares checkpoints, select the interrupted host, the reason, your preferred destination and a distinctive task. Enter the remaining context on the receiving side and the space to leave for an answer. **Find a fit** compares the allowed hosts. **Copy resume text** repeats the access and content checks before it writes to the clipboard.

```sh
node dist/cli.js project rescue --query "checkout retries" --from codex --reason quota --tools claude-code,opencode --remaining 900 --reserve 512
```

- For a quota stop, the interrupted tool is excluded. For `context` or `interrupted`, a fresh session in the same tool can qualify. Preference order determines the winner.
- The budget is the smaller of the receiver limit and the space left after reserving the reply. Count system prompts, tool definitions and other content when estimating the remaining space. The reported headroom refers to the window after the reply reserve and handoff.
- A missing next step or evidence, ambiguous task, later note, completed action repeated as pending, invalid text, sensitive fields or insufficient space prevents delivery. The check compares normalized text and can miss paraphrases. Follow the original evidence before acting.
- Add `--print` to output the complete handoff, or `--json` for structured data. Both can include private information. The default summary omits project text. An unavailable handoff produces a nonzero exit status.
- This is a local recommendation. It does not inspect provider accounts, reset limits, submit a task or launch another agent. A listed destination may be unavailable. Saving a checkpoint before stopping is essential.

## Prevent context overflows in MCP

Clients can send both optional integers to `project_brief` over stdio or HTTP.

```json
{"query":"checkout retries","tokenBudget":900,"remainingTokens":750,"reserveTokens":400}
```

Here the brief is capped at 350 estimated tokens, subject to any lower project or receiver limits. With fewer than 200 usable tokens, only a control notice is returned and no project content is delivered. The notice and protocol framing still consume some space. Supplying only one value is an error. Older requests keep their previous behavior. Enable **Protect handoffs** for automatic briefs if a complete checkpoint is essential. The guard cannot measure the host's hidden prompt or prevent a provider-side failure caused by other inputs.

## Opt-in compaction recovery

These hooks require a trusted local project, an enabled session relay and a shared `session_open` with **hostSessionId** equal to the native host's session ID. Leave exact transcript capture off. The session must have a current shared checkpoint. An unmatched ID, ambiguous session, disabled feature, unrelated project directory or private chat receives no text.

For a local build, use the absolute paths to Node, the built CLI and your project root in your host's command syntax. For an installed build that includes this release, the command is `shadow-brain project rescue-hook . --target codex` or `shadow-brain project rescue-hook . --target claude-code`. Keep the executable and project path under your control. No settings are modified automatically.

| Host event | Matcher or condition | Behavior |
| --- | --- | --- |
| Codex or Claude Code `SessionStart` | `^compact$` | Look up exactly one bound session and attach the latest eligible protected checkpoint if it fits the 450-token ceiling. |
| Claude Code `StopFailure` | `^rate_limit$` | Store a small interruption marker for that session. Never treat the error message as a checkpoint. |
| Codex or Claude Code `Interrupt` | Manual interruption | Mark the bound checkpoint for an optional later transfer. |
| Codex or Claude Code `UserPromptSubmit` | Exact prompt `#shadow-resume` | Recheck the single eligible interruption, including sharing and receiving-chat access, before returning the protected checkpoint. |

Use the host's documented [Codex hooks](https://learn.chatgpt.com/docs/hooks) or [Claude Code hooks](https://code.claude.com/docs/en/hooks) to register only the events you want. Hook support varies by host and version. Avoid duplicate prompt lookups if another prompt hook is active. A hook invocation receives JSON on standard input. It neither reads the host transcript path nor stores the prompt or provider error.

The interruption marker in `.shadow-brain/rescue-<sessionId>.json` contains project and session identifiers, revisions, time, agent and reason. It expires logically after 24 hours, and a policy or session change invalidates it. The file stays local until replaced or removed. The handoff is reread on every request. Multiple pending tasks require explicit selection by query. To inspect a single pending transfer without configuring the receiving host, run the following command.

```sh
node dist/cli.js project rescue --pending --tools codex,claude-code,opencode
```

The command defaults to a 900-token destination window with a 512-token reserve. Adjust both using your receiving session's actual space. The automatic host event path uses a fixed upper bound of 450 estimated tokens, subject to lower project limits. Use the manual route for other stop events including Codex usage limits.

## Validation

`npm run test:rescue` covers project and receiver ceilings, Unicode sizing, stale and private state, wrong origins, simultaneous tasks, the CLI, simulated host events, live local MCP stdio and HTTP. `npm run test:handoff` and `npm run test:relay` cover earlier workflows. The automated fixtures use scripted clients and no paid provider calls.

[Handoff Check and baseline measurements](RELEASE_NOTES_v7.27.0.md)
