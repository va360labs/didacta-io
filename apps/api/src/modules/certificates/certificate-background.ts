/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { CERTIFICATE_BACKGROUND_MAX_BYTES } from '@didacta/mod-certificates';
import sharp from 'sharp';
import type { Sharp } from 'sharp';

/**
 * Prepara la imagen de fondo que alguien sube para su certificado.
 *
 * Lo que entra es lo que exporta una herramienta de diseño: un PNG de varios
 * megas, a veces con transparencia, a veces a 300 ppp. Lo que sale es SIEMPRE
 * un JPEG, y por dos razones que se notan:
 *
 *  - pdfkit incrusta un JPEG tal cual. Un PNG lo tiene que descomprimir entero
 *    en cada certificado que se emite: con un A4 a 300 ppp son segundos de CPU
 *    con el proceso parado, alumno a alumno.
 *  - el fondo va dentro de cada PDF emitido. A 2480 px de ancho (unos 210 ppp
 *    en un A4 apaisado) se imprime nítido y el certificado pesa décimas de
 *    mega, no varios megas.
 *
 * Solo PNG, JPEG y WebP. Un SVG no: `sharp` lo dibujaría resolviendo lo que el
 * fichero referencie, y eso es dejar que una subida haga peticiones por
 * nosotros.
 */

/** Lo máximo que se acepta subir (antes de preparar). */
export const CERTIFICATE_BACKGROUND_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

/** A4 apaisado a ~210 ppp. */
const MAX_WIDTH = 2480;
const MAX_HEIGHT = 1754;

/** Por debajo de esto, a página completa se ve pixelado. */
export const CERTIFICATE_BACKGROUND_MIN_WIDTH = 1000;

/** Tope de píxeles de entrada: un A4 a 600 ppp. Lo demás es una bomba. */
const MAX_INPUT_PIXELS = 7016 * 4961;

const ACCEPTED_FORMATS = new Set(['png', 'jpeg', 'webp']);

export type CertificateBackgroundRejection = 'not_an_image' | 'too_small' | 'too_heavy';

export class CertificateBackgroundRejectedError extends Error {
  constructor(readonly reason: CertificateBackgroundRejection) {
    super(`Imagen de fondo rechazada: ${reason}`);
    this.name = 'CertificateBackgroundRejectedError';
  }
}

export async function prepareCertificateBackground(input: Buffer): Promise<Buffer> {
  let image: Sharp;
  let width: number;
  try {
    image = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
    const meta = await image.metadata();
    if (!meta.format || !ACCEPTED_FORMATS.has(meta.format) || !meta.width || !meta.height) {
      throw new CertificateBackgroundRejectedError('not_an_image');
    }
    // Una foto de móvil viene «tumbada» y con la orientación en EXIF: el ancho
    // que cuenta es el que tendrá una vez girada.
    width = (meta.orientation ?? 1) >= 5 ? meta.height : meta.width;
  } catch (err) {
    if (err instanceof CertificateBackgroundRejectedError) throw err;
    throw new CertificateBackgroundRejectedError('not_an_image');
  }
  if (width < CERTIFICATE_BACKGROUND_MIN_WIDTH) {
    throw new CertificateBackgroundRejectedError('too_small');
  }

  const encode = async (quality: number): Promise<Buffer> => {
    try {
      return await image
        .clone()
        .rotate() // según EXIF
        .resize({ width: MAX_WIDTH, height: MAX_HEIGHT, fit: 'inside', withoutEnlargement: true })
        // La transparencia, sobre blanco: es el papel.
        .flatten({ background: '#ffffff' })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
    } catch {
      // La cabecera decía que era una imagen; los píxeles, no.
      throw new CertificateBackgroundRejectedError('not_an_image');
    }
  };

  // Casi todo cabe a la primera. Una foto con mucho grano puede pasarse: se
  // baja la calidad una vez antes de rendirse.
  for (const quality of [88, 74]) {
    const jpeg = await encode(quality);
    if (jpeg.length <= CERTIFICATE_BACKGROUND_MAX_BYTES) return jpeg;
  }
  throw new CertificateBackgroundRejectedError('too_heavy');
}
