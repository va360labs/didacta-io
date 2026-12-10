/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { expect, test, type Browser, type Page } from '@playwright/test';
import { injectSession } from '../helpers/auth';
import { encodePng } from '../helpers/png';
import { apiAs, freshTenant, type FreshTenant } from '../helpers/simple-tenant';

/**
 * Logo para fondos oscuros.
 *
 * El aula tenía UN logo y sale sobre dos fondos: oscuro (el panel de las
 * pantallas de acceso y la barra lateral) y claro (comunidad, portada, pago).
 * Un logo con el nombre en azul marino casi no se lee en el primero; su
 * versión en blanco desaparece en el segundo. Lo pidió un aula con ese logo.
 *
 * Ahora Marca admite una segunda versión, opcional. Aquí se sube desde la
 * pantalla, como lo haría quien administra, y se mira qué logo acaba en cada
 * sitio:
 *
 *   - sobre oscuro (acceso y barra lateral): el de fondos oscuros;
 *   - sobre claro (catálogo público, tarjeta de la comunidad): el de siempre.
 *
 * Controles: sin esa versión todo sale con el logo de siempre, como antes; al
 * quitarla se vuelve a él; el modo «Logo y nombre» vale para las dos; y solo
 * la sube quien administra.
 *
 * Los dos logos tienen medidas distintas (300 × 100 y 240 × 60): lo que se
 * comprueba no es solo la URL del `<img>`, sino qué imagen ha cargado.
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

interface Theme {
  logoUrl: string | null;
  logoUploaded: boolean;
  logoDarkUrl: string | null;
  logoDarkUploaded: boolean;
  logoDisplayMode: 'logo_only' | 'logo_and_name';
}

const NORMAL = { width: 300, height: 100, ink: [27, 54, 93] as const }; // azul marino
const OSCURO = { width: 240, height: 60, ink: [255, 255, 255] as const }; // blanco

/** Un «logo»: símbolo dorado y una barra del color de la tinta, sobre transparente. */
function logoPng({
  width,
  height,
  ink,
}: {
  width: number;
  height: number;
  ink: readonly number[];
}) {
  const raw = Buffer.alloc(width * height * 4);
  const r = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const enSimbolo = (x - r) ** 2 + (y - r) ** 2 <= (r - 2) ** 2;
      const enBarra = x > height + 8 && x < width - 4 && y > height * 0.3 && y < height * 0.7;
      if (enSimbolo) raw.set([212, 175, 55, 255], i);
      else if (enBarra) raw.set([ink[0]!, ink[1]!, ink[2]!, 255], i);
    }
  }
  return encodePng(raw, width, height);
}

let aula: FreshTenant;
let operador: Auth;
let alumna: Auth;

const T = () => operador.tokens.accessToken;
const tema = () => apiAs<Theme>(aula.host, '/api/v1/modules/theming/me', { bearer: T() });

async function abrir(
  browser: Browser,
  auth: Auth | null,
  path: string,
): Promise<{ page: Page; close: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  if (auth) {
    await page.goto(`${aula.base}/signin`);
    await injectSession(page, {
      accessToken: auth.tokens.accessToken,
      refreshToken: auth.tokens.refreshToken,
      user: { ...auth.user, onboardingCompletedAt: new Date().toISOString() },
    });
  }
  await page.goto(`${aula.base}${path}`);
  return { page, close: () => ctx.close() };
}

/** Ancho real de la imagen que ha cargado un `<img>` (0 = aún no, o rota). */
const anchoCargado = (img: ReturnType<Page['locator']>) =>
  img.evaluate((el: HTMLImageElement) => el.naturalWidth);

/**
 * Status del endpoint público de una versión del logo. Va a la API directa: el
 * aula viaja en la ruta, y Node (a diferencia de Chromium) no resuelve los
 * subdominios de `localhost`.
 */
async function statusPublico(version: 'logo' | 'logo-dark'): Promise<number> {
  const api = process.env.E2E_API_DIRECT_URL ?? 'http://localhost:4000';
  const res = await fetch(
    `${api}/api/v1/modules/theming/tenants/${operador.user.tenantId}/${version}`,
  );
  return res.status;
}

test.describe.configure({ mode: 'serial' });

