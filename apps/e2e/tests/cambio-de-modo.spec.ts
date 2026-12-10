/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { createHash, randomBytes } from 'node:crypto';
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Dialog,
  type Page,
  type Request,
} from '@playwright/test';
import { apiAs, freshTenant, sql, type FreshTenant } from '../helpers/simple-tenant';

/**
 * CAMBIO DE MODO A MANO y «Niveles y membresía», en un aula NUEVA de Didacta
 * Cloud en modo sencillo y con su creadora (`tenant_admin`) de verdad.
 *
 * Ticket de un creador: «¿Cómo alterno entre el panel extendido y el
 * simplificado? Hay opciones, como diseñar niveles, que no puedo hacer desde
 * el extendido». El cambio solo estaba al final de Ajustes, y en el modo
 * completo los niveles vivían bajo una entrada llamada solo «Membresía».
 *
 *  1. Control: la alumna, en el modo sencillo, no ve «Cambiar al modo
 *     completo» en su avatar (el menú sí se abre).
 *  2. La creadora pasa al completo desde el menú del avatar, en una pantalla
 *     que no es Ajustes. Pide la misma confirmación que el botón de Ajustes:
 *     cancelada, no se guarda nada; aceptada, un solo PUT y al panel.
 *  3. En el completo, el menú lateral dice «Niveles y membresía» (una sola
 *     entrada a /admin/membership, ninguna «Membresía» suelta) y lleva al
 *     editor de niveles, con la página titulada igual.
 *  4. Control: la alumna, en el completo, no ve «Volver al modo sencillo».
 *  5. La creadora vuelve al sencillo desde la tira de usuario de la barra
 *     lateral, sin confirmación (como la tarjeta de Configuración), y llega a
 *     «Empieza aquí»; su avatar vuelve a ofrecer el completo.
 *
 * El primer acceso (contraseña, perfil y alta en 3 preguntas) se hace por la
 * API: no es parte de este recorrido y ya lo cubre `modo-sencillo-de-cero`.
 */

const SIMPLE_MODE_PATH = '/api/v1/admin/simple-mode';

let tenant: FreshTenant;
let creadoraCtx: BrowserContext;
let alumnaCtx: BrowserContext;
let creadora: Page;
let alumna: Page;
let alumnaEmail = '';

test.describe.configure({ mode: 'serial' });

function simpleModeInDb(): string {
  return sql(`SELECT simple_mode::text FROM tenant WHERE slug = '${tenant.slug}'`);
}

/** Contraseña por su enlace, perfil con nombre y foto, y onboarding cerrado. */
async function primerAcceso(email: string, resetToken: string, name: string): Promise<void> {
  await apiAs(tenant.host, '/api/v1/auth/reset-password', {
    method: 'POST',
    body: { token: resetToken, newPassword: tenant.password },
  });
  const { tokens } = await apiAs<{ tokens: { accessToken: string } }>(
    tenant.host,
    '/api/v1/auth/signin',
    { method: 'POST', body: { tenantSlug: tenant.slug, email, password: tenant.password } },
  );
  await apiAs(tenant.host, '/api/v1/me/profile', {
    method: 'PATCH',
    bearer: tokens.accessToken,
    body: { name, avatarUrl: '/api/v1/storage/file/avatars/e2e-harness.png' },
  });
  await apiAs(tenant.host, '/api/v1/me/onboarding/complete', {
    method: 'POST',
    bearer: tokens.accessToken,
  });
}

/** Enlace de «define tu contraseña» para una cuenta del aula. */
function resetTokenFor(email: string): string {
  const token = randomBytes(24).toString('hex');
  const hash = createHash('sha256').update(token).digest('hex');
  sql(
    `INSERT INTO password_reset_token (id, user_id, tenant_id, token_hash, expires_at, created_at) ` +
      `SELECT gen_random_uuid(), u.id, u.tenant_id, '${hash}', now() + interval '1 day', now() ` +
      `FROM "user" u JOIN tenant t ON t.id = u.tenant_id ` +
      `WHERE u.email = '${email}' AND t.slug = '${tenant.slug}'`,
  );
  return token;
}

async function entrar(browser: Browser, email: string): Promise<[BrowserContext, Page]> {
  const ctx = await browser.newContext({ locale: 'es-ES', viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: 'didacta_locale', value: 'es-ES', url: tenant.base }]);
  const page = await ctx.newPage();
  await page.goto(`${tenant.base}/signin`);
  await page.locator('input[autocomplete="email"]').fill(email);
  await page.locator('input[autocomplete="current-password"]').fill(tenant.password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 30_000 });
  return [ctx, page];
}

