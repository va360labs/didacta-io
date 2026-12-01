/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import type { DidactaModule, ModuleContext, DomainEvent } from '@didacta/core-kernel';
import { manifest } from './manifest.js';
import { CertificatesService } from './certificates.service.js';

export { manifest };
export { CertificatesService };
export {
  CERTIFICATE_BACKGROUND_MAX_BYTES,
  CERTIFICATE_REVOKE_REASON_REFUND,
} from './certificates.service.js';
export {
  CERTIFICATE_COPY,
  CERTIFICATE_LANGS,
  fillCertificateBody,
  renderCertificatePdf,
  toCertificateLang,
  type CertificateLang,
} from './pdf-renderer.js';
export {
  CERTIFICATE_ALIGNS,
  CERTIFICATE_FONTS,
  CERTIFICATE_FRAMES,
  CERTIFICATE_MIN_CONTENT_MM,
  CERTIFICATE_PAGE_MM,
  CERTIFICATE_SUBTITLE_MAX,
  CERTIFICATE_TITLE_MAX,
  DEFAULT_CERTIFICATE_DESIGN,
  certificateDesignSchema,
  isBackgroundKeyOfTenant,
  normalizeCertificateDesign,
  type CertificateAlign,
  type CertificateDesign,
  type CertificateDesignInput,
  type CertificateFont,
  type CertificateFrame,
  type CertificateMargins,
} from './design.js';
export {
  CertificatesError,
  CertificateNotFoundError,
  CertificateAlreadyIssuedError,
  CertificateNumberExhaustedError,
  TemplateBackgroundInvalidError,
  TemplateNotFoundError,
  TemplateNameTakenError,
  TemplateInUseError,
  TemplateIsDefaultError,
} from './errors.js';

interface CourseCompletedPayload {
  enrollmentId: string;
  courseId: string;
  userId: string;
}

/**
 * Factory que devuelve el módulo cableado con el service.
 * El handler de `learning.course.completed` necesita el service para emitir.
 * Por eso el módulo se construye dinámicamente con la instancia del service.
 */
export function buildCertificatesModule(service: CertificatesService): DidactaModule {
  return {
    manifest,

    async onRegister(ctx: ModuleContext) {
      ctx.logger.info('mod.certificates: onRegister', { name: manifest.name });

      // Suscripción al evento de finalización de curso → emite certificado automáticamente.
      ctx.eventBus.subscribe<CourseCompletedPayload>(
        'learning.course.completed',
        async (event: DomainEvent<CourseCompletedPayload>) => {
          try {
            await service.issueCertificateForEnrollment({
              tenantId: event.metadata.tenantId,
              enrollmentId: event.data.enrollmentId,
              userId: event.data.userId,
              courseId: event.data.courseId,
            });
            ctx.logger.info('mod.certificates: emitido tras course.completed', {
              enrollmentId: event.data.enrollmentId,
            });
          } catch (error) {
            ctx.logger.error('mod.certificates: fallo emisión automática', {
              enrollmentId: event.data.enrollmentId,
              error: (error as Error).message,
            });
            // Relanzar, no tragar. `learning.course.completed` se emite UNA vez
            // (el bloque de finalización mira `completedAt`), así que tragarse
            // el fallo dejaba al alumno sin certificado para siempre y sin
            // rastro de error. El outbox marca el despacho como fallido y
            // reintenta con backoff (5 intentos); la emisión es idempotente por
            // @@unique([tenantId, enrollmentId]), así que reintentar es seguro.
            throw error;
          }
        },
      );
    },

    async onEnable(tenantId: string, ctx: ModuleContext) {
      ctx.logger.info('mod.certificates: onEnable', { tenantId });
    },

    async onDisable(tenantId: string, ctx: ModuleContext) {
      ctx.logger.info('mod.certificates: onDisable', { tenantId });
    },

    async onUninstall(tenantId: string, ctx: ModuleContext) {
      ctx.logger.info('mod.certificates: onUninstall', { tenantId });
    },
  };
}
