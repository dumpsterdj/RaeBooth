export const STYLE_IDS = ['classic', 'color', 'matrix', 'code', 'binary', 'braille', 'blocks', 'edges'] as const;
export type StyleId = (typeof STYLE_IDS)[number];

export const THEME_IDS = ['green', 'amber', 'white', 'custom'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const ASPECTS = ['original', '9:16', '4:5', '1:1', '16:9'] as const;
export type Aspect = (typeof ASPECTS)[number];

export const FITS = ['cover', 'contain'] as const;
export type Fit = (typeof FITS)[number];

export const BG_MODES = ['keep', 'dim', 'blank', 'rain', 'code', 'style'] as const;
export type BgMode = (typeof BG_MODES)[number];

export const REVEAL_MODES = ['none', 'wipe', 'dissolve', 'decode', 'glitch'] as const;
export type RevealMode = (typeof REVEAL_MODES)[number];

export const DITHERS = ['none', 'bayer', 'floyd'] as const;
export type Dither = (typeof DITHERS)[number];

export const OVERLAY_POSITIONS = ['top', 'center', 'bottom'] as const;
export type OverlayPosition = (typeof OVERLAY_POSITIONS)[number];

export const BLOCK_MODES = ['half', 'quad'] as const;
export type BlockMode = (typeof BLOCK_MODES)[number];

export const BINARY_MODES = ['binary', 'hex'] as const;
export type BinaryMode = (typeof BINARY_MODES)[number];

export type RGB = [number, number, number];

export interface CrtSettings {
  enabled: boolean;
  /** Master strength 0..1 applied to every CRT effect. */
  intensity: number;
  scanlines: number;
  glow: number;
  curvature: number;
  aberration: number;
  vignette: number;
  noise: number;
  flicker: number;
}

export interface AiSettings {
  enabled: boolean;
  /** Pick the recommended style automatically when new media is imported. */
  autoStyle: boolean;
  bg: BgMode;
  bgStyle: StyleId;
  faceBoost: boolean;
  hud: boolean;
  /** Use the larger multiclass segmentation model. */
  hd: boolean;
}

export interface RevealSettings {
  mode: RevealMode;
  /** Seconds. */
  duration: number;
  /** Seconds before the transition starts. */
  delay: number;
  /** false: original → terminal, true: terminal → original. */
  reverse: boolean;
}

export interface OverlaySettings {
  text: string;
  position: OverlayPosition;
  /** Typed characters per second; 0 shows the whole text at once. */
  speed: number;
}

export interface AudioSettings {
  reactive: boolean;
  amount: number;
}

export interface Settings {
  style: StyleId;
  cols: number;
  /** Characters ordered from dark to light. */
  ramp: string;
  invert: boolean;
  autoLevels: boolean;
  /** -0.5..0.5 */
  brightness: number;
  /** -0.5..1 */
  contrast: number;
  /** 0.4..2.5, values above 1 brighten mid-tones. */
  gamma: number;
  /** 0..2 for colour styles. */
  saturation: number;
  /** Tint mono styles (matrix, code, binary, braille, edges) with the source colours. */
  tint: boolean;
  theme: ThemeId;
  customColor: string;
  fit: Fit;
  aspect: Aspect;
  mirror: boolean;
  dither: Dither;
  blockMode: BlockMode;
  binaryMode: BinaryMode;
  /** Text used by the code style; empty means the built-in engine source. */
  codeText: string;
  /** Characters per second the code text flows. */
  codeSpeed: number;
  matrixSpeed: number;
  matrixDensity: number;
  edgeThreshold: number;
  edgeFill: boolean;
  crt: CrtSettings;
  ai: AiSettings;
  reveal: RevealSettings;
  overlay: OverlaySettings;
  audio: AudioSettings;
  showStats: boolean;
}

export const RAMP_PRESETS: Record<string, string> = {
  standard: ' .:-=+*#%@',
  detailed: ' .\'`^",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$',
  blocks: ' ░▒▓█',
  minimal: ' .oO@',
  dots: ' ·•●',
  hacker: ' .-+x#%@',
};

export const DEFAULT_SETTINGS: Settings = {
  style: 'code',
  cols: 160,
  ramp: RAMP_PRESETS.standard,
  invert: false,
  autoLevels: true,
  brightness: 0,
  contrast: 0.1,
  gamma: 1,
  saturation: 1.3,
  tint: false,
  theme: 'green',
  customColor: '#7cc4ff',
  fit: 'cover',
  aspect: 'original',
  mirror: false,
  dither: 'bayer',
  blockMode: 'quad',
  binaryMode: 'binary',
  codeText: '',
  codeSpeed: 6,
  matrixSpeed: 1,
  matrixDensity: 0.6,
  edgeThreshold: 0.18,
  edgeFill: true,
  crt: {
    enabled: true,
    intensity: 0.4,
    scanlines: 0.5,
    glow: 0.6,
    curvature: 0.35,
    aberration: 0.3,
    vignette: 0.6,
    noise: 0.25,
    flicker: 0,
  },
  ai: {
    enabled: true,
    autoStyle: true,
    bg: 'keep',
    bgStyle: 'matrix',
    faceBoost: true,
    hud: false,
    hd: false,
  },
  reveal: { mode: 'none', duration: 2, delay: 0.3, reverse: false },
  overlay: { text: '', position: 'bottom', speed: 14 },
  audio: { reactive: false, amount: 0.6 },
  showStats: false,
};

export const COLS_MIN = 20;
export const COLS_MAX = 400;

export interface Box {
  /** Grid coordinates (cells), inclusive start, exclusive end. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Detection extends Box {
  label: string;
  score: number;
}

export interface VisionFrame {
  /** Person probability per cell, or null when segmentation is unavailable. */
  mask: Float32Array | null;
  faces: Detection[];
  objects: Detection[];
}
