const BLOCKED_DESTINATIONS = new Set([
  "image",
  "script",
  "style",
  "font",
  "audio",
  "video",
  "track",
]);

export function allowsClickNavigation(request: Request): boolean {
  const dest = request.headers.get("sec-fetch-dest")?.trim().toLowerCase() ?? "";
  return dest === "" || !BLOCKED_DESTINATIONS.has(dest);
}

export function allowsSameOriginWrite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return true;
  if (site) return false;
  const origin = request.headers.get("origin");
  return origin !== null && origin !== "null" && origin !== "";
}
