'use client';

/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { useId, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ApiHttpError } from '@/lib/api-client';
import { apiErrorMessage } from '@/lib/i18n/api-error';
import { cn } from '@/lib/utils';
import { certificateTemplatesApi } from './client';
import {
  CERTIFICATE_ALIGNS,
  CERTIFICATE_BACKGROUND_ACCEPT,
  CERTIFICATE_BACKGROUND_MAX_BYTES,
  CERTIFICATE_FONTS,
  CERTIFICATE_FRAMES,
  CERTIFICATE_MARGIN_SIDES,
  CERTIFICATE_MIN_CONTENT_MM,
  certificateMarginsAreValid,
  defaultCertificateDesign,
  maxCertificateMargin,
  parseCertificateMargin,
  type CertificateDesign,
} from './design';

/** El color de texto que se propone al activar «color propio»: claro. */
const DEFAULT_CUSTOM_TEXT_COLOR = '#ffffff';
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

interface Props {
  design: CertificateDesign;
  onChange: (design: CertificateDesign) => void;
  /** URL del fondo actual, para la miniatura (la clave va en `design`). */
  backgroundUrl: string | null;
  onBackgroundUrl: (url: string | null) => void;
  disabled?: boolean;
}

/**
 * El apartado «Diseño» del editor de plantillas: tipografía, marco, imagen de
 * fondo, color del texto y distribución. No guarda nada: sube el fondo (que es
 * lo único que necesita ir al servidor antes) y avisa de cada cambio.
 */
export function TemplateDesignFields({
  design,
  onChange,
  backgroundUrl,
  onBackgroundUrl,
  disabled,
}: Props) {
  const t = useTranslations('formadorAula');
  const tErrors = useTranslations('errors');
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const textColorId = useId();

  const set = (patch: Partial<CertificateDesign>) => onChange({ ...design, ...patch });
  const marginsValid = certificateMarginsAreValid(design.margins);

  async function uploadBackground(file: File) {
    if (file.size > CERTIFICATE_BACKGROUND_MAX_BYTES) {
      setUploadError(t('certTemplates.backgroundTooBig'));
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      const uploaded = await certificateTemplatesApi.uploadBackground(file);
      // Un diseño a página completa trae su propio marco: el de Didacta se
      // quita al poner el primer fondo. Quien lo quiera lo vuelve a elegir.
      set({
        backgroundKey: uploaded.key,
        ...(design.backgroundKey ? {} : { frame: 'none' as const }),
      });
      onBackgroundUrl(uploaded.url);
    } catch (e) {
      setUploadError(
        e instanceof ApiHttpError
          ? apiErrorMessage(e, tErrors)
          : t('certTemplates.backgroundError'),
      );
    } finally {
      setUploading(false);
    }
  }

  function removeBackground() {
    set({ backgroundKey: null });
    onBackgroundUrl(null);
    setUploadError(null);
  }

  return (
    <div className="space-y-6">
      {/* ── Tipografía ─────────────────────────────────────────────────────── */}
      <OptionGroup
        label={t('certTemplates.fontLabel')}
        value={design.font}
        options={CERTIFICATE_FONTS}
        onChange={(font) => set({ font })}
        disabled={disabled}
        className="sm:grid-cols-2 xl:grid-cols-3"
        render={(font) => (
          <>
            <span className="block text-sm font-semibold text-text">
              {t(`certTemplates.font.${font}`)}
            </span>
            <span className="block text-xs text-text-muted">
              {t(`certTemplates.fontHint.${font}`)}
            </span>
          </>
        )}
      />

      {/* ── Marco ──────────────────────────────────────────────────────────── */}
      <OptionGroup
        label={t('certTemplates.frameLabel')}
        value={design.frame}
        options={CERTIFICATE_FRAMES}
        onChange={(frame) => set({ frame })}
        disabled={disabled}
        className="grid-cols-2 sm:grid-cols-4"
        render={(frame) => (
          <span className="block text-sm font-medium text-text">
            {t(`certTemplates.frame.${frame}`)}
          </span>
        )}
      />

      {/* ── Imagen de fondo ────────────────────────────────────────────────── */}
      <div className="space-y-2">
        <Label>{t('certTemplates.backgroundLabel')}</Label>
        <p className="text-xs text-text-muted">{t('certTemplates.backgroundHint')}</p>
        <div className="flex flex-wrap items-center gap-3">
          {backgroundUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- miniatura de un fichero subido, de dominio variable
            <img
              src={backgroundUrl}
              alt={t('certTemplates.backgroundAlt')}
              data-testid="cert-background-thumb"
              className="aspect-[297/210] h-20 rounded-md border border-border object-cover"
            />
          ) : null}
          <input
            ref={fileInput}
            type="file"
            accept={CERTIFICATE_BACKGROUND_ACCEPT}
            className="sr-only"
            data-testid="cert-background-input"
            aria-label={t('certTemplates.backgroundLabel')}
            disabled={disabled || uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Se vacía el campo: elegir otra vez el MISMO fichero tiene que
              // volver a disparar el cambio.
              e.target.value = '';
              if (file) void uploadBackground(file);
            }}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled || uploading}
            onClick={() => fileInput.current?.click()}
          >
            <Icon name="image" size={14} />
            {uploading
              ? t('certTemplates.backgroundUploading')
              : design.backgroundKey
                ? t('certTemplates.backgroundReplace')
                : t('certTemplates.backgroundUpload')}
          </Button>
          {design.backgroundKey ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || uploading}
              onClick={removeBackground}
            >
              <Icon name="trash" size={13} />
              {t('certTemplates.backgroundRemove')}
            </Button>
          ) : null}
        </div>
        {uploadError ? (
          <p role="alert" className="text-sm text-danger-700">
            {uploadError}
          </p>
        ) : null}
      </div>

      {/* ── Color del texto ────────────────────────────────────────────────── */}
      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <Switch
            checked={design.textColor !== null}
            onCheckedChange={(on) => set({ textColor: on ? DEFAULT_CUSTOM_TEXT_COLOR : null })}
            label={t('certTemplates.textColorLabel')}
            disabled={disabled}
          />
          <Label htmlFor={textColorId}>{t('certTemplates.textColorLabel')}</Label>
        </div>
        <p className="text-xs text-text-muted">{t('certTemplates.textColorHint')}</p>
        {design.textColor !== null ? (
          <ColorField
            id={textColorId}
            value={design.textColor}
            onChange={(textColor) => set({ textColor })}
            disabled={disabled}
          />
        ) : null}
      </div>

      {/* ── Distribución ───────────────────────────────────────────────────── */}
      <OptionGroup
        label={t('certTemplates.alignLabel')}
        value={design.align}
        options={CERTIFICATE_ALIGNS}
        onChange={(align) => set({ align })}
        disabled={disabled}
        className="grid-cols-3"
        render={(align) => (
          <span className="block text-sm font-medium text-text">
            {t(`certTemplates.align.${align}`)}
          </span>
        )}
      />

      <fieldset className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend className="text-sm font-medium text-text">
            {t('certTemplates.marginsLabel')}
          </legend>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => set({ margins: defaultCertificateDesign().margins })}
          >
            {t('certTemplates.marginsReset')}
          </Button>
        </div>
        <p className="text-xs text-text-muted">{t('certTemplates.marginsHint')}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {CERTIFICATE_MARGIN_SIDES.map((side) => (
            <div key={side} className="space-y-1">
              <Label htmlFor={`tpl-margin-${side}`} className="text-xs">
                {t(`certTemplates.margin.${side}`)}
              </Label>
              <Input
                id={`tpl-margin-${side}`}
                type="number"
                inputMode="numeric"
                min={0}
                max={Math.max(maxCertificateMargin(side, design.margins), 0)}
                step={1}
                value={design.margins[side]}
                disabled={disabled}
                onChange={(e) =>
                  set({
                    margins: { ...design.margins, [side]: parseCertificateMargin(e.target.value) },
                  })
                }
              />
            </div>
          ))}
        </div>
        {!marginsValid ? (
          <p role="alert" className="text-sm text-danger-700">
            {t('certTemplates.marginsTooBig', {
              width: CERTIFICATE_MIN_CONTENT_MM.width,
              height: CERTIFICATE_MIN_CONTENT_MM.height,
            })}
          </p>
        ) : null}
      </fieldset>

      {/* ── Cabecera ───────────────────────────────────────────────────────── */}
      <div className="space-y-3">
        <ToggleRow
          label={t('certTemplates.showLogoLabel')}
          checked={design.showLogo}
          onChange={(showLogo) => set({ showLogo })}
          disabled={disabled}
        />
        <ToggleRow
          label={t('certTemplates.showTitleLabel')}
          checked={design.showTitle}
          onChange={(showTitle) => set({ showTitle })}
          disabled={disabled}
        />
      </div>
    </div>
  );
}

