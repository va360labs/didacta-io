/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 *
 * El diseño del certificado, comprobado sobre el PDF que sale: qué fuentes
 * lleva embebidas, cuántas páginas tiene, si lleva la imagen de fondo y en qué
 * punto de la página empieza cada línea.
 */
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CERTIFICATE_FONTS, CERTIFICATE_FRAMES } from '../src/design';
import { fontCovers, fontFor } from '../src/fonts';
import {
  fillCertificateBody,
  renderCertificatePdf,
  type CertificateRenderInput,
} from '../src/pdf-renderer';

const BASE: CertificateRenderInput = {
  number: 'LS-2026-000042',
  studentName: 'María García',
  courseTitle: 'Introducción a n8n',
  issuedAt: new Date('2026-04-25T12:00:00Z'),
  tenantName: 'Academia de Ejemplo',
  signerName: 'Firmante Ejemplo',
  signerTitle: 'Dirección académica',
};

/** JPEG 8×6 de un solo color. */
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAGAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDj6KKK7jlP/9k=',
  'base64',
);

const raw = (pdf: Buffer) => pdf.toString('latin1');

/** Páginas del PDF (`/Type /Page`, sin contar el árbol `/Pages`). */
const pageCount = (pdf: Buffer) => (raw(pdf).match(/\/Type \/Page(?!s)/g) ?? []).length;

/** Fuentes del PDF, sin el prefijo de subconjunto (`ABCDEF+`). */
const fontsOf = (pdf: Buffer) =>
  [
    ...new Set(
      [...raw(pdf).matchAll(/\/BaseFont \/(?:[A-Z]{6}\+)?([A-Za-z-]+)/g)].map((m) => m[1]),
    ),
  ].sort();

/** ¿Lleva una imagen JPEG incrustada? */
const hasJpeg = (pdf: Buffer) => /\/Subtype \/Image/.test(raw(pdf)) && /\/DCTDecode/.test(raw(pdf));

/** El contenido de la página, descomprimido. */
function contentOf(pdf: Buffer): string {
  const parts: string[] = [];
  for (const m of raw(pdf).matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try {
      parts.push(inflateSync(Buffer.from(m[1]!, 'latin1')).toString('latin1'));
    } catch {
      // Una imagen o una fuente: no es el contenido de la página.
    }
  }
  return parts.join('\n');
}

/**
 * Cada línea de texto con la x en la que empieza (operador `Tm`) y lo que dice.
 * Solo se lee el texto de las fuentes estándar (Windows-1252 en hexadecimal).
 */
function linesOf(pdf: Buffer): Array<{ x: number; text: string }> {
  const decoder = new TextDecoder('windows-1252');
  const out: Array<{ x: number; text: string }> = [];
  const re = /1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm[\s\S]*?\[([^\]]*)\]\s*TJ/g;
  for (const m of contentOf(pdf).matchAll(re)) {
    const hex = [...m[3]!.matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => h[1]).join('');
    out.push({ x: Number(m[1]), text: decoder.decode(Buffer.from(hex, 'hex')) });
  }
  return out;
}

const MM = 72 / 25.4;

describe('tipografías', () => {
  it.each([
    ['modern', ['Helvetica', 'Helvetica-Bold']],
    ['classic', ['CrimsonText-Bold', 'CrimsonText-Regular']],
    ['elegant', ['CrimsonText-Bold', 'CrimsonText-Regular', 'DMSerifDisplay-Regular']],
    ['geometric', ['Poppins-Bold', 'Poppins-Regular']],
    ['script', ['CrimsonText-Bold', 'CrimsonText-Regular', 'PinyonScript-Regular']],
  ] as const)('«%s» embebe exactamente sus fuentes', async (font, expected) => {
    const pdf = await renderCertificatePdf({ ...BASE, design: { font } });
    expect(fontsOf(pdf)).toEqual(expected);
    expect(pageCount(pdf)).toBe(1);
  });

  it('todas las tipografías del catálogo tienen juego y fichero', async () => {
    for (const font of CERTIFICATE_FONTS) {
      const pdf = await renderCertificatePdf({ ...BASE, design: { font } });
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    }
  });

  it('sin diseño, las de siempre: ninguna fuente embebida', async () => {
    expect(fontsOf(await renderCertificatePdf(BASE))).toEqual(['Helvetica', 'Helvetica-Bold']);
  });

  it('un nombre que Helvetica no sabe escribir cambia de fuente, solo él', async () => {
    // Antes «Łukasz» salía con huecos: Helvetica solo trae Windows-1252.
    expect(fontCovers('Helvetica-Bold', 'Łukasz Żółć')).toBe(false);
    const pdf = await renderCertificatePdf({ ...BASE, studentName: 'Łukasz Żółć' });
    expect(fontsOf(pdf)).toEqual(['CrimsonText-Bold', 'Helvetica', 'Helvetica-Bold']);
  });

  it('control: un nombre con acentos de aquí NO cambia de fuente', () => {
    expect(fontFor('Helvetica-Bold', 'María Gutiérrez Löwenstein', 'bold')).toBe('Helvetica-Bold');
    expect(fontFor('Helvetica', 'João Conceição · «ñ» — ¿?', 'regular')).toBe('Helvetica');
  });

  it('si no lo cubre ninguna, se queda la pedida', () => {
    expect(fontFor('Helvetica-Bold', '山田太郎', 'bold')).toBe('Helvetica-Bold');
  });

  it('las cuatro familias de la casa cubren los nombres de Europa central y Turquía', () => {
    const nombres = 'Łukasz Żółć Dvořák Ștefan Gül İbrahim Åsa Ørsted';
    for (const font of [
      'CrimsonText-Regular',
      'CrimsonText-Bold',
      'DMSerifDisplay-Regular',
      'Poppins-Regular',
      'Poppins-Bold',
      'PinyonScript-Regular',
    ] as const) {
      expect(fontCovers(font, nombres), font).toBe(true);
    }
  });
});

