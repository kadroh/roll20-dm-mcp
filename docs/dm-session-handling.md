# Persistent text DM sessions

Updated 2026-11-25 after the test timer stopped before an Insight roll was processed.

The normal launcher has no session-duration or total-response limit. New and migrated pending checks do not expire. Generation is event-driven; idle sessions make no Claude calls. Six calls in a rolling minute pause the loop as burst protection. The 90-second response timeout, output-size bound, per-call budget setting and 20-action inbox bound remain.

`memory.session` persists the inbox, partial party round, pause reason and in-flight message/phase. A failed or interrupted planning phase can resume using its original reserved roll and fixed difficulty. Moving, committing and sending phases require inspection if interrupted; they may already have affected Roll20 and are not automatically repeated. Pause preserves accepted actions and cancels generation. A write already submitted cannot be recalled.

Public status notices use the API sender and cannot trigger model replies. If Roll20 cannot be reached, the local window remains the status source. Disconnected event streams reconnect with backoff; a 45-second silence watchdog covers missing keepalives. Reconnection leaves the loop paused for an explicit `resume`. The MCP campaign identity is rechecked when connecting.

On resume, pending checks are searched for their earliest matching public roll in the first 200 stored chat entries starting at the original check request. This is bounded recovery, not a full chat-history replay; ordinary conversation during pause/disconnection is not replayed. A roll can remain unresolved if its history was removed or the bounded scan cannot reach it. Do not ask the player to reroll merely to recover it. Explicit single-roll recovery remains available to an operator.

Validation: 63 targeted tests passed, including long breaks, more than ten model-call opportunities, burst throttling, persisted queues, reserved-roll reuse and refusal to repeat uncertain writes. Live startup, resume, clean stop and restart were checked without generating a new story response. Multi-hour operation and actual network outages have not yet been live-tested.

Known limitation: a crash may leave the exclusive running.lock. Verify that no DM loop is running before clearing it. External message delivery and movement are not transactional with local storage; uncertain outcomes require review.
