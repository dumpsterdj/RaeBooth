/** Splits a line into words, honouring "double" and 'single' quotes. */
export function tokenize(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/** Text after the command word, with surrounding whitespace removed. */
export function restOf(line: string): string {
  return line.trim().replace(/^\S+\s*/, '');
}

export function commonPrefix(list: readonly string[]): string {
  if (!list.length) return '';
  let p = list[0];
  for (const s of list) while (!s.startsWith(p)) p = p.slice(0, -1);
  return p;
}

export interface Completion {
  line: string;
  candidates: string[];
}

/**
 * Tab completion for "command [argument]": a unique match is completed with a trailing space;
 * several matches extend the line to their common prefix and are returned as candidates.
 */
export function completeLine(line: string, commands: readonly string[], choicesFor: (command: string) => readonly string[]): Completion {
  const parts = line.replace(/^\s+/, '').split(/\s+/);
  if (parts.length <= 1) {
    const p = (parts[0] ?? '').toLowerCase();
    const hits = commands.filter((n) => n.startsWith(p));
    if (hits.length === 1) return { line: `${hits[0]} `, candidates: [] };
    return { line: commonPrefix(hits) || line, candidates: hits };
  }
  if (parts.length === 2) {
    const p = parts[1].toLowerCase();
    const hits = choicesFor(parts[0]).filter((o) => o.toLowerCase().startsWith(p));
    if (hits.length === 1) return { line: `${parts[0]} ${hits[0]} `, candidates: [] };
    const pre = commonPrefix(hits);
    return { line: pre.length > p.length ? `${parts[0]} ${pre}` : line, candidates: hits };
  }
  return { line, candidates: [] };
}
