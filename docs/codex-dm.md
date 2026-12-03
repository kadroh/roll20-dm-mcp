# Codex testing mode

The DM now uses ChatGPT-authenticated Codex with GPT-6.2 Sol and medium reasoning. No API-key fallback or automatic larger-model escalation is enabled. Ordinary narration is instructed to stay below 100 words. The last 12 public chat entries, durable public story records, verified sheet data, current board and readiness state are sent; the full saved campaign is not truncated by this input reduction.

The runner uses the current desktop Codex executable, ephemeral sessions, read-only mode, ignored user configuration/rules, disabled shell/web/apps and no inherited MCP connections. Existing game controllers still validate checks, consent and map changes. The executable path comes from `DM_CODEX_EXE` in `.env` and may need updating when the desktop installation removes that version. The older npm Codex 0.118 installation rejected Luna and must not be silently substituted.

No calls are made merely because the DM is listening. Failures pause instead of automatically retrying. The latest reported token counts are recorded in data/dm-poc/codex-runner/last-usage.json; these are not remaining subscription credits or a hard spending cap. Maps require more output than ordinary narration. Shorter replies and context reduce work but do not guarantee a particular number of turns per subscription.

Validation: 30 targeted tests passed. A live, non-posting Luna test produced structured travel consent and held the bridge scene while a second player investigated. The original interrupted planning action is retained for resume. Model changes may alter narration style; ongoing live testing is required for generated layouts and checks.

Upgrade: Luna passed the simple discussion test but failed live travel consent, narrating an arrival without a transition field. Sol passed the saved travel reproduction with medium reasoning. The premature arrival was voided with an explicit chat correction; bridge state was restored from the audited backup and the original request queued once. A stronger model improves reliability but does not prove arbitrary prose obeys scene consent.
