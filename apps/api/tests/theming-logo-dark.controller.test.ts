/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 *
 * Logo para fondos oscuros (`/modules/theming/me/logo-dark`): la segunda
 * versión, opcional, del logo del aula. Solo la sube o la quita quien
 * administra, siempre en SU aula (la de la sesión), y el endpoint público
 * responde 404 si el aula no tiene una — sin caer al logo de siempre.
 */

import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { LicenseService } from '@didacta/license-sdk';
import { LogoNotFoundError } from '@didacta/mod-theming';
import { describe, expect, it, vi } from 'vitest';
import { ThemingController } from '../src/modules/theming.controller';

type User = Parameters<ThemingController['uploadLogoDark']>[0];

const admin = {
  sub: 'u-admin',
  tenantId: 'tenant-a',
  roles: ['tenant_admin'],
  mfaVerified: true,
  email: 'admin@a.test',
} as User;
const alumno = { ...admin, sub: 'u-alumno', roles: ['alumno'] } as User;
const formador = { ...admin, sub: 'u-formador', roles: ['formador'] } as User;

function make() {
  const service = {
    uploadLogo: vi.fn().mockResolvedValue({ logoUrl: '/logo', logoDarkUrl: '/logo-dark' }),
    removeLogo: vi.fn().mockResolvedValue({ logoUrl: '/logo', logoDarkUrl: null }),
    getLogoBlob: vi.fn(),
  };
  const registry = { getThemingService: () => service };
  const paymentsBranding = { request: vi.fn() };
  const controller = new ThemingController(
    registry as never,
    new LicenseService(),
    paymentsBranding as never,
  );
  return { controller, service, paymentsBranding };
}

function reply() {
  const r = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    status(c: number) {
      r.statusCode = c;
      return r;
    },
    header(k: string, v: string) {
      r.headers[k] = v;
      return r;
    },
    send(b: unknown) {
      r.body = b;
      return r;
    },
  };
  return r;
}

const dto = { data: 'iVBORw0KGgo=', filename: 'blanco.png', contentType: 'image/png' as const };

describe('ThemingController · logo para fondos oscuros', () => {
  it('quien administra lo sube y lo quita en su aula, como versión «dark»', async () => {
    const { controller, service } = make();
    await controller.uploadLogoDark(admin, dto);
    expect(service.uploadLogo).toHaveBeenCalledWith('tenant-a', dto, 'dark');
    await controller.removeLogoDark(admin);
    expect(service.removeLogo).toHaveBeenCalledWith('tenant-a', 'dark');
  });

  it('control: el logo de siempre sigue yendo por su camino, sin versión', async () => {
    const { controller, service } = make();
    await controller.uploadLogo(admin, dto);
    expect(service.uploadLogo).toHaveBeenCalledWith('tenant-a', dto);
    await controller.removeLogo(admin);
    expect(service.removeLogo).toHaveBeenCalledWith('tenant-a');
  });

  it.each([
    ['un alumno', alumno],
    ['un formador', formador],
  ])('%s no puede subirlo ni quitarlo', async (_quien, user) => {
    const { controller, service } = make();
    await expect(controller.uploadLogoDark(user, dto)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.removeLogoDark(user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.uploadLogo).not.toHaveBeenCalled();
    expect(service.removeLogo).not.toHaveBeenCalled();
  });

  it('sin sesión, 401', async () => {
    const { controller } = make();
    await expect(controller.uploadLogoDark(undefined, dto)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(controller.removeLogoDark(undefined)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('no toca la marca de la cuenta de cobros: esa lleva el logo de siempre', async () => {
    const { controller, paymentsBranding } = make();
    await controller.uploadLogoDark(admin, dto);
    await controller.removeLogoDark(admin);
    expect(paymentsBranding.request).not.toHaveBeenCalled();
    // Control: el logo de siempre sí la sincroniza.
    await controller.uploadLogo(admin, dto);
    expect(paymentsBranding.request).toHaveBeenCalledWith('tenant-a');
  });

  it('el endpoint público sirve cada versión con su blob y su tipo', async () => {
    const { controller, service } = make();
    service.getLogoBlob.mockImplementation(async (_tenant: string, variant?: string) =>
      variant === 'dark'
        ? { buffer: Buffer.from('blanco'), mimeType: 'image/svg+xml' }
        : { buffer: Buffer.from('normal'), mimeType: 'image/png' },
    );

    const oscuro = reply();
    await controller.getPublicLogoDark('tenant-a', oscuro as never);
    expect(service.getLogoBlob).toHaveBeenLastCalledWith('tenant-a', 'dark');
    expect(oscuro.headers['Content-Type']).toBe('image/svg+xml');
    expect(oscuro.body).toEqual(Buffer.from('blanco'));

    const normal = reply();
    await controller.getPublicLogo('tenant-a', normal as never);
    expect(service.getLogoBlob).toHaveBeenLastCalledWith('tenant-a', 'default');
    expect(normal.headers['Content-Type']).toBe('image/png');
    expect(normal.body).toEqual(Buffer.from('normal'));
  });

  it('sin logo para fondos oscuros, el público da 404: no cae al logo de siempre', async () => {
    const { controller, service } = make();
    service.getLogoBlob.mockImplementation(async (_tenant: string, variant?: string) => {
      if (variant === 'dark') throw new LogoNotFoundError();
      return { buffer: Buffer.from('normal'), mimeType: 'image/png' };
    });
    const none = reply();
    await controller.getPublicLogoDark('tenant-a', none as never);
    expect(none.statusCode).toBe(404);
    expect(none.body).toEqual({ error: 'logo_not_found' });
  });
});
