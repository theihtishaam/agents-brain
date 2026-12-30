# What will my next agent forget?

Research and implementation plan for Agent Shadow Brain, 30 December 2026

## Recommendation

Build **Handoff Check** for developers who restart a coding session, switch tools at a usage limit, or give the next task to a different agent. Let them run one task against the actual context limits of several recipients. Show which saved details disappear from the outgoing text, what an intact version costs, and whether a proposed action is already marked done. Offer a protected delivery mode that withholds the action if it cannot carry the context needed to interpret it.

The first audience is one developer and one long-running task. A team of agents should be able to use the same mechanism. The memorable demonstration is a single line like “Do not publish” disappearing alongside the record that a migration already ran. A developer can reproduce the problem, see the corrected output and test it against their own settings.

## Evidence and limits

| Signal | What it establishes | Decision |
| --- | --- | --- |
| [2026 Stack Overflow survey, context barriers](https://survey.stackoverflow.co/2026) | Incomplete information led that question at 63.2% (7,825 selections). Fragmentation across tools was 53.4%. The question concerns work generally. | Begin with information people discover too late. These percentages cannot estimate agent handoff failure rates. |
| [Stack Overflow agent pulse, published Dec 24](https://stackoverflow.blog/2026/12/24/agents-on-a-leash-agentic-ai-remains-mostly-monitored-at-work/) | In an earlier poll of 1,100 people, 68% preferred predictable single-agent setups. | A fresh session of the same tool must also benefit. Keep a human-readable preview and avoid running commands automatically. |
| [How Coding Agents Fail Their Users](https://arxiv.org/abs/2605.29442) | Observational preprint spanning 20,574 sessions across 1,639 repositories. Researchers identified failures through developer pushback, including constraint violations and progress reporting. | Separate recorded claims from verified outcomes. Their sample is not a population estimate of silent failures. |
| [Handoff Debt](https://arxiv.org/abs/2606.02875) | On 75 source tasks with three successor models, context-bearing takeovers reduced median events by 20–59% and cumulative prompt tokens by 42–63% versus repository-only takeovers. Effects on solved tasks varied. | Measure what survives first. Those numbers are external research and cannot be used as product savings. |
| [The Handoff Tax](https://arxiv.org/abs/2608.24358) | Preferred amounts of history differed by the direction of the switch in a controlled study. | Present specific receiver limits and exact outgoing text. Avoid a universal optimal budget claim. |
| [Codex 34095](https://github.com/openai/codex/issues/34095), [38931](https://github.com/openai/codex/issues/38931), [21468](https://github.com/openai/codex/issues/21468) | Developers report repeated investigations, completed plans becoming pending and a lack of visibility into preserved constraints. | Test a completed item reappearing as a proposed next action, and make loss visible before resuming. |
| [Claude Code 20466](https://github.com/anthropics/claude-code/issues/20466), [96422](https://github.com/anthropics/claude-code/issues/96422), [26698](https://github.com/anthropics/claude-code/issues/26698) | Reports include duplicate actions, disappearing rules and task lists falling out of sync. Individual reports can be version-specific. | Show the original field and position that went missing. Keep completed work and restrictions distinct from future actions. |

## Search for counterexamples

I searched public repository documentation, GitHub issues and pull requests, survey tables and preprints. Query families included coding-agent handoff fidelity, receiver contracts and budget overflow, preflight checks, repeated work after compaction, failed approach memory, stale test receipts, context invalidation and missing constraints. I looked for the closest documented alternative in each category. This is a scoped comparison of published behavior. It cannot establish global novelty, rank downloads or predict virality. I did not install or benchmark the other tools.

| Alternative | Capability already available | Consequence for Shadow Brain |
| --- | --- | --- |
| [Handoff Sieve](https://github.com/LikkIui/handoff-sieve) | Receiver contracts, required and preferred context, budget diagnostics and redaction | A packet compiler alone would duplicate prior work. Test the live project relay on two actual delivery paths. |
| [Relay Baton](https://github.com/dgl1231/relay-baton) | Pre-launch quality checks for sections, budget and sensitive content | Measure individual items lost inside a section, especially the last rule. |
| [Handover MCP](https://github.com/44-pixels/handover-mcp) | Versioned handovers, receiver verification, revocation and fresh-session checks | Sharing and provenance are prerequisites. Add a reproducible before/after for a single saved checkpoint. |
| [rush-cli](https://github.com/jamesdsizemore/rush-cli/blob/main/docs/ARCHITECTURE.md) | Rejects oversized context and supports recovery handles | Show the smallest budget for the protected rendering and distinguish a channel limit from an editable rule. |
| [mindOS](https://github.com/idea-torx/mindOS) | Recall verification by digest and differences across time | Compare recipients at the same point in time and catch completed actions before delivery. |
| [Causal Continuity Engine](https://github.com/thequantumfalcon/causal-continuity-engine) and [AET](https://github.com/AdvancingTitans/agent-engineering-toolkit) | Proof-backed completion, causal invalidation or transferring checks tied to code | Do not represent a checkpoint or file path as proof that code still works. |
| [Limpet](https://github.com/KSym04/limpet), [Memwarden](https://github.com/saiyam1814/memwarden) and [agentmem](https://github.com/virling/agentmem) | Stale memory detection through anchored code, content or citation checks | File freshness alone is a crowded space. Keep evidence labels inert. |
| [projectmem](https://github.com/riponcm/projectmem) and [Nevertwice](https://github.com/DonPlaton/nevertwice) | Warnings about repeated mistakes or prior failed approaches | Judge explicit completion and pending lists without guessing that a repeated task is always wrong. |
| [Concord](https://github.com/Get-Concord-AI/concord-mcp) | Live coordination, evidence handoffs and overlap detection | Avoid making another inbox or requiring simultaneous agents. |
| [AtMem](https://github.com/aetna000/atmem) and [Hermes memory updates](https://github.com/NousResearch/hermes-agent/pull/176405) | Read receipts, access control or notifying an open chat about changed memory | Delivery history and later corrections deserve separate validation before retaining more data. |

The narrow opportunity in this review is a **local, same-task comparison across actual brief and prompt-hook renderers, down to the individual checkpoint item, paired with a working protection switch and a completed-versus-pending check**. I found no documented match for this combination in the reviewed tools. A competitor showing this flow would disprove that differentiation. Check again before public positioning.

## Why choose this project

In the 7.26.0 checkout, session checkpoints already contain a goal on the session, a summary, optional approach, constraints, completed work, decisions, evidence and next steps. The relay screens completed steps for secrets but omits them from the brief. It joins constraints into 240 characters, keeps the latest decision, first evidence and first next step, then may clip again. A saved checkpoint can look complete while the receiving agent gets a fraction of it. The dashboard already compares two recall settings for one tool, but a person must spot each omission by eye. An active connection may skip its own work.

Scores below are planning judgments on a 1–5 scale. Demand and differentiation each carry 30%, fit and ease of demonstrating each carry 20%. These are neither probabilities nor market statistics.

| Candidate | Demand | Differentiation | Project fit | Demo clarity | Weighted |
| --- | ---: | ---: | ---: | ---: | ---: |
| Check and protect a fresh session's handoff | 5 | 4 | 5 | 5 | 4.7 |
| Tell previous readers their evidence changed | 4 | 4 | 3 | 4 | 3.8 |
| Reopen a failed solution after inputs change | 4 | 3 | 3 | 4 | 3.5 |
| Detect conflicting agent edits | 4 | 2 | 3 | 4 | 3.2 |
| Another searchable memory or summary view | 4 | 1 | 5 | 3 | 3.1 |

## Build sequence and acceptance

1. Capture the old behavior in an isolated example. Save two constraints, several steps and multiple sources. Place a restriction after the old clipping point. Include a competing memory and a receiver with a tight limit.
2. Use the same authorization, source selection and formatting as production. Keep the full source behind the existing sensitivity and privacy checks. Compare field identity and position during rendering so a duplicate word in another field cannot count as preserved.
3. Compare an ordinary fresh MCP brief with a protected one under the same ceiling. Include the optional Codex and Claude Code prompt hooks under their own limits. Show full, clipped and omitted items separately. A restrictive receiver must stay restricted throughout the preview.
4. Add optional project protection. Include the complete checkpoint and provenance or issue a short hold without an action. Treat a missing next step, missing evidence, a newer note or an exact completed/pending collision as review cases. Recalculate on delivery. Never resume, run tests, raise limits or change sharing on preview.
5. Provide a dashboard comparison, a local command, a runnable example and an anonymous count-only summary for voluntary sharing. No analytics or outbound messages. Recheck the project and source before copying operational text.
6. Verify the renderer against live local MCP calls, prompt hook output and the portal. Test the exact threshold, unicode, blocked recipients, disabled features, secrets, ambiguous tasks, a note replacing a checkpoint, a revoked source and input changes. Run existing package and regression checks. Record actual results separately.

## Try the implementation now

Run the isolated demo from the built checkout.

```sh
node dist/cli.js project handoff-check --demo
```

Compare the missing fields and intact counts. Switch to a real shared checkpoint from **Brain Hub → Session relay → Handoff Check**. Inspect one recipient, then turn on **Protect handoffs** under **Project sharing** if the result fits your workflow. Re-run the task lookup from a fresh session. The switch affects that project's automatic relay. It does not execute actions, change installed clients or force a host to read what was returned.

For a short public demonstration, use the synthetic checkout only. Open a tight receiver first, show the missing rule and completed migration, then compare a receiver with space for the intact checkpoint. The count-only copy action leaves out task names, commands, paths, identities and timestamps. Review it before sharing. No publishing, outreach or telemetry is part of this upgrade.

A local check measures text supplied by Shadow Brain. It cannot inspect native model memory, guarantee the client used the text, validate a test claim or predict popularity.
