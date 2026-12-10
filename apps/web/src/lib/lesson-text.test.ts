/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { describe, expect, it } from 'vitest';
import {
  isEmptyRichHtml,
  lessonMarkdownToHtml,
  textLessonContent,
  textLessonEditorHtml,
} from './lesson-text';

describe('lessonMarkdownToHtml: una lección antigua se abre en el editor como se veía', () => {
  it('títulos, párrafos con salto de línea, listas, negrita, cursiva y código', () => {
    const md = [
      '# Bienvenida',
      'Primera línea',
      'segunda línea con **negrita** y *cursiva* y `código`',
      '',
      '- uno',
      '- dos',
      '',
      '1. primero',
      '### Detalle',
    ].join('\n');
    expect(lessonMarkdownToHtml(md)).toBe(
      '<h2>Bienvenida</h2>' +
        '<p>Primera línea<br>segunda línea con <strong>negrita</strong> y <em>cursiva</em> y <code>código</code></p>' +
        '<ul><li><p>uno</p></li><li><p>dos</p></li></ul>' +
        '<ol><li><p>primero</p></li></ol>' +
        '<h3>Detalle</h3>',
    );
  });

  it('los enlaces markdown y las URL sueltas salen como enlace que abre en otra pestaña', () => {
    expect(
      lessonMarkdownToHtml('Mira [la guía](https://ejemplo.org/guia) o https://otra.org.'),
    ).toBe(
      '<p>Mira <a href="https://ejemplo.org/guia" target="_blank" rel="noopener noreferrer">la guía</a>' +
        ' o <a href="https://otra.org" target="_blank" rel="noopener noreferrer">https://otra.org</a>.</p>',
    );
  });

  it('escapa el HTML escrito a mano: en una lección de texto era texto, y lo sigue siendo', () => {
    expect(lessonMarkdownToHtml('<img src=x onerror=alert(1)> & "comillas"')).toBe(
      '<p>&lt;img src=x onerror=alert(1)&gt; &amp; &quot;comillas&quot;</p>',
    );
  });

  it('una @ no es una mención fuera de la comunidad', () => {
    expect(lessonMarkdownToHtml('Escribe a @soporte')).toBe('<p>Escribe a @soporte</p>');
  });

  it('vacío o solo espacios → nada', () => {
    expect(lessonMarkdownToHtml('')).toBe('');
    expect(lessonMarkdownToHtml('  \n ')).toBe('');
  });
});

describe('textLessonEditorHtml', () => {
  it('si ya hay HTML, manda el HTML', () => {
    expect(textLessonEditorHtml({ html: '<p>nuevo</p>', text: 'viejo' })).toBe('<p>nuevo</p>');
  });

  it('si solo hay texto antiguo, lo convierte', () => {
    expect(textLessonEditorHtml({ text: '**hola**' })).toBe('<p><strong>hola</strong></p>');
  });

  it('control: un HTML vacío no tapa el texto antiguo', () => {
    expect(textLessonEditorHtml({ html: '  ', text: 'hola' })).toBe('<p>hola</p>');
  });

  it('acepta `body` (importaciones) y el contenido ausente', () => {
    expect(textLessonEditorHtml({ body: 'importado' })).toBe('<p>importado</p>');
    expect(textLessonEditorHtml(null)).toBe('');
  });
});

describe('isEmptyRichHtml', () => {
  it('lo que deja el editor al borrarlo todo está vacío', () => {
    expect(isEmptyRichHtml('')).toBe(true);
    expect(isEmptyRichHtml('<p></p>')).toBe(true);
    expect(isEmptyRichHtml('<p>&nbsp; </p><p><br></p>')).toBe(true);
  });

  it('una imagen sola sí es contenido', () => {
    expect(isEmptyRichHtml('<p><img src="/api/v1/storage/file/x.webp"></p>')).toBe(false);
  });

  it('control: con texto no está vacío', () => {
    expect(isEmptyRichHtml('<p>a</p>')).toBe(false);
  });
});

describe('textLessonContent: guardar no se lleva por delante lo que el editor no toca', () => {
  it('conserva el resto de campos y sustituye el texto antiguo por el HTML', () => {
    expect(
      textLessonContent({ text: 'viejo', body: 'importado', otraCosa: 7 }, '<p>nuevo</p>'),
    ).toEqual({ otraCosa: 7, html: '<p>nuevo</p>' });
  });

  it('borrarlo todo deja la lección sin contenido de verdad', () => {
    expect(textLessonContent({ html: '<p>a</p>' }, '<p></p>')).toEqual({ html: '' });
  });

  it('sin contenido previo', () => {
    expect(textLessonContent(undefined, '<p>a</p>')).toEqual({ html: '<p>a</p>' });
  });
});
