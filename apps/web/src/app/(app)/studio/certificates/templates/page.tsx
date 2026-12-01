'use client';

/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ApiHttpError } from '@/lib/api-client';
import { apiErrorMessage } from '@/lib/i18n/api-error';
import {
  CERTIFICATE_SUBTITLE_MAX,
  CERTIFICATE_TITLE_MAX,
  certificateMarginsAreValid,
  certificateTemplatesApi,
  defaultCertificateDesign,
  type CertificateDesign,
  type CertificateTemplate,
  type CertificateTemplateInput,
} from '@/modules/certificates';
import { ColorField, TemplateDesignFields } from '@/modules/certificates/template-design-fields';
import { TemplatePreview } from '@/modules/certificates/template-preview';

/** El borrador del formulario: como la entrada de la API, con el diseño entero. */
type Draft = Omit<CertificateTemplateInput, 'design'> & { design: CertificateDesign };

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/** Lo que se manda a la API: los campos vacíos, como «sin valor». */
function toPayload(draft: Draft): CertificateTemplateInput {
  return {
    ...draft,
    logoUrl: draft.logoUrl ? draft.logoUrl : null,
    signerName: draft.signerName || null,
    signerTitle: draft.signerTitle || null,
    design: {
      ...draft.design,
      title: draft.design.title?.trim() || null,
      subtitle: draft.design.subtitle?.trim() || null,
    },
  };
}

/**
 * ¿Se puede pintar ya una vista previa? Hace falta lo mismo que para guardar,
 * menos el nombre: es interno y no sale en el certificado.
 */
function previewable(draft: Draft): boolean {
  return (
    draft.body.trim().length > 0 &&
    HEX_RE.test(draft.primaryColor ?? '') &&
    (draft.design.textColor === null || HEX_RE.test(draft.design.textColor)) &&
    certificateMarginsAreValid(draft.design.margins)
  );
}

