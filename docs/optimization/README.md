# Agav optimization modes — design proposal

**Status:** Planning only. Baseline: `beta` at `7abc378f`. The flags below are proposed, not available commands. This plan changes neither the runtime nor existing defaults.

## Decision

Offer two objectives under one selector. Both must respect the same permissions, evidence requirements, and user limits. The choice is about where to spend effort, not whether correctness matters.

| Mode | Optimize for | Reject a change if… |
| --- | --- | --- |
| Lean (`lean`) | Lowest total spend per independently verified success | Savings come from abandoning difficult tasks, hiding failures, or dropping necessary evidence. |
| Beast (`beast`) | Highest independently verified task success within authorized limits | Extra calls add no measurable correctness benefit or exceed the user's limits. |

For the current scoped Lean manual test (F04 and comparative benchmarking deferred), see [Lean manual testing](lean-manual-testing.md). Start with the [implementation roadmap](roadmap.md) for the order, estimates and release criteria across all 48 tickets. The [harness router](model-catalog.md) uses per-mode subagent pools and internal model ratings without injecting the catalog into prompts. Both modes use the [shared engineering backlog](shared-foundation.md) and [evaluation protocol](evaluation.md). The [Lean Mode backlog](cost-effective.md) details how to reduce spend without losing evidence. The [Beast Mode backlog](beast.md) covers when deeper investigation and independent verification can improve accuracy.

## Proposed user contract

`/optimize` opens a local two-choice picker modeled on `/effort`. Highlight the current selection, use ↑/↓ to navigate, Enter to confirm and Esc to cancel without side effects. No inference, tool execution or provider discovery is needed to switch.

```text
Optimization mode
  ⚡ Lean   Minimize cost while preserving correctness.
  ◆ Beast  Investigate more deeply and verify thoroughly. May cost more.
  [ ] Save as default for future sessions
```

| Interface | Behavior |
| --- | --- |
| `/optimize lean` or `/optimize beast` | Skip the picker and set a session override. Confirm the choice and when it takes effect. |
| `/optimize status` | Show active and pending mode, source, primary model and effort, routing, pool size, context and verification policies. Separate observed usage from estimates; mark missing data unavailable. |
| `/optimize reset` | Clear the session override and return to the invocation setting or configured default without deleting preferences. |
| `agav --optimize lean` or `agav --optimize beast` | Set the mode for this invocation, including headless runs. Never open an interactive picker in headless mode. |

Keep a persistent, theme-aware **⚡ Lean** or **◆ Beast** status-bar label beside model and effort. Retain text without color or icons. Show pending changes separately. Keep headless stdout compatible. `/model` selects the primary model; `/effort` controls reasoning effort; `/optimize` selects harness policy; `/subagents models` selects the pool. None implicitly changes another's explicit settings.

### Persistence and rollout

- Precedence: session override → `--optimize` → `-c optimizationMode=…` → trusted user `optimizationMode` (`lean` or `beast`) → rollout default. Reject conflicting flags, invalid values and disabled choices before inference. A workspace cannot authorize higher spending or broaden permissions.
- The picker is session-only unless the user checks **Save as default**. Persist only to trusted user preferences. On save failure keep the prior saved value and report the session-only change. Resume resolves settings afresh; a transcript is not authorization.
- Development and beta: both modes opt-in. Unset preserves existing behavior, not a third picker choice. Consider Lean as the stable default only after benchmark gates and an explicit rollout decision. Never enable Beast without explicit selection or a saved preference.

### Mid-conversation switching

Apply the last confirmed change at the next turn boundary, before planning. When busy, accept direct overrides for the next turn and defer the picker until idle. Preserve history, budgets, permission gates and in-flight tool calls or children. Future children inherit their turn's policy. Do not force compaction, rewrite a protected prefix or restart a session on switching.

- **Lean → Beast:** identify missing evidence; recover only relevant retained material, recheck freshness and distinguish current files from historical versions. Report unavailable evidence rather than reconstructing it.
- **Beast → Lean:** keep unresolved issues, requirements and current verification evidence. Retire redundant investigation payloads at the next safe, cost-beneficial boundary.

## Shared execution architecture

Resolve a versioned policy once at the start of a turn, **before** optional planning. Pass that immutable snapshot through interactive, headless, session, skill, custom-agent and subagent entry points. Keep the mutable budget and usage ledger shared across descendants. Child restrictions may tighten, never widen, parent limits.

1. **Before inference:** validate provider capabilities, estimate the entire request, reserve capacity for the response and required verification, and record the purpose of the call.
2. **At execution:** enforce current tool gates. Capture result identity, freshness, truncation and retrieval metadata. Never reuse a mutating operation as though it were a read.
3. **Before replay:** project working context separately from display and recorded history. Respect provider replay requirements and active thinking blocks. Compare expected savings against lost prefix reuse.
4. **Before completion:** tie claims to current evidence. Distinguish verified, failed, blocked, and unverified outcomes. A successful shell exit alone is not proof of task success.
5. **After completion:** reconcile actual usage and outstanding reservations, including cancelled attempts. Record unknown cost as unknown. Report the reason for any fallback or early stop.

## Current implementation boundaries

| Source at baseline | Observed behavior | Design consequence |
| --- | --- | --- |
| `source/main.tsx`, `source/config/cli-overrides.ts` | Effort has dedicated validation; config overrides use the project template. | Define mode separately and check trust boundaries before accepting project-supplied values. |
| `source/hooks/use-agent.ts:1427–1538`, `source/agent/loop.ts:500–569` | Planning can happen outside the loop; summarization calls the active provider inside it. | A loop-only budget misses planning. Instrument both paths. |
| `source/agent/conversation.ts:501–680`, `source/utils/tokens.ts` | Stale images are evicted in batches. Text trimming waits for message pressure and keeps the first 200 characters of eligible results. | Protect diagnostics, include schemas and system text in request sizing, and measure cache effects. |
| `source/agent/loop.ts:953–968,1240–1257` | An unrelated successful shell command after editing can satisfy the verification heuristic. | Track what was checked and against which revision. |
| `source/tools/subagent.ts:227–230,315–327` | Children have their own conversation but share iteration limits. | Inherit policy without copying parent history or creating fresh spending allowances. |
