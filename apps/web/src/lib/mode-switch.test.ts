/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { describe, expect, it, vi } from 'vitest';
import { MODE_LANDING, modeSwitchOffer, switchMode, type ModeSwitchDeps } from './mode-switch';

/**
 * Cambio de modo a mano (sencillo ⇄ completo): quién lo ve y qué hace. Lo
 * usan los botones de Ajustes y el menú del avatar de los dos armazones, así
 * que estas reglas son las de los cuatro sitios.
 */

describe('modeSwitchOffer: quién ve el cambio de modo y hacia dónde', () => {
  const ADMINS = [['tenant_admin'], ['super_admin'], ['alumno', 'tenant_admin']];
  const NO_ADMINS = [['alumno'], ['formador'], ['auditor'], [], null, undefined];

  it('quien administra el aula: al completo en el sencillo y al sencillo en el completo', () => {
    for (const roles of ADMINS) {
      expect(modeSwitchOffer(true, roles)).toBe('full');
      expect(modeSwitchOffer(false, roles)).toBe('simple');
    }
  });

  it('quien no administra (alumno, formador…) no ve ninguna de las dos, en ningún modo', () => {
    for (const roles of NO_ADMINS) {
      expect(modeSwitchOffer(true, roles)).toBeNull();
      expect(modeSwitchOffer(false, roles)).toBeNull();
    }
  });

  it('mientras no se sabe el modo, nada (ni siquiera a quien administra)', () => {
    expect(modeSwitchOffer(null, ['tenant_admin'])).toBeNull();
    expect(modeSwitchOffer(null, ['super_admin'])).toBeNull();
  });
});

function deps(over: Partial<ModeSwitchDeps> = {}) {
  const calls: string[] = [];
  const d = {
    confirm: vi.fn((message: string) => {
      calls.push(`confirm:${message}`);
      return true;
    }),
    setSimpleMode: vi.fn(async (enabled: boolean) => {
      calls.push(`put:${enabled}`);
    }),
    navigate: vi.fn((href: string) => {
      calls.push(`go:${href}`);
    }),
    ...over,
  };
  return { d, calls };
}

describe('switchMode: lo mismo desde Ajustes y desde el avatar', () => {
  it('al completo: confirma, guarda el modo y lleva al panel, en ese orden', async () => {
    const { d, calls } = deps();
    await expect(switchMode('full', '¿Cambiar?', d)).resolves.toBe('switched');
    expect(calls).toEqual(['confirm:¿Cambiar?', 'put:false', `go:${MODE_LANDING.full}`]);
    expect(MODE_LANDING.full).toBe('/admin');
  });

  it('al completo y se cancela la confirmación: ni se guarda ni se navega', async () => {
    const { d } = deps({ confirm: vi.fn(() => false) });
    await expect(switchMode('full', '¿Cambiar?', d)).resolves.toBe('cancelled');
    expect(d.setSimpleMode).not.toHaveBeenCalled();
    expect(d.navigate).not.toHaveBeenCalled();
  });

  it('al sencillo: sin confirmación (como la tarjeta de Configuración) y a «Empieza aquí»', async () => {
    const { d, calls } = deps();
    await expect(switchMode('simple', '¿Cambiar?', d)).resolves.toBe('switched');
    expect(d.confirm).not.toHaveBeenCalled();
    expect(calls).toEqual(['put:true', `go:${MODE_LANDING.simple}`]);
    expect(MODE_LANDING.simple).toBe('/start');
  });

  it('si el servidor falla no se navega (se queda para enseñar el error)', async () => {
    for (const target of ['full', 'simple'] as const) {
      const { d } = deps({ setSimpleMode: vi.fn(() => Promise.reject(new Error('403'))) });
      await expect(switchMode(target, '¿Cambiar?', d)).resolves.toBe('failed');
      expect(d.navigate).not.toHaveBeenCalled();
    }
  });
});
