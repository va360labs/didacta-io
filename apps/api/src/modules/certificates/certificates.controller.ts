/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CertificatesError, certificateDesignSchema } from '@didacta/mod-certificates';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { CurrentUser } from '../../auth/decorators';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { SessionClaims } from '../../auth/token.service';
import { ZodValidationPipe } from '../../auth/zod-validation.pipe';
import { ModuleRegistryService } from '../module-registry.service';
import {
  CERTIFICATE_BACKGROUND_UPLOAD_MAX_BYTES,
  CertificateBackgroundRejectedError,
  prepareCertificateBackground,
  type CertificateBackgroundRejection,
} from './certificate-background';

const TEMPLATE_EDITOR_ROLES = ['super_admin', 'tenant_admin', 'formador'] as const;

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

const createTemplateSchema = z.object({
  name: z.string().min(1).max(120),
  body: z.string().min(1).max(2000),
  primaryColor: z.string().regex(HEX_RE).optional(),
  logoUrl: z.string().url().nullable().optional(),
  signerName: z.string().max(200).nullable().optional(),
  signerTitle: z.string().max(200).nullable().optional(),
  isDefault: z.boolean().optional(),
  // Tipografía, marco, distribución y fondo. Opcional y parcial: lo que falte
  // sale del diseño de siempre (al crear) o del que ya tenía (al actualizar).
  design: certificateDesignSchema.optional(),
});

/** Base64 de una imagen de hasta 10 MiB, con algo de holgura. */
const BACKGROUND_MAX_BASE64 = Math.ceil((CERTIFICATE_BACKGROUND_UPLOAD_MAX_BYTES * 1.4) / 4) * 4;

const uploadBackgroundSchema = z.object({
  /** Los bytes en base64, sin el prefijo `data:...,`. */
  data: z.string().min(1).max(BACKGROUND_MAX_BASE64),
});
type UploadBackgroundDto = z.infer<typeof uploadBackgroundSchema>;

/** Por qué no vale una imagen de fondo, con el `code` que la web traduce. */
const BACKGROUND_REJECTIONS: Record<
  CertificateBackgroundRejection,
  { code: string; message: string }
> = {
  not_an_image: {
    code: 'CERTS_BACKGROUND_NOT_AN_IMAGE',
    message: 'El fondo tiene que ser una imagen PNG, JPG o WebP.',
  },
  too_small: {
    code: 'CERTS_BACKGROUND_TOO_SMALL',
    message:
      'La imagen es demasiado pequeña para un certificado a página completa. Súbela con al menos 1000 píxeles de ancho.',
  },
  too_heavy: {
    code: 'CERTS_BACKGROUND_TOO_HEAVY',
    message: 'La imagen pesa demasiado. Súbela con menos de 10 MB.',
  },
};

function backgroundRejected(reason: CertificateBackgroundRejection): BadRequestException {
  return new BadRequestException(BACKGROUND_REJECTIONS[reason]);
}

const updateTemplateSchema = createTemplateSchema.partial();

type CreateTemplateDto = z.infer<typeof createTemplateSchema>;
type UpdateTemplateDto = z.infer<typeof updateTemplateSchema>;

function requireTemplateEditor(user: SessionClaims | undefined): SessionClaims {
  if (!user) throw new UnauthorizedException();
  const allowed = user.roles.some((r) => (TEMPLATE_EDITOR_ROLES as readonly string[]).includes(r));
  if (!allowed) {
    throw new ForbiddenException({
      message: 'Esta acción requiere rol formador, tenant_admin o super_admin.',
      code: 'CERTS_STAFF_ROLE_REQUIRED',
    });
  }
  return user;
}

@ApiTags('Modules · Certificates')
@ApiBearerAuth()
@Controller('modules/certificates')
@UseGuards(JwtAuthGuard)
export class CertificatesController {
  constructor(private readonly registry: ModuleRegistryService) {}

  @Get('me')
  @ApiOperation({ summary: 'Listar mis certificados emitidos' })
  async listMine(@CurrentUser() user: SessionClaims | undefined) {
    if (!user) throw new UnauthorizedException();
    return this.registry.getCertificatesService().listMyCertificates(user.tenantId, user.sub);
  }

  // ----------------------------------------------------------------------
  // HU-FOR-004 — CRUD de plantillas (formador / tenant_admin / super_admin).
  // ----------------------------------------------------------------------

  @Get('templates')
  @ApiOperation({ summary: 'Listar plantillas de certificado del tenant.' })
  async listTemplates(@CurrentUser() user: SessionClaims | undefined) {
    const u = requireTemplateEditor(user);
    return this.registry.getCertificatesService().listTemplates(u.tenantId);
  }

  @Get('templates/:id')
  @ApiOperation({ summary: 'Detalle de una plantilla de certificado.' })
  async getTemplate(@CurrentUser() user: SessionClaims | undefined, @Param('id') id: string) {
    const u = requireTemplateEditor(user);
    return this.registry.getCertificatesService().getTemplate(u.tenantId, id);
  }

  @Post('templates')
  @ApiOperation({ summary: 'Crear nueva plantilla. Si isDefault=true desmarca otras.' })
  async createTemplate(
    @CurrentUser() user: SessionClaims | undefined,
    @Body(new ZodValidationPipe(createTemplateSchema)) dto: CreateTemplateDto,
  ) {
    const u = requireTemplateEditor(user);
    return this.registry.getCertificatesService().createTemplate(u.tenantId, dto);
  }

