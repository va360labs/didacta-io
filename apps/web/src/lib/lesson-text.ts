/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { parseRichBlocks, type RichNode } from '@/components/rich-body';

/**
 * Contenido de una lección de TEXTO.
 *
 * Hasta la beta.30 una lección de texto era una caja de texto plano que el
 * alumno veía con un Markdown mínimo (`content.text`): los enlaces existían
 * pero había que saber escribir `[texto](https://…)`, y las imágenes no
 * existían. Un creador lo preguntó por soporte (10-dic-2026): «no veo cómo
 * meter enlaces» y «¿puedo alternar texto e imagen?».
 *
 * Ahora se edita con el mismo editor visual que ya usaba el contenido
 * complementario del vídeo (negrita, títulos, listas, enlace, imagen subida al
 * aula) y se guarda como HTML en `content.html`, que el servidor sanea al
 * guardar (`sanitizeLessonContent`) y el navegador vuelve a sanear al pintar.
 *
 * Las lecciones antiguas NO se migran en la base de datos: siguen con su
 * `content.text` y se ven igual que antes. Solo al abrirlas en el editor se
 * convierten a HTML, y al guardarlas pasan a `content.html`.
 */

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inlineToHtml(nodes: RichNode[]): string {
  return nodes
    .map((n) => {
      switch (n.type) {
        case 'link':
          return `<a href="${escapeHtml(n.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(n.label)}</a>`;
        // Fuera de la comunidad una `@` no es una mención: texto tal cual.
        case 'mention':
          return escapeHtml(`@${n.handle}`);
        case 'code':
          return `<code>${escapeHtml(n.value)}</code>`;
        case 'bold':
          return `<strong>${inlineToHtml(n.children)}</strong>`;
        case 'italic':
          return `<em>${inlineToHtml(n.children)}</em>`;
        default:
          return escapeHtml(n.value);
      }
    })
    .join('');
}

/**
 * Pasa el Markdown mínimo de una lección antigua al HTML del editor visual,
 * con el MISMO intérprete que la pintaba (`parseRichBlocks`), para que lo que
 * el creador ve al abrirla sea lo que veía el alumno. El editor solo tiene
 * títulos de nivel 2 y 3: `#` y `##` pasan a h2, `###` a h3.
 */
export function lessonMarkdownToHtml(markdown: string): string {
  if (!markdown.trim()) return '';
  return parseRichBlocks(markdown)
    .map((block) => {
      if (block.type === 'heading') {
        const tag = block.level === 3 ? 'h3' : 'h2';
        return `<${tag}>${inlineToHtml(block.children)}</${tag}>`;
      }
      if (block.type === 'list') {
        const tag = block.ordered ? 'ol' : 'ul';
        const items = block.items.map((item) => `<li><p>${inlineToHtml(item)}</p></li>`).join('');
        return `<${tag}>${items}</${tag}>`;
      }
      return `<p>${block.lines.map(inlineToHtml).join('<br>')}</p>`;
    })
    .join('');
}

function stringField(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === 'string' ? value : '';
}

/** HTML con el que se abre una lección de texto en el editor. */
export function textLessonEditorHtml(content: Record<string, unknown> | null | undefined): string {
  const c = content ?? {};
  const html = stringField(c, 'html');
  if (html.trim()) return html;
  // `body` lo traen algunas importaciones; el tutor IA ya lo leía.
  return lessonMarkdownToHtml(stringField(c, 'text') || stringField(c, 'body'));
}

/**
 * ¿Está vacío lo que ha escrito el creador? El editor deja `<p></p>` cuando se
 * borra todo; eso no es contenido (y la lección diría «lista» sin serlo).
 */
export function isEmptyRichHtml(html: string): boolean {
  if (/<img\b/i.test(html)) return false;
  const text = html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  return text.length === 0;
}

/**
 * Contenido a guardar de una lección de texto. Conserva lo que el editor no
 * toca (la API sustituye el `content` entero al guardar) y quita el texto
 * antiguo: a partir de aquí manda `html`, y dejar los dos haría que el tutor
 * IA o el agente leyeran una versión vieja.
 */
export function textLessonContent(
  previous: Record<string, unknown> | null | undefined,
  html: string,
): Record<string, unknown> {
  const rest = { ...(previous ?? {}) };
  delete rest['text'];
  delete rest['body'];
  return { ...rest, html: isEmptyRichHtml(html) ? '' : html };
}
