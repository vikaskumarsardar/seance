/** Returns true for empty or whitespace-only strings. */
export function isBlank(name: string): boolean {
  return name.trim().length === 0;
}

/** Returns true when name exceeds 32 characters. */
export function isOverLength(name: string): boolean {
  return name.length > 32;
}
