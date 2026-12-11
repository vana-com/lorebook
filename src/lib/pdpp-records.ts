type RecordValue = Record<string, unknown>;

/**
 * The rows of a PDPP stream body, `{ records: [...] }`, or null when the input
 * is some other shape. The read envelope nests the body under `data`.
 */
export function pdppRecords(input: unknown, depth = 0): RecordValue[] | null {
  if (depth > 4 || !isRecord(input)) return null;
  if (Array.isArray(input.records)) return input.records.filter(isRecord);
  for (const key of ["data", "result"]) {
    const rows = pdppRecords(input[key], depth + 1);
    if (rows) return rows;
  }
  return null;
}

export function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
