'use client';

/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/icon';
import { Button } from '@/components/ui/button';
import { certificateTemplatesApi, type CertificateTemplateInput } from './client';

/** Cuánto se espera tras el último cambio antes de pedir otra vista previa. */
const DEBOUNCE_MS = 600;

interface Props {
  /**
   * El borrador tal como se mandaría a guardar, o `null` si todavía no se puede
   * pintar (falta el cuerpo, los márgenes no caben…).
   */
  draft: CertificateTemplateInput | null;
}

/**
 * La vista previa del certificado, al lado del formulario.
 *
 * Es el PDF DE VERDAD —el mismo renderer que emite— dentro de un `<iframe>`, no
 * una imitación en HTML: con tipografías embebidas, un fondo propio y texto que
 * se encoge para caber, una imitación acabaría enseñando otra cosa. Se vuelve a
 * pedir sola un momento después de cada cambio.
 *
 * Un navegador de móvil no pinta un PDF dentro de un marco; para eso (y para
 * verlo grande) está «Abrir en otra pestaña», que funciona en todos.
 */
export function TemplatePreview({ draft }: Props) {
  const t = useTranslations('formadorAula');
  const [url, setUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const current = useRef<string | null>(null);
  // El borrador cambia de identidad en cada render: lo que decide si hay que
  // volver a pedir es su contenido.
  const serialized = draft ? JSON.stringify(draft) : null;

  useEffect(() => {
    if (!serialized) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setStatus('loading');
      try {
        const blob = await certificateTemplatesApi.preview(
          JSON.parse(serialized) as CertificateTemplateInput,
        );
        if (cancelled) return;
        const next = URL.createObjectURL(blob);
        if (current.current) URL.revokeObjectURL(current.current);
        current.current = next;
        setUrl(next);
        setStatus('idle');
      } catch {
        if (!cancelled) setStatus('error');
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [serialized]);

  // Al salir del editor, se suelta el último PDF.
  useEffect(
    () => () => {
      if (current.current) URL.revokeObjectURL(current.current);
    },
    [],
  );

  return (
    <div className="space-y-2" data-testid="cert-preview" data-status={status}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold text-text">
            {t('certTemplates.previewTitle')}
          </h3>
          <p className="text-xs text-text-muted">{t('certTemplates.previewHint')}</p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!url}
          onClick={() => {
            if (url) window.open(url, '_blank', 'noopener');
          }}
        >
          <Icon name="eye" size={14} />
          {t('certTemplates.previewOpen')}
        </Button>
      </div>

      <div className="relative aspect-[297/210] w-full overflow-hidden rounded-lg border border-border bg-surface-2">
        {url ? (
          <iframe
            // Sin barra de herramientas y ajustado al hueco: aquí solo se mira.
            src={`${url}#toolbar=0&navpanes=0&view=Fit`}
            title={t('certTemplates.previewFrameTitle')}
            data-testid="cert-preview-frame"
            className="h-full w-full"
          />
        ) : (
          <div className="grid h-full place-items-center px-6 text-center text-sm text-text-muted">
            {draft ? t('certTemplates.previewUpdating') : t('certTemplates.previewEmpty')}
          </div>
        )}
        {status === 'loading' && url ? (
          <span className="absolute right-2 top-2 rounded-md bg-surface px-2 py-1 text-xs text-text-muted shadow">
            {t('certTemplates.previewUpdating')}
          </span>
        ) : null}
      </div>

      {status === 'error' ? (
        <p role="alert" className="text-sm text-danger-700">
          {t('certTemplates.previewError')}
        </p>
      ) : null}
    </div>
  );
}
