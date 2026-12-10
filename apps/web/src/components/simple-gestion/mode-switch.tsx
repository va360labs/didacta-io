'use client';

/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Icon, type IconName } from '@/components/icon';
import { switchMode, type ModeSwitchResult, type ModeTarget } from '@/lib/mode-switch';
import { simpleModeApi } from '@/lib/simple-mode';
import { cn } from '@/lib/utils';

/**
 * El cambio de modo con sus textos. Lo usan los botones de Ajustes y la
 * entrada del menú del avatar: la misma confirmación, la misma llamada, el
 * mismo destino y el mismo error en los cuatro sitios.
 */
export function useModeSwitch() {
  const t = useTranslations('modoSencilloGestion.ajustes');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const switchTo = useCallback(
    async (target: ModeTarget): Promise<ModeSwitchResult> => {
      const result = await switchMode(target, t('modoConfirmar'), {
        confirm: (message) => window.confirm(message),
        setSimpleMode: (enabled) => {
          setFailed(false);
          setBusy(true);
          return simpleModeApi.setEnabled(enabled);
        },
        navigate: (href) => window.location.assign(href),
      });
      if (result === 'failed') {
        setFailed(true);
        setBusy(false);
      }
      return result;
    },
    [t],
  );

  return {
    switchTo,
    busy,
    failed,
    label: (target: ModeTarget) => (target === 'full' ? t('modoBoton') : t('volverBoton')),
    busyLabel: t('volverCambiando'),
    errorMessage: t('error'),
  };
}

const ICONS: Record<ModeTarget, IconName> = { full: 'layout', simple: 'sparkles' };

/**
 * Entrada «Cambiar al modo completo» / «Volver al modo sencillo» del menú del
 * avatar. `target` sale de `modeSwitchOffer`: `null` (no administra el aula o
 * aún no se sabe el modo) no pinta nada.
 *
 *  - `avatar`: menú desplegable del avatar del modo sencillo.
 *  - `sidebar`: tira de usuario de la barra lateral del modo completo.
 *  - `rail`: la misma barra plegada a iconos (el texto va en el tooltip).
 */
export function ModeSwitchMenuEntry({
  target,
  variant,
}: {
  target: ModeTarget | null;
  variant: 'avatar' | 'sidebar' | 'rail';
}) {
  const m = useModeSwitch();
  if (!target) return null;
  const label = m.busy ? m.busyLabel : m.label(target);
  const common = {
    type: 'button' as const,
    onClick: () => void m.switchTo(target),
    disabled: m.busy,
    'data-testid': 'menu-cambio-modo',
    'data-target': target,
  };

  if (variant === 'rail') {
    return (
      <>
        <button
          {...common}
          aria-label={m.label(target)}
          title={m.failed ? m.errorMessage : m.label(target)}
          className={cn(
            'grid h-8 w-8 place-items-center rounded-lg transition-colors hover:bg-white/8 disabled:opacity-60',
            m.failed ? 'text-[#FF6F61]' : 'text-white/50 hover:text-white/90',
          )}
        >
          <Icon name={ICONS[target]} size={16} />
        </button>
        {m.failed ? (
          <span role="alert" className="sr-only">
            {m.errorMessage}
          </span>
        ) : null}
      </>
    );
  }

  if (variant === 'sidebar') {
    return (
      <div className="mb-2">
        <button
          {...common}
          className="group flex w-full items-center gap-2.5 rounded-xl px-2 py-1.25 text-left text-[13px] font-medium text-white/60 transition-colors hover:bg-white/5 hover:text-white/90 disabled:opacity-60"
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white/6 text-white/55 transition-colors group-hover:bg-white/10 group-hover:text-white/90">
            <Icon name={ICONS[target]} size={15} />
          </span>
          <span className="flex-1 truncate">{label}</span>
        </button>
        {m.failed ? (
          <p role="alert" className="mt-1 px-2 text-[11px] font-semibold text-[#FF8A80]">
            {m.errorMessage}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <button
        {...common}
        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-text hover:bg-bg-subtle disabled:opacity-60"
      >
        <Icon name={ICONS[target]} size={18} />
        {label}
      </button>
      {m.failed ? (
        <p role="alert" className="px-3 pb-1 text-xs font-semibold text-danger-700">
          {m.errorMessage}
        </p>
      ) : null}
    </>
  );
}
