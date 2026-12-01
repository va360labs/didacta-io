/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import {
  Controller,
  Get,
  Header,
  Logger,
  NotFoundException,
  Param,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { scormContentType } from '@didacta/mod-learning';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { TenantResolverService } from '../tenancy/tenant-resolver.service';
import { LocalDiskStorageService } from './local-disk-storage.service';
import { isPublicStorageKey, scormPackageTenant } from './public-storage-keys';

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
};

/**
 * Sirve los ficheros del storage LOCAL (driver `local`) de forma pública para
 * que puedan cargarse en `<img src>` (los navegadores no envían el bearer en
 * imágenes). Solo aplica al storage en disco; con S3 las URLs son pre-firmadas
 * y no pasan por aquí.
 *
 * ⚠️ Público NO es «todo lo que haya bajo el root». Solo se sirve lo que está
 * en la lista blanca de `public-storage-keys.ts`; el resto responde 404 exista
 * o no. Antes bastaba con que la key no hiciera traversal, y bajo el root vivía
 * la clave maestra de cifrado: `GET /storage/file/.didacta-secret-key` la
 * devolvía. La lista se comprueba ANTES de tocar el disco, y el adaptador
 * rechaza por su cuenta cualquier segmento oculto.
 *
 * Dos formas de servir, y la diferencia es de seguridad:
 *
 *  - INERTE (todo, por defecto): `Content-Security-Policy: sandbox` sin
 *    permisos y un tipo que solo reconoce imágenes y PDF. Si alguien abre un
 *    fichero subido como página (un SVG con `<script>`, un HTML), no ejecuta
 *    nada ni toca el origen: mata el XSS almacenado same-origin. No afecta a
 *    `<img src>` ni a las descargas.
 *  - EJECUTABLE (solo un paquete SCORM pedido por un dominio de SU aula): el
 *    tipo real de cada fichero y sin `sandbox`. Un paquete SCORM es una web: su
 *    HTML de entrada tiene que pintarse, cargar sus scripts y encontrar la API
 *    del reproductor en `window.parent`, que solo se deja leer entre documentos
 *    del mismo origen. Servido inerte, el reproductor se queda en blanco — que
 *    es como estuvo SCORM en disco local hasta que un cliente lo reportó.
 *
 * Por qué «de SU aula» y no «cualquier paquete»: lo que se ejecuta aquí corre
 * con el origen del dominio por el que se pide, y en ese origen vive la sesión
 * de quien mira. Las claves son públicas y llevan el aula en la ruta, no en el
 * dominio: sin esta comprobación, quien administra un aula sube un paquete a la
 * suya, monta el enlace sobre el dominio de OTRA y se lo manda a su
 * administrador; al abrirlo, el script lee la sesión de la víctima. Con ella,
 * ese mismo enlace sale inerte. Dentro de un aula no cambia nada: quien sube un
 * paquete (administración o formador) ya decide qué código ven sus alumnos, que
 * es el modelo de confianza de cualquier LMS que sirve SCORM en su dominio.
 *
 * Ruta: `GET /api/v1/storage/file/<key>` (público, sin guard).
 */
@ApiTags('Storage')
@Controller('storage/file')
export class StorageFileController {
  private readonly logger = new Logger(StorageFileController.name);
  private readonly storage = new LocalDiskStorageService();

  constructor(private readonly tenants: TenantResolverService) {}

  @Get('*')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: 'Sirve un fichero del storage local por su key (público).' })
  async serve(
    @Param('*') keyPath: string,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<StreamableFile> {
    // Mismo 404 para «no existe» y para «no se sirve»: no se confirma a nadie
    // qué hay en el disco.
    if (!isPublicStorageKey(keyPath)) {
      throw new NotFoundException({
        message: 'Fichero no encontrado.',
        code: 'STORAGE_FILE_NOT_FOUND',
      });
    }
    let buffer: Buffer;
    try {
      buffer = await this.storage.download(keyPath);
    } catch {
      throw new NotFoundException({
        message: 'Fichero no encontrado.',
        code: 'STORAGE_FILE_NOT_FOUND',
      });
    }

    if (await this.isScormOfRequestedTenant(keyPath, req)) {
      return new StreamableFile(buffer, {
        type: scormContentType(keyPath),
        disposition: 'inline',
      });
    }

    reply.header('Content-Security-Policy', 'sandbox');
    const ext = keyPath.split('.').pop()?.toLowerCase() ?? '';
    const type = MIME_BY_EXT[ext] ?? 'application/octet-stream';
    return new StreamableFile(buffer, { type, disposition: 'inline' });
  }

  /**
   * ¿Es un fichero de un paquete SCORM, pedido por un dominio del aula dueña
   * del paquete?
   *
   * Ante la duda, no: un dominio que no es de ningún aula (o de una suspendida)
   * y un fallo al resolverlo dan `false`, y el fichero sale inerte. Se deja en
   * el log porque el síntoma —un reproductor en blanco— no dice por qué.
   */
  private async isScormOfRequestedTenant(key: string, req: FastifyRequest): Promise<boolean> {
    const packageTenant = scormPackageTenant(key);
    if (!packageTenant) return false;
    try {
      const tenant = await this.tenants.resolveByRequest(req);
      return tenant?.id === packageTenant;
    } catch (err) {
      this.logger.warn(
        `No se pudo resolver el aula del dominio; el paquete SCORM se sirve inerte: ${(err as Error).message}`,
      );
      return false;
    }
  }
}
