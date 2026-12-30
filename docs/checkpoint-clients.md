# Recall a checkpoint in a coding assistant

Shadow Brain keeps the checkpoint database in your project. You can use it without AI Change Reviewer. Choose how much access to give the assistant.

| Access | What the assistant receives | How to use it |
| --- | --- | --- |
| Manual brief | Only the text you decide to paste | Works with any assistant that accepts text |
| Project MCP over stdio | A bounded handoff when your sharing policy allows it | Use a trusted local client that supports MCP tools and starts a named server |
| Local CLI | The operator can save, inspect, select and ignore versions | Run commands yourself in the project root |

## Try a private handoff

Use the CLI from 7.31.0-rc.1. If running a source build, substitute `node /absolute/path/to/agents-brain/dist/cli.js` for `asb`. On Windows, quote absolute paths containing spaces. Run the example in a disposable project with an existing ordinary file named `cart.txt`.

~~~sh
asb project checkpoint --task checkout --session release --save --agent Codex --watch cart.txt --next "Verify the refund" --note "One coupon per invoice" --rule "Do not publish"
asb project checkpoint --task checkout --session release --query coupon --tokens 96 --chars 400 --brief
~~~

Inspect the brief before sharing it. The token count is an estimate. A small budget can produce a hold if a complete action, all active rules and all pinned decisions cannot fit. [Pinned decisions](checkpoint-pins.md) carry their own source permissions and file checks. A later shared save cannot expose a private pin. Every required source must be readable under the current policy, and each distinct source uses one entry. If the watched file changes, review that change and save a fresh handoff. See [checkpoint history and recovery](launch/RELEASE_NOTES_v7.30.0-rc.1.md).

## Generate one launcher

Run the matching command from the same project root. The output is a JSON envelope. Copy **the decoded text of its `content` field** into the matching settings format. Merge with existing settings. The CLI prints a recipe and leaves client configuration files unchanged.

| Host | Command | Destination or section |
| --- | --- | --- |
| VS Code with native Copilot | `asb project config . --target vscode` | Workspace-root `.mcp.json`, under `mcpServers` |
| VS Code with editor-managed settings | `asb project config . --target vscode-legacy` | `.vscode/mcp.json`, under `servers` |
| Codex | `asb project config . --target codex` | `.codex/config.toml`, section `[mcp_servers.shadow_brain]` |
| Claude Code | `asb project config . --target claude-code` | Project `.mcp.json`, under `mcpServers` |
| OpenCode V2 | `asb project config . --target opencode` | `opencode.json`, under `mcp.servers` |
| Kilo Code | `asb project config . --target kilo-code` | `kilo.json`, under `mcp` |
| Cline | `asb project config . --target cline` | MCP settings, under `mcpServers` |
| DeepSeek Harness | `asb project config . --target deepseek-harness` | YAML entry for its MCP client plugin |
| Other stdio clients | `asb project config . --target portable` | Adapt the executable and argument array to the host schema |

**VS Code and Claude Code can read the same workspace file.** Review a shared entry before activating it in another host. Use a user-scoped configuration if the two clients need different project or client identities. Avoid duplicate server definitions. Do not commit machine-specific absolute paths or memory databases. Check the [VS Code MCP reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration), [Codex MCP guide](https://developers.openai.com/codex/mcp/) or [Claude Code MCP guide](https://code.claude.com/docs/en/mcp) for host setup and approval controls.

Generate the recipe on the machine where the MCP server will run. A Windows executable path will not work inside Linux, WSL, a dev container or a remote macOS host. Recreate the configuration after moving the package, changing the Node installation or switching checkouts. The database is local and project-bound. The launcher does not synchronize memory across devices.

## Allow only an approved checkpoint

1. In Brain Hub, enable context assembly, checkpoint context and project session relay including notes. Check participation and handoff permissions for both the source and receiving agents. Keep the relay window and context budget appropriate for the task.
2. Run `asb project checkpoint --task checkout --session release --history` and check the revision. For the single private save above, revision 1 is expected.
3. Save the full approved handoff again with `--share`. Replace the example revision if yours differs. Include every rule that still applies.

~~~sh
asb project checkpoint --task checkout --session release --save --expect 1 --share --agent Codex --watch cart.txt --next "Verify the refund" --note "One coupon per invoice" --rule "Do not publish"
~~~

4. Reconnect the named client and inspect the tool list. Ask it to call `project_checkpoint_recall` with this input.

~~~json
{"task":"checkout","session":"release","query":"coupon","tokens":96,"chars":400}
~~~

Check that the rule and the coupon note appear. A private selection, excluded host, different session or expired relay can block recall. Client names are self-reported labels. Only authorize trusted clients. The checkpoint lookup is read-only. Review any other tools the client proposes to enable separately. A provider can receive the returned brief when its client sends context to a model.

## Verification boundary

On Windows with Node 26.13.1 and Shadow Brain 7.30.0-rc.1, a disposable checkout with a space in its path passed **nine of nine local launcher checks**. The check extracted the generated Node executable and argument array for each recipe, initialized stdio with a client label, listed tools and called checkpoint recall. Each response included the test rule and note and excluded the watched file's private text. These checks exercised the server protocol. No vendor app, signed-in session or hosted model was used. A native client still needs to parse its configuration, trust the server and allow the tool.

From a built source checkout, run `npm run test:checkpoint` to reproduce the automated checkpoint suite. The [stdio tests](../tools/verify-checkpoint-mcp.mjs) cover VS Code, the editor-managed launcher, portable access and policy denials. The [retrieval evaluation](checkpoint-evaluation.md) covers recall under constrained budgets.