test.describe('marca · logo para fondos oscuros', () => {
  test.beforeAll(async () => {
    test.setTimeout(180_000);
    const stamp = Date.now().toString(36);
    // Modo completo: es el que tiene la barra lateral oscura.
    aula = await freshTenant(`logooscuro${stamp}`, false);
    operador = await apiAs<Auth>(aula.host, '/api/v1/auth/signin', {
      method: 'POST',
      body: { tenantSlug: aula.slug, email: `operador@${aula.slug}.test`, password: aula.password },
    });
    // El asistente de bienvenida, cerrado: si no, el shell manda a /welcome a
    // quien administra y nunca se llega a Marca.
    await apiAs(aula.host, '/api/v1/tenant-settings/onboarding/academy', {
      method: 'PUT',
      bearer: T(),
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
    await apiAs(aula.host, '/api/v1/modules/theming/me/logo', {
      method: 'POST',
      bearer: T(),
      body: {
        data: logoPng(NORMAL).toString('base64'),
        filename: 'logo.png',
        contentType: 'image/png',
      },
    });
    await apiAs(aula.host, '/api/v1/modules/theming/me', {
      method: 'PUT',
      bearer: T(),
      body: { logoDisplayMode: 'logo_only' },
    });
    alumna = await apiAs<Auth>(aula.host, '/api/v1/auth/signup', {
      method: 'POST',
      body: {
        tenantSlug: aula.slug,
        email: `ava-${stamp}@example.com`,
        password: 'E2eTestPassword123!',
        name: 'Ava Rossi',
      },
    });
  });

  test('control: sin logo para fondos oscuros, acceso y barra lateral usan el de siempre', async ({
    browser,
  }) => {
    const t = await tema();
    expect(t.logoDarkUrl).toBeNull();
    expect(t.logoDarkUploaded).toBe(false);
    expect(await statusPublico('logo')).toBe(200);
    expect(await statusPublico('logo-dark')).toBe(404);

    const acceso = await abrir(browser, null, '/signin');
    const marca = acceso.page.getByTestId('auth-brand-logo');
    await expect(marca).toBeVisible({ timeout: 30_000 });
    await expect(marca).toHaveAttribute('src', /\/logo\?v=\d+$/);
    await acceso.close();

    const panel = await abrir(browser, operador, '/admin/branding');
    const lateral = panel.page.getByTestId('sidebar-brand-logo').first();
    await expect(lateral).toBeVisible({ timeout: 30_000 });
    await expect(lateral).toHaveAttribute('src', /\/logo\?v=\d+$/);
    await expect.poll(() => anchoCargado(lateral)).toBe(NORMAL.width);
    // La vista previa sobre oscuro enseña lo que sale ahí hoy: el de siempre.
    await expect(panel.page.getByTestId('branding-preview-dark').locator('img')).toHaveAttribute(
      'src',
      /\/logo\?v=\d+$/,
    );
    await panel.close();
  });

  test('se sube en Marca y sale en el acceso y en la barra lateral; en lo claro, el de siempre', async ({
    browser,
  }) => {
    const panel = await abrir(browser, operador, '/admin/branding');
    const seccion = panel.page.getByTestId('logo-dark-section');
    await expect(seccion).toBeVisible({ timeout: 30_000 });
    await expect(seccion.getByTestId('logo-dark-preview')).toHaveCount(0);

    await seccion.getByTestId('logo-dark-input').setInputFiles({
      name: 'logo-blanco.png',
      mimeType: 'image/png',
      buffer: logoPng(OSCURO),
    });

    // La miniatura de lo subido, y es ESA imagen.
    const miniatura = seccion.getByTestId('logo-dark-preview');
    await expect(miniatura).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => anchoCargado(miniatura)).toBe(OSCURO.width);

    // Guardado al momento, sin tocar el logo de siempre.
    const t = await tema();
    expect(t.logoDarkUploaded).toBe(true);
    expect(t.logoDarkUrl).toMatch(/\/logo-dark\?v=\d+$/);
    expect(t.logoUploaded).toBe(true);
    expect(t.logoUrl).toMatch(/\/logo\?v=\d+$/);
    expect(await statusPublico('logo-dark')).toBe(200);

    // La barra lateral cambia en vivo, sin recargar.
    const lateral = panel.page.getByTestId('sidebar-brand-logo').first();
    await expect(lateral).toHaveAttribute('src', /\/logo-dark\?v=\d+$/);
    await expect.poll(() => anchoCargado(lateral)).toBe(OSCURO.width);

    // La vista previa: sobre oscuro el nuevo, sobre claro el de siempre.
    await expect(panel.page.getByTestId('branding-preview-dark').locator('img')).toHaveAttribute(
      'src',
      /\/logo-dark\?v=\d+$/,
    );
    await expect(seccion.getByTestId('logo-preview')).toHaveCount(0);
    await expect(panel.page.getByTestId('logo-preview')).toHaveAttribute('src', /\/logo\?v=\d+$/);

    // Y sigue ahí al recargar (lo que pinta ya no es el estado del formulario).
    await panel.page.reload();
    await expect(panel.page.getByTestId('logo-dark-preview')).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(() => anchoCargado(panel.page.getByTestId('sidebar-brand-logo').first()))
      .toBe(OSCURO.width);
    await panel.close();

    // Pantalla de acceso, sin sesión: el panel oscuro pinta el de fondos oscuros.
    const acceso = await abrir(browser, null, '/signin');
    const marca = acceso.page.getByTestId('auth-brand-logo');
    await expect(marca).toBeVisible({ timeout: 30_000 });
    await expect(marca).toHaveAttribute('src', /\/logo-dark\?v=\d+$/);
    await expect.poll(() => anchoCargado(marca)).toBe(OSCURO.width);
    const caja = (await marca.boundingBox())!;
    expect(caja.height).toBeGreaterThanOrEqual(40);
    expect(caja.width).toBeGreaterThan(100);
    if (process.env.E2E_LOGO_SHOTS) {
      await acceso.page.screenshot({
        path: `${process.env.E2E_LOGO_SHOTS}/acceso-logo-oscuro.png`,
      });
    }
    // Las demás pantallas de ese layout lo heredan.
    await acceso.page.goto(`${aula.base}/forgot-password`);
    await expect(acceso.page.getByTestId('auth-brand-logo')).toHaveAttribute(
      'src',
      /\/logo-dark\?v=\d+$/,
    );
    await acceso.close();

    // Fondos claros: el catálogo público y la tarjeta de la comunidad siguen
    // con el logo de siempre.
    const catalogo = await abrir(browser, null, '/catalog');
    const enCatalogo = catalogo.page.locator('header img').first();
    await expect(enCatalogo).toBeVisible({ timeout: 30_000 });
    await expect(enCatalogo).toHaveAttribute('src', /\/logo\?v=\d+$/);
    await catalogo.close();

    const comunidad = await abrir(browser, alumna, '/community');
    const tarjeta = comunidad.page
      .getByTestId('community-sidebar')
      .getByTestId('community-academy-card');
    await expect(tarjeta).toBeVisible({ timeout: 30_000 });
    const enTarjeta = tarjeta.locator('img[src*="/branding/"], img[src*="/logo"]').first();
    await expect(enTarjeta).toHaveAttribute('src', /\/logo\?v=\d+$/);
    await expect.poll(() => anchoCargado(enTarjeta)).toBe(NORMAL.width);
    // …y en esa misma pantalla, la barra lateral (oscura) lleva el otro.
    const lateralAlumna = comunidad.page.getByTestId('sidebar-brand-logo').first();
    await expect.poll(() => anchoCargado(lateralAlumna)).toBe(OSCURO.width);
    if (process.env.E2E_LOGO_SHOTS) {
      await comunidad.page.screenshot({
        path: `${process.env.E2E_LOGO_SHOTS}/comunidad-dos-logos.png`,
      });
    }
    await comunidad.close();
  });

  test('el modo «Logo y nombre» vale igual para el logo de fondos oscuros', async ({ browser }) => {
    const nombre = aula.slug; // el aula sembrada se llama como su slug

    // «Solo el logo»: el nombre no acompaña.
    let acceso = await abrir(browser, null, '/signin');
    const panelMarca = () => acceso.page.getByTestId('auth-brand-logo').locator('xpath=..');
    await expect(acceso.page.getByTestId('auth-brand-logo')).toBeVisible({ timeout: 30_000 });
    await expect(panelMarca().getByText(nombre, { exact: true })).toHaveCount(0);
    const anchoSolo = (await acceso.page.getByTestId('auth-brand-logo').boundingBox())!.width;
    await acceso.close();

    await apiAs(aula.host, '/api/v1/modules/theming/me', {
      method: 'PUT',
      bearer: T(),
      body: { logoDisplayMode: 'logo_and_name' },
    });

    // «Logo y nombre»: el mismo logo de fondos oscuros, compacto, con el nombre.
    acceso = await abrir(browser, null, '/signin');
    const marca = acceso.page.getByTestId('auth-brand-logo');
    await expect(marca).toBeVisible({ timeout: 30_000 });
    await expect(marca).toHaveAttribute('src', /\/logo-dark\?v=\d+$/);
    await expect(panelMarca().getByText(nombre, { exact: true })).toBeVisible();
    expect((await marca.boundingBox())!.width).toBeLessThan(anchoSolo);
    expect((await marca.boundingBox())!.width).toBeLessThanOrEqual(96);
    await acceso.close();

    await apiAs(aula.host, '/api/v1/modules/theming/me', {
      method: 'PUT',
      bearer: T(),
      body: { logoDisplayMode: 'logo_only' },
    });
  });

  test('solo lo sube o lo quita quien administra', async () => {
    const intento = (method: 'POST' | 'DELETE') =>
      apiAs(aula.host, '/api/v1/modules/theming/me/logo-dark', {
        method,
        bearer: alumna.tokens.accessToken,
        ...(method === 'POST'
          ? {
              body: {
                data: logoPng(OSCURO).toString('base64'),
                filename: 'x.png',
                contentType: 'image/png',
              },
            }
          : {}),
      }).then(
        () => 'aceptado',
        (e: unknown) => String(e),
      );
    expect(await intento('POST')).toContain('-> 403');
    expect(await intento('DELETE')).toContain('-> 403');
    // No ha cambiado nada.
    expect((await tema()).logoDarkUploaded).toBe(true);
    expect(await statusPublico('logo-dark')).toBe(200);
  });

  test('también por URL, como el logo; y una URL http se rechaza', async ({ browser }) => {
    const externa = 'https://cdn.example.com/logo-blanco.svg';
    const subida = (await tema()).logoDarkUrl!;

    const rechazo = await apiAs(aula.host, '/api/v1/modules/theming/me', {
      method: 'PUT',
      bearer: T(),
      body: { logoDarkUrl: 'http://cdn.example.com/logo-blanco.svg' },
    }).then(
      () => 'aceptado',
      (e: unknown) => String(e),
    );
    expect(rechazo).toContain('-> 400');
    expect((await tema()).logoDarkUrl).toBe(subida);

    await apiAs(aula.host, '/api/v1/modules/theming/me', {
      method: 'PUT',
      bearer: T(),
      body: { logoDarkUrl: externa },
    });
    const acceso = await abrir(browser, null, '/signin');
    await expect(acceso.page.getByTestId('auth-brand-logo')).toHaveAttribute('src', externa, {
      timeout: 30_000,
    });
    await acceso.close();

    // De vuelta al subido, para el test siguiente.
    await apiAs(aula.host, '/api/v1/modules/theming/me', {
      method: 'PUT',
      bearer: T(),
      body: { logoDarkUrl: subida },
    });
  });

  test('al quitarlo en Marca, acceso y barra lateral vuelven al logo de siempre', async ({
    browser,
  }) => {
    const panel = await abrir(browser, operador, '/admin/branding');
    const seccion = panel.page.getByTestId('logo-dark-section');
    await expect(seccion.getByTestId('logo-dark-preview')).toBeVisible({ timeout: 30_000 });

    panel.page.once('dialog', (dialogo) => void dialogo.accept());
    await seccion.getByTestId('logo-dark-remove').click();
    await expect(seccion.getByTestId('logo-dark-preview')).toHaveCount(0);

    // La barra lateral vuelve sola al de siempre.
    const lateral = panel.page.getByTestId('sidebar-brand-logo').first();
    await expect(lateral).toHaveAttribute('src', /\/logo\?v=\d+$/);
    await expect.poll(() => anchoCargado(lateral)).toBe(NORMAL.width);
    await panel.close();

    const t = await tema();
    expect(t.logoDarkUrl).toBeNull();
    expect(t.logoDarkUploaded).toBe(false);
    // El de siempre, intacto.
    expect(t.logoUploaded).toBe(true);
    expect(await statusPublico('logo-dark')).toBe(404);
    expect(await statusPublico('logo')).toBe(200);

    const acceso = await abrir(browser, null, '/signin');
    await expect(acceso.page.getByTestId('auth-brand-logo')).toHaveAttribute(
      'src',
      /\/logo\?v=\d+$/,
      { timeout: 30_000 },
    );
    await acceso.close();
  });
});
