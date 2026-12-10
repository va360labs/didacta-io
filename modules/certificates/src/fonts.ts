/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { join } from 'node:path';
import * as fontkit from 'fontkit';
import type { CertificateFont } from './design.js';

/**
 * Las tipografías del certificado.
 *
 * Helvetica es una de las fuentes estándar de PDF: no se embebe y no ocupa.
 * Las demás van en `assets/fonts/`, con licencia SIL Open Font License (los
 * textos, en `assets/fonts/licencias/`), y se embeben en cada PDF que las usa
 * —solo los caracteres que salen, así que el certificado no engorda—.
 *
 * `assets/` cuelga de la raíz del módulo, no de `src/`: la imagen de producción
 * borra `src/` y ejecuta `dist/`, y desde los dos sitios la ruta es `../assets`.
 */
const FONT_DIR = join(__dirname, '..', 'assets', 'fonts');

const EMBEDDED_FONTS = {
  'CrimsonText-Regular': 'CrimsonText-Regular.ttf',
  'CrimsonText-Bold': 'CrimsonText-Bold.ttf',
  'DMSerifDisplay-Regular': 'DMSerifDisplay-Regular.ttf',
  'Poppins-Regular': 'Poppins-Regular.ttf',
  'Poppins-Bold': 'Poppins-Bold.ttf',
  'PinyonScript-Regular': 'PinyonScript-Regular.ttf',
} as const;

type EmbeddedFontId = keyof typeof EMBEDDED_FONTS;
type StandardFontId = 'Helvetica' | 'Helvetica-Bold';
export type FontId = EmbeddedFontId | StandardFontId;

/**
 * Un juego tipográfico: qué fuente hace cada papel y a qué tamaño. Los tamaños
 * no son los mismos en todos porque las fuentes no «miden» igual: una
 * caligráfica a 30 pt se ve la mitad de grande que una de palo a 30 pt.
 */
export interface FontSet {
  /** Texto corrido y rótulos. */
  readonly text: FontId;
  /** Rótulos en negrita y firmante. */
  readonly bold: FontId;
  /** El título grande. */
  readonly title: FontId;
  readonly titleSize: number;
  readonly titleSpacing: number;
  /** El nombre del alumno. */
  readonly name: FontId;
  readonly nameSize: number;
  /** El título del curso. */
  readonly heading: FontId;
  /** Factor sobre los cuerpos de texto pequeño (ojo de la letra). */
  readonly textScale: number;
}

export const FONT_SETS: Readonly<Record<CertificateFont, FontSet>> = {
  // El de siempre.
  modern: {
    text: 'Helvetica',
    bold: 'Helvetica-Bold',
    title: 'Helvetica-Bold',
    titleSize: 44,
    titleSpacing: 6,
    name: 'Helvetica-Bold',
    nameSize: 30,
    heading: 'Helvetica-Bold',
    textScale: 1,
  },
  // Romana de libro: sobria, de diploma académico.
  classic: {
    text: 'CrimsonText-Regular',
    bold: 'CrimsonText-Bold',
    title: 'CrimsonText-Bold',
    titleSize: 48,
    titleSpacing: 5,
    name: 'CrimsonText-Bold',
    nameSize: 34,
    heading: 'CrimsonText-Bold',
    textScale: 1.16,
  },
  // Título y nombre en una didona de mucho contraste; el resto, en romana.
  elegant: {
    text: 'CrimsonText-Regular',
    bold: 'CrimsonText-Bold',
    title: 'DMSerifDisplay-Regular',
    titleSize: 46,
    titleSpacing: 4,
    name: 'DMSerifDisplay-Regular',
    nameSize: 32,
    heading: 'DMSerifDisplay-Regular',
    textScale: 1.16,
  },
  // Palo seco geométrico, redondo.
  geometric: {
    text: 'Poppins-Regular',
    bold: 'Poppins-Bold',
    title: 'Poppins-Bold',
    titleSize: 40,
    titleSpacing: 5,
    name: 'Poppins-Bold',
    nameSize: 28,
    heading: 'Poppins-Bold',
    textScale: 0.96,
  },
  // El nombre del alumno en caligrafía inglesa, como en un diploma de los de
  // colgar; lo demás, en romana.
  script: {
    text: 'CrimsonText-Regular',
    bold: 'CrimsonText-Bold',
    title: 'CrimsonText-Bold',
    titleSize: 46,
    titleSpacing: 6,
    name: 'PinyonScript-Regular',
    nameSize: 50,
    heading: 'CrimsonText-Bold',
    textScale: 1.16,
  },
};

