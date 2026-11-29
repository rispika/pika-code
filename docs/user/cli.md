# CLI reference (`pika`)

The `pika` command runs and manages Pika Code servers, background services, remote access, threads, workflows, and diagnostics. Run `pika --help` or `pika <command> --help` for full flags.

See [Install Pika Code](./install.md#command-line) for installation (`curl -fsSL https://pika.codes/install.sh | sh`, `irm https://pika.codes/install.ps1 | iex`, or `npx pika@latest`).

## Running and connecting

| Command                      | Description                                                                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `pika [path]` / `pika start` | Start a foreground server and open the web app (optionally in a project directory).                                                |
| `pika serve`                 | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`).                       |
| `pika app [path]`            | Open a directory as a project/thread in the running desktop app.                                                                   |
| `pika up`                    | Interactive setup for remote access (Pika Connect and/or LAN) plus background service (`--connect`, `--lan`, `--no-lan`, `--yes`). |
| `pika connect`               | Manage Pika Connect (`pika connect`, `status`, `login`, `logout`, `link`, `unlink`).                                               |
| `pika status`                | Show how other devices can reach this host (`--json`).                                                                             |
| `pika pair`                  | Generate a one-time pairing URL / QR code (`--tailscale`, `--scope <scope>`).                                                      |

## Background service and updates

| Command                           | Description                                                                                                                                         |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pika service`                    | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `pika update [version]`           | Update `pika` and the service (`--channel nightly`, `--allow-downgrade`, `--yes`).                                                                  |
| `pika install` / `pika uninstall` | Install or remove the `pika` launcher and background service (keeps `~/.pikacode/userdata`).                                                        |

## Threads, projects, and workflows

| Command         | Description                                                                                                                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pika thread`   | Script threads on the host (`start`, `send`, `show`, `list`; supports `--wait`, `--json`, `--worktree`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-pika-thread). |
| `pika project`  | Manage projects on the host (e.g. `pika project add <path> --track <folder>`).                                                                                                                                  |
| `pika workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                          |

## Environments, auth, themes, and policy

| Command            | Description                                                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pika environment` | Link or manage peer environments (`pika environment link <addr> --pairing-code <code> --access <mode>`, `--from <file>`).                                |
| `pika auth`        | Manage pairing codes, sessions, and Pika Connect device approvals (`pairing create`, `session list/revoke/issue`, `connect-device list/approve/revoke`). |
| `pika theme`       | Manage server-published themes (`set <id>`, `clear`, `show`). See [Appearance](./appearance.md#environment-themes).                                      |
| `pika policy`      | Validate, inspect, and generate MDM/GPO templates for [managed policies](./managed-policy.md) (`check`, `show`, `settings`, `templates`).                |

## Diagnostics and maintenance

| Command              | Description                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------------------- |
| `pika doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`).                                       |
| `pika browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.   |
| `pika trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                             |
| `pika triage`        | Launch Claude Code, Codex, or Antigravity in your terminal with the Pika triage playbook.                  |
| `pika feedback`      | Send or inspect agent feedback reports (`list [--json]`, `--kind`, `--subject`, `--expected`, `--actual`). |
