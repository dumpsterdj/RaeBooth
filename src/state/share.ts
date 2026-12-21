// Share links: the current look encoded into the URL hash, which browsers never send to the server.
import { DEFAULT_SETTINGS, type Settings } from '../engine/types';
import { log, mergeSettings, useSettings } from './store';

type Obj = Record<string, unknown>;

const PREFIX = '#look=';
/** Preferences of the person viewing, not part of the look (HD would also mean a 16 MB download). */
const LOCAL = ['showStats', 'ai.hd'];
/** Longer custom code is left out, as such links would be too long to paste into chats. */
export const MAX_LINK_CODE = 4000;

/** Settings that differ from the defaults, which keeps links short. */
export function lookPatch(s: Settings): Obj {
  const base = DEFAULT_SETTINGS as unknown as Obj;
  const out: Obj = {};
  for (const [k, v] of Object.entries(s)) {
    if (LOCAL.includes(k)) continue;
    if (typeof v === 'object' && v !== null) {
      const d = base[k] as Obj;
      const diff = Object.entries(v as Obj).filter(([kk, vv]) => vv !== d[kk] && !LOCAL.includes(`${k}.${kk}`));
      if (diff.length) out[k] = Object.fromEntries(diff);
    } else if (v !== base[k]) out[k] = v;
  }
  return out;
}

function toBase64Url(text: string): string {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(token: string): string {
  const bin = atob(token.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function shareLink(s: Settings, href: string): string {
  const patch = lookPatch(s);
  if (s.codeText.length > MAX_LINK_CODE) delete patch.codeText;
  const url = new URL(href);
  url.hash = `${PREFIX.slice(1)}${toBase64Url(JSON.stringify(patch))}`;
  return url.href;
}

export function isLookHash(hash: string): boolean {
  return hash.startsWith(PREFIX);
}

/**
 * Settings from a share link's hash, or null when it is damaged. The receiver keeps their own viewing preferences,
 * and auto style is turned off so their next import keeps the shared style.
 */
export function lookFromHash(hash: string, current: Settings): Settings | null {
  if (!isLookHash(hash)) return null;
  try {
    const patch = JSON.parse(fromBase64Url(hash.slice(PREFIX.length))) as unknown;
    if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) return null;
    const look = mergeSettings(DEFAULT_SETTINGS, patch as Obj);
    return mergeSettings(look, { showStats: current.showStats, ai: { hd: current.ai.hd, autoStyle: false } });
  } catch {
    return null;
  }
}

/** Applies the look in the address bar, if any, and removes it so a reload keeps later changes. */
export function applyLinkedLook(): void {
  if (!isLookHash(location.hash)) return;
  const look = lookFromHash(location.hash, useSettings.getState().settings);
  history.replaceState(null, '', `${location.pathname}${location.search}`);
  if (!look) return void log('warn', 'the look in this link is damaged, so it was not applied');
  useSettings.setState({ settings: look });
  log('ok', `applied the shared look (style ${look.style}). Auto style is off so it stays; "autostyle on" turns it back on`);
}

export async function copyShareLink(): Promise<void> {
  const s = useSettings.getState().settings;
  const link = shareLink(s, location.href);
  const note = s.codeText.length > MAX_LINK_CODE ? ` (without your code text: over ${MAX_LINK_CODE} characters is too long for a link)` : '';
  try {
    await navigator.clipboard.writeText(link);
    log('ok', `link to this look copied to the clipboard${note}`);
  } catch {
    log('out', link);
    log('info', `clipboard access was denied; copy the link above${note}`);
  }
}
