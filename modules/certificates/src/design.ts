/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { z } from 'zod';

/**
 * El DISEÑO de un certificado: lo que el aula puede cambiar de cómo se ve, sin
 * tocar lo que el certificado dice (alumno, curso, fecha, número y el pie de
 * verificación salen siempre, con cualquier diseño).
 *
 * Son cuatro cosas, las que pedía quien se encontró el certificado «demasiado
 * básico»:
 *
 *  - `backgroundKey`  una imagen propia a página completa: la «plantilla» que
 *                     el aula diseña fuera (Canva, Figma…) y sobre la que
 *                     Didacta escribe los datos.
 *  - `font`           la tipografía, como juego ya combinado (no una fuente
 *                     suelta por elemento: así cualquier elección queda bien).
 *  - `frame`          el marco.
 *  - `align`, `margins`, `showLogo`, `showTitle`, `title`, `subtitle`
 *                     la distribución: dónde cae el bloque de texto y qué
 *                     piezas de la cabecera se pintan. Con un fondo propio, los
 *                     márgenes son lo que evita que el texto pise el dibujo.
 *
 * Se guarda como JSON en la plantilla y, congelado, en cada certificado
 * emitido: un certificado se tiene que poder volver a dibujar igual aunque la
 * plantilla cambie después.
 */

export const CERTIFICATE_FONTS = ['modern', 'classic', 'elegant', 'geometric', 'script'] as const;
export type CertificateFont = (typeof CERTIFICATE_FONTS)[number];

export const CERTIFICATE_FRAMES = ['classic', 'simple', 'corners', 'none'] as const;
export type CertificateFrame = (typeof CERTIFICATE_FRAMES)[number];

export const CERTIFICATE_ALIGNS = ['center', 'left', 'right'] as const;
export type CertificateAlign = (typeof CERTIFICATE_ALIGNS)[number];

/** A4 apaisado, en milímetros: la unidad en la que se piden los márgenes. */
export const CERTIFICATE_PAGE_MM = { width: 297, height: 210 } as const;

/**
 * Lo mínimo que tiene que quedar para el contenido. Por debajo, ni encogiendo
 * la letra cabe un certificado legible; el formulario y la API lo rechazan.
 */
export const CERTIFICATE_MIN_CONTENT_MM = { width: 120, height: 110 } as const;

export interface CertificateMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface CertificateDesign {
  font: CertificateFont;
  frame: CertificateFrame;
  align: CertificateAlign;
  /** Márgenes del contenido, en milímetros desde cada borde de la página. */
  margins: CertificateMargins;
  /** Color del texto (`#RRGGBB`); `null` = la tinta oscura de siempre. */
  textColor: string | null;
  /** Logo (o nombre del aula) en la cabecera. */
  showLogo: boolean;
  /** Título grande («CERTIFICADO · DE FINALIZACIÓN»). */
  showTitle: boolean;
  /** Título y subtítulo propios; `null` = los del idioma del alumno. */
  title: string | null;
  subtitle: string | null;
  /** Clave en storage de la imagen de fondo; `null` = sin fondo. */
  backgroundKey: string | null;
}

/**
 * El diseño de siempre. Una plantilla que no ha tocado nada (o un certificado
 * emitido antes de que existiera el diseño) se dibuja con esto.
 */
export const DEFAULT_CERTIFICATE_DESIGN: Readonly<CertificateDesign> = Object.freeze({
  font: 'modern',
  frame: 'classic',
  align: 'center',
  margins: Object.freeze({ top: 23, right: 32, bottom: 26, left: 32 }),
  textColor: null,
  showLogo: true,
  showTitle: true,
  title: null,
  subtitle: null,
  backgroundKey: null,
});

export const CERTIFICATE_TITLE_MAX = 40;
export const CERTIFICATE_SUBTITLE_MAX = 80;

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Clave de un fondo: `tenants/<aula>/uploads/certificados/<nombre>.jpg`. El
 * aula va en la ruta, y `isBackgroundKeyOfTenant` la comprueba: una plantilla
 * no puede apuntar al fichero de otra aula ni a otra cosa del disco.
 */
const BACKGROUND_KEY_RE = /^tenants\/([A-Za-z0-9-]+)\/uploads\/certificados\/[a-z0-9-]{8,80}\.jpg$/;

export function backgroundKeyFor(tenantId: string, name: string): string {
  return `tenants/${tenantId}/uploads/certificados/${name}.jpg`;
}

export function isBackgroundKeyOfTenant(key: string, tenantId: string): boolean {
  return BACKGROUND_KEY_RE.exec(key)?.[1] === tenantId;
}

const mm = (max: number) => z.number().int().min(0).max(max);

/** Texto opcional: recortado, y vacío = `null`. */
const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .transform((v) => {
      const trimmed = v?.trim() ?? '';
      return trimmed.length > 0 ? trimmed : null;
    });

/**
 * Lo que acepta la API. Todo es opcional —lo que falte sale del diseño de
 * siempre— pero lo que venga tiene que ser válido: un valor desconocido no se
 * «arregla» en silencio, se rechaza.
 */
