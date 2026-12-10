/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

/**
 * El diseño del certificado a su paso por el servicio: cómo se guarda en la
 * plantilla, de quién puede ser el fondo, y que cada certificado emitido se
 * lleva congelado el diseño con el que salió.
 */
import { describe, expect, it, vi } from 'vitest';
import { CertificatesService } from '../src/certificates.service';
import { DEFAULT_CERTIFICATE_DESIGN } from '../src/design';
import { TemplateBackgroundInvalidError } from '../src/errors';

const AULA = '11111111-2222-4333-8444-555555555555';
const OTRA = '99999999-2222-4333-8444-555555555555';

/** JPEG 8×6 de un solo color. */
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAGAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDj6KKK7jlP/9k=',
  'base64',
);

interface TemplateRow {
  id: string;
  tenantId: string;
  name: string;
  body: string;
  primaryColor: string;
  logoUrl: string | null;
  signerName: string | null;
  signerTitle: string | null;
  isDefault: boolean;
  design: unknown;
}

interface CertRow {
  id: string;
  tenantId: string;
  enrollmentId: string;
  number: string;
  storageKey: string;
  snapshot: Record<string, unknown>;
  issuedAt: Date;
}

function setup(initial: Partial<TemplateRow>[] = []) {
  let nextId = 1;
  const templates: TemplateRow[] = initial.map((t) => ({
    id: t.id ?? `tpl-${nextId++}`,
    tenantId: t.tenantId ?? AULA,
    name: t.name ?? 'tpl',
    body: t.body ?? 'cuerpo',
    primaryColor: t.primaryColor ?? '#0f172a',
    logoUrl: null,
    signerName: null,
    signerTitle: null,
    isDefault: t.isDefault ?? false,
    design: t.design ?? {},
  }));
  const certs: CertRow[] = [];
  const files = new Map<string, Buffer>();

  const templateStore = {
    findMany: vi.fn(async ({ where }: any) =>
      templates.filter((t) => t.tenantId === where.tenantId),
    ),
    findFirst: vi.fn(async ({ where }: any) => {
      return (
        templates.find((t) => {
          if (t.tenantId !== where.tenantId) return false;
          if (where.id && (where.id.not ? t.id === where.id.not : t.id !== where.id)) return false;
          if (where.name && t.name !== where.name) return false;
          if (where.isDefault !== undefined && t.isDefault !== where.isDefault) return false;
          return true;
        }) ?? null
      );
    }),
    updateMany: vi.fn(async () => ({ count: 0 })),
    create: vi.fn(async ({ data }: any) => {
      const row = { ...data, id: `tpl-${nextId++}` } as TemplateRow;
      templates.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: any) => {
      const t = templates.find((tt) => tt.id === where.id)!;
      Object.assign(t, data);
      return t;
    }),
  };

  const prisma = {
    modCertificatesTemplate: templateStore,
    modCertificatesIssued: {
      findUnique: vi.fn(async () => null),
      findFirst: vi.fn(
        async ({ where }: any) =>
          certs.find((c) => c.tenantId === where.tenantId && c.id === where.id) ?? null,
      ),
      count: vi.fn(async () => certs.length),
      create: vi.fn(async ({ data }: any) => {
        const row = { ...data, issuedAt: new Date() } as CertRow;
        certs.push(row);
        return row;
      }),
    },
    user: {
      findUnique: vi.fn(async () => ({ id: 'u1', name: 'Ada Lovelace', email: 'a@b.c' })),
      findFirst: vi.fn(async () => null),
    },
    modCoursesCourse: {
      findFirst: vi.fn(async () => ({ id: 'c1', title: 'Curso 1', certificateTemplateId: null })),
    },
    tenant: { findUnique: vi.fn(async () => ({ id: AULA, name: 'Aula' })) },
    tenantSetting: { findUnique: vi.fn(async () => null) },
    $transaction: vi.fn(async (fn: any) => fn({ modCertificatesTemplate: templateStore })),
  };

  const storage = {
    upload: vi.fn(async (key: string, data: Buffer) => {
      files.set(key, data);
      return { key };
    }),
    download: vi.fn(async (key: string) => {
      const data = files.get(key);
      if (!data) throw new Error('no such key');
      return data;
    }),
    delete: vi.fn(),
    getSignedUrl: vi.fn(async (key: string) => `/api/v1/storage/file/${key}`),
    uploadImage: vi.fn(),
  };

  const ctx = {
    storage,
    evidenceVault: { store: vi.fn() },
    auditLog: { record: vi.fn() },
    eventBus: { publish: vi.fn(), subscribe: vi.fn() },
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), child: vi.fn() },
    hookRegistry: { register: vi.fn(), run: vi.fn() },
    notificationHub: { send: vi.fn() },
    i18n: { t: (k: string) => k },
    config: { get: vi.fn(), set: vi.fn() },
  };

  const service = new CertificatesService(prisma as never, ctx as never);
  return { service, templates, certs, files, storage, ctx };
}

