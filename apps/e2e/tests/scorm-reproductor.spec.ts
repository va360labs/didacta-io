import { expect, test } from '@playwright/test';
import {
  adminTokenForBootstrap,
  API_URL,
  bootstrapScenario,
  listEnrollments,
  SMOKE_API_URL,
} from '../helpers/api';
import { injectSession } from '../helpers/auth';
import { buildZip } from '../helpers/zip';

/**
 * Una lección SCORM tiene que ARRANCAR en el reproductor.
 *
 * Lo reportó un cliente de Didacta Cloud (dic-2026): subió dos paquetes SCORM
 * 1.2, la subida fue bien, y las dos lecciones abrían en blanco. El fichero de
 * entrada se servía desde el disco local como `application/octet-stream` con
 * `nosniff` y `Content-Security-Policy: sandbox`: el navegador no lo pintaba y,
 * de pintarlo, no le habría dejado ejecutar nada. Estaba así desde el primer
 * día, y el test del controlador daba por buenas justo esas cabeceras.
 *
 * Por eso esto va por navegador de verdad y con un paquete entero, que es lo
 * único que demuestra las cuatro cosas que necesita un SCO:
 *
 *   1. su HTML de entrada se pinta dentro del reproductor;
 *   2. carga su script y su hoja de estilos por ruta relativa;
 *   3. encuentra la API del LMS en `window.parent` (solo se deja leer entre
 *      documentos del mismo origen);
 *   4. lo que guarda llega al servidor: se da por terminada la lección y, al
 *      volver, recupera lo que había guardado.
 *
 * Y el control: ese mismo paquete, pedido por el dominio de OTRA aula, sale
 * inerte. Lo que se ejecuta corre con el origen del dominio por el que se pide
 * —donde vive la sesión de quien mira—, así que un paquete solo se ejecuta en
 * el aula que lo subió.
 */

const tenantSlug = process.env.E2E_TENANT_SLUG ?? 'demo';

const MANIFIESTO = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="E2E-SCORM-12" version="1.0"
          xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
          xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="ORG-1">
    <organization identifier="ORG-1">
      <title>Paquete E2E</title>
      <item identifier="ITEM-1" identifierref="RES-1"><title>Actividad</title></item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES-1" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
      <file href="js/sco.js"/>
      <file href="css/sco.css"/>
    </resource>
  </resources>
</manifest>`;

const ENTRADA = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <title>Actividad E2E</title>
    <link rel="stylesheet" href="css/sco.css" />
  </head>
  <body>
    <h1 id="estado">cargando</h1>
    <p id="recuperado"></p>
    <script src="js/sco.js"></script>
  </body>
</html>`;

/** Lo que el propio paquete pinta: solo se ve si su hoja de estilos cargó. */
const COLOR_DEL_PAQUETE = 'rgb(1, 2, 3)';
const ESTILOS = `#estado { color: ${COLOR_DEL_PAQUETE}; }`;

const RESPUESTA = 'respuesta-del-alumno-e2e';

/**
 * El SCO busca la API como lo hace el `findAPI` de ADL que llevan casi todos
 * los paquetes: subiendo por `window.parent`, sin `try/catch`. Si el documento
 * no es del mismo origen que el reproductor, esa lectura revienta.
 */
const SCO = `(function () {
  function findAPI(win) {
    var saltos = 0;
    while (win.API == null && win.parent != null && win.parent != win) {
      if (++saltos > 7) return null;
      win = win.parent;
    }
    return win.API;
  }
  var estado = document.getElementById('estado');
  var api = findAPI(window);
  if (!api) { estado.textContent = 'SIN API'; return; }
  api.LMSInitialize('');
  document.getElementById('recuperado').textContent = api.LMSGetValue('cmi.suspend_data');
  api.LMSSetValue('cmi.suspend_data', '${RESPUESTA}');
  api.LMSSetValue('cmi.core.lesson_status', 'completed');
  api.LMSCommit('');
  api.LMSFinish('');
  estado.textContent = 'SCO EN MARCHA';
})();`;

interface PaqueteConUrl {
  entryPath: string;
  entrySignedUrl: string;
}

interface Intento {
  completionStatus: string | null;
  completedAt: string | null;
  cmiData: Record<string, string>;
}

async function llamar<T>(path: string, bearer: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${bearer}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  expect(res.ok, `${path} → ${res.status}: ${text.slice(0, 300)}`).toBe(true);
  return (text ? JSON.parse(text) : null) as T;
}

