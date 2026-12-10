/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import PDFDocument from 'pdfkit';
import { normalizeCertificateDesign, type CertificateFrame } from './design.js';
import { FONT_SETS, fontFor, registerCertificateFonts, type FontId } from './fonts.js';

/**
 * Idiomas del certificado. Es la MISMA lista cerrada que los catálogos de la
 * web y de los correos (`es`, `en`, `pt`); se redeclara aquí porque un módulo
 * no importa de `apps/*`.
 */
export const CERTIFICATE_LANGS = ['es', 'en', 'pt'] as const;
export type CertificateLang = (typeof CERTIFICATE_LANGS)[number];

/**
 * Locale (`pt-BR`, `en-US`, `es-AR`…) → idioma del certificado. Lo que no sea
 * inglés ni portugués, español: es el idioma de referencia y el de todos los
 * certificados emitidos antes de que existiera esta función.
 */
export function toCertificateLang(locale: string | null | undefined): CertificateLang {
  const base = (typeof locale === 'string' ? locale : '').trim().toLowerCase().split(/[-_]/)[0];
  return base === 'en' || base === 'pt' ? base : 'es';
}

/**
 * Textos fijos del certificado por idioma. El español es EXACTAMENTE el que
 * estaba escrito en el renderer; el cuerpo por defecto en inglés y portugués es
 * el mismo que propone el editor de plantillas de la web (`certTemplates.
 * defaultBody`). Helvetica (WinAnsi) pinta todos los acentos del portugués
 * (ã, õ, ç, ê): lo comprueba el test extrayendo el texto del PDF.
 */
export const CERTIFICATE_COPY: Readonly<
  Record<
    CertificateLang,
    {
      /** Metadato `Title` del PDF; `{n}` es el número. */
      readonly docTitle: string;
      readonly title: string;
      readonly subtitle: string;
      readonly awardedTo: string;
      readonly defaultBody: string;
      readonly course: string;
      readonly issueDate: string;
      /** Pie de verificación; `{n}` es el número. */
      readonly verifiable: string;
      /** Locale de `Intl` de la fecha de emisión. */
      readonly dateLocale: string;
      /** Datos de muestra de la vista previa de una plantilla. */
      readonly sampleStudent: string;
      readonly sampleCourse: string;
      /** Relleno si al re-renderizar falta el dato en el snapshot. */
      readonly unknownStudent: string;
      readonly unknownCourse: string;
    }
  >
> = {
  es: {
    docTitle: 'Certificado #{n}',
    title: 'CERTIFICADO',
    subtitle: 'DE FINALIZACIÓN',
    awardedTo: 'Se otorga el presente certificado a',
    defaultBody:
      'Certifica que ha completado satisfactoriamente el curso indicado, cumpliendo con los criterios de finalización establecidos.',
    course: 'CURSO',
    issueDate: 'FECHA DE EMISIÓN',
    verifiable: 'Certificado verificable · Nº {n}',
    dateLocale: 'es-ES',
    sampleStudent: 'Alumna de Ejemplo',
    sampleCourse: 'Curso de Ejemplo',
    unknownStudent: 'Alumno',
    unknownCourse: 'Curso',
  },
  en: {
    docTitle: 'Certificate #{n}',
    title: 'CERTIFICATE',
    subtitle: 'OF COMPLETION',
    awardedTo: 'This certificate is awarded to',
    defaultBody:
      'Certifies the satisfactory completion of the indicated course, meeting the established completion criteria.',
    course: 'COURSE',
    issueDate: 'ISSUE DATE',
    verifiable: 'Verifiable certificate · No. {n}',
    dateLocale: 'en-US',
    sampleStudent: 'Sample Student',
    sampleCourse: 'Sample Course',
    unknownStudent: 'Student',
    unknownCourse: 'Course',
  },
  pt: {
    docTitle: 'Certificado #{n}',
    title: 'CERTIFICADO',
    subtitle: 'DE CONCLUSÃO',
    awardedTo: 'Este certificado é concedido a',
    defaultBody:
      'Certifica que concluiu satisfatoriamente o curso indicado, cumprindo os critérios de conclusão estabelecidos.',
    course: 'CURSO',
    issueDate: 'DATA DE EMISSÃO',
    verifiable: 'Certificado verificável · Nº {n}',
    dateLocale: 'pt-BR',
    sampleStudent: 'Aluna de Exemplo',
    sampleCourse: 'Curso de Exemplo',
    unknownStudent: 'Aluno',
    unknownCourse: 'Curso',
  },
};

