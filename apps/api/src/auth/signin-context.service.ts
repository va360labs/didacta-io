/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { Injectable } from '@nestjs/common';
import { Logger as PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../prisma/prisma.service';
import { STAFF_ROLES, showsPublicCounts } from '@didacta/core-kernel';

/**
 * Copy y cifras del panel de marca de las pantallas de acceso (/signin y
 * hermanas), para un visitante SIN sesión.
 *
 * Todo lo que se pinta ahí sale de aquí y es REAL:
 *  - `headline` / `subheadline`: copy que el admin escribe en /admin/branding
 *    (mod.theming). NULL = el web usa su copy genérico de Didacta. Nunca se
 *    inventa una frase por tenant.
 *  - `stats`: dos COUNT sobre la BD del tenant (miembros activos y cursos
 *    publicados). Si un contador sale 0, el web no pinta ese dato en vez de
 *    enseñar un número de cartón. Por debajo del umbral de alumnos
 *    (`public-counts.ts`, la misma regla que la portada) los DOS salen a 0:
 *    «1 alumno activo · 1 curso» no convence a nadie.
 *
 * Lectura cross-module (`mod_theming_tenant_theme`, `mod_courses_course`) desde
 * el core, siempre filtrada por `tenant_id` y solo de LECTURA — permitido para
 * core first-party por ADR-016. Mismo patrón que
 * `PasswordResetService.resolveTenantLogoUrl`, que ya lee el theme para los
 * emails de reset.
 */
export interface SigninBrandingStats {
  /**
   * Alumnos: usuarios ACTIVE no borrados del tenant SIN rol de equipo. El
   * panel dice «alumnos activos»: contar al creador o a los formadores hacía
   * que un aula recién creada presumiera de «1 alumno activo» sin tener ninguno.
   * 0 = no se enseña (no hay alumnos suficientes, ver `showsPublicCounts`).
   */
  activeMembers: number;
  /** Cursos PUBLISHED no borrados del tenant. 0 = no se enseña (misma regla). */
  publishedCourses: number;
}

export interface SigninBrandingContext {
  headline: string | null;
  subheadline: string | null;
  /**
   * Color de marca del tenant (mod.theming). Las pantallas de acceso no tienen
   * sesión, así que el `TenantThemeProvider` no puede pedir el theme: sin esto
   * el login de cualquier tenant se pintaba con el azul default de Didacta.
   */
  brandHue: number;
  brandSaturation: number;
  /**
   * Cómo se presenta la marca: 'logo_only' (el logo sustituye al nombre, a su
   * ancho natural) o 'logo_and_name' (logo compacto + nombre). Lo elige el
   * admin en mod.theming; las pantallas sin sesión lo necesitan aquí.
   */
  logoDisplayMode: 'logo_only' | 'logo_and_name';
  /**
   * Logo para fondos oscuros (mod.theming), tal cual se guarda (absoluto o
   * relativo a la API del mismo dominio). El panel de marca de las pantallas
   * de acceso es oscuro: si el aula lo ha puesto, es el que se pinta ahí.
   * NULL = no lo tiene, y sale el logo de siempre.
   */
  logoDarkUrl: string | null;
  /**
   * Favicon y portada propios (mod.theming), tal cual se guardan (absolutos o
   * relativos a la API del mismo dominio). Con ellos el web sirve el favicon y
   * la vista previa en redes del aula; sin ellos genera los de sus iniciales.
   */
  faviconUrl: string | null;
  coverUrl: string | null;
  stats: SigninBrandingStats;
  /**
   * True si el tenant tiene activada la página pública de membresía (/join).
   * El login solo enseña el enlace "Ver la membresía" cuando lleva a algún
   * sitio — en un tenant sin membresía sería un enlace a un 404.
   */
  membershipPageActive: boolean;
}

/** Defaults Didacta (los mismos de `DEFAULT_THEME` en mod.theming). */
const DEFAULT_BRAND_HUE = 213;
const DEFAULT_BRAND_SATURATION = 70;

const EMPTY: SigninBrandingContext = {
  headline: null,
  subheadline: null,
  brandHue: DEFAULT_BRAND_HUE,
  brandSaturation: DEFAULT_BRAND_SATURATION,
  logoDisplayMode: 'logo_only',
  logoDarkUrl: null,
  faviconUrl: null,
  coverUrl: null,
  stats: { activeMembers: 0, publishedCourses: 0 },
  membershipPageActive: false,
};

@Injectable()
export class SigninContextService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: PinoLogger,
  ) {}

  /**
   * Best-effort: cualquier fallo devuelve el contexto vacío para que /signin
   * siga renderizando (el formulario nunca depende del branding).
   */
  async get(tenantId: string): Promise<SigninBrandingContext> {
    try {
      const [theme, activeMembers, publishedCourses, membership] = await Promise.all([
        this.prisma.modThemingTenantTheme.findUnique({
          where: { tenantId },
          select: {
            signinHeadline: true,
            signinSubheadline: true,
            brandHue: true,
            brandSaturation: true,
            logoDisplayMode: true,
            logoDarkUrl: true,
            faviconUrl: true,
            coverUrl: true,
          },
        }),
        this.prisma.user.count({
          where: {
            tenantId,
            status: 'ACTIVE',
            deletedAt: null,
            NOT: { roles: { some: { role: { name: { in: [...STAFF_ROLES] } } } } },
          },
        }),
        this.prisma.modCoursesCourse.count({
          where: { tenantId, status: 'PUBLISHED', deletedAt: null },
        }),
        this.prisma.modSubscriptionsMembershipConfig.findUnique({
          where: { tenantId },
          select: { active: true },
        }),
      ]);
      return {
        headline: theme?.signinHeadline ?? null,
        subheadline: theme?.signinSubheadline ?? null,
        brandHue: theme?.brandHue ?? DEFAULT_BRAND_HUE,
        brandSaturation: theme?.brandSaturation ?? DEFAULT_BRAND_SATURATION,
        logoDisplayMode: theme?.logoDisplayMode === 'logo_and_name' ? 'logo_and_name' : 'logo_only',
        logoDarkUrl: theme?.logoDarkUrl ?? null,
        faviconUrl: theme?.faviconUrl ?? null,
        coverUrl: theme?.coverUrl ?? null,
        // Sin alumnos suficientes no se enseña ninguna de las dos cifras.
        stats: showsPublicCounts(activeMembers)
          ? { activeMembers, publishedCourses }
          : { activeMembers: 0, publishedCourses: 0 },
        membershipPageActive: membership?.active ?? false,
      };
    } catch (err) {
      this.logger.warn(
        { err, tenantId },
        'tenant-context: no se pudo resolver el branding de acceso — panel sin copy ni cifras',
      );
      return EMPTY;
    }
  }
}