test.describe('Reproductor SCORM', () => {
  test('un paquete SCORM 1.2 arranca, guarda y reanuda; desde otra aula sale inerte', async ({
    page,
  }) => {
    const scenario = await bootstrapScenario();
    const adminToken = await adminTokenForBootstrap(tenantSlug);
    const stamp = Date.now();
    const tituloLeccion = `Actividad SCORM ${stamp}`;

    // Curso con UNA lección SCORM y su paquete subido, como lo hace el estudio.
    const course = await llamar<{ id: string }>('/api/v1/modules/courses', adminToken, {
      title: `Curso SCORM ${stamp}`,
      slug: `curso-scorm-${stamp}`,
      description: 'Curso E2E con una lección SCORM',
      category: 'general',
    });
    const modulo = await llamar<{ id: string }>(
      `/api/v1/modules/courses/${course.id}/modules`,
      adminToken,
      { title: 'Módulo 1', orderIndex: 0 },
    );
    const leccion = await llamar<{ id: string }>(
      `/api/v1/modules/courses/modules/${modulo.id}/lessons`,
      adminToken,
      { title: tituloLeccion, type: 'SCORM', content: {} },
    );
    const zip = buildZip({
      'imsmanifest.xml': MANIFIESTO,
      'index.html': ENTRADA,
      'js/sco.js': SCO,
      'css/sco.css': ESTILOS,
    });
    await llamar(`/api/v1/modules/learning/lessons/${leccion.id}/scorm`, adminToken, {
      data: zip.toString('base64'),
      filename: 'paquete-e2e.zip',
    });
    await llamar(`/api/v1/modules/courses/${course.id}/publish`, adminToken, {});

    // El alumno se matricula.
    const alumno = scenario.alumno.accessToken;
    await llamar('/api/v1/modules/learning/enrollments/me', alumno, { courseId: course.id });

    // ── El fichero de entrada, tal como lo recibe el navegador ───────────────
    const paquete = await llamar<PaqueteConUrl>(
      `/api/v1/modules/learning/lessons/${leccion.id}/scorm`,
      alumno,
    );
    const rutaEntrada = new URL(paquete.entrySignedUrl, API_URL).pathname;

    // Por el dominio del aula que lo subió: HTML, y nada que le impida ejecutar.
    const enSuAula = await fetch(`${API_URL}${rutaEntrada}`);
    expect(enSuAula.status).toBe(200);
    expect(enSuAula.headers.get('content-type')).toBe('text/html');
    expect(enSuAula.headers.get('content-security-policy')).toBeNull();
    expect(enSuAula.headers.get('x-frame-options')).toBeNull();

    // Control: el MISMO fichero por el dominio de otra aula (el tenant de
    // smoke vive en 127.0.0.1). Se sirve —la clave es pública—, pero inerte.
    const enOtraAula = await fetch(`${SMOKE_API_URL}${rutaEntrada}`);
    expect(enOtraAula.status).toBe(200);
    expect(enOtraAula.headers.get('content-type')).toBe('application/octet-stream');
    expect(enOtraAula.headers.get('content-security-policy')).toBe('sandbox');
    expect(enOtraAula.headers.get('x-content-type-options')).toBe('nosniff');

    // ── El alumno abre la lección ────────────────────────────────────────────
    await page.goto('/signin');
    await injectSession(page, {
      accessToken: alumno,
      user: {
        id: scenario.alumno.user.id,
        email: scenario.alumno.email,
        name: scenario.alumno.user.name ?? 'Alumno E2E',
        tenantId: scenario.alumno.user.tenantId,
        tenantSlug,
        roles: scenario.alumno.user.roles,
        mfaEnabled: false,
        onboardingCompletedAt: new Date().toISOString(),
      },
    });
    await page.goto(`/courses/curso-scorm-${stamp}`);

    const sco = page.frameLocator(`iframe[title="${tituloLeccion}"]`);
    // 1 y 3: el HTML se pinta, su script corre y encuentra la API del LMS.
    await expect(sco.locator('#estado')).toHaveText('SCO EN MARCHA', { timeout: 20_000 });
    // 2: la hoja de estilos del paquete también cargó.
    await expect(sco.locator('#estado')).toHaveCSS('color', COLOR_DEL_PAQUETE);
    // Primera vez: no había nada guardado.
    await expect(sco.locator('#recuperado')).toHaveText('');

    // 4a: lo que guardó el SCO llega al servidor y la lección se da por hecha.
    await expect
      .poll(
        async () => {
          const intento = await llamar<Intento>(
            `/api/v1/modules/learning/lessons/${leccion.id}/scorm/attempt`,
            alumno,
            {},
          );
          return {
            estado: intento.completionStatus,
            terminado: intento.completedAt !== null,
            guardado: intento.cmiData['cmi.suspend_data'],
          };
        },
        { timeout: 20_000 },
      )
      .toEqual({ estado: 'completed', terminado: true, guardado: RESPUESTA });

    // …y en el progreso del curso, que es lo que mira quien imparte.
    await expect
      .poll(
        async () =>
          (await listEnrollments(alumno)).find((e) => e.courseId === course.id)?.progressPercent,
        { timeout: 30_000 },
      )
      .toBe(100);

    // 4b: al volver, el paquete recupera lo que guardó.
    await page.reload();
    const deVuelta = page.frameLocator(`iframe[title="${tituloLeccion}"]`);
    await expect(deVuelta.locator('#estado')).toHaveText('SCO EN MARCHA', { timeout: 20_000 });
    await expect(deVuelta.locator('#recuperado')).toHaveText(RESPUESTA);
  });
});