describe('marco', () => {
  it.each(CERTIFICATE_FRAMES)('«%s» se dibuja sin romper nada', async (frame) => {
    const pdf = await renderCertificatePdf({ ...BASE, design: { frame } });
    expect(pageCount(pdf)).toBe(1);
  });

  it('sin marco no hay ni un trazo de rectángulo; con el de siempre, sí', async () => {
    const sinMarco = contentOf(await renderCertificatePdf({ ...BASE, design: { frame: 'none' } }));
    const clasico = contentOf(await renderCertificatePdf(BASE));
    expect(sinMarco).not.toMatch(/ re\b/);
    expect(clasico).toMatch(/ re\b/);
  });
});

describe('distribución', () => {
  it('alineado a la izquierda, todas las líneas del bloque arrancan en el margen', async () => {
    const left = 50;
    const pdf = await renderCertificatePdf({
      ...BASE,
      design: { align: 'left', margins: { top: 23, right: 32, bottom: 26, left } },
    });
    const lineas = linesOf(pdf);
    const bloque = lineas.filter((l) =>
      ['CERTIFICADO', 'María García', 'Introducción a n8n', 'Se otorga'].some((t) =>
        l.text.startsWith(t),
      ),
    );
    expect(bloque).toHaveLength(4);
    for (const linea of bloque) expect(linea.x).toBeCloseTo(left * MM, 1);
  });

  it('centrado, el título y el nombre comparten eje con el cuerpo', async () => {
    // Antes el título y el nombre salían 40 pt a la izquierda del cuerpo: se
    // centraban en un ancho distinto. El eje es el centro de la página.
    const pdf = await renderCertificatePdf({ ...BASE, design: { frame: 'none' } });
    const lineas = linesOf(pdf);
    const xDe = (inicio: string) => lineas.find((l) => l.text.startsWith(inicio))!.x;
    // Dos textos centrados en el mismo eje: x + ancho/2 coincide. Aquí se
    // compara un mismo texto pintado dos veces a tamaños distintos.
    const eje = 841.89 / 2;
    const doble = await renderCertificatePdf({
      ...BASE,
      studentName: 'Introducción a n8n',
      design: { frame: 'none' },
    });
    const [nombre, curso] = linesOf(doble).filter((l) => l.text === 'Introducción a n8n');
    // nombre a 30 pt y curso a 19 pt: sus mitades guardan esa proporción.
    expect((eje - nombre!.x) / (eje - curso!.x)).toBeCloseTo(30 / 19, 1);
    expect(xDe('CERTIFICADO')).toBeLessThan(eje);
  });

  it('se puede quitar el logo y el título de la cabecera', async () => {
    const texto = (pdf: Buffer) =>
      linesOf(pdf)
        .map((l) => l.text)
        .join(' | ');
    const completo = texto(await renderCertificatePdf(BASE));
    const pelado = texto(
      await renderCertificatePdf({ ...BASE, design: { showLogo: false, showTitle: false } }),
    );
    expect(completo).toContain('CERTIFICADO');
    expect(completo).toContain('ACADEMIA DE EJEMPLO');
    expect(pelado).not.toContain('CERTIFICADO |');
    expect(pelado).not.toContain('ACADEMIA DE EJEMPLO');
    // Lo que el certificado DICE sigue ahí.
    expect(pelado).toContain('María García');
    expect(pelado).toContain('Introducción a n8n');
    expect(pelado).toContain('Certificado verificable');
  });

  it('título y subtítulo propios sustituyen a los del idioma', async () => {
    const pdf = await renderCertificatePdf({
      ...BASE,
      lang: 'en',
      design: { title: 'DIPLOMA', subtitle: 'TEACHER TRAINING' },
    });
    const texto = linesOf(pdf)
      .map((l) => l.text)
      .join(' | ');
    expect(texto).toContain('DIPLOMA');
    expect(texto).toContain('TEACHER TRAINING');
    expect(texto).not.toContain('CERTIFICATE |');
    expect(texto).not.toContain('OF COMPLETION');
  });

  it('con título propio y sin subtítulo, no se cuela el subtítulo de siempre', async () => {
    // «DE FINALIZACIÓN» es la segunda mitad de «CERTIFICADO»: debajo de un
    // título propio diría otra cosa.
    const texto = (design: unknown) =>
      renderCertificatePdf({ ...BASE, design }).then((pdf) =>
        linesOf(pdf)
          .map((l) => l.text)
          .join(' | '),
      );
    expect(await texto({ title: 'DIPLOMA' })).not.toContain('DE FINALIZACIÓN');
    // Control: sin título propio sigue saliendo, y con solo subtítulo propio
    // se cambia el subtítulo y se queda el título de siempre.
    expect(await texto({})).toContain('DE FINALIZACIÓN');
    const soloSubtitulo = await texto({ subtitle: 'DE APROVECHAMIENTO' });
    expect(soloSubtitulo).toContain('CERTIFICADO');
    expect(soloSubtitulo).toContain('DE APROVECHAMIENTO');
    expect(soloSubtitulo).not.toContain('DE FINALIZACIÓN');
  });
});

