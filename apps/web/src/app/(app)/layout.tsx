'use client';

/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AppSidebar, type SidebarGroup } from '@/components/app-sidebar';
import { CommandPalette } from '@/components/command-palette';
import { Icon } from '@/components/icon';
import { useLicense } from '@didacta/license-sdk/react';
import { LicenseProvider } from '@/components/license-provider';
import { NotificationsBell } from '@/components/notifications-bell';
import { NotificationsSetupBanner } from '@/components/notifications-setup-banner';
import { SupportAccessBanner } from '@/components/support-access-banner';
import { SubscriptionTrialBanner } from '@/components/subscription-trial-banner';
import { ReferralsPromoButton } from '@/components/referrals-promo-button';
import { NotificationsProvider } from '@/components/notifications-provider';
import { NotificationsToaster } from '@/components/notifications-toaster';
import { FloatingChat, MessagingProvider } from '@/modules/messaging';
import { hayPaseDeBienvenida, onboardingApi } from '@/lib/academy';
import { authStorage, type StoredSession } from '@/lib/auth-storage';
import { administra, firstAccessDoor, type FirstAccessDoor } from '@/lib/first-access';
import { clearIntendedPath, rememberIntendedPath } from '@/lib/post-login-redirect';
import { meApi } from '@/lib/me';
import { labelOr } from '@/lib/i18n/labels';
import { formatTenantName } from '@/lib/tenant-name';
import { useTenantContext } from '@/lib/tenant-context';
import { mergeExtensionSidebarItems } from '@/lib/sidebar-extensions-merge';
import { filterByActiveModules } from '@/lib/sidebar-modules-filter';
import {
  buildGroups,
  buildAdminGroups,
  applyAdminBadges,
  ADMIN_BACK_LINK,
} from '@/lib/sidebar-nav';
import { useAdminPendingCounts } from '@/lib/admin-pending-counts';
import { moduleExtensions } from '@/modules';
import { useCommunitySpaces, invalidateCommunitySpacesCache } from '@/modules/community';
import { useFundaeInspectionGroups } from '@/modules/fundae';
import { themeCache, requestThemeRefresh } from '@/lib/theming';
import { isIconName } from '@/components/space-icon';
import type { IconName } from '@/components/icon';
import { CreateSpaceModal } from '@/components/create-space-modal';
import { MobileNavDrawer } from '@/components/mobile-nav-drawer';
import { MobileTabBar } from '@/components/mobile-tab-bar';
import { SimpleShell } from '@/components/simple-shell/simple-shell';
import { AppLoadingScreen } from '@/components/page-skeleton';
import { modeSwitchOffer } from '@/lib/mode-switch';
import {
  readSimpleModeCache,
  SIMPLE_MODE_CHANGED_EVENT,
  simpleModeNow,
  writeSimpleModeCache,
} from '@/lib/simple-mode';

/**
 * Shell de la app autenticada — sidebar persistente Didacta + main canvas.
 *
 * Las páginas siguen renderizando su propio `<h1>` y contenido. El shell solo
 * provee navegación + bell de notificaciones. Esto evita refactorizar
 * cada page y permite aplicar el UI kit progresivamente.
 */
/**
 * Destino del cambio de contraseña: la pestaña Seguridad del perfil
 * (`/account?tab=security`). El usuario con contraseña temporal
 * (`mustChangePassword`) es forzado a `/account`; esa ruta queda exenta del
 * redirect para no entrar en bucle. (Antes había una página dedicada
 * `/account/seguridad`; se consolidó en el tab.)
 */
const ACCOUNT_PATH = '/account';
const CHANGE_PASSWORD_REDIRECT = '/account?tab=security';
/** Evita repetir la consulta del asistente de academia en cada navegación. */
const ACADEMIA_LISTA_KEY = 'didacta:academia-lista';