/** Un grupo de opciones excluyentes, como tarjetas. */
function OptionGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  render,
  disabled,
  className,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
  render: (option: T) => ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div className="space-y-2">
      <span className="text-sm font-medium text-text">{label}</span>
      <div role="radiogroup" aria-label={label} className={cn('grid gap-2', className)}>
        {options.map((option) => {
          const selected = option === value;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={selected}
              data-option={option}
              disabled={disabled}
              onClick={() => onChange(option)}
              className={cn(
                'rounded-lg border px-3 py-2 text-left transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                selected
                  ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500'
                  : 'border-border-strong bg-surface hover:bg-surface-2',
                disabled && 'cursor-not-allowed opacity-60',
              )}
            >
              {render(option)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <Switch checked={checked} onCheckedChange={onChange} label={label} disabled={disabled} />
      <span className="text-sm text-text">{label}</span>
    </div>
  );
}

/** Un color: el selector del sistema y, al lado, el hexadecimal para pegarlo. */
export function ColorField({
  id,
  value,
  onChange,
  disabled,
  required,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        aria-hidden="true"
        tabIndex={-1}
        // El selector solo entiende #rrggbb: mientras se teclea algo a medias
        // se queda en el último color válido.
        value={HEX_RE.test(value) ? value : '#000000'}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-border-strong bg-surface p-1"
      />
      <Input
        id={id}
        required={required}
        pattern="^#[0-9a-fA-F]{6}$"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="#0f172a"
        disabled={disabled}
        className="font-mono"
      />
    </div>
  );
}
