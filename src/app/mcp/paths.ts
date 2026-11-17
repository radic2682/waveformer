/** Windows drive paths get backslashes, so "C:/a/b" and "C:\a\b" name the same open file. */
export function normPath(p: string): string {
  return /^[A-Za-z]:[\\/]/.test(p) ? p.replace(/\//g, '\\') : p
}