export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<StoredSession | null>(null);

  useEffect(() => {
    const current = authStorage.getSession();
    if (!current) {
      // Deep link (p. ej. enlace compartido de un post): guardamos la ruta que
      // intentaba abrir para volver a ella al completar el login.
      rememberIntendedPath(window.location.pathname + window.location.search);
      router.replace('/signin');
      return;
    }
    // Contraseña temporal (p.ej. alta por `POST /inscribe`): forzamos el cambio
    // antes de dejar usar el resto de la app. Al cambiarla, la pantalla de
    // seguridad limpia la sesión y redirige a /signin → el nuevo login ya viene
    // sin el flag, así que no hay bucle.
    if (current.user.mustChangePassword && pathname !== ACCOUNT_PATH) {
      // El gate desvía la navegación: re-guardamos el destino pedido para que
      // sobreviva al ciclo cambio-de-contraseña → re-login y se abra al final.
      rememberIntendedPath(window.location.pathname + window.location.search);
      router.replace(CHANGE_PASSWORD_REDIRECT);
      return;
    }
    // Onboarding OBLIGATORIO para todos los usuarios actuales: mientras
    // `onboardingCompletedAt` no sea un timestamp real, forzamos el asistente
    // `/onboarding` (ruta fuera del shell, sin sidebar). Cubrimos también
    // `undefined` (sesiones guardadas antes del flag) y `null` (usuarios sin
    // backfill), de modo que también se gatea a quienes NO entran por primera
    // vez. Solo se libera al completar el onboarding (timestamp truthy).
    /**
     * Dos asistentes, y el ORDEN importa: lo decide `firstAccessDoor`
     * (`lib/first-access.ts`), con sus tests.
     *
     * El de perfil (`/onboarding`) pide foto, nombre e idioma. El de academia
     * (`/welcome`) le pone nombre y marca al negocio recién comprado. En el
     * modo completo la foto es obligatoria y exigirla antes de dejarle tocar
     * su academia a quien acaba de pagar era un primer contacto pésimo: ahí va
     * primero la academia. En el modo sencillo la foto se puede dejar para
     * luego, y quien lleva la academia empieza por presentarse a sus alumnos
     * (su foto y su nombre acompañan cada post de su comunidad). Para un
     * alumno solo existe la de perfil.
     *
     * La consulta es asíncrona (el estado vive en el servidor), así que este
     * bloque hace `return` y resuelve dentro del `then`: si cayera al gate de
     * perfil mientras espera, el orden dependería de quién responde antes.
     * Solo se pregunta una vez por pestaña.
     */
    const ir = (puerta: FirstAccessDoor) => {
      // El asistente consume este destino al terminar. Cubre también el login
      // SSO/WP-SSO, cuya sesión no trae el flag.
      rememberIntendedPath(window.location.pathname + window.location.search);
      router.replace(puerta);
    };
    const perfilHecho = Boolean(current.user.onboardingCompletedAt);

    const esAdmin = administra(current.user.roles);
    if (esAdmin && window.sessionStorage.getItem(ACADEMIA_LISTA_KEY) !== '1') {
      /**
       * El PASE del asistente. Sus enlaces («Abrir la configuración de
       * cobros», el editor del curso, los pendientes del resumen) abren
       * pestaña nueva — y una pestaña nueva pasa por ESTE gate, que sin el
       * pase la devolvía a `/welcome`: los enlaces del asistente eran
       * imposibles de usar. El pase vive en localStorage (las pestañas lo
       * comparten), caduca solo y NO marca ACADEMIA_LISTA_KEY: al expirar,
       * el asistente vuelve a ser bloqueante como siempre.
       */
      if (hayPaseDeBienvenida()) {
        setSession(current);
        return;
      }
      void Promise.all([
        onboardingApi.read(),
        // El modo solo cambia el orden si el perfil está pendiente.
        perfilHecho ? Promise.resolve(false) : simpleModeNow(),
      ]).then(([prog, sencillo]) => {
        if (prog.completedAt) window.sessionStorage.setItem(ACADEMIA_LISTA_KEY, '1');
        const puerta = firstAccessDoor({
          administra: true,
          sencillo,
          perfilHecho,
          academiaHecha: Boolean(prog.completedAt),
        });
        if (puerta) ir(puerta);
        else setSession(current);
      });
      return;
    }

    const puerta = firstAccessDoor({
      administra: esAdmin,
      sencillo: false,
      perfilHecho,
      academiaHecha: true,
    });
    if (puerta) {
      ir(puerta);
      return;
    }
    setSession(current);
  }, [router, pathname]);

  // Refresco en caliente de la sesión: /account (y el onboarding) actualizan el
  // nombre/avatar en localStorage y disparan este evento para que el sidebar se
  // re-renderice al instante sin navegar ni recargar.
  useEffect(() => {
    function refresh() {
      const s = authStorage.getSession();
      if (s) setSession(s);
    }
    window.addEventListener('didacta:session-updated', refresh);
    return () => window.removeEventListener('didacta:session-updated', refresh);
  }, []);

  // Mientras se decide (sesión, asistentes pendientes): el esqueleto del aula,
  // no una pantalla en blanco (primera venta real, 14-nov-2026).
  if (!session) return <AppLoadingScreen />;

  function logout() {
    const tenantId = session?.user.tenantId;
    authStorage.clear();
    // Un destino pendiente huérfano no debe redirigir al próximo login de esta
    // pestaña (posiblemente otro usuario) al post que miraba el anterior.
    clearIntendedPath();
    // Evita que el cache en memoria de espacios de un tenant se filtre al
    // siguiente login (navegación SPA sin recargar).
    invalidateCommunitySpacesCache();
    // Limpia el branding del tenant que cerró sesión: borra el cache y resetea
    // el TenantThemeProvider a los defaults (sin token, el handler pone null),
    // para que las pantallas de auth no muestren la marca del tenant anterior.
    if (tenantId) themeCache.clear(tenantId);
    requestThemeRefresh();
    router.replace('/signin');
  }

  return (
    <LicenseProvider>
      {/*
       * TenantThemeProvider vive ahora en el ROOT layout (apps/web/src/app/
       * layout.tsx) para cubrir también las pantallas de auth. Acá solo
       * envolvemos el shell autenticado en LicenseProvider.
       */}
      <Shell session={session} onLogout={logout}>
        {children}
      </Shell>
    </LicenseProvider>
  );
}

