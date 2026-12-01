/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

/// Extension point del módulo `mod.certificates` hacia el core.
///
/// El catálogo agrega 2 sidebar items: `/my-certificates` (alumno,
/// grupo Aprendizaje) y `/studio/certificates/templates` (formador).

import type { ModuleWebExtension } from '@/lib/module-registry';

export const certificatesExtension: ModuleWebExtension = {
  name: 'mod.certificates',
  sidebarItems: [
    {
      group: 'Aprendizaje',
      href: '/my-certificates',
      label: 'Mis certificados',
      icon: 'award',
    },
    {
      group: 'Formador',
      href: '/studio/certificates/templates',
      label: 'Plantillas certificado',
      icon: 'award',
      requiresRole: 'formador',
    },
  ],
};

export {
  certificatesApi,
  certificateTemplatesApi,
  type Certificate,
  type CertificateBackgroundUpload,
  type CertificateTemplate,
  type CertificateTemplateInput,
  type PublicCertificateView,
} from './client';
export {
  CERTIFICATE_ALIGNS,
  CERTIFICATE_BACKGROUND_ACCEPT,
  CERTIFICATE_BACKGROUND_MAX_BYTES,
  CERTIFICATE_FONTS,
  CERTIFICATE_FRAMES,
  CERTIFICATE_MARGIN_SIDES,
  CERTIFICATE_MIN_CONTENT_MM,
  CERTIFICATE_SUBTITLE_MAX,
  CERTIFICATE_TITLE_MAX,
  certificateMarginsAreValid,
  defaultCertificateDesign,
  maxCertificateMargin,
  parseCertificateMargin,
  type CertificateAlign,
  type CertificateDesign,
  type CertificateFont,
  type CertificateFrame,
  type CertificateMarginSide,
  type CertificateMargins,
} from './design';
