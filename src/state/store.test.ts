import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../engine/types';
import { BUILTIN_PRESETS, mergeSettings } from './store';

describe('mergeSettings', () => {
  it('applies nested patches without touching sibling values', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, { style: 'matrix', crt: { intensity: 0.9 } });
    expect(next.style).toBe('matrix');
    expect(next.crt.intensity).toBe(0.9);
    expect(next.crt.enabled).toBe(DEFAULT_SETTINGS.crt.enabled);
    expect(DEFAULT_SETTINGS.style).not.toBe('matrix');
  });

  it('drops unknown keys, wrong types and values outside the allowed sets', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, {
      bogus: 1,
      cols: '80',
      invert: 'yes',
      style: 'vaporwave',
      brightness: Number.NaN,
      crt: 'on',
      ai: { bg: 'galaxy', nope: true },
      reveal: { mode: 'wipe' },
    });
    expect(next).not.toHaveProperty('bogus');
    expect(next.cols).toBe(DEFAULT_SETTINGS.cols);
    expect(next.invert).toBe(DEFAULT_SETTINGS.invert);
    expect(next.style).toBe(DEFAULT_SETTINGS.style);
    expect(next.brightness).toBe(DEFAULT_SETTINGS.brightness);
    expect(next.crt).toEqual(DEFAULT_SETTINGS.crt);
    expect(next.ai).toEqual(DEFAULT_SETTINGS.ai);
    expect(next.reveal.mode).toBe('wipe');
  });

  it('clamps the column count', () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { cols: 5000 }).cols).toBe(400);
    expect(mergeSettings(DEFAULT_SETTINGS, { cols: 3.4 }).cols).toBe(20);
  });

  it('keeps numbers in range and rejects unusable text', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, {
      gamma: 99,
      brightness: -3,
      crt: { flicker: 7, glow: -1 },
      reveal: { duration: 0 },
      ramp: 'x',
      customColor: 'red; background: url(x)',
      overlay: { text: 'x'.repeat(201) },
    });
    expect(next.gamma).toBe(2.5);
    expect(next.brightness).toBe(-0.5);
    expect(next.crt.flicker).toBe(1);
    expect(next.crt.glow).toBe(0);
    expect(next.reveal.duration).toBe(0.2);
    expect(next.ramp).toBe(DEFAULT_SETTINGS.ramp);
    expect(next.customColor).toBe(DEFAULT_SETTINGS.customColor);
    expect(next.overlay.text).toBe(DEFAULT_SETTINGS.overlay.text);
    expect(mergeSettings(DEFAULT_SETTINGS, { customColor: '#ABC' }).customColor).toBe('#ABC');
  });

  it('ignores inherited property names', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, JSON.parse('{"__proto__": {"style": "matrix"}, "constructor": 1, "toString": "x"}'));
    expect(Object.getPrototypeOf(next)).toBe(Object.prototype);
    expect(next).toEqual(DEFAULT_SETTINGS);
  });

  it('accepts every built-in preset completely', () => {
    for (const [name, preset] of Object.entries(BUILTIN_PRESETS)) {
      const next = mergeSettings(DEFAULT_SETTINGS, preset);
      for (const [key, value] of Object.entries(preset)) {
        const actual = (next as unknown as Record<string, unknown>)[key];
        if (typeof value === 'object') expect(actual, `${name}.${key}`).toMatchObject(value);
        else expect(actual, `${name}.${key}`).toBe(value);
      }
    }
  });
});
