# Agent Shadow Brain 7.29.0-rc.2

A project can now compare retry observations from a named MCP client even when that client has no built-in discovery entry. Quoted names such as `"Gemini CLI"` and scoped labels such as `"@acme/Editor.Agent"` work with the retry CLI. A history lookup can show which watched files differ from the nearest passing attempt, without asking a second agent to run the command.

## Reproduce a held retry

Run the compiled checkout's local example. It creates a temporary project, launches three Node checks, then removes that project.

```sh
node dist/cli.js project retry --demo --json
```

| Step | What runs | Result |
| --- | --- | --- |
| 1 | The checkout generates a different ID for each retry | The check intentionally exits 1 |
| 2 | Both the helper and a setting change | The check exits 0 |
| 3 | Only the helper differs from step 1 | The check exits 0 |
| 4 | The files return to the state from step 1 | Shadow Brain holds the repeated failure before launching a process |

The **demo exits 0** when that sequence is confirmed. Its three observations use scripted labels. The closest pass is step 3, with just `retry.mjs` different. Compare the [local example report](retry-history.html) with the [version without identifying labels](retry-share.html).

## Record and inspect a task

In a trusted project, replace these example paths and the check command with your own. The examples assume the CLI is available as `asb`.

```sh
asb project retry --task checkout --agent "Gemini CLI" --watch src/retry.mjs --check-file tests/checkout.test.mjs --run -- node tests/checkout.test.mjs
asb project retry --task checkout --json
asb project retry --task checkout --share ../comparison.html
```

Repeat the first command with `--agent "Future Editor 42"` after an edit. Keep the same task, declared files and check command. Use lowercase task IDs of up to 64 characters beginning with a letter or digit. Later characters can also include underscores or hyphens. Display names become bounded lowercase labels, for example `gemini-cli`, `future-editor-42` and `acme-editor-agent`. Existing lowercase author IDs retain their spelling. A label describes who submitted an observation. It does not authenticate that person or tool.

**The real command runs in your project with your account's access.** Use a trusted executable that returns 0 for success, 1 for an ordinary check failure and a different code for setup errors. A setup problem reported as 1 can look like a failed check. A recorded failure prints `Recorded the check result.` and returns 1. A held retry returns 3 and adds no observation. Place `--force` before `--` for a deliberate rerun. A previous pass always permits a new run. An inconsistent result permits another run and never becomes a recommended fix.

The most recent 64 observations per task remain under `.shadow-brain/retries/`. Keep this directory private and outside version control. Stored data includes relative paths, authors, timestamps, exit codes and digests. Checks compare declared file contents and command identity. Changes in undeclared inputs, services and environment variables can alter results. The closest pass identifies a useful comparison without establishing causation. [More on file limits, timeouts and evidence](RELEASE_NOTES_v7.29.0-rc.1.md).

## Let another client inspect eligible results

1. Start the local stdio server from your MCP host. Use the absolute Node executable as the command, and the following argument list with your own paths. Point `--db` to the selected project's own store.

   ```json
   ["/path/to/agent-shadow-brain/dist/cli.js", "mcp", "--stdio", "/path/to/project", "--db", "/path/to/project/.shadow-brain/project-memory.json"]
   ```

2. Check that the project allows session relay, context assembly, checkpoint context, and participation and handoffs for the relevant agents. The selected host must also be permitted by workspace controls. An alternate settings file cannot relax the project's feature controls.
3. Connect with a named client and inspect its tool list. If available, call `project_retry_check` with `{"task":"checkout"}`. This read-only lookup accepts only the task ID. It cannot launch a check, change the root, or write an attempt.

The project rechecks access for every lookup. Client aliases share applicable restrictions. A configured host ID adds its own restrictions and cannot turn an anonymous handshake into a named one. The response filters disallowed authors and observations outside the relay window, then applies the receiver's entry and token limits. It can include relative paths and agent labels. Check the receiving client's data policy before sharing project context.

## Connect over loopback HTTP

Use this option when your MCP client accepts a URL but cannot start a local process. Run the listener on the same machine as the client. Choose a trusted project and enable the same sharing controls as for stdio. The listener exposes only `project_retry_check`. It cannot launch checks, write observations or expose other memory tools.

1. Use a process supervisor or a private shell session to give the listener and the client the same `SHADOW_BRAIN_MCP_TOKEN` for this run. Generate 32 fresh random bytes encoded as unpadded base64url. For example, a Node launcher can assign `process.env.SHADOW_BRAIN_MCP_TOKEN = randomBytes(32).toString('base64url')` after importing `randomBytes` from `node:crypto`. Keep the token out of arguments, files, logs and chat.
2. Start the listener in that environment. It prints one URL containing an automatically assigned port. Keep it running while the client is connected.

   ```sh
   asb project retry --serve --root /path/to/project
   ```

3. Copy the printed URL into your client's Streamable HTTP configuration. This [Codex example](https://developers.openai.com/codex/mcp/) uses a placeholder port. Use the exact printed address and keep the token reference as an environment variable name.

   ```toml
   [mcp_servers.shadow_brain_retry]
   url = "http://127.0.0.1:49152/mcp"
   bearer_token_env_var = "SHADOW_BRAIN_MCP_TOKEN"
   ```

4. Connect with a named client, list tools, then call `project_retry_check` with `{"task":"checkout"}`. An empty list can mean project policy or a feature setting withheld the tool. The server accepts up to 16 active sessions. After 15 idle minutes, reconnect to initialize a new session. Stop the process and discard the token when finished.

The listener accepts only its own loopback host and rejects foreign origins. It limits request bodies to 64 KiB. Keep it off remote interfaces and do not forward its port. Access to the token permits a caller to declare a client name. Project labels guide filtering and do not prove identity.

## Verify compatibility locally

After building, run `npm run test:retry` or `node --test tools/verify-portable-retry.mjs`. The portable test starts local CLI and stdio processes in disposable projects with spaces in their paths. It sends simulated client names across four negotiated versions, `2025-11-25`, `2025-06-18`, `2025-03-26` and `2024-11-05`. It checks policy enforcement and counts process launches. It uses no live model or vendor editor. Confirm tool availability in each actual client before relying on it.
