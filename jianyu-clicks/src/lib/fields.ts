export function cleanText(value: string | null, max: number): string | null {
  if (value == null) return null;
  const trimmed = value.replace(/\u0000/g, "").trim();
  if (trimmed === "") return null;
  return Array.from(trimmed).slice(0, max).join("");
}
