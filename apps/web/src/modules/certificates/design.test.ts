import { describe, expect, it } from 'vitest';
import {
  certificateMarginsAreValid,
  defaultCertificateDesign,
  maxCertificateMargin,
  parseCertificateMargin,
} from './design';

describe('márgenes del certificado', () => {
  it('los de siempre valen', () => {
    expect(certificateMarginsAreValid(defaultCertificateDesign().margins)).toBe(true);
  });

  it('justo en el límite valen: quedan 120 × 110 mm', () => {
    expect(certificateMarginsAreValid({ top: 50, right: 89, bottom: 50, left: 88 })).toBe(true);
  });

  it.each([
    ['no dejan ancho', { top: 23, right: 89, bottom: 26, left: 89 }],
    ['no dejan alto', { top: 51, right: 32, bottom: 50, left: 32 }],
    ['uno negativo', { top: -1, right: 32, bottom: 26, left: 32 }],
    ['uno con decimales', { top: 23.5, right: 32, bottom: 26, left: 32 }],
  ])('%s → no valen', (_caso, margins) => {
    expect(certificateMarginsAreValid(margins)).toBe(false);
  });

  it('el máximo de un lado depende del de enfrente', () => {
    const margins = defaultCertificateDesign().margins; // 23 · 32 · 26 · 32
    expect(maxCertificateMargin('left', margins)).toBe(297 - 120 - 32);
    expect(maxCertificateMargin('right', margins)).toBe(297 - 120 - 32);
    expect(maxCertificateMargin('top', margins)).toBe(210 - 110 - 26);
    expect(maxCertificateMargin('bottom', margins)).toBe(210 - 110 - 23);
  });

  it('con el máximo de un lado, los márgenes siguen valiendo; con uno más, no', () => {
    const margins = defaultCertificateDesign().margins;
    const left = maxCertificateMargin('left', margins);
    expect(certificateMarginsAreValid({ ...margins, left })).toBe(true);
    expect(certificateMarginsAreValid({ ...margins, left: left + 1 })).toBe(false);
  });

  it.each([
    ['40', 40],
    ['40.7', 40],
    ['', 0],
    ['-5', 0],
    ['abc', 0],
  ])('lo que se escribe en el campo: %j → %i', (raw, mm) => {
    expect(parseCertificateMargin(raw)).toBe(mm);
  });

  it('cada llamada da un diseño nuevo: editar uno no toca el siguiente', () => {
    const uno = defaultCertificateDesign();
    uno.margins.top = 99;
    expect(defaultCertificateDesign().margins.top).toBe(23);
  });
});
