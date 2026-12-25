/** Users may only reference files under their own folder. */
export function ownsPath(userId: string, path: string): boolean {
  return path.startsWith(userId + '/') && !path.includes('..');
}
