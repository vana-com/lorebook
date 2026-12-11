export const DISPLAY_FIELD_MAX_BYTES = 160;

/** Normalize an untrusted display string and cap its encoded size. */
export function normalizeDisplayField(value: string): string | null {
  const normalized = value.normalize("NFC").trim();
  if (!normalized) return null;

  const encoder = new TextEncoder();
  let result = "";
  let bytes = 0;
  for (const character of normalized) {
    const characterBytes = encoder.encode(character).byteLength;
    if (bytes + characterBytes > DISPLAY_FIELD_MAX_BYTES) break;
    result += character;
    bytes += characterBytes;
  }
  return result || null;
}
