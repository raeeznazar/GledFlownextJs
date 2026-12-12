/**
 * Whether `granted` satisfies `requirement`: a permission key, or `a|b` for "either one"
 * (the catalog's convention). Display-only: the API enforces every permission itself.
 */
export function holdsPermission(requirement: string, granted: ReadonlySet<string>): boolean {
  return requirement.split("|").some((key) => granted.has(key));
}