export interface CertificateRenderInput {
  number: string;
  studentName: string;
  courseTitle: string;
  issuedAt: Date;
  body?: string;
  primaryColor?: string;
  signerName?: string | null;
  signerTitle?: string | null;
  tenantName?: string;
  /**
   * Logo del tenant ya descargado como Buffer (PNG/JPEG). El renderer NO
   * hace HTTP — el caller (service) decide descargarlo o no según la URL
   * almacenada en la plantilla. Si está presente y pdfkit lo soporta, se
   * embebe en la cabecera del certificado.
   */
  logoData?: Buffer;
  /**
   * Idioma de los textos fijos (título, rótulos, fecha y cuerpo por defecto).
   * Sin él, español. El cuerpo de una plantilla es del aula y NO se traduce.
   */
  lang?: CertificateLang;
  /**
   * El diseño (tipografía, marco, distribución…), tal como esté guardado: se
   * normaliza aquí, y lo que falte o no se entienda sale como siempre.
   */
  design?: unknown;
  /**
   * La imagen de fondo ya leída del storage (JPEG o PNG). Como el logo: el
   * renderer no va a buscarla. Si no se puede pintar, el certificado sale sin
   * fondo; no se deja de emitir por una imagen rota.
   */
  backgroundData?: Buffer;
}

/** Milímetros → puntos tipográficos, que es en lo que mide un PDF. */
const MM = 72 / 25.4;

/**
 * Lo que mide el pie (fecha y verificación a un lado, firma al otro) y el aire
 * mínimo entre él y el bloque de arriba.
 */
const FOOTER_HEIGHT = 44;
const FOOTER_GAP = 18;

/** Hasta dónde se encoge la letra para que el contenido quepa. */
const MIN_SCALE = 0.56;
const SCALE_STEP = 0.04;

interface Paint {
  readonly color: string;
  readonly opacity: number;
}

interface Palette {
  readonly accent: string;
  readonly ink: Paint;
  readonly body: Paint;
  readonly muted: Paint;
  readonly faint: Paint;
  readonly hairline: Paint;
}

/**
 * Los colores del texto. Sin color propio, los grises de siempre. Con color
 * propio (un fondo oscuro pide texto claro), los cuatro tonos salen del mismo
 * color a distinta opacidad: así se apagan contra el fondo que haya debajo, sea
 * el que sea.
 */
function paletteFor(accent: string, textColor: string | null): Palette {
  if (!textColor) {
    return {
      accent,
      ink: { color: '#171717', opacity: 1 },
      body: { color: '#374151', opacity: 1 },
      muted: { color: '#6b7280', opacity: 1 },
      faint: { color: '#9ca3af', opacity: 1 },
      hairline: { color: '#d1d5db', opacity: 1 },
    };
  }
  return {
    accent,
    ink: { color: textColor, opacity: 1 },
    body: { color: textColor, opacity: 0.9 },
    muted: { color: textColor, opacity: 0.72 },
    faint: { color: textColor, opacity: 0.56 },
    hairline: { color: textColor, opacity: 0.35 },
  };
}

/** Una pieza del bloque principal, de arriba abajo. */
type Block =
  | { kind: 'gap'; height: number }
  | { kind: 'logo'; data: Buffer }
  | { kind: 'rule' }
  | {
      kind: 'text';
      text: string;
      font: FontId;
      size: number;
      paint: Paint;
      spacing?: number;
      lineGap?: number;
      /** El cuerpo: lo único que se recorta si ni encogiendo cabe todo. */
      clippable?: boolean;
    };

const LOGO_BOX = { width: 160, height: 54 } as const;
const RULE_WIDTH = 120;

/**
 * Variables del cuerpo de una plantilla: `{{alumno}}`, `{{curso}}`, `{{fecha}}`
 * y `{{numero}}`. El editor las anunciaba desde el principio, pero el PDF las
 * imprimía tal cual, con sus llaves.
 */
export function fillCertificateBody(
  body: string,
  values: { alumno: string; curso: string; fecha: string; numero: string },
): string {
  return body.replace(/\{\{\s*(alumno|curso|fecha|numero)\s*\}\}/gi, (_match, name: string) => {
    return values[name.toLowerCase() as keyof typeof values];
  });
}

