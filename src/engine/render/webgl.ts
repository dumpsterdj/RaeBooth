import type { Grid } from '../grid';
import { BASE_GLYPHS } from '../styles';
import { atlasCellHeight, GlyphAtlas } from './atlas';
import { CRT_FS, FULLSCREEN_VS, GRID_FS } from './shaders';
import { crtUniforms, gridUsesSource, type GridRenderer, type RenderOptions, type SourceImage } from './types';

type Uniforms = Record<string, WebGLUniformLocation | null>;

const GRID_UNIFORMS = [
  'uGlyph',
  'uFg',
  'uBg',
  'uFlags',
  'uAtlas',
  'uSource',
  'uGrid',
  'uCanvas',
  'uCell',
  'uPerRow',
  'uAtlasSize',
  'uThemeBg',
  'uAccent',
  'uSrcXform',
  'uHasSource',
  'uSplit',
];
const CRT_UNIFORMS = ['uScene', 'uRes', 'uTime', 'uScan', 'uGlow', 'uCurve', 'uAberr', 'uVig', 'uNoise', 'uFlicker', 'uBezel'];

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('createShader failed');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader compile failed: ${log}`);
  }
  return sh;
}

function link(gl: WebGL2RenderingContext, fs: string): WebGLProgram {
  const p = gl.createProgram();
  if (!p) throw new Error('createProgram failed');
  const v = compile(gl, gl.VERTEX_SHADER, FULLSCREEN_VS);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`Program link failed: ${gl.getProgramInfoLog(p)}`);
  }
  return p;
}

function locations(gl: WebGL2RenderingContext, p: WebGLProgram, names: string[]): Uniforms {
  const out: Uniforms = {};
  for (const n of names) out[n] = gl.getUniformLocation(p, n);
  return out;
}

function texture(gl: WebGL2RenderingContext, filter: number): WebGLTexture {
  const t = gl.createTexture();
  if (!t) throw new Error('createTexture failed');
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

interface Resources {
  gridProg: WebGLProgram;
  crtProg: WebGLProgram;
  gu: Uniforms;
  cu: Uniforms;
  vao: WebGLVertexArrayObject;
  glyph: WebGLTexture;
  fg: WebGLTexture;
  bg: WebGLTexture;
  flags: WebGLTexture;
  atlas: WebGLTexture;
  source: WebGLTexture;
  scene: WebGLTexture;
  fbo: WebGLFramebuffer;
}

export interface WebGLRendererOptions {
  /** Keep the drawing buffer after compositing (needed when the canvas is read back later). */
  preserve?: boolean;
}

export class WebGLRenderer implements GridRenderer {
  readonly kind = 'webgl2' as const;
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  private readonly gl: WebGL2RenderingContext;
  private res: Resources;
  private lost = false;
  private readonly maxTex: number;
  private atlas: GlyphAtlas | null = null;
  private atlasUploaded = -1;
  private atlasCanvas: unknown = null;
  private gridW = 0;
  private gridH = 0;
  private idx = new Uint16Array(0);
  private sceneW = 0;
  private sceneH = 0;
  private srcImage: unknown = null;
  private srcVersion: number | undefined;

  static create(canvas: HTMLCanvasElement | OffscreenCanvas, opts: WebGLRendererOptions = {}): WebGLRenderer | null {
    try {
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: Boolean(opts.preserve),
        powerPreference: 'high-performance',
      }) as WebGL2RenderingContext | null;
      if (!gl) return null;
      return new WebGLRenderer(canvas, gl);
    } catch (err) {
      console.warn('WebGL2 renderer unavailable:', err);
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement | OffscreenCanvas, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.gl = gl;
    this.maxTex = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
    this.res = this.init();
    canvas.addEventListener('webglcontextlost', this.onLost as EventListener);
    canvas.addEventListener('webglcontextrestored', this.onRestored as EventListener);
  }

  private onLost = (e: Event): void => {
    e.preventDefault();
    this.lost = true;
  };

  private onRestored = (): void => {
    this.res = this.init();
    this.atlasUploaded = -1;
    this.atlasCanvas = null;
    this.gridW = 0;
    this.gridH = 0;
    this.sceneW = 0;
    this.sceneH = 0;
    this.srcImage = null;
    this.lost = false;
  };

  private init(): Resources {
    const gl = this.gl;
    const gridProg = link(gl, GRID_FS);
    const crtProg = link(gl, CRT_FS);
    const gu = locations(gl, gridProg, GRID_UNIFORMS);
    const cu = locations(gl, crtProg, CRT_UNIFORMS);
    const vao = gl.createVertexArray();
    const fbo = gl.createFramebuffer();
    if (!vao || !fbo) throw new Error('WebGL resource allocation failed');
    const res: Resources = {
      gridProg,
      crtProg,
      gu,
      cu,
      vao,
      fbo,
      glyph: texture(gl, gl.NEAREST),
      fg: texture(gl, gl.NEAREST),
      bg: texture(gl, gl.NEAREST),
      flags: texture(gl, gl.NEAREST),
      atlas: texture(gl, gl.LINEAR),
      source: texture(gl, gl.LINEAR),
      scene: texture(gl, gl.LINEAR),
    };
    gl.bindTexture(gl.TEXTURE_2D, res.source);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.useProgram(gridProg);
    ['uGlyph', 'uFg', 'uBg', 'uFlags', 'uAtlas', 'uSource'].forEach((n, unit) => gl.uniform1i(gu[n], unit));
    gl.useProgram(crtProg);
    gl.uniform1i(cu.uScene, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    return res;
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  private ensureAtlas(grid: Grid): GlyphAtlas {
    const cellH = atlasCellHeight(this.canvas.height / grid.rows);
    const cellW = Math.max(2, Math.round((cellH * (this.canvas.width / grid.cols)) / (this.canvas.height / grid.rows)));
    const a = this.atlas;
    if (a && a.cellH === cellH && Math.abs(a.cellW - cellW) <= 1) return a;
    const next = new GlyphAtlas(cellW, cellH, BASE_GLYPHS, this.maxTex);
    this.atlas = next;
    this.atlasUploaded = -1;
    return next;
  }

  private uploadGrid(grid: Grid): void {
    const gl = this.gl;
    const r = this.res;
    const { cols, rows } = grid;
    const resize = cols !== this.gridW || rows !== this.gridH;
    const put = (tex: WebGLTexture, unit: number, internal: number, format: number, type: number, data: ArrayBufferView) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (resize) gl.texImage2D(gl.TEXTURE_2D, 0, internal, cols, rows, 0, format, type, data);
      else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, format, type, data);
    };
    put(r.glyph, 0, gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT, this.idx);
    put(r.fg, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, grid.fg);
    put(r.bg, 2, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, grid.bg);
    put(r.flags, 3, gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, grid.flags);
    this.gridW = cols;
    this.gridH = rows;
  }

  private uploadAtlas(atlas: GlyphAtlas): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.res.atlas);
    if (this.atlasUploaded === atlas.version && this.atlasCanvas === atlas.canvas) return;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
    this.atlasUploaded = atlas.version;
    this.atlasCanvas = atlas.canvas;
  }

  private uploadSource(s: SourceImage): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.res.source);
    if (s.image === this.srcImage && s.version !== undefined && s.version === this.srcVersion) return;
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, s.image);
      this.srcImage = s.image;
      this.srcVersion = s.version;
    } catch (err) {
      // e.g. a video without a decoded frame yet
      console.debug('source upload skipped', err);
    }
  }

  private ensureScene(w: number, h: number): void {
    if (w === this.sceneW && h === this.sceneH) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.res.scene);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.res.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.res.scene, 0);
    this.sceneW = w;
    this.sceneH = h;
  }

  render(grid: Grid, o: RenderOptions): void {
    if (this.lost || this.gl.isContextLost()) return;
    const gl = this.gl;
    const r = this.res;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const atlas = this.ensureAtlas(grid);
    const n = grid.cols * grid.rows;
    if (this.idx.length !== n) this.idx = new Uint16Array(n);
    const glyphs = grid.glyphs;
    for (let i = 0; i < n; i++) this.idx[i] = atlas.indexOf(glyphs[i]);
    this.uploadAtlas(atlas);
    this.uploadGrid(grid);

    const split = o.source && o.split !== undefined && o.split >= 0 ? o.split : -1;
    const hasSource = Boolean(o.source) && (split >= 0 || gridUsesSource(grid));
    if (hasSource && o.source) this.uploadSource(o.source);

    const crt = crtUniforms(o.crt, o.reducedMotion);
    if (crt.on) this.ensureScene(W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, crt.on ? r.fbo : null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(r.gridProg);
    const bindings: [WebGLTexture, number][] = [
      [r.glyph, 0],
      [r.fg, 1],
      [r.bg, 2],
      [r.flags, 3],
      [r.atlas, 4],
    ];
    for (const [tex, unit] of bindings) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    }
    const u = r.gu;
    const { bg, accent } = o.theme;
    gl.uniform2f(u.uGrid, grid.cols, grid.rows);
    gl.uniform2f(u.uCanvas, W, H);
    gl.uniform2f(u.uCell, atlas.cellW, atlas.cellH);
    gl.uniform1f(u.uPerRow, atlas.perRow);
    gl.uniform2f(u.uAtlasSize, atlas.width, atlas.height);
    gl.uniform3f(u.uThemeBg, bg[0] / 255, bg[1] / 255, bg[2] / 255);
    gl.uniform3f(u.uAccent, accent[0] / 255, accent[1] / 255, accent[2] / 255);
    const x = o.source?.xform ?? [1, 1, 0, 0];
    gl.uniform4f(u.uSrcXform, x[0], x[1], x[2], x[3]);
    gl.uniform1i(u.uHasSource, hasSource ? 1 : 0);
    gl.uniform1f(u.uSplit, split);
    gl.bindVertexArray(r.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (crt.on) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.useProgram(r.crtProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, r.scene);
      const c = r.cu;
      gl.uniform2f(c.uRes, W, H);
      gl.uniform1f(c.uTime, o.time);
      gl.uniform1f(c.uScan, crt.scan);
      gl.uniform1f(c.uGlow, crt.glow);
      gl.uniform1f(c.uCurve, crt.curve);
      gl.uniform1f(c.uAberr, crt.aberr);
      gl.uniform1f(c.uVig, crt.vignette);
      gl.uniform1f(c.uNoise, crt.noise);
      gl.uniform1f(c.uFlicker, crt.flicker);
      gl.uniform3f(c.uBezel, bg[0] / 255, bg[1] / 255, bg[2] / 255);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onLost as EventListener);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored as EventListener);
    const gl = this.gl;
    if (!gl.isContextLost()) {
      const r = this.res;
      for (const t of [r.glyph, r.fg, r.bg, r.flags, r.atlas, r.source, r.scene]) gl.deleteTexture(t);
      gl.deleteFramebuffer(r.fbo);
      gl.deleteVertexArray(r.vao);
      gl.deleteProgram(r.gridProg);
      gl.deleteProgram(r.crtProg);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    this.atlas = null;
  }
}
