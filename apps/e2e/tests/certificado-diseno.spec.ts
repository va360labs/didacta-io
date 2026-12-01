import { expect, test } from '@playwright/test';
import {
  adminSessionForBootstrap,
  API_URL,
  bootstrapScenario,
  trackProgress,
} from '../helpers/api';
import { injectSession } from '../helpers/auth';
import { encodePng } from '../helpers/png';

/**
 * Diseño del certificado: tipografía, marco, distribución e imagen de fondo.
 *
 * Lo pidió un aula de Didacta Cloud a la que el certificado se le quedaba
 * «bastante básico»: quería subir su propio fondo y cambiar la tipografía, el
 * marco y dónde cae el texto, sin perder los datos del alumno ni la
 * verificación.
 *
 * Tres cosas, de fuera adentro:
 *
 *   1. El editor: se elige el diseño, se sube un fondo y la vista previa
 *      enseña el PDF de verdad con ese diseño; al guardar queda en la
 *      plantilla y al volver a editar sigue ahí.
 *   2. La emisión: un alumno termina un curso con esa plantilla y el
 *      certificado que descarga lleva la tipografía y el fondo.
 *   3. Los controles: lo que no es una imagen, lo que es demasiado pequeño, el
 *      fondo de otra aula y quien no puede editar plantillas.
 */

const tenantSlug = process.env.E2E_TENANT_SLUG ?? 'demo';

/** Un «diseño exportado»: 1200 × 850, con una banda lateral. */
function fondoPng(width = 1200, height = 850): Buffer {
  const raw = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const banda = x < width * 0.18;
      raw[i] = banda ? 27 : 250;
      raw[i + 1] = banda ? 54 : 246;
      raw[i + 2] = banda ? 93 : 238;
      raw[i + 3] = 255;
    }
  }
  return encodePng(raw, width, height);
}

const latin1 = (pdf: Buffer) => pdf.toString('latin1');
const fontsOf = (pdf: Buffer) =>
  [
    ...new Set(
      [...latin1(pdf).matchAll(/\/BaseFont \/(?:[A-Z]{6}\+)?([A-Za-z-]+)/g)].map((m) => m[1]),
    ),
  ].sort();
const hasJpeg = (pdf: Buffer) => /\/DCTDecode/.test(latin1(pdf));
const pageCount = (pdf: Buffer) => (latin1(pdf).match(/\/Type \/Page(?!s)/g) ?? []).length;

interface Template {
  id: string;
  name: string;
  design: {
    font: string;
    frame: string;
    align: string;
    margins: { top: number; right: number; bottom: number; left: number };
    backgroundKey: string | null;
    title: string | null;
  };
  backgroundUrl: string | null;
}