/**
 * Renderiza un certificado PDF en A4 horizontal, con el diseño que se le pase.
 *
 * Cómo se compone: el contenido vive en una caja —la página menos los márgenes
 * del diseño—. El pie (fecha, verificación y firma) se ancla abajo; el resto
 * (logo, título, alumno, cuerpo, curso) fluye desde arriba. Antes de pintar se
 * MIDE: si no cabe entre el margen de arriba y el pie, se encoge la letra hasta
 * que quepa, y en el caso extremo se recorta el cuerpo con puntos suspensivos.
 * Un certificado es siempre una página.
 *
 * Devuelve un Buffer con el PDF listo para guardar/servir.
 */
export async function renderCertificatePdf(input: CertificateRenderInput): Promise<Buffer> {
  const copy = CERTIFICATE_COPY[input.lang ?? 'es'] ?? CERTIFICATE_COPY.es;
  const design = normalizeCertificateDesign(input.design);
  const fonts = FONT_SETS[design.font];

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'landscape',
        // Sin márgenes de pdfkit: la caja la lleva este fichero. Con márgenes,
        // pdfkit añade una página por su cuenta en cuanto un texto los pisa.
        margin: 0,
        info: {
          Title: copy.docTitle.replace('{n}', input.number),
          Author: input.tenantName ?? 'Didacta',
          Subject: input.courseTitle,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      registerCertificateFonts(doc);

      const palette = paletteFor(input.primaryColor ?? '#0f172a', design.textColor);
      const accent: Paint = { color: palette.accent, opacity: 1 };
      const pageWidth = doc.page.width;
      const pageHeight = doc.page.height;

      // La caja del contenido.
      const x0 = design.margins.left * MM;
      const x1 = pageWidth - design.margins.right * MM;
      const y0 = design.margins.top * MM;
      const y1 = pageHeight - design.margins.bottom * MM;
      const boxWidth = x1 - x0;

      // ── Fondo ────────────────────────────────────────────────────────────────
      if (input.backgroundData && input.backgroundData.length > 0) {
        try {
          // A sangre: cubre la página entera y recorta lo que sobre por los
          // lados, sin deformar la imagen si no es exactamente un A4.
          doc.image(input.backgroundData, 0, 0, {
            cover: [pageWidth, pageHeight],
            align: 'center',
            valign: 'center',
          });
        } catch {
          // Imagen corrupta o de un formato que pdfkit no entiende: sin fondo.
        }
      }

      // ── Marco ────────────────────────────────────────────────────────────────
      drawFrame(doc, design.frame, palette.accent, pageWidth, pageHeight);

      // ── Lo que se escribe ────────────────────────────────────────────────────
      const dateText = input.issuedAt.toLocaleDateString(copy.dateLocale, {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      });
      const bodyText = fillCertificateBody(input.body ?? copy.defaultBody, {
        alumno: input.studentName,
        curso: input.courseTitle,
        fecha: dateText,
        numero: input.number,
      });
      const small = (size: number) => size * fonts.textScale;

      const blocks: Block[] = [];
      if (design.showLogo) {
        if (input.logoData && input.logoData.length > 0 && canEmbedImage(doc, input.logoData)) {
          blocks.push({ kind: 'logo', data: input.logoData }, { kind: 'gap', height: 18 });
        } else if (input.tenantName) {
          const text = input.tenantName.toUpperCase();
          blocks.push(
            {
              kind: 'text',
              text,
              font: fontFor(fonts.bold, text, 'bold'),
              size: small(12),
              paint: palette.muted,
              spacing: 2,
            },
            { kind: 'gap', height: 16 },
          );
        }
      }
      if (design.showTitle) {
        const title = design.title ?? copy.title;
        // Con título propio, el subtítulo es solo el que se haya escrito: el de
        // siempre («DE FINALIZACIÓN») es la segunda mitad del título de
        // siempre, y debajo de «DIPLOMA» o de «Certificate of Achievement»
        // diría otra cosa.
        const subtitle = design.subtitle ?? (design.title ? null : copy.subtitle);
        blocks.push({
          kind: 'text',
          text: title,
          font: fontFor(fonts.title, title, 'bold'),
          size: fonts.titleSize,
          paint: accent,
          spacing: fonts.titleSpacing,
        });
        if (subtitle) {
          blocks.push({
            kind: 'text',
            text: subtitle,
            font: fontFor(fonts.text, subtitle, 'regular'),
            size: small(12),
            paint: palette.faint,
            spacing: 4,
          });
        }
        blocks.push({ kind: 'gap', height: 22 });
      }
      blocks.push(
        {
          kind: 'text',
          text: copy.awardedTo,
          font: fonts.text,
          size: small(12),
          paint: palette.muted,
        },
        { kind: 'gap', height: 7 },
        {
          kind: 'text',
          text: input.studentName,
          font: fontFor(fonts.name, input.studentName, 'bold'),
          size: fonts.nameSize,
          paint: palette.ink,
        },
        { kind: 'gap', height: 6 },
        { kind: 'rule' },
        { kind: 'gap', height: 16 },
        {
          kind: 'text',
          text: bodyText,
          font: fontFor(fonts.text, bodyText, 'regular'),
          size: small(12.5),
          paint: palette.body,
          lineGap: 2,
          clippable: true,
        },
        { kind: 'gap', height: 16 },
        {
          kind: 'text',
          text: copy.course,
          font: fonts.text,
          size: small(11),
          paint: palette.faint,
          spacing: 3,
        },
        { kind: 'gap', height: 3 },
        {
          kind: 'text',
          text: input.courseTitle,
          font: fontFor(fonts.heading, input.courseTitle, 'bold'),
          size: 19,
          paint: accent,
        },
      );

      // ── Medir y encoger hasta que quepa ──────────────────────────────────────
      const footerY = y1 - FOOTER_HEIGHT;
      const available = Math.max(footerY - FOOTER_GAP - y0, 0);

      const textOptions = (block: Extract<Block, { kind: 'text' }>, scale: number) => ({
        width: boxWidth,
        align: design.align,
        characterSpacing: (block.spacing ?? 0) * scale,
        lineGap: (block.lineGap ?? 0) * scale,
      });
      const heightOf = (block: Block, scale: number): number => {
        switch (block.kind) {
          case 'gap':
            return block.height * scale;
          case 'logo':
            return LOGO_BOX.height * scale;
          case 'rule':
            return 1;
          case 'text':
            return doc
              .font(block.font)
              .fontSize(block.size * scale)
              .heightOfString(block.text, textOptions(block, scale));
        }
      };
      const totalHeight = (scale: number) =>
        blocks.reduce((sum, block) => sum + heightOf(block, scale), 0);

      let scale = 1;
      while (scale > MIN_SCALE && totalHeight(scale) > available) scale -= SCALE_STEP;
      scale = Math.max(scale, MIN_SCALE);
      // Ni al mínimo: el cuerpo cede lo que falte (nunca menos de una línea).
      const overflow = Math.max(totalHeight(scale) - available, 0);

      // ── Pintar el bloque principal ───────────────────────────────────────────
      let y = y0;
      for (const block of blocks) {
        const height = heightOf(block, scale);
        if (block.kind === 'logo') {
          const width = LOGO_BOX.width * scale;
          const x =
            design.align === 'left'
              ? x0
              : design.align === 'right'
                ? x1 - width
                : (x0 + x1 - width) / 2;
          // `canEmbedImage` ya la abrió: aquí no falla. Dentro de su hueco, a
          // la izquierda es donde pdfkit la deja si no se le dice nada.
          doc.image(block.data, x, y, {
            fit: [width, height],
            ...(design.align === 'left' ? {} : { align: design.align }),
          });
        } else if (block.kind === 'rule') {
          const x =
            design.align === 'left'
              ? x0
              : design.align === 'right'
                ? x1 - RULE_WIDTH
                : (x0 + x1 - RULE_WIDTH) / 2;
          doc
            .lineWidth(1)
            .strokeColor(palette.accent, 1)
            .moveTo(x, y)
            .lineTo(x + RULE_WIDTH, y)
            .stroke();
        } else if (block.kind === 'text') {
          const options = textOptions(block, scale);
          // pdfkit deja el espaciado también detrás de la última letra y, al
          // CENTRAR, cuenta con él: sin esto un rótulo espaciado sale corrido
          // medio espacio a la izquierda (medido sobre el PDF). Al alinear a
          // la derecha ya lo descuenta él.
          const nudge = design.align === 'center' ? options.characterSpacing / 2 : 0;
          const lineHeight = doc
            .font(block.font)
            .fontSize(block.size * scale)
            .currentLineHeight(true);
          const clipped =
            block.clippable && overflow > 0 ? Math.max(height - overflow, lineHeight) : undefined;
          doc
            .font(block.font)
            .fontSize(block.size * scale)
            .fillColor(block.paint.color, block.paint.opacity)
            .text(block.text, x0 + nudge, y, {
              ...options,
              ...(clipped !== undefined ? { height: clipped, ellipsis: true } : {}),
            });
          y += clipped !== undefined ? clipped - height : 0;
        }
        y += height;
      }

      // ── Pie: fecha y verificación (izquierda) · firma (derecha) ──────────────
      const footerFont = (font: FontId, text: string, weight: 'regular' | 'bold') =>
        fontFor(font, text, weight);
      const footerText = (
        text: string,
        font: FontId,
        size: number,
        paint: Paint,
        x: number,
        dy: number,
        extra: Record<string, unknown> = {},
      ) => {
        doc
          .font(font)
          .fontSize(size)
          .fillColor(paint.color, paint.opacity)
          .text(text, x, footerY + dy, { lineBreak: false, ...extra });
      };
      const verifiable = copy.verifiable.replace('{n}', input.number);
      footerText(copy.issueDate, fonts.bold, small(10.5), palette.ink, x0, 0, {
        characterSpacing: 1,
      });
      footerText(dateText, fonts.text, small(11), palette.muted, x0, 15);
      footerText(
        verifiable,
        footerFont(fonts.text, verifiable, 'regular'),
        small(9),
        palette.faint,
        x0,
        33,
      );

      if (input.signerName) {
        const signWidth = Math.min(220, boxWidth * 0.42);
        const signX = x1 - signWidth;
        doc
          .lineWidth(0.75)
          .strokeColor(palette.hairline.color, palette.hairline.opacity)
          .moveTo(signX, footerY + 6)
          .lineTo(signX + signWidth, footerY + 6)
          .stroke();
        const centeredInSign = { width: signWidth, align: 'center', lineBreak: true, height: 14 };
        footerText(
          input.signerName,
          footerFont(fonts.bold, input.signerName, 'bold'),
          small(11),
          palette.ink,
          signX,
          12,
          { ...centeredInSign, ellipsis: true },
        );
        if (input.signerTitle) {
          footerText(
            input.signerTitle,
            footerFont(fonts.text, input.signerTitle, 'regular'),
            small(9.5),
            palette.faint,
            signX,
            28,
            { ...centeredInSign, ellipsis: true },
          );
        }
      }

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * ¿Puede pdfkit con esta imagen? Se pregunta ANTES de componer: si el logo no
 * vale, su hueco no se reserva y la cabecera cae al nombre del aula.
 */
function canEmbedImage(doc: PDFKit.PDFDocument, data: Buffer): boolean {
  try {
    // `openImage` es API pública de pdfkit, pero sus tipos no la declaran.
    (doc as unknown as { openImage(src: Buffer): unknown }).openImage(data);
    return true;
  } catch {
    return false;
  }
}

function drawFrame(
  doc: PDFKit.PDFDocument,
  frame: CertificateFrame,
  color: string,
  pageWidth: number,
  pageHeight: number,
): void {
  if (frame === 'none') return;
  doc.strokeColor(color, 1).fillColor(color, 1);

  if (frame === 'classic') {
    // El de siempre: banda de color arriba y doble filete fino.
    doc.rect(0, 0, pageWidth, 10).fill(color);
    doc
      .lineWidth(1.5)
      .rect(28, 28, pageWidth - 56, pageHeight - 56)
      .stroke();
    doc
      .lineWidth(0.5)
      .rect(36, 36, pageWidth - 72, pageHeight - 72)
      .stroke();
    return;
  }

  if (frame === 'simple') {
    doc
      .lineWidth(1.25)
      .rect(28, 28, pageWidth - 56, pageHeight - 56)
      .stroke();
    return;
  }

  // 'corners': una escuadra en cada esquina.
  const inset = 28;
  const arm = 56;
  const corners: ReadonlyArray<readonly [number, number, number, number]> = [
    [inset, inset, 1, 1],
    [pageWidth - inset, inset, -1, 1],
    [inset, pageHeight - inset, 1, -1],
    [pageWidth - inset, pageHeight - inset, -1, -1],
  ];
  doc.lineWidth(2).lineCap('square');
  for (const [x, y, dx, dy] of corners) {
    doc
      .moveTo(x + arm * dx, y)
      .lineTo(x, y)
      .lineTo(x, y + arm * dy)
      .stroke();
  }
}