/**
 * Inner shell — vive dentro de `LicenseProvider` para poder consultar las
 * capabilities EE activas y mostrar/ocultar items del sidebar acordemente
 * (ej. "Dominios propios" → gateado por `feat:custom_domains`).
 *
 * Importante: estos toggles del sidebar son SOLO UX. El backend gatea cada
 * endpoint con @RequiresCapability — un usuario que conozca la URL siempre
 * va a recibir 402 si no tiene la licencia.
 */
function Shell({
  session,
  onLogout,
  children,
}: {
  session: StoredSession;
  onLogout: () => void;
  children: ReactNode;
}) {
  const pathname = usePathname();
  // Copy del propio shell (hamburguesa móvil + nombres de sección del
  // `<title>`). Vivía en `alumnoSocial.shell.*` por un reparto accidental de la
  // migración i18n: no es copy del área de alumno.
  const t = useTranslations('shell');

  const isAdminOrFormador = session.user.roles.some((r) =>
    ['super_admin', 'tenant_admin', 'formador'].includes(r),
  );
  const isAdmin = session.user.roles.some((r) => ['super_admin', 'tenant_admin'].includes(r));
  const isSuperAdmin = session.user.roles.includes('super_admin');

  // Módulos activos para el tenant del usuario. Mientras está null (primer
  // render) no filtramos — el sidebar se pinta completo y se reordena al
  // resolver la promesa. El backend sigue gateando con ModuleAccessInterceptor
  // aunque el usuario haga clic antes de que llegue la respuesta.
  // Cargamos el estado de módulos UNA vez al montar. Antes se re-pedía en cada
  // cambio de pathname, lo que añadía una llamada al API a CADA navegación
  // (latencia perceptible al cambiar de página). El caso de "admin desactiva un
  // módulo y se refleja sin recargar" ya lo cubre el listener de
  // `didacta:modules-changed` de abajo, que se dispara desde el toggle.
  const [activeModules, setActiveModules] = useState<Set<string> | null>(null);
  // Modo sencillo del aula (Didacta Cloud). `null` = aún no se sabe: con la
  // caché de la pestaña el primer pintado ya acierta el armazón.
  const [simpleMode, setSimpleMode] = useState<boolean | null>(() => readSimpleModeCache());
  useEffect(() => {
    const token = authStorage.getAccessToken();
    if (!token) return;
    let cancelled = false;
    meApi
      .getMyModules(token)
      .then((res) => {
        if (cancelled) return;
        setActiveModules(new Set(res.activeModules));
        const simple = res.simpleMode === true;
        writeSimpleModeCache(simple);
        setSimpleMode(simple);
      })
      .catch(() => {
        // Si falla (red, 401 expirado, módulo registry indisponible), dejamos
        // null para no romper el sidebar — el usuario verá items que tal vez
        // no tengan módulo activo y el backend devolverá 403 al click.
        if (!cancelled) {
          setActiveModules(null);
          setSimpleMode((prev) => prev ?? false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    function onChange(e: Event) {
      setSimpleMode((e as CustomEvent<boolean>).detail === true);
    }
    window.addEventListener(SIMPLE_MODE_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(SIMPLE_MODE_CHANGED_EVENT, onChange);
  }, []);

  // La tipografía del modo sencillo va en <html> para alcanzar los portales.
  useEffect(() => {
    document.documentElement.classList.toggle('modo-sencillo', simpleMode === true);
    return () => document.documentElement.classList.remove('modo-sencillo');
  }, [simpleMode]);

  // Listener para actualización en caliente desde la misma página: cuando
  // /admin/settings termina un toggle, dispatchea
  // `window.dispatchEvent(new Event('didacta:modules-changed'))` y el
  // sidebar se refresca sin esperar a la próxima navegación.
  useEffect(() => {
    function refresh() {
      const token = authStorage.getAccessToken();
      if (!token) return;
      meApi
        .getMyModules(token)
        .then((res) => setActiveModules(new Set(res.activeModules)))
        .catch(() => {
          /* mantener estado anterior si el refresh falla */
        });
    }
    window.addEventListener('didacta:modules-changed', refresh);
    return () => window.removeEventListener('didacta:modules-changed', refresh);
  }, []);

  const [createSpaceOpen, setCreateSpaceOpen] = useState(false);

  // Drawer de navegación móvil. Se cierra ante CUALQUIER cambio de ruta (tap en
  // un item, botón atrás del navegador, navegación programática): el `onNavigate`
  // de los links da el cierre inmediato y este efecto es la red de seguridad.
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  // Command palette (⌘K / Ctrl+K) — buscador de navegación global.
  const [cmdOpen, setCmdOpen] = useState(false);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Cierra el palette al navegar.
  useEffect(() => {
    setCmdOpen(false);
  }, [pathname]);

  const rawSpaces = useCommunitySpaces();
  // Bloque 9 (simplificar navegación): los canales tipo foro se agrupan bajo un
  // único menú "Foros" plegable — plegado por defecto salvo que estés dentro de
  // un espacio. Ningún módulo declara `group: 'Foros'` ni 'Espacios' en sus
  // sidebarItems, así que el rename no rompe el merge de extensiones.
  const espaciosGroup: SidebarGroup = {
    label: 'Foros',
    icon: 'hash',
    collapsible: true,
    canAdd: isAdmin,
    onAdd: isAdmin ? () => setCreateSpaceOpen(true) : undefined,
    // Un espacio de un nivel que no tiene sale con candado (y abre la página
    // que dice en qué niveles está disponible).
    items: rawSpaces.map((s) => ({
      href: `/spaces/${s.slug}`,
      label: s.title,
      icon: (s.locked ? 'lock' : isIconName(s.icon) ? s.icon : 'hash') as IconName,
      emoji: s.locked || isIconName(s.icon) ? undefined : s.icon,
    })),
  };

  // Acceso de seguimiento Fundae (LMS-123). Quien inspecciona una acción
  // bonificada no es admin ni formador: su permiso es una CONCESIÓN sobre un
  // grupo — un dato, no un rol —, así que el item no puede declararse en los
  // `sidebarItems` del módulo, que se resuelven en build y solo saben gatear
  // por rol. Se pregunta por los grupos concedidos (solo si el módulo está
  // activo en el tenant) y la entrada aparece únicamente si hay alguno.
  const inspectionGroups = useFundaeInspectionGroups(activeModules?.has('mod.fundae') ?? false);

  // Didacta Cloud (licencia de edición `cloud`) no sirve dominios propios: sin
  // entrada en el menú, tampoco en «Más» del modo sencillo.
  const { state: licencia } = useLicense();
  const customDomains = licencia.edition !== 'cloud';

  // Área de admin: cuando el admin está en /admin o /super, el sidebar cambia a
  // las sub-secciones de administración (buildAdminGroups). Fuera de ahí, el
  // menú principal (con una sola entrada "Administración").
  const isAdminArea =
    isAdmin && ((pathname ?? '').startsWith('/admin') || (pathname ?? '').startsWith('/super'));
  const baseGroups = isAdminArea
    ? buildAdminGroups({ isSuperAdmin, customDomains })
    : buildGroups({
        isAdminOrFormador,
        isAdmin,
        isSuperAdmin,
        espacios: espaciosGroup,
      });
  const userRoles = new Set(session.user.roles);
  const mergedGroups = mergeExtensionSidebarItems(baseGroups, moduleExtensions, userRoles);
  if (!isAdminArea && inspectionGroups.length > 0) {
    const aprendizaje = mergedGroups.find((g) => g.label === 'Aprendizaje');
    if (aprendizaje && !aprendizaje.items.some((i) => i.href === '/inspection')) {
      aprendizaje.items.push({
        href: '/inspection',
        label: 'Seguimiento Fundae',
        icon: 'eye',
        requiresModule: 'mod.fundae',
      });
    }
  }
  const filteredGroups = filterByActiveModules(mergedGroups, activeModules);
  // Badges de trabajo pendiente (solicitudes de inscripción, impagos). Se
  // aplican al final para que alcancen también a items aportados por módulos.
  const pendingCounts = useAdminPendingCounts(isAdminArea);
  const groups = isAdminArea ? applyAdminBadges(filteredGroups, pendingCounts) : filteredGroups;

  // `<title>` del documento: "Sección actual | Nombre del Tenant | Didacta".
  // Antes todas las páginas mostraban solo "Didacta" (default del root layout):
  // este shell es client component, así que en vez de metadata sincronizamos
  // document.title. La sección se deriva del pathname contra el mapa ruta→label
  // del propio sidebar (mergedGroups, sin filtrar por módulo para que el label
  // resuelva aunque activeModules aún no haya cargado). Si la ruta no está en el
  // sidebar (p.ej. detalle), cae a "Tenant | Didacta". El nombre del tenant usa
  // el nombre REAL resuelto por host (useTenantContext, igual que el sidebar),
  // con fallback al slug title-cased.
  const { tenant: hostTenant } = useTenantContext();
  const tenantName = hostTenant?.name?.trim() || formatTenantName(session.user.tenantSlug);
  const sectionExtras = useMemo(
    () => [
      { href: '/account', label: t('sections.myProfile') },
      // /groups ya no tiene item en el sidebar (bloque 9) pero la ruta sigue viva.
      { href: '/groups', label: t('sections.groups') },
      // Ídem /paths: item del alumno retirado del menú, la página sigue accesible
      // por URL y desde el detalle de una ruta.
      { href: '/paths', label: t('sections.learningPaths') },
    ],
    [t],
  );
  // Los `label` del sidebar son TOKENS canónicos en español (ver SidebarContent):
  // sin resolverlos, con la UI en inglés el `<title>` del navegador mezclaría
  // idiomas. `labelOr` degrada al token crudo si no hay traducción. Los extras
  // de arriba ya llegan traducidos por `t`, así que se emiten tal cual (pasarlos
  // por `labelOr` buscaría una key `nav.items.<texto ya traducido>` que no existe).
  const tNav = useTranslations('nav');
  const sectionMatch = resolveSectionLabel(mergedGroups, pathname ?? '', sectionExtras);
  const sectionLabel = sectionMatch
    ? sectionMatch.fromExtras
      ? sectionMatch.label
      : labelOr(tNav, `items.${sectionMatch.label}`, sectionMatch.label)
    : null;
  useEffect(() => {
    const parts = [sectionLabel, tenantName, 'Didacta'].filter((p): p is string => Boolean(p));
    document.title = parts.join(' | ');
  }, [sectionLabel, tenantName]);

  // Banners fijos de arriba: los mismos en los dos armazones.
  const banners = (
    <>
      {/* Va el PRIMERO y en rojo: mientras haya un acceso de soporte
          abierto, hay alguien de fuera dentro del aula de un cliente. */}
      <SupportAccessBanner />
      <Suspense fallback={null}>
        <NotificationsSetupBanner roles={session.user.roles} />
      </Suspense>
      <SubscriptionTrialBanner roles={session.user.roles} />
    </>
  );

  // Aún no se sabe qué armazón toca (sin caché, primera respuesta en vuelo):
  // el esqueleto del contenido, sin menú, en vez de pintar un menú y cambiarlo
  // después (ni dejar la pantalla en blanco).
  if (simpleMode === null) return <AppLoadingScreen />;

  // Cambio de modo a mano desde el menú del avatar de cualquiera de los dos
  // armazones (y no solo desde Ajustes): al completo en el sencillo, al
  // sencillo en el completo; solo a quien administra el aula.
  const modeSwitch = modeSwitchOffer(simpleMode, session.user.roles);

  if (simpleMode) {
    // Modo sencillo: el árbol COMPLETO (principal + administración) alimenta
    // «Más», para que nada se pierda; las pestañas las decide `simple-nav`.
    const fullBase = [
      ...buildGroups({ isAdminOrFormador, isAdmin, isSuperAdmin, espacios: espaciosGroup }),
      ...(isAdmin ? buildAdminGroups({ isSuperAdmin, customDomains }) : []),
    ];
    const fullGroups = filterByActiveModules(
      mergeExtensionSidebarItems(fullBase, moduleExtensions, userRoles),
      activeModules,
    );
    return (
      <NotificationsProvider>
        <MessagingProvider>
          <CreateSpaceModal open={createSpaceOpen} onClose={() => setCreateSpaceOpen(false)} />
          <SimpleShell
            session={session}
            pathname={pathname ?? ''}
            fullGroups={fullGroups}
            activeModules={activeModules}
            isAdmin={isAdmin}
            modeSwitch={modeSwitch}
            onLogout={onLogout}
            banners={banners}
          >
            {children}
          </SimpleShell>
          <FloatingChat launcher={false} />
          <NotificationsToaster />
        </MessagingProvider>
      </NotificationsProvider>
    );
  }

  return (
    <NotificationsProvider>
      <MessagingProvider>
        <div className="flex min-h-dvh bg-bg-subtle">
          <CreateSpaceModal open={createSpaceOpen} onClose={() => setCreateSpaceOpen(false)} />
          <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} groups={groups} />
          <AppSidebar
            groups={groups}
            pathname={pathname ?? null}
            session={session}
            onLogout={onLogout}
            onOpenSearch={() => setCmdOpen(true)}
            backLink={isAdminArea ? ADMIN_BACK_LINK : undefined}
            modeSwitch={modeSwitch}
          />

          {/* Drawer de navegación — solo móvil (<lg). Reutiliza el mismo sidebar. */}
          <MobileNavDrawer
            open={mobileNavOpen}
            onClose={() => setMobileNavOpen(false)}
            groups={groups}
            pathname={pathname ?? null}
            session={session}
            onLogout={onLogout}
            onOpenSearch={() => setCmdOpen(true)}
            backLink={isAdminArea ? ADMIN_BACK_LINK : undefined}
            modeSwitch={modeSwitch}
          />

          <div className="flex min-w-0 flex-1 flex-col">
            {/* El pegado al scroll pasa a este envoltorio para que el aviso de
                correo quede fijo ARRIBA DEL TODO junto con la cabecera. Si
                fuese la cabecera la pegada, como antes, el aviso se perdería
                al primer scroll. Sin aviso, el resultado es idéntico al que
                había: una cabecera pegada arriba. */}
            <div className="sticky top-0 z-(--z-sticky)">
              {/* Va el PRIMERO y en rojo: mientras haya un acceso de soporte
                  abierto, hay alguien de fuera dentro del aula de un cliente y
                  eso no puede quedar por debajo de ningún otro aviso. No se
                  puede cerrar. */}
              <SupportAccessBanner />
              {/* Solo aparece si no hay ninguna salida de correo: sin SMTP el
                  producto parece ir bien mientras pierde en silencio las altas
                  y los restablecimientos de contraseña. */}
              <Suspense fallback={null}>
                <NotificationsSetupBanner roles={session.user.roles} />
              </Suspense>
              {/* Prueba gratis de Didacta Cloud: solo para quien administra
                  la academia, y solo mientras dura. */}
              <SubscriptionTrialBanner roles={session.user.roles} />
              <header className="flex h-14 items-center gap-2 border-b border-border-soft bg-surface/95 px-4 backdrop-blur lg:px-6">
                {/* Móvil: hamburguesa + marca. En escritorio el rail ya provee ambos. */}
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  aria-label={t('openMenu')}
                  aria-expanded={mobileNavOpen}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border bg-surface text-text-muted transition-colors hover:border-border-strong hover:text-text lg:hidden"
                >
                  <Icon name="menu" size={18} />
                </button>
                <span className="min-w-0 flex-1 truncate text-sm font-bold text-text lg:hidden">
                  {tenantName}
                </span>

                {/* Empuja las acciones a la derecha (equivale al justify-end de escritorio). */}
                <div className="hidden flex-1 lg:block" />

                {/* Promo del programa de referidos — solo si está activo (el % es real). */}
                <ReferralsPromoButton />

                {/* El icono de mensajes vivía aquí. Ahora el chat es la píldora
                  flotante de abajo a la derecha: un solo indicador de no-leídos
                  en pantalla (regla #5, PRD chat-flotante UC-CF203). */}
                <NotificationsBell />
              </header>
            </div>

            {/* pb-24 en todos los breakpoints (no solo móvil): dejamos hueco bajo
                el contenido igual de alto que la píldora fija del chat flotante
                (abajo a la derecha, ver FloatingChat) para que, al hacer scroll
                hasta el final de una página larga, ningún botón (p.ej. "Guardar")
                termine geométricamente debajo de la píldora — solapamiento real
                detectado en /admin/branding y el constructor de cursos.
                OJO: `lg:py-6` (shorthand) también fija padding-bottom y pisaba a
                `pb-24` en ese breakpoint porque los prefijos responsive cascadean
                después de las utilidades sin prefijo — por eso aquí es `lg:pt-6`
                (solo top), nunca `lg:py-*` ni `lg:pb-*`. */}
            <main className="flex-1 px-4 py-5 pb-24 sm:px-6 lg:px-8 lg:pt-6">
              <div className="mx-auto max-w-[1280px]">{children}</div>
            </main>
          </div>

          {/* Barra inferior de pestañas — solo móvil (<lg). */}
          <MobileTabBar pathname={pathname ?? null} onOpenMenu={() => setMobileNavOpen(true)} />
        </div>
        <FloatingChat />
        <NotificationsToaster />
      </MessagingProvider>
    </NotificationsProvider>
  );
}

/**
 * Deriva el label de la sección actual a partir del pathname, reutilizando el
 * mapa ruta→label del sidebar (más `extras`: rutas sin item de menú que igual
 * merecen nombre en el `<title>`, ya traducidas por quien llama). Match por
 * prefijo más largo (la ruta más específica gana); respeta `exactMatch`.
 * Devuelve null si ninguna ruta coincide (el `<title>` cae a "Tenant | Didacta").
 *
 * `fromExtras` distingue el origen del label: los del sidebar son tokens
 * canónicos en español que el llamante aún tiene que pasar por `labelOr`; los
 * de `extras` ya vienen traducidos y se emiten tal cual.
 */
function resolveSectionLabel(
  groups: SidebarGroup[],
  pathname: string,
  extras: ReadonlyArray<{ href: string; label: string }>,
): { label: string; fromExtras: boolean } | null {
  if (!pathname) return null;
  const candidates: Array<{
    href: string;
    label: string;
    exact?: boolean;
    fromExtras?: boolean;
  }> = [];
  for (const g of groups) {
    for (const it of g.items) {
      if (it.href) candidates.push({ href: it.href, label: it.label, exact: it.exactMatch });
    }
  }
  for (const e of extras) {
    candidates.push({ href: e.href, label: e.label, fromExtras: true });
  }

  let best: { href: string; label: string; fromExtras: boolean } | null = null;
  for (const c of candidates) {
    const match = c.exact
      ? pathname === c.href
      : pathname === c.href || pathname.startsWith(`${c.href}/`);
    if (match && (!best || c.href.length > best.href.length)) {
      best = { href: c.href, label: c.label, fromExtras: c.fromExtras ?? false };
    }
  }
  return best ? { label: best.label, fromExtras: best.fromExtras } : null;
}

// `buildGroups` y `buildAdminGroups` viven ahora en `@/lib/sidebar-nav` — son
// funciones puras y así los guards pueden importarlas en vez de hacer regex
// sobre este archivo (ver `sidebar-nav.test.ts`).
