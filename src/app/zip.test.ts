import { describe, expect, it } from 'vitest';
import { crc32, uniqueNames, zipFiles } from './zip';

const bytes = (s: string) => new TextEncoder().encode(s);

/** Reads a stored-only archive back through its central directory. */
function unzip(buf: Uint8Array): { name: string; data: string; crc: number }[] {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const eocd = buf.length - 22;
  expect(v.getUint32(eocd, true)).toBe(0x06054b50);
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = [];
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    expect(v.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    out.push({ name, data: new TextDecoder().decode(buf.subarray(start, start + size)), crc });
    p += 46 + nameLen;
  }
  return out;
}

describe('zip', () => {
  it('computes standard CRC-32 values', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('writes an archive that reads back with matching names, data and checksums', async () => {
    const blob = zipFiles([
      { name: 'photo.png', data: bytes('png data') },
      { name: 'clip — ü.webm', data: bytes('') },
      { name: 'photo.png', data: bytes('second') },
    ]);
    expect(blob.type).toBe('application/zip');
    const files = unzip(new Uint8Array(await blob.arrayBuffer()));
    expect(files.map((f) => f.name)).toEqual(['photo.png', 'clip — ü.webm', 'photo-2.png']);
    expect(files.map((f) => f.data)).toEqual(['png data', '', 'second']);
    expect(files[0].crc).toBe(crc32(bytes('png data')));
  });

  it('keeps names unique without changing extensions', () => {
    expect(uniqueNames(['a.png', 'A.png', 'a.png', 'b', 'b'])).toEqual(['a.png', 'A-2.png', 'a-3.png', 'b', 'b-2']);
  });
});
