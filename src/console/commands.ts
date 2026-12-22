import { MODE_LABEL, saveAllShots, shoot } from '../app/booth';
import { controller } from '../app/controller';
import { copyText, runExport, type ExportKind } from '../app/exporter';
import { captionDate } from '../app/polaroid';
import {
  ASPECTS,
  BG_MODES,
  COLS_MAX,
  COLS_MIN,
  FITS,
  OVERLAY_POSITIONS,
  RAMP_PRESETS,
  REVEAL_MODES,
  STYLE_IDS,
  THEME_IDS,
  type Settings,
  type StyleId,
} from '../engine/types';
import { CAPTION_MAX, CAPTURE_MODES, POLAROID_FRAMES, TIMER_STEPS, useBooth } from '../state/booth';
import { BUILTIN_PRESETS, log, useApp, useSettings, type DeepPartial } from '../state/store';
import { copyShareLink } from '../state/share';
import { completeLine, restOf, tokenize, type Completion } from './parse';

export const STYLE_INFO: Record<StyleId, string> = {
  classic: 'ASCII brightness ramp',
  color: 'coloured ASCII characters',
  matrix: 'digital rain shaped by the picture',
  code: 'flowing source code that draws the picture (the reel look)',
  binary: '0/1 or hex digits',
  braille: 'high-resolution braille dots (2x4 per cell)',
  blocks: 'coloured block and quadrant mosaic',
  edges: 'line-art tracing with / \\ | -',
};

export interface Command {
  name: string;
  usage?: string;
  help: string;
  /** Values offered by Tab completion for the first argument. */
  choices?: () => readonly string[];
  run(args: string[], rest: string): void | Promise<void>;
}

/** UI callbacks the commands need. */
export const commandHooks = {
  openFile: (): void => log('warn', 'file picker unavailable'),
};

const ON = ['on', 'true', 'yes', '1', 'enable'];
const OFF = ['off', 'false', 'no', '0', 'disable'];
const BOOL = ['on', 'off'] as const;

function settings(): Settings {
  return useSettings.getState().settings;
}

function update(patch: DeepPartial<Settings>): void {
  useSettings.getState().update(patch);
}

function parseBool(arg: string | undefined, current: boolean): boolean | null {
  if (arg === undefined) return !current;
  const a = arg.toLowerCase();
  if (ON.includes(a)) return true;
  if (OFF.includes(a)) return false;
  return null;
}

function oneOf<T extends string>(arg: string | undefined, list: readonly T[], what: string): T | null {
  const a = arg?.toLowerCase();
  const hit = list.find((v) => v === a) ?? (a ? list.filter((v) => v.startsWith(a)) : []).at(0);
  if (!hit) {
    log('error', `${arg ? `unknown ${what} "${arg}". ` : ''}choose one of: ${list.join(', ')}`);
    return null;
  }
  return hit;
}

function boolCommand(name: string, help: string, get: (s: Settings) => boolean, set: (v: boolean) => DeepPartial<Settings>): Command {
  return {
    name,
    usage: '[on|off]',
    help,
    choices: () => BOOL,
    run: ([arg]) => {
      const v = parseBool(arg, get(settings()));
      if (v === null) return void log('error', `usage: ${name} [on|off]`);
      update(set(v));
      log('ok', `${name} ${v ? 'on' : 'off'}`);
    },
  };
}

function num(arg: string | undefined, min: number, max: number): number | null {
  const v = Number(arg);
  if (arg === undefined || !Number.isFinite(v)) return null;
  return Math.min(max, Math.max(min, v));
}

const EXPORTS: readonly ExportKind[] = ['png', 'txt', 'html', 'ans', 'video', 'gif', 'player'];
const TIMERS = TIMER_STEPS.map((t) => (t ? String(t) : 'off'));
const POLAROID_USAGE = `[frame <${POLAROID_FRAMES.join('|')}> | caption [text]]`;

