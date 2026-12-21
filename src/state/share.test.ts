import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../engine/types';
import { lookFromHash, lookPatch, MAX_LINK_CODE, shareLink } from './share';
import { mergeSettings } from './store';

const hashOf = (link: string) => new URL(link).hash;
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

describe('share links', () => {
  it('round-trip a look through the URL hash, keeping the rest of the URL', () => {
    const look = mergeSettings(DEFAULT_SETTINGS, {
      style: 'matrix',
      cols: 220,
      codeText: 'const peak = "engineering";',
      overlay: { text: 'PEAK ENGINEERING ✓ ナ' },
      crt: { intensity: 0.8 },
    });
    const link = shareLink(look, 'https://example.com/app/?x=1#old');
    expect(link).toMatch(/^https:\/\/example\.com\/app\/\?x=1#look=[\w-]+$/);
    expect(lookFromHash(hashOf(link), DEFAULT_SETTINGS)).toEqual({ ...look, ai: { ...look.ai, autoStyle: false } });
  });

  it('encode only what differs from the defaults, without viewer preferences', () => {
    const s = mergeSettings(DEFAULT_SETTINGS, { theme: 'amber', showStats: true, ai: { hd: true, hud: true } });
    expect(lookPatch(s)).toEqual({ theme: 'amber', ai: { hud: true } });
    expect(lookPatch(DEFAULT_SETTINGS)).toEqual({});
  });

  it('leave out code text too long for a link', () => {
    const s = mergeSettings(DEFAULT_SETTINGS, { style: 'matrix', codeText: 'x'.repeat(MAX_LINK_CODE + 1) });
    const link = shareLink(s, 'https://example.com/');
    expect(link.length).toBeLessThan(200);
    const look = lookFromHash(hashOf(link), DEFAULT_SETTINGS);
    expect(look?.style).toBe('matrix');
    expect(look?.codeText).toBe('');
  });

  it("keep the receiver's own viewer preferences", () => {
    const receiver = mergeSettings(DEFAULT_SETTINGS, { showStats: true, ai: { hd: true } });
    const look = lookFromHash(`#look=${b64('{"showStats":false,"ai":{"hd":false,"hud":true}}')}`, receiver);
    expect(look?.showStats).toBe(true);
    expect(look?.ai.hd).toBe(true);
    expect(look?.ai.hud).toBe(true);
  });

  it('reject damaged links and sanitise hostile ones', () => {
    expect(lookFromHash('#look=%%%', DEFAULT_SETTINGS)).toBeNull();
    expect(lookFromHash(`#look=${b64('[1,2]')}`, DEFAULT_SETTINGS)).toBeNull();
    expect(lookFromHash(`#look=${b64('{"style":')}`, DEFAULT_SETTINGS)).toBeNull();
    expect(lookFromHash('#something-else', DEFAULT_SETTINGS)).toBeNull();
    const look = lookFromHash(`#look=${b64('{"style":"nope","cols":1e9,"gamma":-5,"crt":{"flicker":50}}')}`, DEFAULT_SETTINGS);
    expect(look?.style).toBe(DEFAULT_SETTINGS.style);
    expect(look?.cols).toBe(400);
    expect(look?.gamma).toBe(0.4);
    expect(look?.crt.flicker).toBe(1);
  });
});