  @Post('templates/preview')
  @ApiOperation({
    summary:
      'Renderiza un PDF preview con los datos del draft (alumno/curso dummy). NO persiste nada.',
  })
  async previewTemplate(
    @CurrentUser() user: SessionClaims | undefined,
    @Body(new ZodValidationPipe(createTemplateSchema)) dto: CreateTemplateDto,
    @Res() reply: FastifyReply,
  ) {
    const u = requireTemplateEditor(user);
    // La vista previa sale en el idioma de quien la mira.
    const pdf = await this.registry
      .getCertificatesService()
      .renderTemplatePreview(u.tenantId, dto, u.sub);
    void reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', 'inline; filename="preview.pdf"')
      .header('Content-Length', String(pdf.length))
      .send(pdf);
  }

  @Post('templates/background')
  @ApiOperation({
    summary:
      'Subir la imagen de fondo de una plantilla (PNG, JPG o WebP, hasta 10 MB; body: { data: base64 }). Devuelve la `key` que se guarda en `design.backgroundKey` y una `url` para enseñarla. No cambia ninguna plantilla por sí sola.',
  })
  async uploadBackground(
    @CurrentUser() user: SessionClaims | undefined,
    @Body(new ZodValidationPipe(uploadBackgroundSchema)) dto: UploadBackgroundDto,
  ) {
    const u = requireTemplateEditor(user);
    const input = Buffer.from(dto.data, 'base64');
    if (input.length === 0) throw backgroundRejected('not_an_image');
    if (input.length > CERTIFICATE_BACKGROUND_UPLOAD_MAX_BYTES) {
      throw backgroundRejected('too_heavy');
    }
    let jpeg: Buffer;
    try {
      jpeg = await prepareCertificateBackground(input);
    } catch (err) {
      if (err instanceof CertificateBackgroundRejectedError) throw backgroundRejected(err.reason);
      throw err;
    }
    return this.registry.getCertificatesService().saveTemplateBackground(u.tenantId, jpeg);
  }

  @Patch('templates/:id')
  @ApiOperation({ summary: 'Actualizar plantilla. Solo los campos presentes se modifican.' })
  async updateTemplate(
    @CurrentUser() user: SessionClaims | undefined,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateTemplateSchema)) dto: UpdateTemplateDto,
  ) {
    const u = requireTemplateEditor(user);
    return this.registry.getCertificatesService().updateTemplate(u.tenantId, id, dto);
  }

  @Post('templates/:id/set-default')
  @ApiOperation({ summary: 'Marcar plantilla como default del tenant (desmarca la previa).' })
  async setDefaultTemplate(
    @CurrentUser() user: SessionClaims | undefined,
    @Param('id') id: string,
  ) {
    const u = requireTemplateEditor(user);
    return this.registry.getCertificatesService().setDefaultTemplate(u.tenantId, id);
  }

  @Delete('templates/:id')
  @ApiOperation({
    summary: 'Eliminar plantilla. Falla si es default o si está asignada a algún curso.',
  })
  async deleteTemplate(@CurrentUser() user: SessionClaims | undefined, @Param('id') id: string) {
    const u = requireTemplateEditor(user);
    await this.registry.getCertificatesService().deleteTemplate(u.tenantId, id);
    return { ok: true };
  }

  // ----------------------------------------------------------------------
  // Certificados emitidos.
  // ----------------------------------------------------------------------

  /**
   * Un certificado solo lo ve su titular o el staff (formador/admin). El
   * service solo filtra por tenant, así que sin este check cualquier usuario
   * autenticado del tenant leía y descargaba certificados ajenos (PII:
   * nombre del alumno, curso, número). Devolvemos 404 —no 403— para no
   * confirmar la existencia de un certificado ajeno. La verificación
   * compartible sigue siendo el endpoint público /verify/:id.
   */
  private assertOwnerOrStaff(user: SessionClaims, cert: { userId: string }): void {
    if (cert.userId === user.sub) return;
    const staff = user.roles.some((r) => (TEMPLATE_EDITOR_ROLES as readonly string[]).includes(r));
    if (!staff)
      throw new NotFoundException({
        message: 'Certificado no encontrado.',
        code: 'CERTS_NOT_FOUND',
      });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle de un certificado emitido (titular o formador/admin)' })
  async getById(@CurrentUser() user: SessionClaims | undefined, @Param('id') id: string) {
    if (!user) throw new UnauthorizedException();
    const cert = await this.registry.getCertificatesService().getById(user.tenantId, id);
    this.assertOwnerOrStaff(user, cert);
    return cert;
  }

  @Get(':id/download')
  @ApiOperation({ summary: 'Descargar PDF del certificado (titular o formador/admin)' })
  async download(
    @CurrentUser() user: SessionClaims | undefined,
    @Param('id') id: string,
    @Res() reply: FastifyReply,
  ) {
    if (!user) throw new UnauthorizedException();
    const cert = await this.registry.getCertificatesService().getById(user.tenantId, id);
    this.assertOwnerOrStaff(user, cert);
    const pdf = await this.registry
      .getCertificatesService()
      .renderCertificatePdf(user.tenantId, id);

    void reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `inline; filename="${cert.number}.pdf"`)
      .header('Content-Length', String(pdf.length))
      .send(pdf);
  }
}

export { CertificatesError };
