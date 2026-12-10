type ParagraphChange = { kind: "unchanged" | "removed" | "added"; text: string };

export function reviewParagraphs(before: readonly string[], after: readonly string[]): ParagraphChange[] {
  let prefix = 0;
  while (prefix < Math.min(before.length, after.length) && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (suffix < Math.min(before.length, after.length) - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  return [
    ...before.slice(0, prefix).map(text => ({ kind: "unchanged" as const, text })),
    ...before.slice(prefix, before.length - suffix).map(text => ({ kind: "removed" as const, text })),
    ...after.slice(prefix, after.length - suffix).map(text => ({ kind: "added" as const, text })),
    ...after.slice(after.length - suffix).map(text => ({ kind: "unchanged" as const, text })),
  ];
}