describe('un certificado es siempre una página', () => {
  const NOMBRE_LARGO = 'Maximiliano Alejandro Fernández de Córdoba y Álvarez de Toledo Montenegro';
  const CURSO_LARGO =
    'Especialización avanzada en metodologías activas para la enseñanza del inglés como lengua extranjera en educación secundaria';

  it.each(CERTIFICATE_FONTS)(
    '«%s» con el cuerpo al máximo y los márgenes al límite',
    async (font) => {
      const pdf = await renderCertificatePdf({
        ...BASE,
        studentName: NOMBRE_LARGO,
        courseTitle: CURSO_LARGO,
        body: 'Certifica que ha completado satisfactoriamente el curso indicado. '.repeat(30),
        // La caja mínima que admite la API: 120 × 110 mm.
        design: { font, margins: { top: 50, right: 89, bottom: 50, left: 88 } },
      });
      expect(pageCount(pdf)).toBe(1);
    },
  );

  it('control: con el diseño de siempre y textos normales no se encoge nada', async () => {
    const pdf = await renderCertificatePdf({ ...BASE, design: { frame: 'none' } });
    // El título sale a su cuerpo: 44 pt.
    expect(contentOf(pdf)).toMatch(/\/F\d+ 44 Tf/);
  });

  it('si no cabe, la letra se encoge (el título ya no sale a 44 pt)', async () => {
    const pdf = await renderCertificatePdf({
      ...BASE,
      body: 'Certifica que ha completado satisfactoriamente el curso indicado. '.repeat(30),
      design: { frame: 'none' },
    });
    expect(contentOf(pdf)).not.toMatch(/\/F\d+ 44 Tf/);
    expect(pageCount(pdf)).toBe(1);
  });
});

describe('imagen de fondo', () => {
  it('se incrusta a página completa', async () => {
    const pdf = await renderCertificatePdf({ ...BASE, backgroundData: JPEG });
    expect(hasJpeg(pdf)).toBe(true);
    expect(pageCount(pdf)).toBe(1);
  });

  it('control: sin fondo no hay ninguna imagen', async () => {
    expect(hasJpeg(await renderCertificatePdf(BASE))).toBe(false);
  });

  it('un fondo corrupto no impide emitir: sale sin fondo', async () => {
    const pdf = await renderCertificatePdf({
      ...BASE,
      backgroundData: Buffer.from('esto no es una imagen'),
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(hasJpeg(pdf)).toBe(false);
    expect(linesOf(pdf).some((l) => l.text === 'María García')).toBe(true);
  });

  it('un logo corrupto no deja su hueco: la cabecera cae al nombre del aula', async () => {
    const pdf = await renderCertificatePdf({ ...BASE, logoData: Buffer.from('no-es-imagen') });
    expect(linesOf(pdf).some((l) => l.text === 'ACADEMIA DE EJEMPLO')).toBe(true);
  });
});

describe('variables del cuerpo', () => {
  it('se sustituyen las cuatro, con o sin espacios y en mayúsculas', () => {
    const valores = { alumno: 'María', curso: 'n8n', fecha: '25 de abril', numero: 'LS-1' };
    expect(fillCertificateBody('{{alumno}} · {{ curso }} · {{FECHA}} · {{Numero}}', valores)).toBe(
      'María · n8n · 25 de abril · LS-1',
    );
  });

  it('lo que no es una variable conocida se deja como está', () => {
    const valores = { alumno: 'María', curso: 'n8n', fecha: 'hoy', numero: '1' };
    expect(fillCertificateBody('{{nota}} y {alumno}', valores)).toBe('{{nota}} y {alumno}');
  });

  it('en el PDF sale el dato, no las llaves', async () => {
    // El editor anunciaba las variables, pero el PDF las imprimía tal cual.
    const pdf = await renderCertificatePdf({
      ...BASE,
      body: 'Se certifica que {{alumno}} ha superado «{{curso}}» (nº {{numero}}).',
    });
    const texto = linesOf(pdf)
      .map((l) => l.text)
      .join(' ');
    expect(texto).toContain('Se certifica que María García ha superado «Introducción a n8n»');
    expect(texto).toContain('(nº LS-2026-000042)');
    expect(texto).not.toContain('{{');
  });
});
