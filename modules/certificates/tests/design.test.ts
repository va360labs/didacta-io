/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CERTIFICATE_DESIGN,
  certificateDesignSchema,
  isBackgroundKeyOfTenant,
  isDefaultCertificateDesign,
  normalizeCertificateDesign,
} from '../src/design';

const AULA = '11111111-2222-4333-8444-555555555555';
const OTRA = '99999999-2222-4333-8444-555555555555';
const FONDO = `tenants/${AULA}/uploads/certificados/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg`;

describe('normalizeCertificateDesign · lo que sale de la base', () => {
  it.each([null, undefined, {}, [], 'texto', 42])('%j → el diseño de siempre, completo', (raw) => {
    expect(normalizeCertificateDesign(raw)).toEqual(DEFAULT_CERTIFICATE_DESIGN);
  });

  it('devuelve una copia: tocarla no cambia el diseño por defecto', () => {
    const design = normalizeCertificateDesign(null);
    design.margins.top = 99;
    expect(DEFAULT_CERTIFICATE_DESIGN.margins.top).toBe(23);
    expect(normalizeCertificateDesign(null).margins.top).toBe(23);
  });

  it('conserva lo que entiende', () => {
    const design = normalizeCertificateDesign({
      font: 'script',
      frame: 'corners',
      align: 'left',
      margins: { top: 30, right: 20, bottom: 25, left: 80 },
      textColor: '#F8FAFC',
      showLogo: false,
      showTitle: false,
      title: '  DIPLOMA  ',
      subtitle: 'Teacher training',
      backgroundKey: FONDO,
    });
    expect(design).toEqual({
      font: 'script',
      frame: 'corners',
      align: 'left',
      margins: { top: 30, right: 20, bottom: 25, left: 80 },
      textColor: '#F8FAFC',
      showLogo: false,
      showTitle: false,
      title: 'DIPLOMA',
      subtitle: 'Teacher training',
      backgroundKey: FONDO,
    });
  });

  it('cada campo que no entiende cae al de siempre, sin arrastrar a los demás', () => {
    const design = normalizeCertificateDesign({
      font: 'comic-sans',
      frame: 'corners',
      align: 7,
      textColor: 'rojo',
      showLogo: 'no',
      title: '   ',
      backgroundKey: '../../.didacta-secret-key',
    });
    expect(design.font).toBe('modern');
    expect(design.frame).toBe('corners'); // el único válido se queda
    expect(design.align).toBe('center');
    expect(design.textColor).toBeNull();
    expect(design.showLogo).toBe(true);
    expect(design.title).toBeNull();
    expect(design.backgroundKey).toBeNull();
  });

  it('unos márgenes que se comen la página vuelven a los de siempre, por eje', () => {
    const design = normalizeCertificateDesign({
      margins: { top: 10, right: 150, bottom: 10, left: 150 },
    });
    // En horizontal no queda sitio: los de siempre. En vertical sí: se respetan.
    expect(design.margins).toEqual({ top: 10, right: 32, bottom: 10, left: 32 });
  });

  it('un margen que no es un número válido cae al suyo', () => {
    const design = normalizeCertificateDesign({
      margins: { top: -5, right: '20', bottom: Number.NaN, left: 40.4 },
    });
    expect(design.margins).toEqual({ top: 23, right: 32, bottom: 26, left: 40 });
  });
});

describe('certificateDesignSchema · lo que acepta la API', () => {
  it('acepta un diseño a medias: lo que falte lo pone el servicio', () => {
    expect(certificateDesignSchema.parse({ font: 'elegant' })).toEqual({ font: 'elegant' });
    expect(certificateDesignSchema.parse({})).toEqual({});
  });

  it('un título vacío o en blanco es «sin título propio»', () => {
    expect(certificateDesignSchema.parse({ title: '   ', subtitle: '' })).toEqual({
      title: null,
      subtitle: null,
    });
  });

  it.each([
    ['una tipografía que no existe', { font: 'comic-sans' }],
    ['un marco que no existe', { frame: 'barroco' }],
    ['una alineación que no existe', { align: 'justify' }],
    ['un color que no es hex', { textColor: 'white' }],
    ['un margen negativo', { margins: { top: -1, right: 32, bottom: 26, left: 32 } }],
    ['un margen con decimales', { margins: { top: 23.5, right: 32, bottom: 26, left: 32 } }],
    ['márgenes que no dejan ancho', { margins: { top: 23, right: 100, bottom: 26, left: 100 } }],
    ['márgenes que no dejan alto', { margins: { top: 60, right: 32, bottom: 60, left: 32 } }],
    ['unos márgenes a medias', { margins: { top: 23 } }],
    ['un título demasiado largo', { title: 'X'.repeat(41) }],
  ])('rechaza %s (no lo arregla en silencio)', (_caso, input) => {
    expect(certificateDesignSchema.safeParse(input).success).toBe(false);
  });

  it('control: los márgenes justos en el límite sí pasan', () => {
    // 297 − 88 − 89 = 120 mm de ancho; 210 − 50 − 50 = 110 mm de alto.
    const input = { margins: { top: 50, right: 89, bottom: 50, left: 88 } };
    expect(certificateDesignSchema.safeParse(input).success).toBe(true);
  });
});

describe('isBackgroundKeyOfTenant', () => {
  it('el fondo subido por el aula es suyo', () => {
    expect(isBackgroundKeyOfTenant(FONDO, AULA)).toBe(true);
  });

  it.each([
    ['el fondo de otra aula', FONDO, OTRA],
    ['otra subida del aula que no es un fondo', `tenants/${AULA}/uploads/1-foto.jpg`, AULA],
    ['un certificado emitido', `certificates/${AULA}/x.pdf`, AULA],
    ['un fichero oculto de la raíz', '.didacta-secret-key', AULA],
    [
      'un intento de subir de carpeta',
      `tenants/${AULA}/uploads/certificados/../../../.didacta-secret-key`,
      AULA,
    ],
    ['un fondo que no es JPEG', `tenants/${AULA}/uploads/certificados/aaaaaaaa-bbbb.png`, AULA],
  ])('%s → no', (_caso, key, tenantId) => {
    expect(isBackgroundKeyOfTenant(key, tenantId)).toBe(false);
  });
});

describe('isDefaultCertificateDesign', () => {
  it('el de siempre lo es; con un cambio, ya no', () => {
    expect(isDefaultCertificateDesign(normalizeCertificateDesign({}))).toBe(true);
    expect(isDefaultCertificateDesign(normalizeCertificateDesign({ frame: 'none' }))).toBe(false);
  });
});
