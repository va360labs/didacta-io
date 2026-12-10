import { describe, expect, it } from 'vitest';
import { scormContentType } from '../src/scorm.service';

/**
 * Con `X-Content-Type-Options: nosniff` el navegador no adivina el tipo: lo que
 * diga esta tabla es lo que hay. Un HTML que no sale como `text/html` no se
 * pinta, y un script o una hoja de estilos con otro tipo se bloquean — que es
 * un reproductor SCORM en blanco.
 */
describe('scormContentType', () => {
  it.each([
    ['index.html', 'text/html'],
    ['legacy/INDEX.HTM', 'text/html'],
    ['js/sco.js', 'text/javascript'],
    ['js/modulo.mjs', 'text/javascript'],
    ['css/sco.css', 'text/css'],
    ['datos/curso.json', 'application/json'],
    ['imsmanifest.xml', 'application/xml'],
    ['media/foto.PNG', 'image/png'],
    ['media/foto.jpeg', 'image/jpeg'],
    ['media/icono.svg', 'image/svg+xml'],
    ['media/clip.mp4', 'video/mp4'],
    ['media/voz.mp3', 'audio/mpeg'],
    ['media/subtitulos.vtt', 'text/vtt'],
    ['fonts/letra.woff2', 'font/woff2'],
    ['docs/guia.pdf', 'application/pdf'],
  ])('%s → %s', (path, type) => {
    expect(scormContentType(path)).toBe(type);
  });

  it.each(['sin-extension', 'datos/raro.xyz', 'carpeta.con.puntos/fichero'])(
    'lo que no conoce (%s) sale como binario, no se inventa un tipo',
    (path) => {
      expect(scormContentType(path)).toBe('application/octet-stream');
    },
  );

  it('sin charset: manda el que declare el propio fichero del paquete', () => {
    // La cabecera gana al `<meta charset>`: imponer UTF-8 rompería los acentos
    // de un paquete antiguo que viene en ISO-8859-1.
    for (const path of ['index.html', 'js/sco.js', 'css/sco.css']) {
      expect(scormContentType(path)).not.toContain('charset');
    }
  });
});