/** Cabecera del armazón sencillo, donde vive el menú del avatar. */
function simpleHeader(page: Page) {
  return page.getByTestId('simple-shell').locator('header');
}

/**
 * Barra lateral del armazón completo: el `<aside>` con la tira de usuario
 * («Mi perfil»). No vale el primer `<aside>` a secas: /community tiene el suyo
 * y, mientras el armazón cambia, podría ser ese. El cajón móvil está oculto a
 * 1440 px y no cuenta.
 */
function sidebar(page: Page) {
  return page
    .locator('aside')
    .filter({ has: page.getByRole('link', { name: 'Mi perfil' }) })
    .first();
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  tenant = await freshTenant(`cambiomodo${Date.now().toString(36)}`, true);

  // El operador del aula deja hecha el alta en 3 preguntas.
  const { tokens } = await apiAs<{ tokens: { accessToken: string } }>(
    tenant.host,
    '/api/v1/auth/signin',
    {
      method: 'POST',
      body: {
        tenantSlug: tenant.slug,
        email: `operador@${tenant.slug}.test`,
        password: tenant.password,
      },
    },
  );
  const operador = tokens.accessToken;
  await apiAs(tenant.host, '/api/v1/admin/simple-mode/quick-start', {
    method: 'POST',
    bearer: operador,
    body: {
      academyName: 'Taller de Cerámica',
      offer: 'course',
      title: 'Torno desde cero',
      amountCents: 4900,
      currency: 'eur',
      locale: 'es',
    },
  });

  // La creadora (tenant_admin), que es quien escribió el ticket.
  const creadoraToken = new URL(tenant.setPasswordUrl).searchParams.get('token')!;
  await primerAcceso(tenant.creatorEmail, creadoraToken, 'Creadora E2E');

  // Una alumna del aula, para los controles.
  alumnaEmail = `alumna@${tenant.slug}.test`;
  await apiAs(tenant.host, '/api/v1/admin/users', {
    method: 'POST',
    bearer: operador,
    body: { email: alumnaEmail, role: 'alumno' },
  });
  await primerAcceso(alumnaEmail, resetTokenFor(alumnaEmail), 'Alumna E2E');

  expect(simpleModeInDb()).toBe('true');
  [creadoraCtx, creadora] = await entrar(browser, tenant.creatorEmail);
  [alumnaCtx, alumna] = await entrar(browser, alumnaEmail);
});

test.afterAll(async () => {
  await creadoraCtx?.close();
  await alumnaCtx?.close();
});