function boothBusy(): boolean {
  if (!useBooth.getState().busy && !useApp.getState().job) return false;
  log('error', 'a capture or export is already running (Esc cancels it)');
  return true;
}

export const COMMANDS: Command[] = [
  {
    name: 'help',
    usage: '[command]',
    help: 'list commands or explain one',
    choices: () => COMMANDS.map((c) => c.name),
    run: ([arg]) => {
      if (arg) {
        const c = findCommand(arg);
        if (!c) return void log('error', `no command "${arg}"`);
        log('out', `${c.name}${c.usage ? ` ${c.usage}` : ''}\n  ${c.help}`);
        return;
      }
      const w = Math.max(...COMMANDS.map((c) => (c.name + (c.usage ? ` ${c.usage}` : '')).length));
      log('out', COMMANDS.map((c) => `${(c.name + (c.usage ? ` ${c.usage}` : '')).padEnd(w)}  ${c.help}`).join('\n'));
      log('info', 'Tab completes, Up/Down recall history. Shortcuts: Enter shoot, T timer, Space freeze/play, 1-8 effects, C compare, F fullscreen, ? help');
    },
  },
  {
    name: 'shoot',
    usage: `[${CAPTURE_MODES.join('|')}]`,
    help: 'take a picture, Polaroid, photo strip, GIF or video (uses the self-timer)',
    choices: () => CAPTURE_MODES,
    run: ([arg]) => {
      const mode = arg === undefined ? useBooth.getState().mode : oneOf(arg, CAPTURE_MODES, 'capture mode');
      if (!mode || boothBusy()) return;
      if (!useApp.getState().media) return void log('error', 'start the camera (webcam) or open a picture first');
      useBooth.getState().set({ mode });
      const timer = useBooth.getState().timer;
      log('ok', `${MODE_LABEL[mode].toLowerCase()}${timer ? ` in ${timer}s` : ''}${mode === 'video' ? '; "cancel" stops a live recording' : ''}`);
      void shoot(mode);
    },
  },
  {
    name: 'mode',
    usage: `<${CAPTURE_MODES.join('|')}>`,
    help: 'what the shutter button captures',
    choices: () => CAPTURE_MODES,
    run: ([arg]) => {
      if (!arg) return void log('out', `mode ${useBooth.getState().mode}`);
      const mode = oneOf(arg, CAPTURE_MODES, 'capture mode');
      if (!mode || boothBusy()) return;
      useBooth.getState().set({ mode });
      log('ok', `mode ${mode}`);
    },
  },
  {
    name: 'timer',
    usage: `<${TIMERS.join('|')}>`,
    help: 'self-timer before each capture, in seconds',
    choices: () => TIMERS,
    run: ([arg]) => {
      if (!arg) return void log('out', `timer ${useBooth.getState().timer || 'off'}`);
      const a = arg.toLowerCase().replace(/s$/, '');
      const v = OFF.includes(a) ? 0 : Number(a);
      if (!(TIMER_STEPS as readonly number[]).includes(v)) return void log('error', `usage: timer <${TIMERS.join('|')}>`);
      if (boothBusy()) return;
      useBooth.getState().set({ timer: v });
      log('ok', v ? `timer ${v}s` : 'timer off');
    },
  },
  {
    name: 'sound',
    usage: '[on|off]',
    help: 'shutter click and countdown beeps',
    choices: () => BOOL,
    run: ([arg]) => {
      const v = parseBool(arg, useBooth.getState().sound);
      if (v === null) return void log('error', 'usage: sound [on|off]');
      useBooth.getState().set({ sound: v });
      log('ok', `sound ${v ? 'on' : 'off'}`);
    },
  },
  {
    name: 'polaroid',
    usage: POLAROID_USAGE,
    help: 'card colour and handwritten caption of Polaroids (no caption writes the date)',
    choices: () => ['frame', 'caption'],
    run: ([sub, value], rest) => {
      const b = useBooth.getState();
      const a = sub?.toLowerCase();
      if (!a) {
        const caption = b.polaroidCaption ? `"${b.polaroidCaption}"` : `the date (${captionDate()})`;
        log('out', `frame ${b.polaroidFrame}, caption ${caption}. "shoot polaroid" takes one.`);
      } else if (a === 'frame') {
        const frame = oneOf(value, POLAROID_FRAMES, 'frame');
        if (!frame) return;
        b.set({ polaroidFrame: frame });
        log('ok', `polaroid frame ${frame}`);
      } else if (a === 'caption') {
        const text = restOf(rest).replace(/^["']|["']$/g, '').trim().slice(0, CAPTION_MAX);
        b.set({ polaroidCaption: text });
        log('ok', text ? `polaroid caption "${text}"` : 'polaroid caption cleared: prints show the date');
      } else log('error', `usage: polaroid ${POLAROID_USAGE}`);
    },
  },
  {
    name: 'saveall',
    help: 'download every capture in the gallery (a .zip when there are several)',
    run: async () => {
      const n = useBooth.getState().shots.length;
      if (!n) return void log('info', 'nothing to save yet: the gallery is empty');
      await saveAllShots();
      log('ok', n === 1 ? 'saved 1 capture' : `saved ${n} captures as a .zip`);
    },
  },
  {
    name: 'style',
    usage: '<name>',
    help: 'change the render style',
    choices: () => STYLE_IDS,
    run: ([arg]) => {
      if (!arg) {
        const cur = settings().style;
        log('out', STYLE_IDS.map((id) => `${id === cur ? '*' : ' '} ${id.padEnd(8)} ${STYLE_INFO[id]}`).join('\n'));
        return;
      }
      const v = oneOf(arg, STYLE_IDS, 'style');
      if (!v) return;
      update({ style: v });
      log('ok', `style ${v}: ${STYLE_INFO[v]}`);
    },
  },
  {
    name: 'cols',
    usage: `<${COLS_MIN}-${COLS_MAX}>`,
    help: 'characters per row (more = finer detail)',
    run: ([arg]) => {
      const v = num(arg, COLS_MIN, COLS_MAX);
      if (v === null) return void log('out', `cols ${settings().cols}`);
      update({ cols: Math.round(v) });
      log('ok', `cols ${Math.round(v)}`);
    },
  },
  {
    name: 'theme',
    usage: '<green|amber|white|custom>',
    help: 'terminal colour scheme',
    choices: () => THEME_IDS,
    run: ([arg]) => {
      const v = oneOf(arg, THEME_IDS, 'theme');
      if (!v) return;
      update({ theme: v });
      log('ok', `theme ${v}`);
    },
  },
  {
    name: 'color',
    usage: '<#rrggbb>',
    help: 'custom phosphor colour (switches the theme to custom)',
    run: ([arg]) => {
      if (!arg || !/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(arg)) return void log('error', 'usage: color #7cc4ff');
      const hex = arg.startsWith('#') ? arg : `#${arg}`;
      update({ theme: 'custom', customColor: hex.toLowerCase() });
      log('ok', `colour ${hex.toLowerCase()}`);
    },
  },
  {
    name: 'crt',
    usage: '[on|off|0-1]',
    help: 'CRT monitor effect, or its strength',
    choices: () => BOOL,
    run: ([arg]) => {
      const n = num(arg, 0, 1);
      if (n !== null) {
        update({ crt: { enabled: n > 0, intensity: n } });
        return void log('ok', `crt intensity ${n}`);
      }
      const v = parseBool(arg, settings().crt.enabled);
      if (v === null) return void log('error', 'usage: crt [on|off|0-1]');
      update({ crt: { enabled: v } });
      log('ok', `crt ${v ? 'on' : 'off'}`);
    },
  },
  boolCommand('invert', 'swap dark and light', (s) => s.invert, (v) => ({ invert: v })),
  boolCommand('mirror', 'flip horizontally', (s) => s.mirror, (v) => ({ mirror: v })),
  boolCommand('tint', 'colour mono styles with the source colours', (s) => s.tint, (v) => ({ tint: v })),
  {
    name: 'fit',
    usage: '<cover|contain>',
    help: 'crop to fill the frame or show it all',
    choices: () => FITS,
    run: ([arg]) => {
      const v = oneOf(arg, FITS, 'fit');
      if (v) {
        update({ fit: v });
        log('ok', `fit ${v}`);
      }
    },
  },
  {
    name: 'aspect',
    usage: '<original|9:16|4:5|1:1|16:9>',
    help: 'output frame shape (9:16 for reels and shorts)',
    choices: () => ASPECTS,
    run: ([arg]) => {
      const v = oneOf(arg, ASPECTS, 'aspect');
      if (v) {
        update({ aspect: v });
        log('ok', `aspect ${v}`);
      }
    },
  },
  {
    name: 'ramp',
    usage: '<preset|"chars">',
    help: `characters from dark to light; presets: ${Object.keys(RAMP_PRESETS).join(', ')}`,
    choices: () => Object.keys(RAMP_PRESETS),
    run: (_args, rest) => {
      const raw = rest.replace(/^["']|["']$/g, '');
      if (!raw) return void log('out', `ramp "${settings().ramp}"`);
      const ramp = RAMP_PRESETS[raw.toLowerCase()] ?? raw;
      if ([...ramp].length < 2) return void log('error', 'a ramp needs at least 2 characters');
      update({ ramp });
      log('ok', `ramp "${ramp}"`);
    },
  },
  {
    name: 'bg',
    usage: '<keep|dim|blank|rain|code|style>',
    help: 'what to do with the background behind people (AI)',
    choices: () => BG_MODES,
    run: ([arg]) => {
      const v = oneOf(arg, BG_MODES, 'background mode');
      if (!v) return;
      update({ ai: { enabled: true, bg: v } });
      log('ok', `background ${v}${v === 'keep' ? '' : ' (person segmentation on)'}`);
    },
  },
  boolCommand('hud', 'label detected objects and faces (AI)', (s) => s.ai.hud, (v) => ({ ai: { hud: v, ...(v ? { enabled: true } : {}) } })),
  boolCommand('faces', 'sharpen faces with extra contrast (AI)', (s) => s.ai.faceBoost, (v) => ({ ai: { faceBoost: v } })),
  boolCommand('ai', 'on-device vision models', (s) => s.ai.enabled, (v) => ({ ai: { enabled: v } })),
  boolCommand('autostyle', 'pick the suggested style on import', (s) => s.ai.autoStyle, (v) => ({ ai: { autoStyle: v } })),
  boolCommand('hd', 'larger, more accurate segmentation model', (s) => s.ai.hd, (v) => ({ ai: { hd: v } })),
  {
    name: 'reveal',
    usage: '<none|wipe|dissolve|decode|glitch> [seconds]',
    help: 'transition from the original to the terminal look',
    choices: () => REVEAL_MODES,
    run: ([arg, secs]) => {
      const v = oneOf(arg, REVEAL_MODES, 'reveal');
      if (!v) return;
      const d = num(secs, 0.2, 20);
      update({ reveal: { mode: v, ...(d !== null ? { duration: d } : {}) } });
      controller.replay();
      log('ok', `reveal ${v}${d !== null ? ` over ${d}s` : ''}`);
    },
  },
  {
    name: 'text',
    usage: '[message]',
    help: 'typed caption overlay (empty clears it)',
    run: (_args, rest) => {
      const text = rest.replace(/^["']|["']$/g, '').slice(0, 200);
      update({ overlay: { text } });
      controller.replay();
      log('ok', text ? `caption "${text}"` : 'caption cleared');
    },
  },
  {
    name: 'textpos',
    usage: '<top|center|bottom>',
    help: 'caption position',
    choices: () => OVERLAY_POSITIONS,
    run: ([arg]) => {
      const v = oneOf(arg, OVERLAY_POSITIONS, 'position');
      if (v) {
        update({ overlay: { position: v } });
        log('ok', `caption ${v}`);
      }
    },
  },
  boolCommand('audio', 'pulse and glitch with the sound (video audio or microphone)', (s) => s.audio.reactive, (v) => ({ audio: { reactive: v } })),
  boolCommand('stats', 'show fps and timings', (s) => s.showStats, (v) => ({ showStats: v })),
  {
    name: 'compare',
    usage: '[on|off]',
    help: 'before/after slider',
    choices: () => BOOL,
    run: ([arg]) => {
      const cur = useApp.getState().compare >= 0;
      const v = parseBool(arg, cur);
      if (v === null) return void log('error', 'usage: compare [on|off]');
      useApp.getState().set({ compare: v ? 0.5 : -1 });
      log('ok', `compare ${v ? 'on (drag the divider)' : 'off'}`);
    },
  },
  {
    name: 'export',
    usage: `<${EXPORTS.join('|')}>`,
    help: 'save the result',
    choices: () => EXPORTS,
    run: ([arg]) => {
      const v = oneOf(arg, EXPORTS, 'export format');
      if (v) return runExport(v);
    },
  },
  { name: 'copy', help: 'copy the current frame as text', run: () => copyText() },
  {
    name: 'cancel',
    help: 'stop the running export (live recordings are saved)',
    run: () => {
      const job = useApp.getState().job;
      if (!job?.cancel) return void log('info', 'no export is running');
      job.cancel();
    },
  },
  { name: 'open', help: 'choose an image or video file', run: () => commandHooks.openFile() },
  { name: 'sample', help: 'load the built-in demo picture', run: () => controller.openSample() },
  {
    name: 'webcam',
    usage: '[camera number]',
    help: 'live camera input',
    run: async ([arg]) => {
      const cams = useApp.getState().cameras;
      const i = num(arg, 1, 99);
      await controller.openWebcam(i !== null ? cams[Math.round(i) - 1]?.id : undefined);
      const list = useApp.getState().cameras;
      if (list.length > 1) log('info', `cameras: ${list.map((c, k) => `${k + 1}) ${c.label}`).join('  ')}`);
    },
  },
  { name: 'close', help: 'close the current media', run: () => controller.closeMedia() },
  { name: 'play', help: 'play video / unfreeze webcam', run: () => controller.play() },
  { name: 'pause', help: 'pause video / freeze webcam', run: () => controller.pause() },
  { name: 'replay', help: 'restart effects and the clip', run: () => controller.replay() },
  {
    name: 'seek',
    usage: '<seconds>',
    help: 'jump to a time in the video',
    run: ([arg]) => {
      const t = num(arg, 0, 1e6);
      if (t === null) return void log('error', 'usage: seek 12.5');
      controller.seek(t);
    },
  },
  {
    name: 'trim',
    usage: '<start> <end>',
    help: 'export and loop only part of the video',
    run: ([a, b]) => {
      const m = useApp.getState().media;
      if (m?.kind !== 'video') return void log('error', 'trim works with videos');
      const s = num(a, 0, m.duration);
      const e = num(b, 0, m.duration);
      if (s === null || e === null || e - s < 0.1) return void log('error', `usage: trim <start> <end> within 0-${m.duration.toFixed(1)}`);
      useApp.getState().set({ trim: [s, e] });
      log('ok', `trim ${s.toFixed(2)}s to ${e.toFixed(2)}s`);
    },
  },
  {
    name: 'loop',
    usage: '[on|off]',
    help: 'loop the video',
    choices: () => BOOL,
    run: ([arg]) => {
      const v = parseBool(arg, useApp.getState().loop);
      if (v === null) return void log('error', 'usage: loop [on|off]');
      useApp.getState().set({ loop: v });
      log('ok', `loop ${v ? 'on' : 'off'}`);
    },
  },
  {
    name: 'mute',
    usage: '[on|off]',
    help: 'video sound',
    choices: () => BOOL,
    run: ([arg]) => {
      const v = parseBool(arg, useApp.getState().muted);
      if (v === null) return void log('error', 'usage: mute [on|off]');
      useApp.getState().set({ muted: v });
      log('ok', v ? 'muted' : 'sound on');
    },
  },
  {
    name: 'preset',
    usage: '<list|load|save|delete> [name]',
    help: 'built-in and saved looks',
    choices: () => ['list', 'load', 'save', 'delete'],
    run: ([action, ...nameParts]) => {
      const st = useSettings.getState();
      const name = nameParts.join(' ').trim();
      const a = action?.toLowerCase() ?? 'list';
      if (a === 'list') {
        const user = Object.keys(st.presets);
        log('out', `built-in: ${Object.keys(BUILTIN_PRESETS).join(', ')}\nsaved: ${user.length ? user.join(', ') : '(none)'}`);
      } else if (a === 'load') {
        if (!name) return void log('error', 'usage: preset load <name>');
        if (st.applyPreset(name)) log('ok', `preset "${name}" applied`);
        else log('error', `no preset "${name}"`);
      } else if (a === 'save') {
        if (!name) return void log('error', 'usage: preset save <name>');
        st.savePreset(name.slice(0, 40));
        log('ok', `saved preset "${name.slice(0, 40)}"`);
      } else if (a === 'delete') {
        if (!st.presets[name]) return void log('error', `no saved preset "${name}"`);
        st.deletePreset(name);
        log('ok', `deleted preset "${name}"`);
      } else if (st.applyPreset([action, ...nameParts].join(' '))) {
        log('ok', `preset "${[action, ...nameParts].join(' ')}" applied`);
      } else log('error', 'usage: preset <list|load|save|delete> [name]');
    },
  },
  {
    name: 'reset',
    help: 'restore default settings',
    run: () => {
      useSettings.getState().reset();
      log('ok', 'settings reset to defaults');
    },
  },
  { name: 'share', help: 'copy a link that opens the app with the current look', run: () => copyShareLink() },
  { name: 'analyze', help: 'run the scene understanding again', run: () => void controller.analyze(false) },
  { name: 'clear', help: 'clear the console', run: () => useApp.getState().clearLog() },
];

const ALIASES: Record<string, string> = {
  '?': 'help',
  cls: 'clear',
  load: 'open',
  cam: 'webcam',
  camera: 'webcam',
  save: 'export',
  snap: 'shoot',
  zip: 'saveall',
  analyse: 'analyze',
  colour: 'color',
  columns: 'cols',
  caption: 'text',
  stop: 'cancel',
};

export function findCommand(name: string): Command | undefined {
  const n = name.toLowerCase();
  return COMMANDS.find((c) => c.name === (ALIASES[n] ?? n));
}

/** Parse and run one console line. */
export async function runCommand(line: string): Promise<void> {
  const trimmed = line.trim();
  if (!trimmed) return;
  log('cmd', trimmed);
  const [name, ...args] = tokenize(trimmed);
  const cmd = findCommand(name);
  if (!cmd) {
    const close = COMMANDS.filter((c) => c.name.startsWith(name.toLowerCase().slice(0, 2))).map((c) => c.name);
    log('error', `unknown command "${name}".${close.length ? ` Did you mean: ${close.join(', ')}?` : ''} Type "help".`);
    return;
  }
  const rest = restOf(trimmed);
  try {
    await cmd.run(args, rest);
  } catch (err) {
    log('error', String((err as Error)?.message ?? err));
  }
}

/** Tab completion: returns the completed line, or the same line plus candidates when ambiguous. */
export function complete(line: string): Completion {
  return completeLine(
    line,
    COMMANDS.map((c) => c.name),
    (name) => findCommand(name)?.choices?.() ?? [],
  );
}
