/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { expect, test, type Browser, type Page } from '@playwright/test';
import { injectSession } from '../helpers/auth';
import { apiAs, freshTenant, sql, type FreshTenant } from '../helpers/simple-tenant';

/**
 * Tickets de un creador de Didacta Cloud (10-dic-2026), en un aula en modo
 * sencillo:
 *
 *  - «No veo que se pueda editar una lección de texto incluyendo enlaces».
 *  - «¿Cómo inserto una imagen dentro de una lección? ¿Puedo alternar texto e
 *    imagen?».
 *
 * La lección de texto se escribe ahora con el editor visual: el creador mete
 * texto, una imagen subida a su aula y un enlace con los botones, y la alumna
 * lo ve en ese orden, con la imagen cargada de verdad y el enlace abriendo
 * aparte.
 *
 * Y lo que se encontró al revisarlo: guardar desde el editor sencillo borraba
 * lo que el modo completo guarda y aquí no se ve (complemento del vídeo,
 * recursos, transcripción; el HTML entero de una lección HTML).
 *
 * Controles: una lección antigua en texto plano se sigue viendo con su formato
 * y, al abrirla y guardarla, lo conserva.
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

const PASSWORD = 'E2eTestPassword123!';
const LECCION = 'Cómo se usa la pizarra';
const ANTIGUA = 'Material del taller';
const VIDEO = 'Clase grabada';
const PAGINA = 'Página importada';

let aula: FreshTenant;
let operador: Auth;
let courseId = '';
let courseSlug = '';
let moduleId = '';

async function signinAs(email: string, password: string): Promise<Auth> {
  return apiAs<Auth>(aula.host, '/api/v1/auth/signin', {
    method: 'POST',
    body: { tenantSlug: aula.slug, email, password },
  });
}

async function abrir(browser: Browser, auth: Auth, path: string) {
  const ctx = await browser.newContext({ locale: 'es-ES', viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: 'didacta_locale', value: 'es-ES', url: aula.base }]);
  const page = await ctx.newPage();
  await page.goto(`${aula.base}/signin`);
  await injectSession(page, {
    accessToken: auth.tokens.accessToken,
    refreshToken: auth.tokens.refreshToken,
    user: { ...auth.user, onboardingCompletedAt: new Date().toISOString() },
  });
  await page.goto(`${aula.base}${path}`);
  return { page, close: () => ctx.close() };
}

function contenido(titulo: string): Record<string, unknown> {
  const [row] = sql(
    `SELECT l.content::text FROM mod_courses_lesson l JOIN tenant t ON t.id = l.tenant_id ` +
      `WHERE t.slug = '${aula.slug}' AND l.title = '${titulo}' AND l.deleted_at IS NULL`,
  ).split('\n');
  return JSON.parse(row ?? '{}') as Record<string, unknown>;
}

async function crearLeccion(type: string, title: string, content: Record<string, unknown>) {
  await apiAs(aula.host, `/api/v1/modules/courses/modules/${moduleId}/lessons`, {
    method: 'POST',
    bearer: operador.tokens.accessToken,
    body: { type, title, content },
  });
}

/** Una imagen PNG de verdad, pintada en el navegador (la API la pasa a WebP). */
async function pizarraPng(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 360;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1f3d2b';
    g.fillRect(0, 0, 640, 360);
    g.fillStyle = '#f5f1e6';
    g.font = '48px sans-serif';
    g.fillText('2 + 2 = 4', 200, 200);
    return c.toDataURL('image/png').split(',')[1]!;
  });
  return Buffer.from(b64, 'base64');
}

/** Abre la lección `titulo` del editor sencillo para editarla. */
async function editar(page: Page, titulo: string) {
  const fila = page.getByTestId('editor-sencillo').locator('li', { hasText: titulo });
  await fila.getByRole('button', { name: 'Editar' }).click();
}

test.describe.configure({ mode: 'serial' });

