import { normalizeDisplayField } from "@/lib/display-field";
import { pdppRecords } from "@/lib/pdpp-records";

export type ChatGptUsage = { activeDays: number; longestStreakDays: number };

/** How many rows a stream holds. The only thing Lorebook keeps of private text. */
export function countRecords(data: unknown): number {
  return pdppRecords(data)?.length ?? 0;
}

/**
 * Counts what the person and ChatGPT said in `pdpp.chatgpt.messages`. System and
 * tool rows, and replies the person edited away from, do not count.
 */
export function countChatGptMessages(data: unknown): number {
  return (pdppRecords(data) ?? []).filter(
    (row) => (row.role === "user" || row.role === "assistant") && row.on_current_branch !== false,
  ).length;
}

/** Whether `pdpp.chatgpt.custom_instructions` holds any text. Never the text. */
export function hasCustomInstructions(data: unknown): boolean {
  return (pdppRecords(data) ?? []).some((row) =>
    [row.about_user, row.response_style].some((text) => typeof text === "string" && text.trim()),
  );
}

/** The plan name of the person's default account in `pdpp.chatgpt.account_plan`. */
export function mapChatGptPlan(data: unknown): string | null {
  const rows = pdppRecords(data) ?? [];
  const row = rows.find((candidate) => candidate.is_default === true) ?? rows[0];
  for (const value of [row?.plan_display_name, row?.plan_type]) {
    const name = typeof value === "string" ? normalizeDisplayField(value) : null;
    if (name) return name.charAt(0).toUpperCase() + name.slice(1);
  }
  return null;
}

/** Maps the single row of `pdpp.chatgpt.usage_summary`. */
export function mapChatGptUsage(data: unknown): ChatGptUsage | null {
  const row = pdppRecords(data)?.[0];
  if (typeof row?.active_days !== "number" || typeof row.longest_streak_days !== "number") {
    return null;
  }
  return { activeDays: row.active_days, longestStreakDays: row.longest_streak_days };
}

/** Months since the person joined, from `pdpp.chatgpt.account_profile`. */
export function mapChatGptTenureMonths(data: unknown): number | null {
  const months = pdppRecords(data)?.[0]?.tenure_months;
  return typeof months === "number" && Number.isFinite(months) ? months : null;
}
