# CSwitch

Raycast extension to manage and switch between multiple OpenAI Codex CLI accounts.

## Features

- **Switch accounts** — swap `~/.codex/auth.json` between saved profiles instantly
- **Import current account** — save your active Codex CLI session as a named profile (deduplicates by email)
- **Rate limits** — see usage, remaining quota, and reset times for each account
- **Credits** — view balance and status per account

## Install

```sh
bun install && bunx ray build -e dist && bunx ray develop
```

## Commands

| Command | Description |
|---------|-------------|
| CSwitch Accounts | List, switch, and monitor saved accounts |
| CSwitch Import | Save the currently active Codex account as a profile |

## How it works

Profiles are stored in `~/.codex/profiles/` as JSON snapshots of `auth.json`. Switching overwrites `~/.codex/auth.json` with the selected profile's auth data.

Rate limits are fetched from OpenAI's usage endpoint using each profile's stored tokens.
