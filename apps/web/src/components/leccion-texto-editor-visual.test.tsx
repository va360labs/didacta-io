// @vitest-environment jsdom

/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 *
 * Lección de texto con el editor visual (ticket de un creador, 10-dic-2026:
 * «¿puedo alternar texto e imagen?» y «no veo cómo meter enlaces»).
 *
 * Lo que guarda el editor (`content.html`) llega al alumno saneado con la
 * misma lista blanca que el complemento del vídeo: imágenes del aula y enlaces
 * sí; scripts, manejadores y esquemas raros no.
 */

import { describe, expect, it } from 'vitest';
import { lessonMarkdownToHtml } from '@/lib/lesson-text';
import { sanitizeRichHtml } from '@/lib/sanitize-html';
import { normalizeLinkHref } from './rich-text-editor';

const IMG = '/api/v1/storage/file/tenants/t1/uploads/1733-abc-pizarra.webp';

describe('lo que escribe el creador con el editor visual llega al alumno', () => {
  it('texto, imagen y texto, en ese orden, con la imagen del aula y el enlace', () => {
    const guardado =
      '<p>Antes de la imagen, mira <a href="https://ejemplo.org/guia" target="_blank" rel="noopener noreferrer">la guía</a>.</p>' +
      `<img class="rounded-md border border-border-soft" src="${IMG}" alt="pizarra.webp">` +
      '<p>Después de la imagen.</p>';
    const out = sanitizeRichHtml(guardado);
    expect(out).toContain(`src="${IMG}"`);
    expect(out).toContain('href="https://ejemplo.org/guia"');
    expect(out.indexOf('Antes')).toBeLessThan(out.indexOf('<img'));
    expect(out.indexOf('<img')).toBeLessThan(out.indexOf('Después'));
  });

  it('seguro: fuera scripts, manejadores, iframes y enlaces javascript:', () => {
    const out = sanitizeRichHtml(
      '<p onclick="x()">a</p><script>alert(1)</script>' +
        '<img src=x onerror="alert(1)"><iframe src="https://evil.test"></iframe>' +
        '<a href="javascript:alert(1)">b</a>',
    );
    expect(out).not.toContain('<script');
    expect(out).not.toContain('onerror');
    expect(out).not.toContain('onclick');
    expect(out).not.toContain('<iframe');
    expect(out).not.toContain('javascript:');
  });

  it('una lección antigua convertida al abrirla pasa el saneado sin perder nada', () => {
    const html = lessonMarkdownToHtml('## Material\n- **gres**\n- [guía](https://ejemplo.org)');
    expect(sanitizeRichHtml(html)).toBe(html);
  });
});

describe('normalizeLinkHref: la dirección que escribe el creador en el botón de enlace', () => {
  it('sin https:// se le pone (antes quedaba un enlace roto al propio aula)', () => {
    expect(normalizeLinkHref('www.ejemplo.org')).toBe('https://www.ejemplo.org');
    expect(normalizeLinkHref(' ejemplo.org/guia ')).toBe('https://ejemplo.org/guia');
  });

  it('respeta http(s), correo, teléfono, rutas del sitio y anclas', () => {
    expect(normalizeLinkHref('https://a.org')).toBe('https://a.org');
    expect(normalizeLinkHref('http://a.org')).toBe('http://a.org');
    expect(normalizeLinkHref('mailto:hola@a.org')).toBe('mailto:hola@a.org');
    expect(normalizeLinkHref('tel:+34600000000')).toBe('tel:+34600000000');
    expect(normalizeLinkHref('/courses/x')).toBe('/courses/x');
    expect(normalizeLinkHref('#paso-2')).toBe('#paso-2');
  });

  it('un correo suelto se convierte en enlace de correo', () => {
    expect(normalizeLinkHref('hola@a.org')).toBe('mailto:hola@a.org');
  });

  it('vacío quita el enlace; un esquema peligroso no se acepta', () => {
    expect(normalizeLinkHref('   ')).toBe('');
    expect(normalizeLinkHref('javascript:alert(1)')).toBe('');
    expect(normalizeLinkHref('data:text/html,x')).toBe('');
  });
});
