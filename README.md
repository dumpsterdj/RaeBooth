# RaeBooth

Turn pictures, videos and your webcam into living terminal art, right in the browser. Inspired by the "Peak
engineering" reel, where a person on screen is redrawn in characters of code.

It works like a photo booth: pick an effect, strike a pose and take photos, Polaroids, 4-shot strips, GIFs or clips.
Keep them in the gallery, then download them one by one or all together as a `.zip`.

Everything happens on your device: there is no server and nothing is uploaded. On-device vision models find people,
faces and objects. The app uses them to suggest a style, keep faces sharp, restyle the background and label what it
sees.

## Quick start

You need Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

Then open <http://localhost:5173> and:

- drop a picture or video on the page, paste one, or press **O** to choose a file;
- press **W** for the webcam;
- or click **Try the sample**.

Then choose an effect from the live previews under the picture and press the round shutter button (or **Enter**).

The first `npm run dev` downloads the vision models (about 23 MB) into `public/models`. In Windows PowerShell, use
`npm.cmd` if `npm` is blocked by the execution policy.

## Features

### Photo booth

| Mode | What you get |
| --- | --- |
| Photo | A PNG of the frame, at the size set in the Export tab |
| Polaroid | A square instant print with a handwritten caption, as a 1200 × 1460 PNG |
| Strip | Four pictures taken one after another, made into a classic vertical booth strip with a caption and the date |
| GIF | An animated GIF of 3, 5 or 10 seconds (up to 20 in the Export tab) |
| Video | An MP4 or WebM clip with the Export tab's settings. From the webcam it records until you press the shutter again (up to 2 minutes). |

- **Shutter:** the round button or **Enter**. With nothing open it starts the camera. During a countdown or a strip it
  cancels, and during a recording it stops and keeps the clip.
- **Self-timer:** off, 3, 5 or 10 seconds (**T**), with a countdown, a flash and a shutter sound you can mute. With the
  webcam, a strip counts down again between pictures so you can change your pose.