/** Lo mínimo que necesita este fichero de un documento de pdfkit. */
interface FontRegistrar {
  registerFont(name: string, src: string): unknown;
}

/** Da de alta las fuentes embebidas. pdfkit solo mete en el PDF las que se usan. */
export function registerCertificateFonts(doc: FontRegistrar): void {
  for (const [id, file] of Object.entries(EMBEDDED_FONTS)) {
    doc.registerFont(id, join(FONT_DIR, file));
  }
}

// ── Cobertura: qué fuente puede escribir qué texto ───────────────────────────

/**
 * Los caracteres que pinta una fuente estándar de PDF con pdfkit: Windows-1252.
 * Llega para español, portugués, francés o alemán; no para «Łukasz» ni «Şahin».
 */
const WIN_ANSI: ReadonlySet<number> = (() => {
  const decoder = new TextDecoder('windows-1252');
  const set = new Set<number>();
  for (let byte = 0x20; byte <= 0xff; byte++) {
    const cp = decoder.decode(Uint8Array.of(byte)).codePointAt(0);
    // Los cinco huecos de la tabla decodifican a controles C1: no cuentan.
    if (cp !== undefined && !(cp >= 0x80 && cp <= 0x9f)) set.add(cp);
  }
  return set;
})();

const coverageCache = new Map<EmbeddedFontId, ReadonlySet<number>>();

function coverageOf(font: FontId): ReadonlySet<number> {
  if (font === 'Helvetica' || font === 'Helvetica-Bold') return WIN_ANSI;
  let set = coverageCache.get(font);
  if (!set) {
    set = new Set(fontkit.openSync(join(FONT_DIR, EMBEDDED_FONTS[font])).characterSet);
    coverageCache.set(font, set);
  }
  return set;
}

/** ¿Tiene la fuente dibujo para todos los caracteres del texto? */
export function fontCovers(font: FontId, text: string): boolean {
  const coverage = coverageOf(font);
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    // Espacios y saltos: no son un dibujo, los resuelve el compositor.
    if (cp <= 0x20 || cp === 0xa0) continue;
    if (!coverage.has(cp)) return false;
  }
  return true;
}

/** Las de más cobertura de la casa, para cuando la elegida no llega. */
const FALLBACKS: Readonly<Record<'regular' | 'bold', readonly FontId[]>> = {
  regular: ['CrimsonText-Regular', 'Poppins-Regular'],
  bold: ['CrimsonText-Bold', 'Poppins-Bold'],
};

/**
 * La fuente con la que escribir un texto: la pedida si lo cubre entero y, si
 * no, la primera de reserva que sí. Antes un nombre como «Łukasz Żółć» salía
 * con huecos, porque Helvetica no trae esas letras; ahora ese nombre —solo
 * él— cambia de tipografía y se lee.
 *
 * Si no lo cubre ninguna (un nombre en cirílico, un emoji), se queda la pedida:
 * no hay nada mejor que ofrecer.
 */
export function fontFor(preferred: FontId, text: string, weight: 'regular' | 'bold'): FontId {
  if (fontCovers(preferred, text)) return preferred;
  return FALLBACKS[weight].find((font) => fontCovers(font, text)) ?? preferred;
}