const hasJpeg = (pdf: Buffer) => /\/DCTDecode/.test(pdf.toString('latin1'));
const fontsOf = (pdf: Buffer) =>
  [
    ...new Set(
      [...pdf.toString('latin1').matchAll(/\/BaseFont \/(?:[A-Z]{6}\+)?([A-Za-z-]+)/g)].map(
        (m) => m[1],
      ),
    ),
  ].sort();

describe('el diseño en la plantilla', () => {
  it('una plantilla creada sin diseño sale con el de siempre, completo', async () => {
    const { service } = setup();
    const t = await service.createTemplate(AULA, { name: 'A', body: 'b' });
    expect(t.design).toEqual(DEFAULT_CERTIFICATE_DESIGN);
    expect(t.backgroundUrl).toBeNull();
  });

  it('una plantilla de antes (sin la columna rellena) también', async () => {
    const { service } = setup([{ id: 'vieja', design: undefined }]);
    const [t] = await service.listTemplates(AULA);
    expect(t!.design).toEqual(DEFAULT_CERTIFICATE_DESIGN);
  });

  it('al crear, lo que no se manda sale del diseño de siempre', async () => {
    const { service, templates } = setup();
    const t = await service.createTemplate(AULA, {
      name: 'A',
      body: 'b',
      design: { font: 'elegant', frame: 'corners' },
    });
    expect(t.design).toEqual({ ...DEFAULT_CERTIFICATE_DESIGN, font: 'elegant', frame: 'corners' });
    // Se guarda entero, no solo lo que llegó.
    expect(templates[0]!.design).toEqual(t.design);
  });

  it('al actualizar, lo que no se manda se queda como estaba', async () => {
    const { service } = setup([
      {
        id: 'tpl',
        design: {
          font: 'script',
          frame: 'none',
          margins: { top: 30, right: 20, bottom: 25, left: 80 },
        },
      },
    ]);
    const t = await service.updateTemplate(AULA, 'tpl', {
      design: { align: 'left', margins: { top: 40, right: 20, bottom: 25, left: 80 } },
    });
    expect(t.design.font).toBe('script');
    expect(t.design.frame).toBe('none');
    expect(t.design.align).toBe('left');
    expect(t.design.margins.top).toBe(40);
  });

  it('actualizar otro campo no toca el diseño', async () => {
    const { service, templates } = setup([{ id: 'tpl', design: { font: 'classic' } }]);
    await service.updateTemplate(AULA, 'tpl', { body: 'nuevo cuerpo' });
    expect(templates[0]!.design).toEqual({ font: 'classic' });
  });
});

describe('la imagen de fondo', () => {
  it('se guarda bajo la carpeta del aula y devuelve clave y URL', async () => {
    const { service, files } = setup();
    const { key, url } = await service.saveTemplateBackground(AULA, JPEG);
    expect(key).toMatch(new RegExp(`^tenants/${AULA}/uploads/certificados/[a-f0-9-]{36}\\.jpg$`));
    expect(url).toBe(`/api/v1/storage/file/${key}`);
    expect(files.get(key)).toEqual(JPEG);
  });

  it('lo que no es un JPEG no se guarda', async () => {
    const { service, files } = setup();
    await expect(
      service.saveTemplateBackground(AULA, Buffer.from('<svg/>')),
    ).rejects.toBeInstanceOf(TemplateBackgroundInvalidError);
    expect(files.size).toBe(0);
  });

  it('una plantilla puede usar el fondo que subió su aula, y lo enseña', async () => {
    const { service } = setup();
    const { key } = await service.saveTemplateBackground(AULA, JPEG);
    const t = await service.createTemplate(AULA, {
      name: 'Con fondo',
      body: 'b',
      design: { backgroundKey: key, frame: 'none' },
    });
    expect(t.design.backgroundKey).toBe(key);
    expect(t.backgroundUrl).toBe(`/api/v1/storage/file/${key}`);
  });

  it.each([
    [
      'el fondo de OTRA aula',
      `tenants/${OTRA}/uploads/certificados/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg`,
    ],
    ['un certificado emitido', `certificates/${AULA}/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.pdf`],
    ['un fichero del servidor', '.didacta-secret-key'],
  ])('no puede apuntar a %s: ni al crear ni al actualizar', async (_caso, key) => {
    const { service, templates } = setup([{ id: 'tpl' }]);
    await expect(
      service.createTemplate(AULA, { name: 'X', body: 'b', design: { backgroundKey: key } }),
    ).rejects.toBeInstanceOf(TemplateBackgroundInvalidError);
    await expect(
      service.updateTemplate(AULA, 'tpl', { design: { backgroundKey: key } }),
    ).rejects.toBeInstanceOf(TemplateBackgroundInvalidError);
    expect(templates).toHaveLength(1);
    expect(templates[0]!.design).toEqual({});
  });

  it('se puede quitar: `backgroundKey: null`', async () => {
    const { service } = setup();
    const { key } = await service.saveTemplateBackground(AULA, JPEG);
    const t = await service.createTemplate(AULA, {
      name: 'A',
      body: 'b',
      design: { backgroundKey: key },
    });
    const sin = await service.updateTemplate(AULA, t.id, { design: { backgroundKey: null } });
    expect(sin.design.backgroundKey).toBeNull();
    expect(sin.backgroundUrl).toBeNull();
  });
});

