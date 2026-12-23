// Numeric semver compare; build suffixes are ignored. Pre-release suffixes only
// break a tie: this fork's 1.3.0-anish.1 is older than upstream's 1.3.0.
function parseVersion(value: string): number[] | null {
  const core = value.trim().replace(/^v/i, "").split(/[-+]/)[0];
  if (!/^\d+(\.\d+)*$/.test(core)) return null;
  return core.split(".").map(Number);
}

const isPreRelease = (value: string) => value.split("+")[0].includes("-");

export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;

  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return isPreRelease(current) && !isPreRelease(latest);
}
