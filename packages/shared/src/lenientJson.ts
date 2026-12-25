/** Reads JSON from an AI's answer. Some models leave keys unquoted (`[{index: 1}]`), which is
 * repaired without touching anything inside a string. Null if it still isn't JSON. */
export function parseLenientJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    // try the repair
  }
  const repaired = text.replace(/"(?:[^"\\]|\\.)*"|([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)\s*:/g, (whole, pre: string | undefined, key: string | undefined) =>
    pre === undefined ? whole : `${pre}${JSON.stringify(key)}:`
  );
  try {
    return JSON.parse(repaired) as T;
  } catch {
    return null;
  }
}

/** The first `{…}` in an answer that may have words or code fences around it. */
export function jsonObjectIn<T>(text: string): T | null {
  const match = text.match(/\{[\s\S]*\}/);
  return match ? parseLenientJson<T>(match[0]) : null;
}