export default function CertificateTemplatesPage() {
  const t = useTranslations('formadorAula');
  const tErrors = useTranslations('errors');
  const emptyDraft = (): Draft => ({
    name: '',
    body: t('certTemplates.defaultBody'),
    primaryColor: '#0f172a',
    logoUrl: '',
    signerName: '',
    signerTitle: '',
    isDefault: false,
    design: defaultCertificateDesign(),
  });
  const [items, setItems] = useState<CertificateTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<CertificateTemplate | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);

  async function reload() {
    try {
      setItems(await certificateTemplatesApi.list());
      setError(null);
    } catch (e) {
      setError(
        e instanceof ApiHttpError ? apiErrorMessage(e, tErrors) : t('certTemplates.loadError'),
      );
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  function startCreate() {
    setEditing(null);
    setDraft(emptyDraft());
    setBackgroundUrl(null);
    setShowForm(true);
  }

  function startEdit(tpl: CertificateTemplate) {
    setEditing(tpl);
    setDraft({
      name: tpl.name,
      body: tpl.body,
      primaryColor: tpl.primaryColor,
      logoUrl: tpl.logoUrl ?? '',
      signerName: tpl.signerName ?? '',
      signerTitle: tpl.signerTitle ?? '',
      isDefault: tpl.isDefault,
      design: { ...tpl.design, margins: { ...tpl.design.margins } },
    });
    setBackgroundUrl(tpl.backgroundUrl);
    setShowForm(true);
  }

  function cancel() {
    setShowForm(false);
    setEditing(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = toPayload(draft);
      if (editing) {
        await certificateTemplatesApi.update(editing.id, payload);
      } else {
        await certificateTemplatesApi.create(payload);
      }
      setShowForm(false);
      setEditing(null);
      await reload();
    } catch (e) {
      setError(
        e instanceof ApiHttpError ? apiErrorMessage(e, tErrors) : t('certTemplates.saveError'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSetDefault(tpl: CertificateTemplate) {
    setBusy(true);
    try {
      await certificateTemplatesApi.setDefault(tpl.id);
      await reload();
    } catch (e) {
      setError(
        e instanceof ApiHttpError
          ? apiErrorMessage(e, tErrors)
          : t('certTemplates.setDefaultError'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(tpl: CertificateTemplate) {
    if (!confirm(t('certTemplates.confirmDelete', { name: tpl.name }))) return;
    setBusy(true);
    try {
      await certificateTemplatesApi.remove(tpl.id);
      await reload();
    } catch (e) {
      setError(
        e instanceof ApiHttpError ? apiErrorMessage(e, tErrors) : t('certTemplates.deleteError'),
      );
    } finally {
      setBusy(false);
    }
  }

  const setDesign = (design: CertificateDesign) => setDraft((d) => ({ ...d, design }));
  const canSave = certificateMarginsAreValid(draft.design.margins);
  // La vista previa no necesita nombre (es interno); la API sí pide uno.
  const previewDraft = previewable(draft)
    ? toPayload({ ...draft, name: draft.name || 'preview', isDefault: false })
    : null;

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {t('certTemplates.title')}
          </h1>
          <p className="mt-1 max-w-3xl text-text-muted">
            {t.rich('certTemplates.intro', {
              strong: (chunks) => <strong>{chunks}</strong>,
            })}
          </p>
        </div>
        <Button type="button" onClick={startCreate} disabled={showForm}>
          <Icon name="plus" size={16} />
          {t('certTemplates.newTemplate')}
        </Button>
      </header>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-danger-100 bg-danger-50 p-3 text-sm text-danger-700"
        >
          {error}
        </div>
      ) : null}

      {showForm ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {editing ? t('certTemplates.editTemplate') : t('certTemplates.newTemplate')}
            </CardTitle>
            <CardDescription>{t('certTemplates.editorIntro')}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
              <form onSubmit={submit} className="space-y-8">
                {/* ── Contenido ──────────────────────────────────────────── */}
                <FormSection title={t('certTemplates.sectionContent')}>
                  <div className="space-y-1.5">
                    <Label htmlFor="tpl-name">{t('certTemplates.nameLabel')}</Label>
                    <Input
                      id="tpl-name"
                      required
                      maxLength={120}
                      value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                      placeholder={t('certTemplates.namePlaceholder')}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tpl-body">{t('certTemplates.bodyLabel')}</Label>
                    <Textarea
                      id="tpl-body"
                      required
                      rows={4}
                      maxLength={2000}
                      value={draft.body}
                      onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                    />
                    <p className="text-xs text-text-muted">
                      {t('certTemplates.variablesIntro')}{' '}
                      <code className="font-mono">{'{{alumno}}'}</code>,{' '}
                      <code className="font-mono">{'{{curso}}'}</code>,{' '}
                      <code className="font-mono">{'{{fecha}}'}</code>,{' '}
                      <code className="font-mono">{'{{numero}}'}</code>.
                    </p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-title">{t('certTemplates.titleLabel')}</Label>
                      <Input
                        id="tpl-title"
                        maxLength={CERTIFICATE_TITLE_MAX}
                        value={draft.design.title ?? ''}
                        onChange={(e) => setDesign({ ...draft.design, title: e.target.value })}
                        placeholder={t('certTemplates.titlePlaceholder')}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-subtitle">{t('certTemplates.subtitleLabel')}</Label>
                      <Input
                        id="tpl-subtitle"
                        maxLength={CERTIFICATE_SUBTITLE_MAX}
                        value={draft.design.subtitle ?? ''}
                        onChange={(e) => setDesign({ ...draft.design, subtitle: e.target.value })}
                        placeholder={t('certTemplates.subtitlePlaceholder')}
                      />
                    </div>
                    <p className="text-xs text-text-muted sm:col-span-2">
                      {t('certTemplates.titleHint')}
                    </p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-signer">{t('certTemplates.signerNameLabel')}</Label>
                      <Input
                        id="tpl-signer"
                        maxLength={200}
                        value={draft.signerName ?? ''}
                        onChange={(e) => setDraft({ ...draft, signerName: e.target.value })}
                        placeholder={t('certTemplates.signerNamePlaceholder')}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-signer-title">
                        {t('certTemplates.signerTitleLabel')}
                      </Label>
                      <Input
                        id="tpl-signer-title"
                        maxLength={200}
                        value={draft.signerTitle ?? ''}
                        onChange={(e) => setDraft({ ...draft, signerTitle: e.target.value })}
                        placeholder={t('certTemplates.signerTitlePlaceholder')}
                      />
                    </div>
                  </div>
                </FormSection>

                {/* ── Marca ──────────────────────────────────────────────── */}
                <FormSection title={t('certTemplates.sectionBrand')}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-color">{t('certTemplates.colorLabel')}</Label>
                      <ColorField
                        id="tpl-color"
                        required
                        value={draft.primaryColor ?? '#0f172a'}
                        onChange={(primaryColor) => setDraft({ ...draft, primaryColor })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="tpl-logo">{t('certTemplates.logoLabel')}</Label>
                      <Input
                        id="tpl-logo"
                        type="url"
                        value={draft.logoUrl ?? ''}
                        onChange={(e) => setDraft({ ...draft, logoUrl: e.target.value })}
                        placeholder="https://..."
                      />
                    </div>
                  </div>
                </FormSection>

                {/* ── Diseño ─────────────────────────────────────────────── */}
                <FormSection title={t('certTemplates.sectionDesign')}>
                  <TemplateDesignFields
                    design={draft.design}
                    onChange={setDesign}
                    backgroundUrl={backgroundUrl}
                    onBackgroundUrl={setBackgroundUrl}
                    disabled={busy}
                  />
                </FormSection>

                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.isDefault ?? false}
                    onChange={(e) => setDraft({ ...draft, isDefault: e.target.checked })}
                  />
                  {t('certTemplates.markDefaultLabel')}
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={busy || !canSave}>
                    {busy
                      ? t('certTemplates.saving')
                      : editing
                        ? t('certTemplates.saveChanges')
                        : t('certTemplates.createTemplate')}
                  </Button>
                  <Button type="button" variant="ghost" onClick={cancel} disabled={busy}>
                    {t('certTemplates.cancel')}
                  </Button>
                </div>
              </form>

              <div className="lg:sticky lg:top-6 lg:self-start">
                <TemplatePreview draft={previewDraft} />
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {items === null ? (
        <div className="space-y-2">
          <div className="skeleton h-24 w-full" />
          <div className="skeleton h-24 w-full" />
        </div>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-12 text-center">
            <div
              aria-hidden="true"
              className="grid h-20 w-20 place-items-center rounded-2xl"
              style={{
                background: 'var(--didacta-info-bg)',
                color: 'var(--didacta-info-fg)',
              }}
            >
              <Icon name="award" size={40} />
            </div>
            <h3 className="font-display text-2xl font-semibold">{t('certTemplates.emptyTitle')}</h3>
            <p className="max-w-md text-text-muted">
              {t.rich('certTemplates.emptyHint', {
                strong: (chunks) => <strong>{chunks}</strong>,
              })}
            </p>
            <Button type="button" onClick={startCreate} className="mt-2">
              <Icon name="plus" size={16} />
              {t('certTemplates.createFirst')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {items.map((tpl) => (
            <Card key={tpl.id} data-testid="cert-template">
              <CardContent className="flex flex-wrap items-start gap-4 p-4">
                {tpl.backgroundUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- miniatura de un fichero subido, de dominio variable
                  <img
                    src={tpl.backgroundUrl}
                    alt=""
                    className="aspect-[297/210] h-12 shrink-0 rounded-md border border-border object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-xl text-white"
                    style={{ background: tpl.primaryColor }}
                  >
                    <Icon name="award" size={22} />
                  </span>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-base font-semibold leading-tight text-text">
                      {tpl.name}
                    </h3>
                    {tpl.isDefault ? (
                      <Badge variant="success" dot>
                        {t('certTemplates.defaultBadge')}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="line-clamp-2 text-sm text-text-muted">{tpl.body}</p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-subtle">
                    <span className="font-mono">{tpl.primaryColor}</span>
                    <span>· {t(`certTemplates.font.${tpl.design.font}`)}</span>
                    {tpl.design.backgroundKey ? (
                      <span>· {t('certTemplates.withBackground')}</span>
                    ) : null}
                    {tpl.signerName ? (
                      <span>{t('certTemplates.signedBy', { name: tpl.signerName })}</span>
                    ) : null}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {!tpl.isDefault ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => handleSetDefault(tpl)}
                      disabled={busy}
                      size="sm"
                    >
                      {t('certTemplates.markDefault')}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => startEdit(tpl)}
                    disabled={busy}
                    size="sm"
                  >
                    <Icon name="edit" size={13} />
                    {t('certTemplates.edit')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(tpl)}
                    disabled={busy || tpl.isDefault}
                    title={tpl.isDefault ? t('certTemplates.cantDeleteDefault') : undefined}
                  >
                    <Icon name="trash" size={13} />
                    {t('certTemplates.delete')}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <h3 className="border-b border-border pb-2 font-display text-sm font-semibold uppercase tracking-wide text-text-muted">
        {title}
      </h3>
      {children}
    </section>
  );
}
