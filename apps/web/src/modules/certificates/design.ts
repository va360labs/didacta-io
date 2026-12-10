/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

/**
 * El diseño de un certificado, visto desde el editor.
 *
 * Es el espejo de `modules/certificates/src/design.ts` (la web no importa de
 * los módulos del servidor). Lo que MANDA es aquel: la API valida con él y
 * rechaza lo que no entienda. Aquí están las mismas listas para pintar las
 * opciones y la misma cuenta de márgenes para avisar antes de enviar.
 */

export const CERTIFICATE_FONTS = ['modern', 'classic', 'elegant', 'geometric', 'script'] as const;
export type CertificateFont = (typeof CERTIFICATE_FONTS)[number];

export const CERTIFICATE_FRAMES = ['classic', 'simple', 'corners', 'none'] as const;
export type CertificateFrame = (typeof CERTIFICATE_FRAMES)[number];

export const CERTIFICATE_ALIGNS = ['left', 'center', 'right'] as const;
export type CertificateAlign = (typeof CERTIFICATE_ALIGNS)[number];

export const CERTIFICATE_MARGIN_SIDES = ['top', 'right', 'bottom', 'left'] as const;
export type CertificateMarginSide = (typeof CERTIFICATE_MARGIN_SIDES)[number];
export type CertificateMargins = Record<CertificateMarginSide, number>;

export interface CertificateDesign {
  font: CertificateFont;
  frame: CertificateFrame;
  align: CertificateAlign;
  /** Márgenes del contenido, en milímetros desde cada borde de la página. */
  margins: CertificateMargins;
  /** Color del texto (`#RRGGBB`); `null` = la tinta oscura por defecto. */
  textColor: string | null;
  showLogo: boolean;
  showTitle: boolean;
  /** Título y subtítulo propios; `null` = los del idioma de cada alumno. */
  title: string | null;
  subtitle: string | null;
  /** Clave del fondo que devuelve la subida; `null` = sin fondo. */
  backgroundKey: string | null;
}

/** A4 apaisado, en milímetros. */
export const CERTIFICATE_PAGE_MM = { width: 297, height: 210 } as const;

/** Lo mínimo que tiene que quedar para el contenido. */
export const CERTIFICATE_MIN_CONTENT_MM = { width: 120, height: 110 } as const;

export const CERTIFICATE_TITLE_MAX = 40;
export const CERTIFICATE_SUBTITLE_MAX = 80;

/** Lo máximo que se puede subir como fondo. */
export const CERTIFICATE_BACKGROUND_MAX_BYTES = 10 * 1024 * 1024;
export const CERTIFICATE_BACKGROUND_ACCEPT = 'image/png,image/jpeg,image/webp';

export function defaultCertificateDesign(): CertificateDesign {
  return {
    font: 'modern',
    frame: 'classic',
    align: 'center',
    margins: { top: 23, right: 32, bottom: 26, left: 32 },
    textColor: null,
    showLogo: true,
    showTitle: true,
    title: null,
    subtitle: null,
    backgroundKey: null,
  };
}

/** Lo que cabe como margen de un lado, dado el de enfrente. */
export function maxCertificateMargin(side: CertificateMarginSide, margins: CertificateMargins) {
  return side === 'left' || side === 'right'
    ? CERTIFICATE_PAGE_MM.width -
        CERTIFICATE_MIN_CONTENT_MM.width -
        margins[side === 'left' ? 'right' : 'left']
    : CERTIFICATE_PAGE_MM.height -
        CERTIFICATE_MIN_CONTENT_MM.height -
        margins[side === 'top' ? 'bottom' : 'top'];
}

/**
 * ¿Son unos márgenes que la API va a aceptar? Enteros, no negativos, y que
 * dejen sitio al contenido en los dos ejes.
 */
export function certificateMarginsAreValid(margins: CertificateMargins): boolean {
  const sides = CERTIFICATE_MARGIN_SIDES.map((side) => margins[side]);
  if (!sides.every((mm) => Number.isInteger(mm) && mm >= 0)) return false;
  return (
    CERTIFICATE_PAGE_MM.width - margins.left - margins.right >= CERTIFICATE_MIN_CONTENT_MM.width &&
    CERTIFICATE_PAGE_MM.height - margins.top - margins.bottom >= CERTIFICATE_MIN_CONTENT_MM.height
  );
}

/** Lo que escribe alguien en un campo de milímetros → un entero ≥ 0. */
export function parseCertificateMargin(raw: string): number {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