function api(bearer: string) {
  const headers = { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' };
  return {
    get: (path: string) => fetch(`${API_URL}${path}`, { headers }),
    send: (method: string, path: string, body?: unknown) =>
      fetch(`${API_URL}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
  };
}

test.describe('Diseño del certificado', () => {
  test('editor: elegir diseño, subir fondo, vista previa y guardar', async ({ page }) => {
    const admin = await adminSessionForBootstrap(tenantSlug);
    const http = api(admin.accessToken);
    const nombre = `Diseño E2E ${Date.now()}`;

    // Ningún error de política de contenido: la vista previa es un PDF `blob:`
    // dentro de un <iframe>.
    const bloqueos: string[] = [];
    page.on('console', (m) => {
      if (/Content Security Policy|Refused to frame/i.test(m.text())) bloqueos.push(m.text());
    });

    // Los PDF que la página mete en la vista previa, tal como los recibe: se
    // guardan al crearse su URL `blob:`. (Leer el cuerpo de la respuesta desde
    // Playwright da un buffer vacío para estas peticiones.)
    await page.addInitScript(() => {
      const g = globalThis as unknown as {
        URL: { createObjectURL(blob: unknown): string };
        btoa(binary: string): string;
        __pdfs: string[];
      };
      const original = g.URL.createObjectURL.bind(g.URL);
      g.__pdfs = [];
      g.URL.createObjectURL = (blob: unknown) => {
        const b = blob as { type: string; arrayBuffer(): Promise<ArrayBuffer> };
        if (b.type === 'application/pdf') {
          void b.arrayBuffer().then((buffer) => {
            let binary = '';
            for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
            g.__pdfs.push(g.btoa(binary));
          });
        }
        return original(blob);
      };
    });
    const ultimaPrevia = async (): Promise<Buffer> => {
      const pdfs = await page.evaluate(
        () => (globalThis as unknown as { __pdfs: string[] }).__pdfs,
      );
      return Buffer.from(pdfs.at(-1) ?? '', 'base64');
    };

    await page.goto('/signin');
    await injectSession(page, {
      accessToken: admin.accessToken,
      user: { ...admin.user, tenantSlug, mfaEnabled: true },
    });
    await page.goto('/studio/certificates/templates');
    await page.getByRole('button', { name: 'Nueva plantilla' }).click();
    await page.getByLabel('Nombre interno').fill(nombre);

    // La vista previa sale sola, sin tocar nada: el certificado de siempre.
    await expect
      .poll(async () => fontsOf(await ultimaPrevia()), { timeout: 20_000 })
      .toEqual(['Helvetica', 'Helvetica-Bold']);

    // De entrada, el diseño de siempre.
    const opcion = (grupo: string, nombreOpcion: string) =>
      page.getByRole('radiogroup', { name: grupo }).getByRole('radio', { name: nombreOpcion });
    await expect(opcion('Tipografía', 'Moderna')).toBeChecked();
    await expect(opcion('Marco', 'Clásico')).toBeChecked();
    await expect(opcion('Alineación', 'Centro')).toBeChecked();

    await opcion('Tipografía', 'Clásica').click();
    await opcion('Alineación', 'Izquierda').click();
    await page.getByLabel('Izquierda', { exact: true }).last().fill('60');
    await page.getByLabel('Título (opcional)', { exact: true }).fill('DIPLOMA');

    // Subir el fondo: aparece la miniatura y el marco pasa a «Sin marco».
    await page.getByTestId('cert-background-input').setInputFiles({
      name: 'mi-diseno.png',
      mimeType: 'image/png',
      buffer: fondoPng(),
    });
    await expect(page.getByTestId('cert-background-thumb')).toBeVisible({ timeout: 20_000 });
    await expect(opcion('Marco', 'Sin marco')).toBeChecked();

    // La vista previa se vuelve a pedir sola y es el PDF de verdad, con el
    // diseño elegido: la tipografía nueva y el fondo.
    await expect
      .poll(
        async () => {
          const pdf = await ultimaPrevia();
          return { fuentes: fontsOf(pdf), fondo: hasJpeg(pdf), paginas: pageCount(pdf) };
        },
        { timeout: 20_000 },
      )
      .toEqual({
        fuentes: ['CrimsonText-Bold', 'CrimsonText-Regular'],
        fondo: true,
        paginas: 1,
      });
    await expect(page.getByTestId('cert-preview-frame')).toHaveAttribute('src', /^blob:/);

    // Guardar.
    await page.getByRole('button', { name: 'Crear plantilla' }).click();
    const tarjeta = page.getByTestId('cert-template').filter({ hasText: nombre });
    await expect(tarjeta).toBeVisible({ timeout: 15_000 });
    await expect(tarjeta).toContainText('Clásica');
    await expect(tarjeta).toContainText('con fondo propio');

    // Lo guardado es lo elegido.
    const lista = (await (
      await http.get('/api/v1/modules/certificates/templates')
    ).json()) as Template[];
    const guardada = lista.find((t) => t.name === nombre)!;
    expect(guardada, 'la plantilla existe').toBeDefined();
    expect(guardada.design).toMatchObject({
      font: 'classic',
      frame: 'none',
      align: 'left',
      title: 'DIPLOMA',
      margins: { top: 23, right: 32, bottom: 26, left: 60 },
    });
    expect(guardada.design.backgroundKey).toMatch(
      /^tenants\/[0-9a-f-]{36}\/uploads\/certificados\/[0-9a-f-]{36}\.jpg$/,
    );
    expect(guardada.backgroundUrl).toBeTruthy();

    // Al volver a editar, el formulario enseña lo guardado.
    await page.reload();
    await tarjeta.getByRole('button', { name: 'Editar' }).click();
    await expect(opcion('Tipografía', 'Clásica')).toBeChecked();
    await expect(opcion('Marco', 'Sin marco')).toBeChecked();
    await expect(opcion('Alineación', 'Izquierda')).toBeChecked();
    await expect(page.getByLabel('Título (opcional)', { exact: true })).toHaveValue('DIPLOMA');
    await expect(page.getByTestId('cert-background-thumb')).toBeVisible();

    expect(bloqueos, 'sin bloqueos de la política de contenido').toEqual([]);

    await http.send('DELETE', `/api/v1/modules/certificates/templates/${guardada.id}`);
  });

  test('emisión: el certificado del alumno sale con el diseño de la plantilla', async () => {
    const scenario = await bootstrapScenario();
    const admin = await adminSessionForBootstrap(tenantSlug);
    const http = api(admin.accessToken);
    const alumno = api(scenario.alumno.accessToken);

    // Fondo + plantilla con diseño, asignada SOLO a este curso (no se toca la
    // plantilla por defecto del aula, que usan los demás specs).
    const subida = await http.send('POST', '/api/v1/modules/certificates/templates/background', {
      data: fondoPng().toString('base64'),
    });
    expect(subida.ok, `subir fondo → ${subida.status}`).toBe(true);
    const fondo = (await subida.json()) as { key: string; url: string };

    // Lo que se guarda es un JPEG, y se puede ver desde el aula.
    const servido = await fetch(new URL(fondo.url, API_URL));
    expect(servido.status).toBe(200);
    expect(Buffer.from(await servido.arrayBuffer()).subarray(0, 3)).toEqual(
      Buffer.from([0xff, 0xd8, 0xff]),
    );

    const creada = await http.send('POST', '/api/v1/modules/certificates/templates', {
      name: `Emisión E2E ${Date.now()}`,
      body: 'Se certifica que {{alumno}} ha superado «{{curso}}».',
      primaryColor: '#1b365d',
      design: {
        font: 'script',
        frame: 'none',
        backgroundKey: fondo.key,
        margins: { top: 30, right: 28, bottom: 26, left: 76 },
      },
    });
    expect(creada.ok, `crear plantilla → ${creada.status}`).toBe(true);
    const plantilla = (await creada.json()) as Template;

    const asignada = await http.send('PUT', `/api/v1/modules/courses/${scenario.course.id}`, {
      certificateTemplateId: plantilla.id,
    });
    expect(asignada.ok, `asignar plantilla → ${asignada.status}`).toBe(true);

    // El alumno se matricula y termina el curso.
    const matricula = await alumno.send('POST', '/api/v1/modules/learning/enrollments/me', {
      courseId: scenario.course.id,
    });
    expect(matricula.ok, `matrícula → ${matricula.status}`).toBe(true);
    const matriculas = (await (
      await alumno.get('/api/v1/modules/learning/me/enrollments')
    ).json()) as Array<{ id: string; courseId: string }>;
    const laMia = matriculas.find((m) => m.courseId === scenario.course.id)!;
    await trackProgress({
      bearer: scenario.alumno.accessToken,
      enrollmentId: laMia.id,
      lessonId: scenario.course.modules[0]!.lessons[0]!.id,
      durationSec: 60,
    });

    // Su certificado existe…
    let certId = '';
    await expect
      .poll(
        async () => {
          const mios = (await (
            await alumno.get('/api/v1/modules/certificates/me')
          ).json()) as Array<{ id: string; courseId: string; templateId: string | null }>;
          const cert = mios.find((c) => c.courseId === scenario.course.id);
          certId = cert?.id ?? '';
          return cert?.templateId ?? null;
        },
        { timeout: 30_000 },
      )
      .toBe(plantilla.id);

    // …y el PDF que descarga lleva la caligrafía y el fondo, en una página.
    const descarga = await alumno.get(`/api/v1/modules/certificates/${certId}/download`);
    expect(descarga.status).toBe(200);
    const pdf = Buffer.from(await descarga.arrayBuffer());
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(fontsOf(pdf)).toEqual([
      'CrimsonText-Bold',
      'CrimsonText-Regular',
      'PinyonScript-Regular',
    ]);
    expect(hasJpeg(pdf)).toBe(true);
    expect(pageCount(pdf)).toBe(1);

    // La verificación pública sigue contestando por él.
    const verificacion = await fetch(`${API_URL}/api/v1/modules/certificates/verify/${certId}`);
    expect(verificacion.status).toBe(200);
    expect(((await verificacion.json()) as { valid: boolean }).valid).toBe(true);
  });

  test('controles: qué no se acepta como fondo ni como diseño', async () => {
    const scenario = await bootstrapScenario();
    const admin = await adminSessionForBootstrap(tenantSlug);
    const http = api(admin.accessToken);
    const subir = (data: Buffer, como = http) =>
      como.send('POST', '/api/v1/modules/certificates/templates/background', {
        data: data.toString('base64'),
      });
    const codigo = async (res: Response) => ((await res.json()) as { code?: string }).code;

    // Control positivo: una imagen que vale, vale.
    expect((await subir(fondoPng())).status).toBe(201);

    const noImagen = await subir(Buffer.from('esto no es una imagen'));
    expect(noImagen.status).toBe(400);
    expect(await codigo(noImagen)).toBe('CERTS_BACKGROUND_NOT_AN_IMAGE');

    const svg = await subir(
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1400"/>'),
    );
    expect(svg.status).toBe(400);
    expect(await codigo(svg)).toBe('CERTS_BACKGROUND_NOT_AN_IMAGE');

    const pequena = await subir(fondoPng(600, 400));
    expect(pequena.status).toBe(400);
    expect(await codigo(pequena)).toBe('CERTS_BACKGROUND_TOO_SMALL');

    // Un alumno no sube fondos.
    const deAlumno = await subir(fondoPng(), api(scenario.alumno.accessToken));
    expect(deAlumno.status).toBe(403);

    // Una plantilla no puede usar como fondo un fichero de otra aula.
    const ajeno = await http.send('POST', '/api/v1/modules/certificates/templates', {
      name: `Ajeno ${Date.now()}`,
      body: 'x',
      design: {
        backgroundKey:
          'tenants/99999999-2222-4333-8444-555555555555/uploads/certificados/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg',
      },
    });
    expect(ajeno.status).toBe(400);
    expect(await codigo(ajeno)).toBe('TEMPLATE_BACKGROUND_INVALID');

    // Ni un diseño con valores que no existen o márgenes que no dejan sitio.
    for (const design of [
      { font: 'comic-sans' },
      { frame: 'barroco' },
      { margins: { top: 23, right: 100, bottom: 26, left: 100 } },
    ]) {
      const res = await http.send('POST', '/api/v1/modules/certificates/templates', {
        name: `Inválido ${Date.now()}-${JSON.stringify(design).length}`,
        body: 'x',
        design,
      });
      expect(res.status, JSON.stringify(design)).toBe(400);
    }
  });
});
