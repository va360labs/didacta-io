/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

/**
 * `fontkit` no publica tipos. Aquí solo va lo que usa `fonts.ts`: abrir una
 * fuente y preguntarle qué caracteres trae.
 */
declare module 'fontkit' {
  export interface Font {
    readonly postscriptName: string;
    /** Los code points para los que la fuente tiene dibujo. */
    readonly characterSet: number[];
  }
  export function openSync(path: string): Font;
}
