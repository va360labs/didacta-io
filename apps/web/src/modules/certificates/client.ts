/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { ApiHttpError, apiFetch } from '@/lib/api-client';
import { authStorage } from '@/lib/auth-storage';
import type { CertificateDesign } from './design';

export interface Certificate {
  id: string;
  tenantId: string;
  userId: string;
  courseId: string;
  enrollmentId: string;
  templateId: string | null;
  number: string;
  hash: string;
  snapshot: {
    studentName?: string;
    courseTitle?: string;
    issuedAt?: string;
  } | null;
  storageKey: string;
  size: number;
  issuedAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
}

function bearer(): string {
  const token = authStorage.getAccessToken();
  if (!token)
    throw new ApiHttpError({ message: 'Sesión expirada', status: 401, code: 'sessionExpired' });
  return token;
}

export interface CertificateTemplate {
  id: string;
  tenantId: string;
  name: string;
  body: string;
  primaryColor: string;
  logoUrl: string | null;
  signerName: string | null;
  signerTitle: string | null;
  isDefault: boolean;
  /** El diseño completo: la API rellena lo que la plantilla no tenga. */
  design: CertificateDesign;
  /** URL de la imagen de fondo, para enseñarla; `null` si no tiene. */
  backgroundUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CertificateTemplateInput {
  name: string;
  body: string;
  primaryColor?: string;
  logoUrl?: string | null;
  signerName?: string | null;
  signerTitle?: string | null;
  isDefault?: boolean;
  /** El diseño, o solo la parte que cambia. */
  design?: Partial<CertificateDesign>;
}

/** Lo que devuelve la subida de un fondo. */
export interface CertificateBackgroundUpload {
  /** Lo que se guarda en `design.backgroundKey`. */
  key: string;
  /** Para enseñar la imagen en el editor. */
  url: string;
}

/** El contenido del archivo en base64 (sin el prefijo `data:...,`). */
function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(file);
  });
}

export const certificateTemplatesApi = {
  async list(): Promise<CertificateTemplate[]> {
    return apiFetch<CertificateTemplate[]>(
      '/api/v1/modules/certificates/templates',
      { method: 'GET' },
      bearer(),
    );
  },
  async create(dto: CertificateTemplateInput): Promise<CertificateTemplate> {
    return apiFetch<CertificateTemplate>(
      '/api/v1/modules/certificates/templates',
      { method: 'POST', body: JSON.stringify(dto) },
      bearer(),
    );
  },
  async update(id: string, dto: Partial<CertificateTemplateInput>): Promise<CertificateTemplate> {
    return apiFetch<CertificateTemplate>(
      `/api/v1/modules/certificates/templates/${id}`,
      { method: 'PATCH', body: JSON.stringify(dto) },
      bearer(),
    );
  },
  async setDefault(id: string): Promise<CertificateTemplate> {
    return apiFetch<CertificateTemplate>(
      `/api/v1/modules/certificates/templates/${id}/set-default`,
      { method: 'POST', body: '{}' },
      bearer(),
    );
  },
  async remove(id: string): Promise<{ ok: true }> {
    return apiFetch<{ ok: true }>(
      `/api/v1/modules/certificates/templates/${id}`,
      { method: 'DELETE' },
      bearer(),
    );
  },

  /**
   * Renderiza un PDF preview con los datos del draft sin persistir.
   * Devuelve un Blob (application/pdf) que el caller abre en otra pestaña.
   */
  async preview(input: CertificateTemplateInput): Promise<Blob> {
    const token = bearer();
    const res = await fetch('/api/v1/modules/certificates/templates/preview', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      throw new ApiHttpError({
        message: `No se pudo generar el preview (${res.status})`,
        status: res.status,
      });
    }
    return res.blob();
  },

  /**
   * Sube la imagen de fondo de una plantilla (PNG, JPG o WebP). No cambia
   * ninguna plantilla: devuelve la clave que hay que guardar en su diseño.
   */
  async uploadBackground(file: Blob): Promise<CertificateBackgroundUpload> {
    return apiFetch<CertificateBackgroundUpload>(
      '/api/v1/modules/certificates/templates/background',
      { method: 'POST', body: JSON.stringify({ data: await fileToBase64(file) }) },
      bearer(),
    );
  },
};

export interface PublicCertificateView {
  number: string;
  studentName: string;
  courseTitle: string;
  issuedAt: string;
  valid: boolean;
}

export const certificatesApi = {
  async listMine(): Promise<Certificate[]> {
    return apiFetch<Certificate[]>('/api/v1/modules/certificates/me', { method: 'GET' }, bearer());
  },

  /**
   * Verificación PÚBLICA de un certificado por su id (sin sesión). Devuelve solo
   * datos no sensibles. La usa la página pública `/verify/[id]`.
   */
  async verifyPublic(id: string): Promise<PublicCertificateView> {
    return apiFetch<PublicCertificateView>(
      `/api/v1/modules/certificates/verify/${encodeURIComponent(id)}`,
      { method: 'GET' },
    );
  },

  async getById(id: string): Promise<Certificate> {
    return apiFetch<Certificate>(`/api/v1/modules/certificates/${id}`, { method: 'GET' }, bearer());
  },

  /**
   * URL para abrir/descargar el PDF.
   * El PDF requiere bearer, así que la abrimos con fetch+blob,
   * no con un <a href> directo (no soporta cabeceras).
   */
  async downloadBlob(id: string): Promise<Blob> {
    const token = bearer();
    const res = await fetch(`/api/v1/modules/certificates/${id}/download`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new ApiHttpError({
        message: `No se pudo descargar el certificado (${res.status})`,
        status: res.status,
      });
    }
    return res.blob();
  },

  async openInNewTab(id: string, suggestedName?: string): Promise<void> {
    const blob = await this.downloadBlob(id);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    if (suggestedName) link.download = suggestedName;
    link.target = '_blank';
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  },
};
