export type PlayerLang = 'node' | 'python';

export interface PlayerData {
  /** Each frame is its rows joined by "\n" (may contain ANSI colour codes). */
  frames: string[];
  fps: number;
  cols: number;
  rows: number;
  loop: boolean;
  title: string;
}

const SEP = '\x1e';

async function gzipBase64(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

function safeComment(s: string): string {
  return s.replace(/[\r\n]+/g, ' ').replace(/\*\//g, '* /').slice(0, 120);
}

/** A self-contained script that plays the frames in a terminal (Node 18+ or Python 3.8+, no dependencies). */
export async function buildPlayer(p: PlayerData, lang: PlayerLang): Promise<string> {
  const data = await gzipBase64(p.frames.join(SEP));
  const title = safeComment(p.title);
  if (lang === 'node') {
    return `#!/usr/bin/env node
// ${title} (TerminalBasedMedia terminal player)
// ${p.frames.length} frames, ${p.cols}x${p.rows} characters at ${p.fps} fps.
// Run: node play.mjs   (resize your terminal to at least ${p.cols}x${p.rows}; press Ctrl+C to quit)
import { gunzipSync } from 'node:zlib';

const FPS = ${p.fps};
const LOOP = ${p.loop};
const DATA = '${data}';

const frames = gunzipSync(Buffer.from(DATA, 'base64')).toString('utf8').split('\\x1e');
const out = process.stdout;
let restored = false;
const restore = () => {
  if (restored) return;
  restored = true;
  out.write('\\x1b[0m\\x1b[?25h\\x1b[?1049l');
};
process.on('SIGINT', () => {
  restore();
  process.exit(0);
});
process.on('exit', restore);
out.write('\\x1b[?1049h\\x1b[?25l\\x1b[2J');
let i = 0;
const start = Date.now();
const tick = () => {
  out.write('\\x1b[H' + frames[i]);
  i++;
  if (i >= frames.length) {
    if (!LOOP) {
      restore();
      process.exit(0);
    }
    i = 0;
  }
};
tick();
if (frames.length > 1 || LOOP) {
  let n = 1;
  const loop = () => {
    tick();
    n++;
    setTimeout(loop, Math.max(0, start + (n * 1000) / FPS - Date.now()));
  };
  setTimeout(loop, 1000 / FPS);
}
`;
  }
  return `#!/usr/bin/env python3
# ${title} (TerminalBasedMedia terminal player)
# ${p.frames.length} frames, ${p.cols}x${p.rows} characters at ${p.fps} fps.
# Run: python play.py   (resize your terminal to at least ${p.cols}x${p.rows}; press Ctrl+C to quit)
import base64
import gzip
import os
import sys
import time

FPS = ${p.fps}
LOOP = ${p.loop ? 'True' : 'False'}
DATA = "${data}"


def main():
    frames = gzip.decompress(base64.b64decode(DATA)).decode("utf-8").split("\\x1e")
    if os.name == "nt":
        os.system("")  # enables ANSI escape sequences in the Windows console
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except AttributeError:
        pass
    out = sys.stdout
    out.write("\\x1b[?1049h\\x1b[?25l\\x1b[2J")
    try:
        start = time.perf_counter()
        n = 0
        while True:
            out.write("\\x1b[H" + frames[n % len(frames)])
            out.flush()
            n += 1
            if n >= len(frames) and not LOOP:
                break
            delay = start + n / FPS - time.perf_counter()
            if delay > 0:
                time.sleep(delay)
    except KeyboardInterrupt:
        pass
    finally:
        out.write("\\x1b[0m\\x1b[?25h\\x1b[?1049l")
        out.flush()


if __name__ == "__main__":
    main()
`;
}
