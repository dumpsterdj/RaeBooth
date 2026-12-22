import { EXPORT_KINDS, copyText, runExport, type ExportKind } from '../../app/exporter';
import { useBooth } from '../../state/booth';
import { useApp, useExportOptions, type AnsiExportMode, type ExportOptions } from '../../state/store';
import { Hint, Section, Segmented, Select, Slider, Toggle } from '../controls';
import { Icon, type IconName } from '../icons';

const ANSI_MODES: readonly AnsiExportMode[] = ['truecolor', '256', 'mono'];
const VIDEO_FORMATS: readonly ExportOptions['videoFormat'][] = ['mp4', 'webm'];
const PLAYER_LANGS: readonly ExportOptions['playerLang'][] = ['node', 'python'];

const EXPORT_ICON: Record<ExportKind, IconName> = {
  png: 'photo',
  txt: 'terminal',
  html: 'monitor',
  ans: 'palette',
  video: 'video',
  gif: 'gif',
  player: 'play',
};

function useOptions() {
  const o = useExportOptions((s) => s.options);
  const set = useExportOptions((s) => s.setOptions);
  return [o, set] as const;
}

export function ExportPanel() {
  const [o, set] = useOptions();
  const media = useApp((s) => s.media);
  const job = useApp((s) => s.job);
  const capturing = useBooth((s) => s.busy);
  const disabled = !media || Boolean(job) || capturing;
  const kind = media?.kind;
  const desc = (id: ExportKind, hint: string) => {
    if (id === 'video' && kind === 'image') return `${o.clipSeconds}s clip of the animated look`;
    if (id === 'video' && kind === 'webcam') return 'records the live view until you press Stop';
    if (id === 'gif' && kind === 'webcam') return `records up to ${o.gifSeconds}s of the live view`;
    if (id === 'player' && kind === 'webcam') return 'records frames into a terminal script';
    return hint;
  };

  return (
    <>
      <Section title="Save as" id="export-kinds" collapsible={false}>
        <div className="export-grid" data-testid="exports">
          {EXPORT_KINDS.map((k) => (
            <button key={k.id} className="export-btn" disabled={disabled} onClick={() => void runExport(k.id)} data-export={k.id}>
              <span className="export-icon">
                <Icon name={EXPORT_ICON[k.id]} size={18} />
              </span>
              <span className="name">{k.label}</span>
              <span className="desc">{desc(k.id, k.hint)}</span>
            </button>
          ))}
          <button className="export-btn" disabled={!media} onClick={() => void copyText()} data-export="copy">
            <span className="export-icon">
              <Icon name="copy" size={18} />
            </span>
            <span className="name">Copy text</span>
            <span className="desc">current frame to the clipboard</span>
          </button>
        </div>
        <Hint>
          {media
            ? 'Downloads go straight to your computer. Pictures taken with the shutter collect in the gallery instead.'
            : 'Start the camera or open a picture, a video or the sample first.'}
        </Hint>
      </Section>

      <Section title="Image and text" id="export-image" defaultOpen={false}>
        <Select label="PNG size" value={o.pngLong} options={[1080, 1920, 2560, 3840]} labels={(v) => `${v}px long side`} onChange={(v) => set({ pngLong: v })} />
        <Segmented label="ANSI colour" value={o.ansi} options={ANSI_MODES} labels={{ truecolor: '24-bit', '256': '256', mono: 'None' }} onChange={(v) => set({ ansi: v })} />
      </Section>

      <Section title="Video" id="export-video" defaultOpen={false}>
        <Segmented label="Format" value={o.videoFormat} options={VIDEO_FORMATS} labels={{ mp4: 'MP4', webm: 'WebM' }} onChange={(v) => set({ videoFormat: v })} />
        <Select label="Size" value={o.videoLong} options={[720, 1080, 1440, 2160]} labels={(v) => `${v}px long side`} onChange={(v) => set({ videoLong: v })} />
        <Toggle label="Keep the sound" checked={o.keepAudio} onChange={(v) => set({ keepAudio: v })} />
        <Slider label="Picture clip length" value={o.clipSeconds} min={2} max={20} step={1} onChange={(v) => set({ clipSeconds: v })} format={(v) => `${v}s`} />
        <Hint>Video files keep their length (or the trimmed part). Pictures become a short clip so reveals and effects play.</Hint>
      </Section>

      <Section title="GIF" id="export-gif" defaultOpen={false}>
        <Select label="Width" value={o.gifLong} options={[320, 480, 640, 800]} labels={(v) => `${v}px long side`} onChange={(v) => set({ gifLong: v })} />
        <Slider label="Frame rate" value={o.gifFps} min={5} max={25} step={1} onChange={(v) => set({ gifFps: v })} format={(v) => `${v} fps`} />
        <Slider label="Max length" value={o.gifSeconds} min={1} max={20} step={1} onChange={(v) => set({ gifSeconds: v })} format={(v) => `${v}s`} />
      </Section>

      <Section title="Terminal player" id="export-player" defaultOpen={false}>
        <Segmented label="Language" value={o.playerLang} options={PLAYER_LANGS} labels={{ node: 'Node.js', python: 'Python' }} onChange={(v) => set({ playerLang: v })} />
        <Slider label="Columns" value={o.playerCols} min={40} max={200} step={2} onChange={(v) => set({ playerCols: v })} />
        <Slider label="Frame rate" value={o.playerFps} min={5} max={30} step={1} onChange={(v) => set({ playerFps: v })} format={(v) => `${v} fps`} />
        <Toggle label="Colour" checked={o.playerColor} onChange={(v) => set({ playerColor: v })} />
        <Hint>
          Downloads a self-contained script that plays the animation inside a real terminal (Ctrl+C quits). Run it with{' '}
          <code>{o.playerLang === 'node' ? 'node file.play.mjs' : 'python file.play.py'}</code>.
        </Hint>
      </Section>
    </>
  );
}