test.describe('lección de texto con imágenes y enlaces (modo sencillo)', () => {
  test.beforeAll(async () => {
    test.setTimeout(180_000);
    aula = await freshTenant(`leccimg${Date.now().toString(36)}`, true);
    operador = await signinAs(`operador@${aula.slug}.test`, aula.password);
    await apiAs(aula.host, '/api/v1/admin/simple-mode/quick-start', {
      method: 'POST',
      bearer: operador.tokens.accessToken,
      body: {
        academyName: 'IA en el aula E2E',
        offer: 'course',
        title: 'IA para docentes',
        amountCents: 4900,
        currency: 'eur',
        locale: 'es',
      },
    });
    const [row] = sql(
      `SELECT c.id || '|' || c.slug FROM mod_courses_course c JOIN tenant t ON t.id = c.tenant_id ` +
        `WHERE t.slug = '${aula.slug}' AND c.deleted_at IS NULL ORDER BY c.created_at LIMIT 1`,
    ).split('\n');
    [courseId, courseSlug] = (row ?? '').split('|') as [string, string];
    expect(courseId).toBeTruthy();
    const detalle = await apiAs<{ modules: Array<{ id: string }> }>(
      aula.host,
      `/api/v1/modules/courses/${courseId}`,
      { bearer: operador.tokens.accessToken },
    );
    moduleId =
      detalle.modules[0]?.id ??
      (
        await apiAs<{ id: string }>(aula.host, `/api/v1/modules/courses/${courseId}/modules`, {
          method: 'POST',
          bearer: operador.tokens.accessToken,
          body: { title: 'Lecciones' },
        })
      ).id;
  });

  test('el creador alterna texto e imagen y mete un enlace con los botones del editor', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { page, close } = await abrir(browser, operador, `/studio/courses/${courseId}`);
    await expect(page.getByTestId('editor-sencillo')).toBeVisible({ timeout: 30_000 });
    // El selector ya dice lo que admite una lección de texto.
    await page.getByTestId('anadir-leccion').click();
    await expect(page.getByTestId('tipo-TEXT')).toContainText('Texto, enlaces e imágenes');
    await page.getByTestId('tipo-TEXT').click();
    await page.getByLabel('Título de la lección').fill(LECCION);

    const editor = page.getByLabel('Texto de la lección');
    await expect(editor).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('leccion-texto-editor')).toContainText(
      'Imagen: pulsa el botón de imagen',
    );
    await editor.click();
    await page.keyboard.type('Primero lee esto.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Después de la imagen, abre la guía.');

    // Enlace: seleccionar «la guía» y pulsar el botón. La dirección sin
    // https:// se completa sola.
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowLeft');
    for (let i = 0; i < 'la guía'.length; i++) await page.keyboard.press('Shift+ArrowLeft');
    page.once('dialog', (d) => void d.accept('ejemplo.org/guia'));
    await page.getByRole('button', { name: 'Insertar enlace' }).click();
    await expect(editor.locator('a', { hasText: 'la guía' })).toHaveAttribute(
      'href',
      'https://ejemplo.org/guia',
    );

    // Imagen: el cursor al final del primer párrafo y se sube con el botón.
    await editor.getByText('Primero lee esto.').click();
    await page.keyboard.press('End');
    await page
      .getByTestId('leccion-texto-editor')
      .locator('input[type="file"]')
      .setInputFiles({
        name: 'pizarra.png',
        mimeType: 'image/png',
        buffer: await pizarraPng(page),
      });
    await expect(editor.locator('img')).toHaveCount(1, { timeout: 30_000 });

    await page.getByTestId('guardar-leccion').click();
    await expect(page.getByText(`1. ${LECCION}`)).toBeVisible({ timeout: 20_000 });

    // Lo guardado: HTML con la imagen del aula y el enlace, sin texto viejo.
    const c = contenido(LECCION);
    expect(c['text']).toBeUndefined();
    const html = String(c['html']);
    expect(html).toMatch(/<img[^>]+src="\/api\/v1\/storage\/file\/tenants\/[^"]+\/uploads\/[^"]+"/);
    expect(html).toContain('href="https://ejemplo.org/guia"');
    expect(html.indexOf('Primero')).toBeLessThan(html.indexOf('<img'));
    expect(html.indexOf('<img')).toBeLessThan(html.indexOf('Después'));

    // Al volver a abrirla, el editor la enseña igual.
    await editar(page, LECCION);
    await expect(editor.locator('img')).toHaveCount(1, { timeout: 30_000 });
    await expect(editor.locator('a', { hasText: 'la guía' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await close();
  });

  test('la alumna lo ve en orden, con la imagen cargada y el enlace aparte; la lección antigua, igual que antes', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    // Control: una lección de texto ANTIGUA, en texto plano con Markdown.
    await crearLeccion('TEXT', ANTIGUA, {
      text: '**Material:** 1 kg de gres.\n\n- Centrar\n- Abrir',
    });
    await apiAs(aula.host, `/api/v1/modules/courses/${courseId}/publish`, {
      method: 'POST',
      bearer: operador.tokens.accessToken,
    }).catch(() => undefined); // ya publicado: da igual
    const email = `alumna-${Date.now().toString(36)}@leccimg.test`;
    const a = await apiAs<Auth>(aula.host, '/api/v1/auth/signup', {
      method: 'POST',
      body: { tenantSlug: aula.slug, email, password: PASSWORD, name: 'Alba Alumna' },
    });
    await apiAs(aula.host, '/api/v1/me/onboarding/complete', {
      method: 'POST',
      bearer: a.tokens.accessToken,
      body: {},
    }).catch(() => undefined);
    await apiAs(aula.host, '/api/v1/modules/learning/enrollments', {
      method: 'POST',
      bearer: operador.tokens.accessToken,
      body: { userId: a.user.id, courseId },
    });

    const { page, close } = await abrir(browser, a, `/courses/${courseSlug}`);
    const texto = page.getByTestId('leccion-texto');
    await expect(texto).toBeVisible({ timeout: 30_000 });
    const img = texto.locator('img');
    await expect(img).toHaveCount(1);
    // La imagen se descarga de verdad del storage del aula (no un hueco roto).
    await expect
      .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 20_000 })
      .toBeGreaterThan(0);
    const enlace = texto.locator('a', { hasText: 'la guía' });
    await expect(enlace).toHaveAttribute('href', 'https://ejemplo.org/guia');
    await expect(enlace).toHaveAttribute('target', '_blank');
    const orden = await texto.evaluate((el) => {
      const h = el.innerHTML;
      return [h.indexOf('Primero'), h.indexOf('<img'), h.indexOf('Después')];
    });
    expect(orden[0]).toBeLessThan(orden[1]!);
    expect(orden[1]).toBeLessThan(orden[2]!);

    // Control: la lección antigua sigue con su formato.
    await page
      .getByRole('button', { name: new RegExp(ANTIGUA) })
      .first()
      .click();
    await expect(texto.locator('strong', { hasText: 'Material:' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(texto.locator('li')).toHaveText(['Centrar', 'Abrir']);
    await expect(texto).not.toContainText('**');
    await close();
  });

  test('guardar en el sencillo no borra lo que se hizo en el completo', async ({ browser }) => {
    test.setTimeout(120_000);
    await crearLeccion('VIDEO', VIDEO, {
      videoUrl: 'https://vimeo.com/76979871',
      html: '<p>Apuntes del vídeo</p>',
      resources: '00:10 - Introducción',
      transcript: 'Hola a todos',
    });
    await crearLeccion('HTML', PAGINA, { html: '<h2>Temario</h2><p>Página hecha a mano.</p>' });

    const { page, close } = await abrir(browser, operador, `/studio/courses/${courseId}`);
    await expect(page.getByTestId('editor-sencillo')).toBeVisible({ timeout: 30_000 });

    // Vídeo: se cambia el enlace; el complemento, los recursos y la
    // transcripción se quedan.
    await editar(page, VIDEO);
    await page.locator('#leccion-video').fill('https://vimeo.com/22439234');
    await page.getByTestId('guardar-leccion').click();
    await expect(page.getByTestId('form-leccion')).toHaveCount(0, { timeout: 20_000 });
    expect(contenido(VIDEO)).toEqual({
      videoUrl: 'https://vimeo.com/22439234',
      html: '<p>Apuntes del vídeo</p>',
      resources: '00:10 - Introducción',
      transcript: 'Hola a todos',
    });

    // Página HTML: ya no se abre como «Texto» vacío; se explica dónde se edita
    // y el título se cambia sin tocar el HTML.
    await editar(page, PAGINA);
    const aviso = page.getByTestId('leccion-solo-completo');
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText('una página HTML');
    await expect(page.getByLabel('Texto de la lección')).toHaveCount(0);
    await page.getByLabel('Título de la lección').fill(`${PAGINA} (v2)`);
    await aviso.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText(`${PAGINA} (v2)`)).toBeVisible({ timeout: 20_000 });
    expect(contenido(`${PAGINA} (v2)`)).toEqual({
      html: '<h2>Temario</h2><p>Página hecha a mano.</p>',
    });

    // El enlace del aviso abre el editor completo del curso.
    await editar(page, `${PAGINA} (v2)`);
    await page.getByRole('link', { name: 'Abrir el curso en el editor completo' }).click();
    await page.waitForURL(/\?full=1/);
    await expect(page.getByTestId('editor-sencillo')).toHaveCount(0);
    await expect(page.getByText(`${PAGINA} (v2)`).first()).toBeVisible({ timeout: 30_000 });

    // Control: la lección antigua se abre con su formato y, guardada sin
    // tocarla, pasa a HTML sin perderlo.
    await page.goto(`${aula.base}/studio/courses/${courseId}`);
    await expect(page.getByTestId('editor-sencillo')).toBeVisible({ timeout: 30_000 });
    await editar(page, ANTIGUA);
    const editor = page.getByLabel('Texto de la lección');
    await expect(editor.locator('strong', { hasText: 'Material:' })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByTestId('guardar-leccion').click();
    await expect(page.getByTestId('form-leccion')).toHaveCount(0, { timeout: 20_000 });
    const c = contenido(ANTIGUA);
    expect(c['text']).toBeUndefined();
    expect(String(c['html'])).toContain('<strong>Material:</strong>');
    expect(String(c['html'])).toMatch(/<ul>.*Centrar.*Abrir.*<\/ul>/);
    await close();
  });
});
