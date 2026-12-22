import { ATTEMPT_PHASES, type AttemptLedgerSummary } from "../agent/attempt-ledger.js";
import { leanRoutingStatus } from "../agent/lean-routing.js";
import { leanFeatureEnabled, isOptimizationMode, optimizationLabel, OPTIMIZATION_MODES, resolveOptimizationPolicy,
  type OptimizationChoice, type OptimizationPolicy } from "../agent/optimization.js";
import type { AttemptLedgerReport, CommandContext, SlashCommand } from "./types.js";

const usage = "Usage: /optimize [lean|beast|status|reset]";

function describe(policy: OptimizationPolicy): string {
  return `${optimizationLabel(policy.mode)} (source: ${policy.source})`;
}

function formatUsd(usd: number): string {
  return `$${usd.toFixed(4)}`;
}

function formatPhaseBreakdown(summary: AttemptLedgerSummary): string {
  const parts: string[] = [];
  for (const phase of ATTEMPT_PHASES) {
    const count = summary.byPhase[phase].attempts;
    if (count > 0) parts.push(`${phase} ${count}`);
  }
  return parts.join(", ");
}

function formatPricingGaps(summary: AttemptLedgerSummary): string {
  const gaps: string[] = [];
  if (summary.missingPriceAttempts > 0) gaps.push(`${summary.missingPriceAttempts} missing price`);
  if (summary.missingUsageAttempts > 0) gaps.push(`${summary.missingUsageAttempts} missing usage`);
  return gaps.length > 0 ? gaps.join(", ") : `${summary.unpricedAttempts} unpriced`;
}

function formatAttemptLedger(
  report: AttemptLedgerReport | undefined,
  workerAttached: boolean,
): { attemptsLine: string; costLine: string } {
  if (workerAttached || report?.status === "unavailable") {
    return {
      attemptsLine: "Local Lean attempts (planner + execution): unavailable (background worker handoff; worker attempts are not tracked locally)",
      costLine: "Estimated cost (local Lean attempts): unavailable (worker execution not tracked locally)",
    };
  }
  if (!report) {
    return {
      attemptsLine: "Local Lean attempts (planner + execution): unavailable",
      costLine: "Estimated cost: unavailable",
    };
  }
  const { summary } = report;
  const inProgress = summary.inProgressAttempts > 0 ? ` · ${summary.inProgressAttempts} in progress` : "";
  if (summary.totalAttempts === 0) {
    return {
      attemptsLine: `Local Lean attempts (this session, planner + execution): 0 recorded${inProgress}`,
      costLine: "Estimated cost (local Lean attempts): unavailable (no local Lean attempts recorded)",
    };
  }

  const phases = formatPhaseBreakdown(summary);
  const { totalInputTokens, freshInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens } = summary.usage;
  const attemptsLine =
    `Local Lean attempts (this session, planner + execution): ${summary.totalAttempts}`
    + (phases ? ` (${phases})` : "")
    + ` · ${totalInputTokens} input (${freshInputTokens} fresh, ${cacheReadTokens} cache read, ${cacheWriteTokens} cache write), ${outputTokens} output tokens`
    + inProgress;

  if (summary.costStatus === "complete" && summary.totalCostUsd !== undefined) {
    return {
      attemptsLine,
      costLine: `Estimated cost (local Lean attempts): ${formatUsd(summary.totalCostUsd)} (${summary.pricedAttempts}/${summary.totalAttempts} priced)`,
    };
  }
  if (summary.costStatus === "partial" && summary.knownCostUsd !== undefined) {
    return {
      attemptsLine,
      costLine: `Estimated cost (local Lean attempts): partial ${formatUsd(summary.knownCostUsd)} known (${summary.pricedAttempts}/${summary.totalAttempts} priced; ${formatPricingGaps(summary)} — unpriced attempts excluded, not $0)`,
    };
  }
  return {
    attemptsLine,
    costLine: `Estimated cost (local Lean attempts): unavailable (0/${summary.totalAttempts} priced; ${formatPricingGaps(summary)} — missing prices are not treated as $0)`,
  };
}

function status(context: CommandContext): string {
  const { active, pending } = context.optimization ?? { active: resolveOptimizationPolicy(context.config) };
  const debug = context.getDebugState?.();
  const usage = debug?.tokenUsage;
  const { attemptsLine, costLine } = formatAttemptLedger(debug?.attemptLedger, context.isWorkerAttached?.() === true);
  return [
    `Optimization mode: ${describe(active)} · policy v${active.version}`,
    ...(active.disabledLeanFeatures?.length ? [`Lean features disabled: ${active.disabledLeanFeatures.join(", ")}`] : []),
    `Pending: ${pending ? describe(pending) : "none"}`,
    `Primary model: ${context.config.model} · effort: ${context.config.effort}`,
    active.mode === "lean" && leanFeatureEnabled(active, "routing")
      ? leanRoutingStatus(context.config.provider, context.config.model, context.config.effort)
      : "Routing: off · pool size: unavailable",
    active.mode === "lean" && leanFeatureEnabled(active, "context")
      ? "Context: cache-aware read previews · verification: baseline"
      : "Context: baseline · verification: baseline",
    `Observed session usage: ${usage ? `${usage.inputTokens} input, ${usage.outputTokens} output tokens` : "unavailable"}`,
    attemptsLine,
    costLine,
  ].join("\n");
}

export const optimizeCommand: SlashCommand = {
  name: "optimize",
  description: "Select Lean or Beast harness policy",
  argumentHint: "[lean|beast|status|reset]",
  argumentChoices: [...OPTIMIZATION_MODES, "status", "reset"],
  usage: `${usage}\n\n  /optimize         Choose a mode and optionally save it as your default\n  /optimize lean    Prioritize cost savings\n  /optimize beast   Prioritize thorough verification (may cost more)\n  /optimize status  Inspect active and pending settings\n  /optimize reset   Clear the session override`,
  async execute(args, context) {
    const action = args.trim().toLowerCase();
    if (action === "status" || (!action && (!context.showOptimizationPicker || context.isLoading))) {
      return { type: "message", text: status(context) };
    }
    let choice: OptimizationChoice | undefined;
    if (!action) {
      context.setPickerActive(true);
      try {
        choice = await new Promise<OptimizationChoice | undefined>(done => context.showOptimizationPicker!(done));
      } finally {
        context.setPickerActive(false);
      }
      if (!choice) return { type: "none" };
    } else if (isOptimizationMode(action)) {
      choice = { mode: action, save: false };
    } else if (action !== "reset") {
      return { type: "message", text: `Invalid optimization mode. ${usage}` };
    }
    if (!context.setOptimizationMode) return { type: "message", text: "Optimization controls unavailable." };
    const policy = context.setOptimizationMode(choice?.mode);
    let text = `Optimization mode: ${describe(policy)}. Applies from the next turn.`;
    if (choice?.save) {
      try {
        const { saveOptimizationMode } = await import("../config/config.js");
        await saveOptimizationMode(choice.mode);
        context.onOptimizationSaved?.(choice.mode);
        text += " Saved as default for future sessions.";
      } catch {
        text += " Could not save the default. This change is session-only.";
      }
    }
    return { type: "message", text };
  },
};
