import { pdppRecords } from "@/lib/pdpp-records";

export type ChatGptMemories = { total: number };

/** Maps the `pdpp.chatgpt.memories` stream. Only the count leaves the server. */
export function mapChatGptMemories(data: unknown): ChatGptMemories {
  return { total: pdppRecords(data)?.length ?? 0 };
}
