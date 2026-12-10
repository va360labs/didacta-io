/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Optional,
  Param,
  Post,
  Put,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CoverNotFoundError,
  FaviconNotFoundError,
  LogoNotFoundError,
  updateThemeSchema,
  uploadCoverSchema,
  uploadFaviconSchema,
  uploadLogoSchema,
  type LogoVariant,
  type UpdateThemeDto,
  type UploadCoverDto,
  type UploadFaviconDto,
  type UploadLogoDto,
} from '@didacta/mod-theming';
import { LicenseService, LICENSE_CAPABILITIES } from '@didacta/license-sdk';
import type { FastifyReply } from 'fastify';
import { CurrentUser, Public } from '../auth/decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ZodValidationPipe } from '../auth/zod-validation.pipe';
import type { SessionClaims } from '../auth/token.service';
import { runAsTenant } from '../tenancy/tenant-context.storage';
import { ModuleRegistryService } from './module-registry.service';
import { PayoutsBrandingSync } from './payouts/payouts-branding.sync';

const ADMIN_ROLES = new Set(['super_admin', 'tenant_admin']);

/**
 * Campos del UpdateThemeDto que requieren capability `feat:white_label` activa
 * para poder modificarse. Los colores, fuentes y copy del tenant son CE; el
 * CSS arbitrario y el footer HTML son white-label puro.
 */
const WHITE_LABEL_FIELDS = [
  'customCss',
  'footerHtml',
] as const satisfies readonly (keyof UpdateThemeDto)[];

@ApiTags('Modules · Theming')
@ApiBearerAuth()
@Controller('modules/theming')
@UseGuards(JwtAuthGuard)
export class ThemingController {
  constructor(
    private readonly registry: ModuleRegistryService,
    private readonly license: LicenseService,
    /**
     * Solo con los cobros de plataforma encendidos: el logo y el color del aula
     * también son los de su cuenta de Stripe (pago, recibos y extracto). Se
     * sincronizan en segundo plano al guardarlos.
     */
    @Optional() private readonly paymentsBranding?: PayoutsBrandingSync,
  ) {}

  @Get('me')
  @ApiOperation({
    summary:
      'Theme actual del tenant del usuario (crea con defaults Didacta si no existe). Lectura pública para todos los roles autenticados — el theme es información de presentación.',
  })
  async getMine(@CurrentUser() user: SessionClaims | undefined) {
    if (!user) throw new UnauthorizedException();
    return this.registry.getThemingService().getOrCreate(user.tenantId);
  }

  @Put('me')
  @ApiOperation({
    summary:
      'Actualiza el theme del tenant. Solo super_admin y tenant_admin. Los campos `customCss` y `footerHtml` exigen capability Enterprise `feat:white_label` activa — sin licencia el endpoint devuelve 402.',
  })
  async updateMine(
    @CurrentUser() user: SessionClaims | undefined,
    @Body(new ZodValidationPipe(updateThemeSchema)) dto: UpdateThemeDto,
  ) {
    if (!user) throw new UnauthorizedException();
    if (!user.roles.some((r) => ADMIN_ROLES.has(r))) {
      throw new ForbiddenException({
        message: 'Solo administradores pueden modificar el theme.',
        code: 'THEMING_UPDATE_FORBIDDEN',
      });
    }
    // El gate white-label solo debe saltar cuando se INTENTA ESTABLECER
    // contenido white-label (string no vacío), no cuando el campo llega como
    // `null` o `''`. El front siempre envía `customCss`/`footerHtml` (con `null`
    // si no hay nada), así que comprobar `!== undefined` rebotaba el guardado de
    // logo/colores en Community con un 402 espurio. Enviar `null` = "no uso
    // white-label" (o lo limpio) → permitido sin licencia.
    const touchesWhiteLabel = WHITE_LABEL_FIELDS.some(
      (f) => typeof dto[f] === 'string' && (dto[f] as string).trim().length > 0,
    );
    if (touchesWhiteLabel) {
      this.license.requireCapability(LICENSE_CAPABILITIES.WHITE_LABEL);
    }
    const updated = await this.registry.getThemingService().update(user.tenantId, dto);
    this.paymentsBranding?.request(user.tenantId);
    return updated;
  }

  @Post('me/reset')
  @ApiOperation({
    summary: 'Restaura el theme del tenant a los defaults Didacta. Solo administradores.',
  })
  async resetMine(@CurrentUser() user: SessionClaims | undefined) {
    if (!user) throw new UnauthorizedException();
    if (!user.roles.some((r) => ADMIN_ROLES.has(r))) {
      throw new ForbiddenException({
        message: 'Solo administradores pueden resetear el theme.',
        code: 'THEMING_RESET_FORBIDDEN',
      });
    }
    const reset = await this.registry.getThemingService().reset(user.tenantId);
    this.paymentsBranding?.request(user.tenantId);
    return reset;
  }

