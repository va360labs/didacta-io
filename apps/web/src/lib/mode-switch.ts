/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { administra } from './first-access';

/**
 * Cambio de modo del aula a mano (sencillo ⇄ completo).
 *
 * Se ofrece en Ajustes (botón «Cambiar al modo completo» del sencillo y tarjeta
 * «Volver al modo sencillo» del completo) y en el menú del avatar de los dos
 * armazones. Todos deciden si se ofrece y cambian de modo con esto, para que no
 * puedan contar ni hacer cosas distintas. Funciones puras: ver
 * `mode-switch.test.ts`; los textos y el estado los pone `useModeSwitch`.
 */

/** Modo al que se cambia. */
export type ModeTarget = 'full' | 'simple';

/**
 * Qué cambio se ofrece: al completo desde el sencillo y al sencillo desde el
 * completo, y solo a quien administra el aula (lo mismo que exige el servidor
 * en `PUT /admin/simple-mode`). Nada mientras no se sabe en qué modo está.
 */
export function modeSwitchOffer(
  simpleMode: boolean | null,
  roles: readonly string[] | null | undefined,
): ModeTarget | null {
  if (simpleMode === null || !administra(roles)) return null;
  return simpleMode ? 'full' : 'simple';
}

/** Adónde se llega tras cambiar: el panel del modo completo o «Empieza aquí». */
export const MODE_LANDING: Readonly<Record<ModeTarget, string>> = {
  full: '/admin',
  simple: '/start',
};

export type ModeSwitchResult = 'switched' | 'cancelled' | 'failed';

export interface ModeSwitchDeps {
  /** La pregunta de confirmación (el `confirm` del navegador). */
  confirm: (message: string) => boolean;
  /** `PUT /admin/simple-mode` con el modo nuevo. */
  setSimpleMode: (enabled: boolean) => Promise<unknown>;
  /** Navegación con recarga: cambia el armazón entero. */
  navigate: (href: string) => void;
}

/**
 * Cambia de modo. Pasar al completo se confirma antes (el menú entero cambia);
 * volver al sencillo, no. Si el servidor falla no se navega: quien llama
 * enseña el error y se puede volver a intentar.
 */
export async function switchMode(
  target: ModeTarget,
  confirmMessage: string,
  deps: ModeSwitchDeps,
): Promise<ModeSwitchResult> {
  if (target === 'full' && !deps.confirm(confirmMessage)) return 'cancelled';
  try {
    await deps.setSimpleMode(target === 'simple');
  } catch {
    return 'failed';
  }
  deps.navigate(MODE_LANDING[target]);
  return 'switched';
}
