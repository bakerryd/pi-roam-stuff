# Usage

Ctrl+K (Cmd+K) → **Usage dashboard**: the limits of the Claude, Codex and Radius accounts, and tokens and cost per
model for the last 30 days.

- Claude: Claude Code's sign-in in the macOS Keychain, `api.anthropic.com/api/oauth/usage`. Read only, never refreshed:
  when it expires, open `claude` once.
- Codex: `~/.codex/auth.json`, the ChatGPT usage endpoint. Read only.
- Radius: this Pi's Radius sign-in (balance, month's charges, plan allowance, budgets).
- Tokens: Pi's session stores, `~/.pi/agent/sessions`, `~/.claude/projects`, `~/.codex/sessions`.

The Claude and Codex endpoints and Pi's store layout are not public interfaces and may change. Only admins (the owner)
can read the dashboard.
