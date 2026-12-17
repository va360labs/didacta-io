/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { cn } from '@/lib/utils';

/**
 * «120/300» bajo un campo con límite. Va siempre con el `maxLength` del campo:
 * el navegador corta en silencio al pegar un texto largo, y el contador en
 * naranja es lo que avisa de que no ha entrado entero.
 */
export function CharCounter({ id, value, max }: { id: string; value: string; max: number }) {
  return (
    <p
      id={id}
      className={cn(
        'text-right text-xs tabular-nums',
        value.length >= max ? 'font-semibold text-warning-700' : 'text-text-subtle',
      )}
    >
      {value.length}/{max}
    </p>
  );
}