describe('vista previa', () => {
  it('pinta el diseño del borrador, con su fondo', async () => {
    const { service } = setup();
    const { key } = await service.saveTemplateBackground(AULA, JPEG);
    const pdf = await service.renderTemplatePreview(AULA, {
      name: 'Borrador',
      body: 'b',
      design: { font: 'geometric', backgroundKey: key },
    });
    expect(fontsOf(pdf)).toEqual(['Poppins-Bold', 'Poppins-Regular']);
    expect(hasJpeg(pdf)).toBe(true);
  });

  it('tampoco deja ver el fondo de otra aula', async () => {
    const { service } = setup();
    await expect(
      service.renderTemplatePreview(AULA, {
        name: 'Borrador',
        body: 'b',
        design: {
          backgroundKey: `tenants/${OTRA}/uploads/certificados/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg`,
        },
      }),
    ).rejects.toBeInstanceOf(TemplateBackgroundInvalidError);
  });
});

describe('emisión', () => {
  const input = { tenantId: AULA, enrollmentId: 'en-1', userId: 'u1', courseId: 'c1' };

  it('el certificado sale con el diseño de la plantilla y lo congela en el snapshot', async () => {
    const { service, storage, certs } = setup();
    const { key } = await service.saveTemplateBackground(AULA, JPEG);
    await service.createTemplate(AULA, {
      name: 'Por defecto',
      body: 'b',
      isDefault: true,
      design: { font: 'classic', frame: 'none', backgroundKey: key },
    });

    const cert = await service.issueCertificateForEnrollment(input);
    const pdf = await storage.download(cert.storageKey);
    expect(fontsOf(pdf)).toEqual(['CrimsonText-Bold', 'CrimsonText-Regular']);
    expect(hasJpeg(pdf)).toBe(true);
    expect(certs[0]!.snapshot['design']).toEqual({
      ...DEFAULT_CERTIFICATE_DESIGN,
      font: 'classic',
      frame: 'none',
      backgroundKey: key,
    });
  });

  it('si la plantilla cambia después, el emitido se vuelve a dibujar como salió', async () => {
    const { service, storage, files } = setup();
    const { key } = await service.saveTemplateBackground(AULA, JPEG);
    const tpl = await service.createTemplate(AULA, {
      name: 'Por defecto',
      body: 'b',
      isDefault: true,
      design: { font: 'classic', backgroundKey: key },
    });
    const cert = await service.issueCertificateForEnrollment(input);

    // La plantilla cambia de tipografía y pierde el fondo; y el PDF emitido
    // desaparece del storage, así que hay que re-renderizar.
    await service.updateTemplate(AULA, tpl.id, {
      design: { font: 'geometric', backgroundKey: null },
    });
    files.delete(cert.storageKey);

    const pdf = await service.renderCertificatePdf(AULA, cert.id);
    expect(fontsOf(pdf)).toEqual(['CrimsonText-Bold', 'CrimsonText-Regular']);
    expect(hasJpeg(pdf)).toBe(true);
    expect(storage.download).toHaveBeenCalledWith(key);
  });

  it('si el fondo ya no se puede leer, el certificado se emite igual, sin fondo', async () => {
    const { service, storage, files, ctx } = setup();
    const { key } = await service.saveTemplateBackground(AULA, JPEG);
    await service.createTemplate(AULA, {
      name: 'Por defecto',
      body: 'b',
      isDefault: true,
      design: { backgroundKey: key },
    });
    files.delete(key);

    const cert = await service.issueCertificateForEnrollment(input);
    const pdf = await storage.download(cert.storageKey);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(hasJpeg(pdf)).toBe(false);
    expect(ctx.logger.warn).toHaveBeenCalled();
  });

  it('control: sin plantilla, el certificado de siempre', async () => {
    const { service, storage, certs } = setup();
    const cert = await service.issueCertificateForEnrollment(input);
    const pdf = await storage.download(cert.storageKey);
    expect(fontsOf(pdf)).toEqual(['Helvetica', 'Helvetica-Bold']);
    expect(hasJpeg(pdf)).toBe(false);
    expect(certs[0]!.snapshot['design']).toEqual(DEFAULT_CERTIFICATE_DESIGN);
  });
});
