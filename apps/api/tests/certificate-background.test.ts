import sharp from 'sharp';
import type { Sharp } from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  CertificateBackgroundRejectedError,
  prepareCertificateBackground,
} from '../src/modules/certificates/certificate-background';

/**
 * La imagen que alguien sube como fondo de su certificado. Lo que se guarda es
 * siempre un JPEG de un tamaño razonable: es lo que hace que emitir un
 * certificado con fondo siga costando milisegundos y que el PDF no pese megas.
 */

function lienzo(width: number, height: number, channels: 3 | 4 = 3) {
  return sharp({
    create: {
      width,
      height,
      channels,
      background: channels === 4 ? { r: 200, g: 30, b: 30, alpha: 0 } : { r: 27, g: 54, b: 93 },
    },
  });
}

/** Ruido determinista: una «foto» que no comprime a nada. */
function ruido(width: number, height: number) {
  const raw = Buffer.alloc(width * height * 3);
  let seed = 0x12345678;
  for (let i = 0; i < raw.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    raw[i] = (seed >> 16) & 0xff;
  }
  return sharp(raw, { raw: { width, height, channels: 3 } });
}

async function rechazo(input: Buffer): Promise<string> {
  try {
    await prepareCertificateBackground(input);
    return 'aceptada';
  } catch (err) {
    if (err instanceof CertificateBackgroundRejectedError) return err.reason;
    throw err;
  }
}

describe('prepareCertificateBackground', () => {
  it.each([
    ['PNG', (s: Sharp) => s.png()],
    ['JPEG', (s: Sharp) => s.jpeg()],
    ['WebP', (s: Sharp) => s.webp()],
  ])('un %s sale convertido en JPEG', async (_formato, encode) => {
    const out = await prepareCertificateBackground(await encode(lienzo(1754, 1240)).toBuffer());
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe('jpeg');
    expect([meta.width, meta.height]).toEqual([1754, 1240]);
  });

  it('lo que exporta una herramienta de diseño a 300 ppp se reduce', async () => {
    const out = await prepareCertificateBackground(await lienzo(3508, 2480).png().toBuffer());
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height]).toEqual([2480, 1753]);
  });

  it('una imagen que ya cabe no se agranda', async () => {
    const out = await prepareCertificateBackground(await lienzo(1200, 800).png().toBuffer());
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height]).toEqual([1200, 800]);
  });

  it('la transparencia queda sobre blanco, que es el papel', async () => {
    const out = await prepareCertificateBackground(await lienzo(1200, 800, 4).png().toBuffer());
    const { data } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    // Primer píxel: blanco (con el margen de error del JPEG).
    expect(data[0]).toBeGreaterThan(250);
    expect(data[1]).toBeGreaterThan(250);
    expect(data[2]).toBeGreaterThan(250);
  });

  it('una foto con mucho grano entra bajando la calidad, sin pasarse del tope', async () => {
    const out = await prepareCertificateBackground(await ruido(2480, 1754).png().toBuffer());
    expect(out.length).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect((await sharp(out).metadata()).format).toBe('jpeg');
  });

  it('una foto tumbada cuenta por el ancho que tendrá una vez girada', async () => {
    // 800 de ancho en el fichero, pero EXIF dice «girar 90°»: quedará a 1600.
    const tumbada = await lienzo(800, 1600).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const meta = await sharp(await prepareCertificateBackground(tumbada)).metadata();
    expect([meta.width, meta.height]).toEqual([1600, 800]);
  });

  it.each([
    ['texto', Buffer.from('esto no es una imagen')],
    ['vacío', Buffer.alloc(0)],
    [
      'un SVG (dibujarlo es resolver lo que referencie)',
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1400"><rect width="2000" height="1400"/></svg>',
      ),
    ],
    ['un PNG truncado', Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')],
  ])('%s → no es una imagen que valga', async (_caso, input) => {
    expect(await rechazo(input)).toBe('not_an_image');
  });

  it('un GIF tampoco (solo PNG, JPG y WebP)', async () => {
    expect(await rechazo(await lienzo(1200, 800).gif().toBuffer())).toBe('not_an_image');
  });

  it('una imagen de 999 px de ancho es demasiado pequeña; con 1000 ya vale', async () => {
    expect(await rechazo(await lienzo(999, 700).png().toBuffer())).toBe('too_small');
    expect(await rechazo(await lienzo(1000, 700).png().toBuffer())).toBe('aceptada');
  });
});