  @Post('me/logo')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Sube un logo (PNG/JPG/SVG/WebP, max 2 MB) al storage del tenant y actualiza el theme. Solo administradores.',
  })
  async uploadLogo(
    @CurrentUser() user: SessionClaims | undefined,
    @Body(new ZodValidationPipe(uploadLogoSchema)) dto: UploadLogoDto,
  ) {
    if (!user) throw new UnauthorizedException();
    if (!user.roles.some((r) => ADMIN_ROLES.has(r))) {
      throw new ForbiddenException({
        message: 'Solo administradores pueden subir el logo.',
        code: 'THEMING_LOGO_UPLOAD_FORBIDDEN',
      });
    }
    const uploaded = await this.registry.getThemingService().uploadLogo(user.tenantId, dto);
    this.paymentsBranding?.request(user.tenantId);
    return uploaded;
  }

  @Delete('me/logo')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Elimina el logo subido del tenant (limpia blob + columnas). Solo administradores.',
  })
  async removeLogo(@CurrentUser() user: SessionClaims | undefined) {
    if (!user) throw new UnauthorizedException();
    if (!user.roles.some((r) => ADMIN_ROLES.has(r))) {
      throw new ForbiddenException({
        message: 'Solo administradores pueden eliminar el logo.',
        code: 'THEMING_LOGO_DELETE_FORBIDDEN',
      });
    }
    const removed = await this.registry.getThemingService().removeLogo(user.tenantId);
    this.paymentsBranding?.request(user.tenantId);
    return removed;
  }

  @Post('me/logo-dark')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Sube el logo para fondos OSCUROS (PNG/JPG/SVG/WebP, max 2 MB): la versión en claro de la marca, que se usa en el panel de las pantallas de acceso y en la barra lateral. Opcional: sin él, ahí sale el logo de siempre. Solo administradores.',
  })
  async uploadLogoDark(
    @CurrentUser() user: SessionClaims | undefined,
    @Body(new ZodValidationPipe(uploadLogoSchema)) dto: UploadLogoDto,
  ) {
    if (!user) throw new UnauthorizedException();
    if (!user.roles.some((r) => ADMIN_ROLES.has(r))) {
      throw new ForbiddenException({
        message: 'Solo administradores pueden subir el logo.',
        code: 'THEMING_LOGO_UPLOAD_FORBIDDEN',
      });
    }
    // Sin `paymentsBranding`: la cuenta de cobros lleva el logo de siempre
    // (recibos y extractos van sobre blanco).
    return this.registry.getThemingService().uploadLogo(user.tenantId, dto, 'dark');
  }

  @Delete('me/logo-dark')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Elimina el logo para fondos oscuros (blob + columnas): el panel de acceso y la barra lateral vuelven al logo de siempre. Solo administradores.',
  })
  async removeLogoDark(@CurrentUser() user: SessionClaims | undefined) {
    if (!user) throw new UnauthorizedException();
    if (!user.roles.some((r) => ADMIN_ROLES.has(r))) {
      throw new ForbiddenException({
        message: 'Solo administradores pueden eliminar el logo.',
        code: 'THEMING_LOGO_DELETE_FORBIDDEN',
      });
    }
    return this.registry.getThemingService().removeLogo(user.tenantId, 'dark');
  }

  @Get('tenants/:tenantId/logo')
  @Public()
  @ApiOperation({
    summary:
      'Sirve el logo subido del tenant. Endpoint público porque tiene que renderizarse en signin/signup antes de auth.',
  })
  async getPublicLogo(
    @Param('tenantId') tenantId: string,
    @Res({ passthrough: false }) reply: FastifyReply,
  ) {
    return this.sendLogo(tenantId, 'default', reply);
  }

  @Get('tenants/:tenantId/logo-dark')
  @Public()
  @ApiOperation({
    summary:
      'Sirve el logo para fondos oscuros del tenant. Público por lo mismo que el logo. 404 si el aula no ha subido uno: no cae al logo de siempre (eso lo decide quien pinta).',
  })
  async getPublicLogoDark(
    @Param('tenantId') tenantId: string,
    @Res({ passthrough: false }) reply: FastifyReply,
  ) {
    return this.sendLogo(tenantId, 'dark', reply);
  }

  private async sendLogo(tenantId: string, variant: LogoVariant, reply: FastifyReply) {
    try {
      // RLS F2: ruta @Public sin ALS del middleware — el tenant viene en el
      // path y el blob se lee bajo su contexto.
      const { buffer, mimeType } = await runAsTenant(tenantId, () =>
        this.registry.getThemingService().getLogoBlob(tenantId, variant),
      );
      void reply
        .header('Content-Type', mimeType)
        .header('Cache-Control', 'public, max-age=300, must-revalidate')
        .send(buffer);
    } catch (e) {
      if (e instanceof LogoNotFoundError) {
        void reply.status(404).send({ error: 'logo_not_found' });
        return;
      }
      throw e;
    }
  }

  @Post('me/favicon')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Sube un favicon (PNG/JPG/SVG/WebP, max 1 MB) al storage del tenant y actualiza el theme. Solo administradores.',
  })
  async uploadFavicon(
    @CurrentUser() user: SessionClaims | undefined,
    @Body(new ZodValidationPipe(uploadFaviconSchema)) dto: UploadFaviconDto,
  ) {
    if (!user) throw new UnauthorizedException();
    if (!user.roles.some((r) => ADMIN_ROLES.has(r))) {
      throw new ForbiddenException({
        message: 'Solo administradores pueden subir el favicon.',
        code: 'THEMING_FAVICON_UPLOAD_FORBIDDEN',
      });
    }
    return this.registry.getThemingService().uploadFavicon(user.tenantId, dto);
  }

  @Delete('me/favicon')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Elimina el favicon subido del tenant (limpia blob + columnas). Solo administradores.',
  })
  async removeFavicon(@CurrentUser() user: SessionClaims | undefined) {
    if (!user) throw new UnauthorizedException();
    if (!user.roles.some((r) => ADMIN_ROLES.has(r))) {
      throw new ForbiddenException({
        message: 'Solo administradores pueden eliminar el favicon.',
        code: 'THEMING_FAVICON_DELETE_FORBIDDEN',
      });
    }
    return this.registry.getThemingService().removeFavicon(user.tenantId);
  }

  @Get('tenants/:tenantId/favicon')
  @Public()
  @ApiOperation({
    summary:
      'Sirve el favicon subido del tenant. Público como el logo: se pinta también en pantallas sin sesión.',
  })
  async getPublicFavicon(
    @Param('tenantId') tenantId: string,
    @Res({ passthrough: false }) reply: FastifyReply,
  ) {
    try {
      // RLS F2: ruta @Public sin ALS del middleware — el tenant viene en el
      // path y el blob se lee bajo su contexto.
      const { buffer, mimeType } = await runAsTenant(tenantId, () =>
        this.registry.getThemingService().getFaviconBlob(tenantId),
      );
      void reply
        .header('Content-Type', mimeType)
        .header('Cache-Control', 'public, max-age=300, must-revalidate')
        .send(buffer);
    } catch (e) {
      if (e instanceof FaviconNotFoundError) {
        void reply.status(404).send({ error: 'favicon_not_found' });
        return;
      }
      throw e;
    }
  }

  @Post('me/cover')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Sube la portada de la academia (PNG/JPG/SVG/WebP, max 10 MB) — la cabecera de su tarjeta en la comunidad. Solo administradores.',
  })
  async uploadCover(
    @CurrentUser() user: SessionClaims | undefined,
    @Body(new ZodValidationPipe(uploadCoverSchema)) dto: UploadCoverDto,
  ) {
    if (!user) throw new UnauthorizedException();
    if (!user.roles.some((r) => ADMIN_ROLES.has(r))) {
      throw new ForbiddenException({
        message: 'Solo administradores pueden subir la portada.',
        code: 'THEMING_COVER_UPLOAD_FORBIDDEN',
      });
    }
    return this.registry.getThemingService().uploadCover(user.tenantId, dto);
  }

  @Delete('me/cover')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Quita la portada de la academia (limpia blob + columnas): la tarjeta vuelve a la banda de color. Solo administradores.',
  })
  async removeCover(@CurrentUser() user: SessionClaims | undefined) {
    if (!user) throw new UnauthorizedException();
    if (!user.roles.some((r) => ADMIN_ROLES.has(r))) {
      throw new ForbiddenException({
        message: 'Solo administradores pueden quitar la portada.',
        code: 'THEMING_COVER_DELETE_FORBIDDEN',
      });
    }
    return this.registry.getThemingService().removeCover(user.tenantId);
  }

  @Get('tenants/:tenantId/cover')
  @Public()
  @ApiOperation({
    summary:
      'Sirve la portada subida de la academia. Pública como el logo: un <img> no manda el token.',
  })
  async getPublicCover(
    @Param('tenantId') tenantId: string,
    @Res({ passthrough: false }) reply: FastifyReply,
  ) {
    try {
      // RLS F2: ruta @Public sin ALS del middleware — el tenant viene en el
      // path y el blob se lee bajo su contexto.
      const { buffer, mimeType } = await runAsTenant(tenantId, () =>
        this.registry.getThemingService().getCoverBlob(tenantId),
      );
      void reply
        .header('Content-Type', mimeType)
        .header('Cache-Control', 'public, max-age=300, must-revalidate')
        .send(buffer);
    } catch (e) {
      if (e instanceof CoverNotFoundError) {
        void reply.status(404).send({ error: 'cover_not_found' });
        return;
      }
      throw e;
    }
  }
}