test('1 · control: la alumna no ve «Cambiar al modo completo» en su avatar', async () => {
  await alumna.goto(`${tenant.base}/community`);
  const header = simpleHeader(alumna);
  await expect(header).toBeVisible({ timeout: 30_000 });
  await header.getByRole('button', { name: 'Tu perfil' }).click();
  // El menú está abierto (control de que se mira donde toca)…
  await expect(header.getByRole('link', { name: 'Mi perfil', exact: true })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();
  // …y no ofrece el cambio de modo.
  await expect(header.getByRole('button', { name: 'Cambiar al modo completo' })).toHaveCount(0);
  await expect(alumna.getByTestId('menu-cambio-modo')).toHaveCount(0);
});

test('2 · la creadora pasa al modo completo desde el avatar, con la confirmación de Ajustes', async () => {
  const puts: string[] = [];
  const contar = (r: Request) => {
    if (r.method() === 'PUT' && new URL(r.url()).pathname === SIMPLE_MODE_PATH) {
      puts.push(r.postData() ?? '');
    }
  };
  creadora.on('request', contar);

  // Desde la comunidad: una pantalla cualquiera, no Ajustes.
  await creadora.goto(`${tenant.base}/community`);
  const header = simpleHeader(creadora);
  await expect(header).toBeVisible({ timeout: 30_000 });
  await header.getByRole('button', { name: 'Tu perfil' }).click();
  const entrada = header.getByRole('button', { name: 'Cambiar al modo completo' });
  await expect(entrada).toBeVisible();

  // Cancelar la confirmación no cambia nada.
  const preguntas: string[] = [];
  creadora.once('dialog', (d) => {
    preguntas.push(d.message());
    void d.dismiss();
  });
  await entrada.click();
  await expect.poll(() => preguntas.length).toBe(1);
  expect(preguntas[0]).toBe('¿Cambiar al modo completo? Podrás volver cuando quieras.');
  await expect(creadora.getByTestId('simple-shell')).toBeVisible();
  expect(puts).toEqual([]);
  expect(simpleModeInDb()).toBe('true');

  // Aceptarla: un solo PUT, el aula en modo completo y al panel.
  creadora.once('dialog', (d) => void d.accept());
  await entrada.click();
  await creadora.waitForURL(/\/admin(\?|$)/, { timeout: 30_000 });
  await expect(sidebar(creadora)).toBeVisible({ timeout: 30_000 });
  await expect(creadora.getByTestId('simple-shell')).toHaveCount(0);
  expect(puts.map((b) => JSON.parse(b) as unknown)).toEqual([{ enabled: false }]);
  expect(simpleModeInDb()).toBe('false');
  creadora.off('request', contar);
});

test('3 · en el completo, «Niveles y membresía» lleva al editor de niveles', async () => {
  const nav = sidebar(creadora).locator('nav').first();
  const entrada = nav.getByRole('link', { name: 'Niveles y membresía', exact: true });
  await expect(entrada).toBeVisible({ timeout: 30_000 });
  // Renombrada, no duplicada: un solo camino a la página.
  await expect(nav.locator('a[href="/admin/membership"]')).toHaveCount(1);
  await expect(nav.getByRole('link', { name: 'Membresía', exact: true })).toHaveCount(0);

  await entrada.click();
  await creadora.waitForURL(/\/admin\/membership$/, { timeout: 30_000 });
  await expect(
    creadora.getByRole('heading', { level: 1, name: 'Niveles y membresía', exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(creadora).toHaveTitle(/^Niveles y membresía \|/);
  // El editor de niveles, cargado con los datos del aula (no el aviso de error).
  const editor = creadora.getByTestId('niveles-editor');
  await expect(editor).toBeVisible({ timeout: 30_000 });
  await expect(editor).toContainText('Niveles');
  await expect(editor.getByTestId('nivel-nuevo')).toBeVisible({ timeout: 30_000 });
});

test('4 · control: la alumna, en el completo, no ve «Volver al modo sencillo»', async () => {
  await alumna.goto(`${tenant.base}/community`);
  const barra = sidebar(alumna);
  await expect(barra).toBeVisible({ timeout: 30_000 });
  await expect(alumna.getByTestId('simple-shell')).toHaveCount(0);
  // La tira de usuario está pintada (control)…
  await expect(barra.getByRole('link', { name: 'Mi perfil' })).toBeVisible();
  // …y sin la vuelta al sencillo ni el área de administración.
  await expect(alumna.getByRole('button', { name: 'Volver al modo sencillo' })).toHaveCount(0);
  await expect(alumna.getByTestId('menu-cambio-modo')).toHaveCount(0);
  await expect(barra.getByRole('link', { name: 'Niveles y membresía' })).toHaveCount(0);
});

test('5 · la creadora vuelve al sencillo desde la barra lateral, sin confirmación', async () => {
  // Desde la página de niveles, no desde Configuración (donde está la tarjeta).
  expect(new URL(creadora.url()).pathname).toBe('/admin/membership');
  const volver = sidebar(creadora).getByRole('button', {
    name: 'Volver al modo sencillo',
    exact: true,
  });
  await expect(volver).toBeVisible();

  const preguntas: string[] = [];
  const anotar = (d: Dialog) => {
    preguntas.push(d.message());
    void d.dismiss();
  };
  creadora.on('dialog', anotar);
  await volver.click();
  await creadora.waitForURL(/\/start/, { timeout: 30_000 });
  await expect(creadora.getByTestId('empieza-aqui')).toBeVisible({ timeout: 30_000 });
  await expect(creadora.getByTestId('simple-shell')).toBeVisible();
  expect(preguntas).toEqual([]);
  expect(simpleModeInDb()).toBe('true');
  creadora.off('dialog', anotar);

  // Y su avatar vuelve a ofrecer el modo completo.
  const header = simpleHeader(creadora);
  await header.getByRole('button', { name: 'Tu perfil' }).click();
  await expect(header.getByRole('button', { name: 'Cambiar al modo completo' })).toBeVisible();
});
