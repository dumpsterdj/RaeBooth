import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBooth } from '../state/booth';
import { cancelCapture, shoot } from './booth';
import { withFrame } from './exporter';
import { composePolaroid } from './polaroid';
import { composeStrip } from './strip';

vi.mock('./controller', () => ({ controller: { media: { kind: 'image' }, grid: {}, frameAspect: () => 16 / 9 } }));
vi.mock('./exporter', () => ({
  canvasToBlob: vi.fn(),
  download: vi.fn(),
  exportGif: vi.fn(),
  exportVideo: vi.fn(),
  fmtBytes: (n: number) => `${n} B`,
  withFrame: vi.fn(),
}));
vi.mock('./polaroid', () => ({
  POLAROID_WIDTH: 1200,
  captionDate: () => '1 Jan 2025',
  composePolaroid: vi.fn(),
  polaroidColors: () => ({ paper: 'white', ink: 'black' }),
  polaroidLayout: () => ({ image: { w: 1078 } }),
}));
vi.mock('./sfx', () => ({ playBeep: vi.fn(), playEject: vi.fn(), playShutter: vi.fn() }));
vi.mock('./strip', () => ({ composeStrip: vi.fn() }));

const png = () => new Blob(['png'], { type: 'image/png' });

describe('booth capture', () => {
  beforeEach(() => useBooth.setState({ timer: 0, busy: false, countdown: 0, stripShot: 0, shots: [], printing: null }));
  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it('keeps a photo once the shutter has fired, ignoring a late cancel', async () => {
    let finish!: (blob: Blob) => void;
    vi.mocked(withFrame).mockImplementationOnce(() => new Promise((r) => (finish = r)) as never);
    const run = shoot('photo');
    await vi.waitFor(() => expect(withFrame).toHaveBeenCalledOnce());

    expect(cancelCapture()).toBe(false);
    finish(png());
    await run;
    expect(useBooth.getState()).toMatchObject({ busy: false, shots: [expect.objectContaining({ kind: 'photo' })] });
  });

  it('finishes a strip whose pictures are taken, showing it as working rather than cancellable', async () => {
    vi.useFakeTimers();
    const frame = { close: vi.fn() };
    vi.mocked(withFrame).mockResolvedValue(frame as never);
    let finish!: (blob: Blob) => void;
    vi.mocked(composeStrip).mockImplementationOnce(() => new Promise((r) => (finish = r)));
    const run = shoot('strip');
    await vi.advanceTimersByTimeAsync(3 * 700);

    expect(composeStrip).toHaveBeenCalledOnce();
    expect(useBooth.getState()).toMatchObject({ busy: true, stripShot: 0 });
    expect(cancelCapture()).toBe(false);
    finish(png());
    await run;
    expect(useBooth.getState().shots).toMatchObject([{ kind: 'strip' }]);
    expect(frame.close).toHaveBeenCalledTimes(4);
  });

  it('still cancels during the self-timer countdown', async () => {
    vi.useFakeTimers();
    useBooth.setState({ timer: 3 });
    const run = shoot('photo');
    expect(useBooth.getState().countdown).toBe(3);

    expect(cancelCapture()).toBe(true);
    await vi.runAllTimersAsync();
    await run;
    expect(withFrame).not.toHaveBeenCalled();
    expect(useBooth.getState()).toMatchObject({ busy: false, shots: [] });
  });

  it('prints a Polaroid from the middle square, captioned with the date when the caption is blank, and ejects it', async () => {
    const picture = { close: vi.fn() };
    let finish!: (p: typeof picture) => void;
    vi.mocked(withFrame).mockImplementationOnce(() => new Promise((r) => (finish = r)) as never);
    vi.mocked(composePolaroid).mockResolvedValue(png());
    useBooth.setState({ polaroidCaption: '   ' });
    const run = shoot('polaroid');
    await vi.waitFor(() => expect(withFrame).toHaveBeenCalledOnce());

    // Wide enough that the middle square of a 16:9 frame still fills the 1078 px picture.
    expect(vi.mocked(withFrame).mock.calls[0][0]).toBe(Math.ceil((1078 * 16) / 9));
    expect(cancelCapture()).toBe(false);
    finish(picture);
    await run;

    const { shots, printing } = useBooth.getState();
    expect(shots).toMatchObject([{ kind: 'polaroid', name: expect.stringMatching(/-polaroid\.png$/) }]);
    expect(printing).toBe(shots[0].id);
    expect(composePolaroid).toHaveBeenCalledWith(picture, expect.objectContaining({ caption: '1 Jan 2025' }));
    expect(picture.close).toHaveBeenCalledOnce();

    vi.mocked(withFrame).mockResolvedValueOnce(picture as never);
    useBooth.setState({ polaroidCaption: ' Summer ' });
    await shoot('polaroid');
    expect(composePolaroid).toHaveBeenLastCalledWith(picture, expect.objectContaining({ caption: 'Summer' }));
    expect(useBooth.getState().printing).toBe(useBooth.getState().shots[0].id);
  });
});