export const certificateDesignSchema = z
  .object({
    font: z.enum(CERTIFICATE_FONTS),
    frame: z.enum(CERTIFICATE_FRAMES),
    align: z.enum(CERTIFICATE_ALIGNS),
    margins: z
      .object({
        top: mm(CERTIFICATE_PAGE_MM.height),
        right: mm(CERTIFICATE_PAGE_MM.width),
        bottom: mm(CERTIFICATE_PAGE_MM.height),
        left: mm(CERTIFICATE_PAGE_MM.width),
      })
      .refine(
        (m) => CERTIFICATE_PAGE_MM.width - m.left - m.right >= CERTIFICATE_MIN_CONTENT_MM.width,
        {
          message: `Los márgenes izquierdo y derecho no dejan sitio al contenido (mínimo ${CERTIFICATE_MIN_CONTENT_MM.width} mm).`,
          path: ['left'],
        },
      )
      .refine(
        (m) => CERTIFICATE_PAGE_MM.height - m.top - m.bottom >= CERTIFICATE_MIN_CONTENT_MM.height,
        {
          message: `Los márgenes superior e inferior no dejan sitio al contenido (mínimo ${CERTIFICATE_MIN_CONTENT_MM.height} mm).`,
          path: ['top'],
        },
      ),
    textColor: z.string().regex(HEX_RE).nullable(),
    showLogo: z.boolean(),
    showTitle: z.boolean(),
    title: optionalText(CERTIFICATE_TITLE_MAX),
    subtitle: optionalText(CERTIFICATE_SUBTITLE_MAX),
    backgroundKey: z.string().max(300).nullable(),
  })
  .partial();

export type CertificateDesignInput = z.infer<typeof certificateDesignSchema>;

/**
 * Cualquier cosa → un diseño completo y válido. Es lo que usa el renderer con
 * lo que sale de la base (el JSON de una plantilla, el snapshot de un
 * certificado): ahí no se rechaza nada, porque un certificado ya emitido hay
 * que poder dibujarlo siempre. Cada campo que no se entienda cae al de
 * siempre, por separado: un margen imposible no arrastra a la tipografía.
 */
export function normalizeCertificateDesign(raw: unknown): CertificateDesign {
  const base = DEFAULT_CERTIFICATE_DESIGN;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...base, margins: { ...base.margins } };
  }
  const r = raw as Record<string, unknown>;
  const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    typeof value === 'string' && (allowed as readonly string[]).includes(value)
      ? (value as T)
      : fallback;
  const text = (value: unknown, max: number): string | null => {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim().slice(0, max);
    return trimmed.length > 0 ? trimmed : null;
  };

  return {
    font: oneOf(r['font'], CERTIFICATE_FONTS, base.font),
    frame: oneOf(r['frame'], CERTIFICATE_FRAMES, base.frame),
    align: oneOf(r['align'], CERTIFICATE_ALIGNS, base.align),
    margins: normalizeMargins(r['margins']),
    textColor:
      typeof r['textColor'] === 'string' && HEX_RE.test(r['textColor']) ? r['textColor'] : null,
    showLogo: typeof r['showLogo'] === 'boolean' ? r['showLogo'] : base.showLogo,
    showTitle: typeof r['showTitle'] === 'boolean' ? r['showTitle'] : base.showTitle,
    title: text(r['title'], CERTIFICATE_TITLE_MAX),
    subtitle: text(r['subtitle'], CERTIFICATE_SUBTITLE_MAX),
    backgroundKey:
      typeof r['backgroundKey'] === 'string' && BACKGROUND_KEY_RE.test(r['backgroundKey'])
        ? r['backgroundKey']
        : null,
  };
}

function normalizeMargins(raw: unknown): CertificateMargins {
  const base = DEFAULT_CERTIFICATE_DESIGN.margins;
  if (!raw || typeof raw !== 'object') return { ...base };
  const r = raw as Record<string, unknown>;
  const side = (value: unknown, fallback: number, max: number): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max
      ? Math.round(value)
      : fallback;
  const margins = {
    top: side(r['top'], base.top, CERTIFICATE_PAGE_MM.height),
    right: side(r['right'], base.right, CERTIFICATE_PAGE_MM.width),
    bottom: side(r['bottom'], base.bottom, CERTIFICATE_PAGE_MM.height),
    left: side(r['left'], base.left, CERTIFICATE_PAGE_MM.width),
  };
  // Si entre los dos se comen la página, se vuelve a los de siempre en ese eje.
  if (CERTIFICATE_PAGE_MM.width - margins.left - margins.right < CERTIFICATE_MIN_CONTENT_MM.width) {
    margins.left = base.left;
    margins.right = base.right;
  }
  if (
    CERTIFICATE_PAGE_MM.height - margins.top - margins.bottom <
    CERTIFICATE_MIN_CONTENT_MM.height
  ) {
    margins.top = base.top;
    margins.bottom = base.bottom;
  }
  return margins;
}

/** ¿Es exactamente el diseño de siempre? (para no guardar ni congelar ruido). */
export function isDefaultCertificateDesign(design: CertificateDesign): boolean {
  return JSON.stringify(design) === JSON.stringify(normalizeCertificateDesign(null));
}
