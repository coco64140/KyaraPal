import fs from 'node:fs/promises';
import path from 'node:path';
import { nativeImage, net, type NativeImage } from 'electron';

const WIDTH = 460;
/** Width the picture is shrunk to before being enlarged again: the smaller, the blurrier. */
const BLUR_WIDTHS: Record<number, number> = { 1: 7, 2: 22 };
const pictures = new Map<number, NativeImage>();

/** The card as a JPEG: 0 is its back, 1 and 2 are blurred, then the picture itself. Null when there is no picture. */
export async function drawCard(characterId: number, step: number, findUrl: () => Promise<string | undefined>): Promise<Uint8Array<ArrayBuffer> | null> {
  if (step === 0) return new Uint8Array(await fs.readFile(path.join(import.meta.dirname, 'card-back.jpg')));
  let picture = pictures.get(characterId);
  if (!picture) {
    const url = await findUrl();
    const res = url ? await net.fetch(url, { signal: AbortSignal.timeout(10_000) }).catch(() => null) : null;
    if (!res?.ok) return null;
    picture = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()));
    if (picture.isEmpty()) return null;
    pictures.set(characterId, picture);
  }
  const { width, height } = picture.getSize();
  const size = { width: WIDTH, height: Math.round((WIDTH * height) / width), quality: 'best' } as const;
  const blur = BLUR_WIDTHS[step];
  // Shrinking loses the detail for good: the hidden card cannot be read from the file sent.
  const shown = blur ? picture.resize({ width: blur, height: Math.max(1, Math.round((blur * height) / width)), quality: 'best' }) : picture;
  return new Uint8Array(shown.resize(size).toJPEG(90));
}
