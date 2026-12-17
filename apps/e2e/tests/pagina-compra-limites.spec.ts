/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { expect, test } from '@playwright/test';
import { injectSession } from '../helpers/auth';
import { apiAs, freshTenant, sql } from '../helpers/simple-tenant';

/**
 * Formulario de la página de compra (/admin/membership). Ticket de un creador:
 * con un subtítulo de más de 300 caracteres no se guardaba NADA —ni el título—
 * y no veía ningún aviso, porque salía arriba del todo de una página larga y el
 * botón está al final.
 *
 *  1. Los textos tienen tope y contador, y el tope es el que acepta la API.
 *  2. Si el guardado falla, el motivo sale junto al botón, a la vista.
 *  3. Al guardar bien, el error de antes desaparece y sale la confirmación.
 */

interface Auth {
  tokens: { accessToken: string; refreshToken: string };
  user: {
    id: string;
    email: string;
    name: string | null;
    tenantId: string;
    tenantSlug: string;
    roles: string[];
    mfaEnabled: boolean;
  };
}

test('página de compra: los textos avisan de su límite y un guardado fallido se ve', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const stamp = Date.now().toString(36);
  const aula = await freshTenant(`compra${stamp}`, false);
  const admin = await apiAs<Auth>(aula.host, '/api/v1/auth/signin', {
    method: 'POST',
    body: {
      tenantSlug: aula.slug,
      email: `operador@${aula.slug}.test`,
      password: aula.password,
    },
  });
  // Puesta en marcha del aula y del perfil cerradas: sin eso el panel no abre.
  await apiAs(aula.host, '/api/v1/tenant-settings/onboarding/academy', {
    method: 'PUT',
    bearer: admin.tokens.accessToken,
    body: {
      value: {
        step: 'resumen',
        done: ['nombre', 'marca'],
        skipped: ['curso', 'alumnos', 'cobros', 'correo'],
        completedAt: new Date().toISOString(),
      },
      isSecret: false,
    },
  });
  sql(`UPDATE "user" SET onboarding_completed_at = now() WHERE id = '${admin.user.id}'`);
  const ctx = await browser.newContext({ locale: 'es-ES', viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`${aula.base}/signin`);
  await injectSession(page, {
    accessToken: admin.tokens.accessToken,
    refreshToken: admin.tokens.refreshToken,
    user: { ...admin.user, onboardingCompletedAt: new Date().toISOString() },
  });
  await page.goto(`${aula.base}/admin/membership`);

  const titulo = page.locator('#cfg-headline');
  const subtitulo = page.locator('#cfg-sub');
  const guardar = page.getByRole('button', { name: 'Guardar configuración' });
  const enBase = () =>
    sql(
      `SELECT headline || '|' || length(subheadline) FROM mod_subscriptions_membership_config WHERE tenant_id='${admin.user.tenantId}'`,
    );
  await expect(titulo).toBeVisible({ timeout: 30_000 });
  // Los planes y la configuración llegan a la vez y rellenan el formulario:
  // escribir antes se perdería.
  await expect(page.getByText('Aún no hay planes.', { exact: false })).toBeVisible({
    timeout: 30_000,
  });

  // ── 1. Tope y contador ────────────────────────────────────────────────
  await titulo.fill('Academia de café');
  await subtitulo.click();
  await page.keyboard.insertText('a'.repeat(350));
  await expect(subtitulo).toHaveValue('a'.repeat(300));
  await expect(page.locator('#cfg-sub-count')).toHaveText('300/300');
  await expect(page.locator('#cfg-headline-count')).toHaveText('16/120');

  // ── 2. Un guardado que el servidor rechaza se ve junto al botón ───────
  // Se quita el tope del campo para llegar al rechazo REAL de la API.
  await subtitulo.evaluate((el) => el.removeAttribute('maxlength'));
  await subtitulo.fill('a'.repeat(301));
  await guardar.click();
  const aviso = page
    .getByRole('alert')
    .filter({ hasText: 'No se ha guardado ningún cambio. Revisa este campo: «Subtítulo».' });
  await expect(aviso).toBeInViewport();
  await expect(guardar).toBeInViewport();
  expect(enBase()).not.toContain('Academia de café');

  // ── 3. En el tope exacto sí se guarda, y el aviso cambia ──────────────
  await subtitulo.fill('a'.repeat(300));
  await guardar.click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Configuración guardada.' }),
  ).toBeInViewport();
  await expect(aviso).toHaveCount(0);
  expect(enBase()).toBe('Academia de café|300');
  await ctx.close();
});
