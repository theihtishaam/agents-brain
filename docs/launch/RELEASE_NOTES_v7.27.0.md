# Agent Shadow Brain 7.27.0

## Handoff Check

Your checkout fix is almost done. One agent has already applied a migration and saved a final rule, **Do not publish**. After a tool switch, the next agent receives a short brief with neither detail. Handoff Check shows the missing items while you can still fix the handoff.

![Handoff Check comparing five delivery paths for a synthetic checkout task](../assets/7.27.0-handoff-check.png)

## Reproduce the example

From a built checkout, run the following command. On a fresh checkout, run `npm ci` and `npm run build` first.

```sh
npm run demo:handoff
```

Alternatively, open **Session relay** in Brain Hub and select **Try a sample handoff** when the relay is empty or off. The example uses an isolated temporary project. It leaves your real sessions and sharing preferences alone.

| Example receiver and delivery path | Configured budget | Standard items intact | Protected result | Minimum estimated tokens |
| --- | ---: | ---: | --- | ---: |
| Codex project brief | 200 | 0/14 | Held | 373 |
| Codex prompt hook | 200 | 5/14 | Held | 337 |
| Claude Code project brief | 900 | 5/14 | 14/14 intact | 373 |
| Claude Code prompt hook | 450 | 5/14 | 14/14 intact | 337 |
| OpenCode project brief | 900 | 5/14 | 14/14 intact | 373 |

These are **synthetic project settings**. The deliberately low Codex limit demonstrates a hold. The numbers describe the text Shadow Brain prepares. They say nothing about the quality, context window or behavior of any vendor's model. In the 900-token brief, the standard renderer clips the first constraint and omits eight other items, including the last rule. Raising the budget alone cannot restore details that the renderer skips.

## Check a real handoff

1. Open **Session relay** in the project both agents share. Review **Project sharing**. If you want to share checkpoints, choose **Relay recent checkpoints** and save. Sharing is opt-in.
2. Have the first agent save a shared checkpoint with a summary, constraints, decisions, completed work, evidence and an explicit next step. Include a distinctive title or file path.
3. In **Handoff Check**, enter the task or file, choose receivers, set the brief budget and select **Check handoff**. Expand a row to see the omitted and clipped fields, the protected text or the reason for a hold.
4. For a one-off transfer, choose **Copy protected handoff** on a ready row. To apply protection to future automatic relay in this project, enable **Protect handoffs** under **Project sharing** and save. Turn it off there to return to standard relay.
5. Ask a fresh receiving session for a `project_brief` for the same task. Check the cited evidence before continuing. Optional Codex and Claude Code prompt hooks use their own limit of 450 estimated tokens or a lower configured receiver limit.

From the project root, you can also run the check locally.

```sh
node dist/cli.js project handoff-check --query "checkout retries" --tools codex,claude-code,opencode --tokens 900
```

- `--strict` sets a nonzero exit code unless every selected path is ready under protection. It checks readiness even if the project currently uses standard relay. The default example intentionally fails this check. Try `--demo --tools opencode --strict` for a passing case.
- `--json` includes project identifiers and rendered text. Keep it out of public logs. Normal output lists counts, field labels and guidance.
- **Copy anonymous counts** copies aggregate numbers from a live comparison. Review the counts before sharing. Nothing is posted automatically.

## What protection covers

Protection covers automatic session relay into project briefs and supported prompt hooks. It keeps the full checkpoint together, including the session goal and completed work. If the checkpoint does not fit, the relay withholds the action and gives a reason. Shorten the checkpoint without dropping rules, increase an editable budget within the receiver limit, or choose a different path.

A newer progress note, missing evidence, missing next steps, invalid text or a normalized match between completed and pending steps also holds delivery. Save a corrected checkpoint to resume. Reworded actions can evade a text comparison. A cited path is a lead for verification, even if a checkpoint claims a test passed.

The check models a fresh connection. A warm client can exclude its own work. The preview uses saved sharing permissions and skips private or ineligible data. It does not read a host's private transcript, install a hook, call a model, run a command from the checkpoint or verify that an agent followed the instructions. Standard relay remains the default.

## Verification

Run `npm run test:handoff` and `npm run test:relay` after building. These local tests exercise MCP responses, optional hooks, access changes, budget boundaries, repeated steps, the sample and the CLI. Run `npm run test:pack` to verify the package contents and integrity.

[Research, comparison and implementation plan](HANDOFF_RESEARCH_AND_PLAN.md) · [Session relay setup](RELEASE_NOTES_v7.26.0.md)
