import { describe, expect, it } from 'vitest';
import { completeLine, restOf, tokenize } from './parse';

const COMMANDS = ['help', 'style', 'stats', 'theme', 'export'];
const CHOICES: Record<string, string[]> = {
  style: ['classic', 'color', 'code', 'matrix'],
  export: ['png', 'player', 'txt'],
};
const choicesFor = (c: string) => CHOICES[c] ?? [];

describe('tokenize', () => {
  it('splits on whitespace and keeps quoted text together', () => {
    expect(tokenize('  text "hello world"  \'it is\' x ')).toEqual(['text', 'hello world', 'it is', 'x']);
    expect(tokenize('text ""')).toEqual(['text', '']);
    expect(tokenize('   ')).toEqual([]);
  });
});

describe('restOf', () => {
  it('returns everything after the command word', () => {
    expect(restOf('  text   hello   there ')).toBe('hello   there');
    expect(restOf('ramp')).toBe('');
  });
});

describe('completeLine', () => {
  it('completes a unique command with a trailing space', () => {
    expect(completeLine('he', COMMANDS, choicesFor)).toEqual({ line: 'help ', candidates: [] });
  });

  it('extends ambiguous commands to their common prefix and lists them', () => {
    expect(completeLine('s', COMMANDS, choicesFor)).toEqual({ line: 'st', candidates: ['style', 'stats'] });
    expect(completeLine('zz', COMMANDS, choicesFor)).toEqual({ line: 'zz', candidates: [] });
  });

  it('completes arguments from the command choices', () => {
    expect(completeLine('style m', COMMANDS, choicesFor)).toEqual({ line: 'style matrix ', candidates: [] });
    expect(completeLine('style c', COMMANDS, choicesFor)).toEqual({ line: 'style c', candidates: ['classic', 'color', 'code'] });
    expect(completeLine('export p', COMMANDS, choicesFor)).toEqual({ line: 'export p', candidates: ['png', 'player'] });
    expect(completeLine('export pl', COMMANDS, choicesFor)).toEqual({ line: 'export player ', candidates: [] });
    expect(completeLine('style ', COMMANDS, choicesFor)).toEqual({ line: 'style ', candidates: CHOICES.style });
  });

  it('leaves longer lines alone', () => {
    expect(completeLine('reveal wipe 2', COMMANDS, choicesFor)).toEqual({ line: 'reveal wipe 2', candidates: [] });
  });
});
