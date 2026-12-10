'use client';

/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { SimpleCourseEditor } from '@/components/simple-course/simple-course-editor';
import { useSimpleMode } from '@/lib/simple-mode';
import dynamic from 'next/dynamic';
import { useParams, useSearchParams } from 'next/navigation';
import { queryParam } from '@/lib/legacy-routes';
import { useEffect, useState } from 'react';
import { InvitationsPanel } from './invitations-panel';
import { DripPanel } from './drip-panel';
import { PricePanel } from './price-panel';

// El editor de curso arrastra librerías pesadas (tiptap ~200KB + dnd-kit ~100KB).
// Lo cargamos bajo demanda (chunk aparte) para que la página pinte el esqueleto
// al instante y el editor llegue después, sin lastrar el bundle de la ruta.
const CourseEditor = dynamic(() => import('./course-editor').then((m) => m.CourseEditor), {
  ssr: false,
  loading: () => <div className="skeleton h-64 w-full" />,
});
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon';
import { ApiHttpError } from '@/lib/api-client';
import { apiErrorMessage } from '@/lib/i18n/api-error';
import { coursesApi, type CourseDetail } from '@/lib/courses';

/**
 * En modo sencillo, el editor sencillo (título y lecciones); si no, el de
 * siempre. `?full=1` abre el completo también en modo sencillo, como en
 * Membresía y Cobros: lo usa el aviso de las lecciones HTML o SCORM, que el
 * editor sencillo no sabe editar.
 */
export default function CourseEditorPage() {
  const simple = useSimpleMode();
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  if (simple === null) return null;
  if (simple && params?.id && queryParam(searchParams, 'full') !== '1') {
    return <SimpleCourseEditor courseId={params.id} />;
  }
  return <CourseEditorCompleto />;
}

function CourseEditorCompleto() {
  const t = useTranslations('formadorCursos');
  const tErrors = useTranslations('errors');
  const params = useParams<{ id: string }>();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    if (!params?.id) return;
    try {
      setCourse(await coursesApi.get(params.id));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiHttpError ? apiErrorMessage(e, tErrors) : t('errorLoadCourse'));
    }
  }

  useEffect(() => {
    void reload();
  }, [params?.id]);

  if (error)
    return (
      <div
        role="alert"
        className="rounded-lg border border-danger-100 bg-danger-50 p-3 text-sm text-danger-700"
      >
        {error}
      </div>
    );

  if (!course)
    return (
      <div className="space-y-6">
        <div className="skeleton h-20 w-full" />
        <div className="skeleton h-48 w-full" />
        <div className="skeleton h-64 w-full" />
      </div>
    );

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button variant="secondary" asChild>
          <Link href={`/studio/courses/${course.id}/students` as never}>
            <Icon name="users" size={16} />
            {t('viewStudents')}
          </Link>
        </Button>
      </div>
      {/* El precio, arriba: es lo primero que se busca al editar un curso que
          se vende (antes quedaba debajo del editor entero). */}
      <PricePanel
        courseId={course.id}
        published={course.status === 'PUBLISHED'}
        courseSlug={course.slug}
      />
      <CourseEditor initial={course} onChange={reload} />
      <DripPanel courseId={course.id} />
      <InvitationsPanel courseId={course.id} />
    </div>
  );
}
