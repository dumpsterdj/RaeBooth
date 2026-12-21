export const FULLSCREEN_VS = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const GRID_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D uGlyph;
uniform sampler2D uFg;
uniform sampler2D uBg;
uniform usampler2D uFlags;
uniform sampler2D uAtlas;
uniform sampler2D uSource;
uniform vec2 uGrid;
uniform vec2 uCanvas;
uniform vec2 uCell;
uniform float uPerRow;
uniform vec2 uAtlasSize;
uniform vec3 uThemeBg;
uniform vec3 uAccent;
uniform vec4 uSrcXform;
uniform int uHasSource;
uniform float uSplit;
out vec4 outColor;

vec3 sourceAt(vec2 uv) {
  vec2 s = uv * uSrcXform.xy + uSrcXform.zw;
  if (s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0) return uThemeBg;
  return texture(uSource, s).rgb;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y);
  vec2 uv = p / uCanvas;
  if (uHasSource == 1 && uSplit >= 0.0) {
    float d = abs(uv.x - uSplit) * uCanvas.x;
    if (d < 1.5) { outColor = vec4(uAccent, 1.0); return; }
    if (uv.x < uSplit) { outColor = vec4(sourceAt(uv), 1.0); return; }
  }
  vec2 cf = uv * uGrid;
  ivec2 cell = clamp(ivec2(floor(cf)), ivec2(0), ivec2(uGrid) - 1);
  uint flags = texelFetch(uFlags, cell, 0).r;
  if ((flags & 1u) != 0u && uHasSource == 1) {
    outColor = vec4(sourceAt(uv), 1.0);
    return;
  }
  vec4 bg = texelFetch(uBg, cell, 0);
  vec3 base = mix(uThemeBg, bg.rgb, bg.a);
  uint g = texelFetch(uGlyph, cell, 0).r;
  vec4 fg = texelFetch(uFg, cell, 0);
  float gi = float(g);
  vec2 slot = vec2(mod(gi, uPerRow), floor(gi / uPerRow));
  vec2 local = clamp(fract(cf) * uCell, vec2(0.5), uCell - 0.5);
  float cov = texture(uAtlas, (slot * uCell + local) / uAtlasSize).r;
  outColor = vec4(mix(base, fg.rgb, cov * fg.a), 1.0);
}`;

export const CRT_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform vec2 uRes;
uniform float uTime;
uniform float uScan;
uniform float uGlow;
uniform float uCurve;
uniform float uAberr;
uniform float uVig;
uniform float uNoise;
uniform float uFlicker;
uniform vec3 uBezel;
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  if (uCurve > 0.0) {
    vec2 c = uv * 2.0 - 1.0;
    c += c * (c.yx * c.yx) * (0.16 * uCurve);
    uv = c * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) {
      outColor = vec4(uBezel * 0.6, 1.0);
      return;
    }
  }
  vec2 dir = uv - 0.5;
  float ab = uAberr * 0.005;
  vec3 col = vec3(
    texture(uScene, uv + dir * ab).r,
    texture(uScene, uv).g,
    texture(uScene, uv - dir * ab).b
  );
  if (uGlow > 0.0) {
    vec2 px = 1.0 / uRes;
    float r = max(1.5, uRes.y / 360.0);
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 0.5235988 + 0.26;
      vec2 d = vec2(cos(a), sin(a)) * px * r;
      acc += texture(uScene, uv + d * 2.0).rgb;
      acc += texture(uScene, uv + d * 5.0).rgb * 0.6;
    }
    col += (acc / 19.2) * uGlow * 0.85;
  }
  if (uScan > 0.0) {
    float period = max(2.0, uRes.y / 380.0);
    float s = sin(gl_FragCoord.y * 3.14159265 / period);
    col *= mix(1.0, 0.62 + 0.38 * s * s, uScan);
  }
  if (uVig > 0.0) {
    float v = clamp(1.0 - dot(dir, dir) * 2.2 * uVig, 0.0, 1.0);
    col *= v;
  }
  if (uNoise > 0.0) {
    col += (hash(gl_FragCoord.xy + fract(uTime * 7.13) * 97.0) - 0.5) * 0.09 * uNoise;
  }
  if (uFlicker > 0.0) {
    col *= 1.0 - uFlicker * 0.05 * (0.5 + 0.5 * sin(uTime * 13.823));
  }
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
