const mobileSessionCleanups = new Set<() => void>();

export function registerMobileSessionCleanup(fn: () => void): () => void {
  mobileSessionCleanups.add(fn);
  return () => mobileSessionCleanups.delete(fn);
}

export function runMobileSessionCleanups(): void {
  for (const fn of mobileSessionCleanups) {
    try {
      fn();
    } catch {
      // Ignore cleanup listener errors
    }
  }
}