- **Polaroid:** a square guide shows what the print will show. The **Caption** button next to the timer sets the
  handwritten caption (today's date when left empty) and the card: white, cream, black or the theme colour. The print
  slides out of the booth and develops; click it to open it, or it tucks itself into the gallery.
- **Effects:** the bar under the picture shows every style as a live preview. Click one or press **1** to **8**.
- **Gallery:** captures collect on the left, newest first. Open one to see it large, go through them with **←** and
  **→**, then download, share (where the browser can share files), copy or delete it (**Del**).
- **Save all** downloads the whole gallery as one `.zip` file. The gallery is kept only while the tab is open, and the
  browser asks before you close it with captures you have not saved.
- **Settings** are in the panel on the right (**I**), in six tabs: Effect, Adjust, Colour, Motion, AI and Export. On
  small screens the panel opens as a sheet over the booth.

### Inputs

- **Pictures:** drag and drop, file picker or clipboard paste.
- **Videos:** any file the browser can play. You get play/pause, scrubbing, frame steps, loop, trim (`trim 2 6`) and
  sound.
- **Webcam:** live and mirrored. `webcam 2` picks another camera.

### Understanding the media (on-device AI)

Google MediaPipe models run in a Web Worker (WebAssembly on the CPU), so rendering stays smooth: in testing, the
webcam ran at 60 fps with the AI on.

| What it finds | What the app does with it |
| --- | --- |
| People (segmentation) | Background: keep, dim, blank, Matrix rain, flowing code or another style. **HD segmentation** is a larger, slower model you can turn on. |
| Faces | Extra contrast on faces so they stay recognisable. |
| Objects | Optional HUD labels drawn with box-drawing characters. |
| Scene (brightness, contrast, colour, detail, palette, how much of the frame is a person) | Suggests a style (shown as **AI pick**) and applies it on import unless auto style is off. |

The console shows a short boot log of what was found, for example `person 64% of frame`, followed by the suggested
style.

### 8 styles (keys 1 to 8)

| Style | Look |
| --- | --- |
| Classic | ASCII brightness ramp, with presets or your own characters |
| Colour | The same characters, each in the source colour |
| Matrix | Digital rain shaped by the picture |
| Code | The picture drawn with flowing source code, like in the reel; paste your own code |
| Binary / hex | 0/1 or hex digits |
| Braille HD | 2x4 braille dots per character, with ordered or diffusion dithering |
| Blocks | Half-block and quadrant characters, in colour |
| Edges | Line art with `/ \ \| -` along outlines, with optional shading |

### Terminal look

- Columns from 20 to 400. Rows follow from the character shape.
- Tone: auto levels, brightness, contrast, gamma, saturation, invert.
- Frame: original, 9:16, 4:5, 1:1 or 16:9, filled (cropped) or shown whole, and a mirror option.
- Phosphor themes: green, amber, white or any colour.
- CRT monitor: scanlines, glow, curvature, colour fringe, vignette, noise and flicker.
- Before/after slider (**C**).

### Reel tools

- **Reveal transitions** from the original to the terminal (or back): wipe, dissolve, decode, glitch. You can set the
  duration and delay.
- **Typed caption** in a terminal label box, at the top, centre or bottom, with a typing speed.
- **Audio reactive:** pulses and glitches with the video's sound or the microphone.

Flashes are limited to 3 per second. When the system asks for reduced motion, flicker and glitches are turned off.

### Exports (Export button or **E**)

| Format | Details |
| --- | --- |
| PNG | 1080 to 3840 px on the long side (**P** saves one straight away) |
| Text | `.txt`, or copy the frame to the clipboard (`copy`) |
| HTML | Coloured, self-contained page |
| ANSI | `.ans` with 24-bit, 256 or no colour. Print it in a terminal with `cat clip.ans` (`type clip.ans` on Windows). |
| Video | MP4 or WebM, 720 to 2160 px, keeping the original sound. A picture becomes a 2 to 20 second animated clip. The webcam is recorded live (up to 2 minutes, with the microphone when audio reactive is on). |
| GIF | 320 to 800 px, 5 to 25 fps, up to 20 seconds, encoded in a worker |
| Terminal player | One file with no dependencies that plays the clip in a real terminal (see below) |

To play a terminal player export, run `node clip.play.mjs` (Node 18+) or `python clip.play.py` (Python 3.8+).
Make the terminal at least as large as the size the app reports, and press Ctrl+C to quit.

### Console

The **Terminal** drawer (in the top bar, or **`**) holds the log and a working command line: **Tab** completes,
**↑/↓** go through history, and `help` lists every command. Press **/** to type a command straight away.

```text
style matrix
cols 200
theme amber
crt 0.6
bg rain
text "PEAK ENGINEERING"
reveal decode 2
aspect 9:16
timer 5
shoot strip
export video
share
```

<details>
<summary>All commands</summary>

| Group | Commands |
| --- | --- |
| Booth | `shoot [photo\|polaroid\|strip\|gif\|video]` (or `snap`), `mode <photo\|polaroid\|strip\|gif\|video>`, `timer <off\|3\|5\|10>`, `sound`, `polaroid [frame <white\|cream\|black\|theme> \| caption [text]]`, `saveall` (or `zip`) |
| Media | `open`, `sample`, `webcam [n]`, `close`, `play`, `pause`, `replay`, `seek <s>`, `trim <start> <end>`, `loop`, `mute` |
| Look | `style`, `cols`, `ramp`, `theme`, `color #rrggbb`, `crt [on\|off\|0-1]`, `invert`, `mirror`, `tint`, `fit`, `aspect`, `compare` |
| AI | `ai`, `autostyle`, `bg <keep\|dim\|blank\|rain\|code\|style>`, `faces`, `hud`, `hd`, `analyze` |
| Reel | `reveal <mode> [seconds]`, `text [message]`, `textpos`, `audio` |
| Output | `export <png\|txt\|html\|ans\|video\|gif\|player>`, `copy`, `cancel` |
| Looks | `preset <list\|load\|save\|delete> [name]`, `share`, `reset` |
| Other | `stats`, `clear`, `help [command]` |

On/off commands accept `on` or `off`, or toggle when given nothing.

</details>

### Keyboard shortcuts

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| Enter | Shutter | T | Self-timer |
| Esc | Cancel the countdown, stop a recording, close the terminal | Space | Freeze the camera, or play / pause |
| 1 to 8 | Effect | C | Before/after slider |
| [ and ] | Fewer / more columns | R | Replay reveal and caption |
| , and . | Step one frame | O | Open a file |
| W | Webcam | I | Show or hide the settings |
| E | Export tab | P | Save a PNG |
| M | Mute | L | Loop |
| F | Full screen | `` ` `` | Open or close the terminal |
| / | Type a command | ? | Help |

### Presets and share links

- Built-in presets: **reel**, **matrix**, **retro**, **hd**, **neon** and **blueprint**. You can also save your own;
  they are stored in this browser.
- **Copy link** (Effect tab) or the `share` command copies a link holding the current look. Opening it applies the look
  and turns auto style off, so the next import keeps it.
- The look lives in the part of the URL after `#`, which browsers never send to a server.
- Links carry only the look, never media.
  - Viewing preferences (the fps overlay and HD segmentation) stay with each person.
  - Custom code text longer than 4,000 characters is left out.
- Values from a link are checked like everything else: unknown settings are ignored and numbers are kept in range.

### Install and offline use

The app is a PWA, so you can install it from the browser's address bar. The app itself is cached on the first visit.
The models are cached the first time they load, and after that everything works offline.

## Browser support

The app was developed and tested in Microsoft Edge (Chromium), and Chrome should work the same.

- Rendering uses WebGL2, with a Canvas 2D fallback.
- Video export uses WebCodecs. If the browser cannot encode the chosen format or size, the app says so; try the other
  format or a smaller size.
- Decoding depends on the platform. For example, HEVC `.mov` files from iPhones only open where the system can decode
  them.

## Development

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server (fetches the models first) |
| `npm run build` | Type check and production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run typecheck` / `npm run lint` | TypeScript and oxlint |
| `npm test` | Unit tests (Vitest) |
| `npm run e2e` | Browser tests (Playwright) |
| `npm run assets` | Copy the MediaPipe runtime and download the models into `public/` (skips what is already there) |
| `npm run icons` | Regenerate the PWA icons from `public/logo.svg` |

### Browser tests

The Playwright tests use the installed Microsoft Edge with a fake camera. Set `PW_CHANNEL=chrome` to use Chrome
instead. They cover:

- the sample, commands, picture and video import with the AI models;
- every export format;
- share links;
- the photo booth: a photo, a strip, a Polaroid with its caption and card, the lightbox and the `.zip` download;
- the webcam.

Vite allows only one dev server per project, so the tests reuse a running `npm run dev`. If it is not on port 5173, set
`PW_PORT`. To test the production build:

```powershell
npm.cmd run build
npx.cmd vite preview --port 4173   # in a second terminal
$env:PW_PORT = '4173'; npm.cmd run e2e
```

### Layout

```text
src/
  engine/   framework-free pipeline: sampling, styles, effects, WebGL2/Canvas 2D renderer,
            AI worker and scene analysis, text/ANSI/player/GIF encoders
  app/      controller (media and render loop), photo booth (capture, strip, Polaroid, zip, effect
            previews, sounds), exporters, audio
  sources/  picture, video and webcam sources
  console/  command parser and commands
  state/    validated settings store, booth and layout state, presets, share links
  ui/       React components: booth bar, effect strip, gallery, lightbox, settings panels
e2e/        Playwright tests
scripts/    model download and icon generation
```

## Ideas for later

- **Pose skeleton style:** draw the body as a stick figure of characters using MediaPipe pose landmarks.
- **Text prompts:** describe the look ("green hacker rain, big letters") and map it to settings.
- **Faster AI:** an optional GPU (WebGPU) path for the vision models on machines that support it.
- **More glyph sets and fonts:** emoji, box art, user fonts.
- **More models:** hands, hair and clothes segmentation for richer backgrounds.
- **Smaller player files:** store only the characters that change between frames.
- **Sharing with media:** a gallery or links that include the clip (needs a backend).
- **Mobile:** share target, so you can send a clip from the phone's gallery straight to the app.

## Credits

[MediaPipe](https://ai.google.dev/edge/mediapipe) (Apache-2.0), [Mediabunny](https://mediabunny.dev) (MPL-2.0),
[gifenc](https://github.com/mattdesl/gifenc) (MIT), [JetBrains Mono](https://www.jetbrains.com/lp/mono/) (OFL-1.1),
React and zustand (MIT).
