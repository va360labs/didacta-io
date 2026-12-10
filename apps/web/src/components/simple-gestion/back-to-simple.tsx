'use client';

/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { useTranslations } from 'next-intl';
import { Icon } from '@/components/icon';
import { useModeSwitch } from '@/components/simple-gestion/mode-switch';
import { authStorage } from '@/lib/auth-storage';
import { modeSwitchOffer } from '@/lib/mode-switch';
import { useSimpleMode } from '@/lib/simple-mode';

/**
 * «Volver al modo sencillo», en la configuración del modo COMPLETO. Ajustes
 * del modo sencillo promete «puedes volver cuando quieras» al pasar al
 * completo. Solo lo ve quien administra el aula (el servidor lo exige igual:
 * `PUT /admin/simple-mode`). La misma vuelta está en el menú del usuario de la
 * barra lateral (`ModeSwitchMenuEntry`), con la misma condición y el mismo cambio.
 */
export function BackToSimpleModeCard() {
  const t = useTranslations('modoSencilloGestion.ajustes');
  const simple = useSimpleMode();
  const modeSwitch = useModeSwitch();
  const roles = authStorage.getSession()?.user.roles;
  if (modeSwitchOffer(simple, roles) !== 'simple') return null;

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-surface p-4"
      data-testid="volver-sencillo"
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
          <Icon name="sparkles" size={20} />
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-text">{t('volverTitulo')}</p>
          <p className="mt-0.5 max-w-[62ch] text-sm text-text-muted">{t('volverTexto')}</p>
          {modeSwitch.failed ? (
            <p role="alert" className="mt-1 text-sm font-semibold text-danger-700">
              {modeSwitch.errorMessage}
            </p>
          ) : null}
        </div>
      </div>
      <button
        type="button"
        onClick={() => void modeSwitch.switchTo('simple')}
        disabled={modeSwitch.busy}
        className="h-10 shrink-0 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
      >
        {modeSwitch.busy ? modeSwitch.busyLabel : modeSwitch.label('simple')}
      </button>
    </div>
  );
}
