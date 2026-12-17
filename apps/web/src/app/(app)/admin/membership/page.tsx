'use client';

/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

/**
 * Administración de la MEMBRESÍA (página pública /join):
 *   - Niveles (Básico, Pro, Gratis…): cada uno con sus cursos y sus precios
 *     (`TiersEditor`, el mismo editor que «Ventas» del modo sencillo).
 *   - Planes: precio, periodicidad, precio tachado, días de prueba, orden. Con
 *     niveles de pago, solo los que se quedaran sin nivel.
 *   - Página: activo, headline, grupo de acceso concedido, precios individuales
 *     por curso (lo que costarían por separado) y testimonial opcional.
 * Todos los selectores usan datos reales (grupos y cursos del tenant).
 */

import { SimpleSales } from '@/components/simple-ventas/simple-sales';
import { useSimpleMode } from '@/lib/simple-mode';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CharCounter } from '@/components/ui/char-counter';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { payoutsApi } from '@/lib/payouts';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { accessGroupsApi, type AccessGroupListItem } from '@/lib/access-groups';
import { adminStripeApi } from '@/lib/admin-stripe';
import { authStorage } from '@/lib/auth-storage';
import { coursesApi, type Course } from '@/lib/courses';
import { ApiHttpError } from '@/lib/api-client';
import { apiErrorMessage } from '@/lib/i18n/api-error';
import { formatCents } from '@/lib/i18n/format';
import { CurrencyNotice, MarketPricesFields } from '@/components/admin/price-fields';
import { RetentionSettingsCard } from '@/components/retention/retention-settings-card';
import { RetentionSummaryCard } from '@/components/retention/retention-summary-card';
import {
  buildPrice,
  usePricePolicy,
  type CurrencyOptionDraft,
  type PriceDraftError,
} from '@/lib/pricing';
import { minorToInput } from '@/lib/stripe-currencies';
import {
  MEMBERSHIP_TEXT_MAX as MAX,
  membershipAdminApi,
  type MembershipAdminPlan,
  type MembershipAdminTiers,
  type MembershipConfig,
} from '@/lib/membership';
import { queryParam } from '@/lib/legacy-routes';
import { TiersEditor } from '@/components/membership-tiers/tiers-editor';
// Importes, monedas y periodicidades: las mismas reglas que el editor de niveles.
// Con cobros de plataforma, las monedas las da `usePricePolicy`.
import {
  MEMBERSHIP_CURRENCY_OPTIONS as CURRENCY_OPTIONS,
  amountToMinor as amountToCents,
  intervalOptions,
  minorToAmount as centsToAmount,
} from '@/components/membership-tiers/tier-helpers';

interface PlanDraft {
  name: string;
  intervalMonths: number;
  currency: string;
  amountRaw: string;
  compareAtRaw: string;
  trialDays: string;
  isFeatured: boolean;
  /** Precios fijos por mercado (solo con cobros de plataforma). */
  marketPrices: CurrencyOptionDraft[];
}

const EMPTY_DRAFT: PlanDraft = {
  name: '',
  intervalMonths: 1,
  currency: 'eur',
  amountRaw: '',
  compareAtRaw: '',
  trialDays: '0',
  isFeatured: false,
  marketPrices: [],
};

/**
 * Resultado de la última acción y DÓNDE se enseña: al lado del botón que la
 * lanzó. La página es larga y un aviso arriba del todo no se ve desde «Guardar
 * configuración», al final: parecía que se había guardado y no era así.
 */
interface Feedback {
  where: 'top' | 'plans' | 'config';
  kind: 'error' | 'ok';
  text: string;
}

/** Campo que rechaza la API → su etiqueta en el formulario de la página. */
const CONFIG_FIELD_LABELS = {
  headline: 'headlineLabel',
  subheadline: 'subheadlineLabel',
  accessGroupId: 'groupLabel',
  trialLessonLimit: 'trialLimitLabel',
  coursePrices: 'coursePricesTitle',
  testimonialQuote: 'testimonialQuoteLabel',
  testimonialAuthor: 'testimonialAuthorLabel',
  testimonialRole: 'testimonialRoleLabel',
} as const;

function FeedbackNote({ feedback }: { feedback: Feedback }) {
  return feedback.kind === 'error' ? (
    <p
      role="alert"
      className="rounded-lg border border-danger-500/40 bg-danger-50 px-3 py-2 text-sm text-danger-700"
    >
      {feedback.text}
    </p>
  ) : (
    <p
      role="status"
      className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-sm text-success-700"
    >
      {feedback.text}
    </p>
  );
}

/**
 * Modo sencillo sin cobros de plataforma: la pestaña «Ventas» llega aquí y
 * enseña lo sencillo (enlace, precio y referidos). La configuración completa
 * de la membresía sigue en la misma ruta con `?full=1`.
 */
export default function MembresiaAdminPage() {
  const simple = useSimpleMode();
  const searchParams = useSearchParams();
  if (simple === null) return null;
  if (simple && queryParam(searchParams, 'full') !== '1') {
    return <SimpleSales mode="own" completeHref="/admin/membership?full=1" />;
  }
  return <MembresiaCompleta />;
}

function MembresiaCompleta() {
  const t = useTranslations('adminMonetizacion.membership');
  const tInterval = useTranslations('adminMonetizacion.interval');
  const tSub = useTranslations('adminMonetizacion.subscription');
  const tErrors = useTranslations('errors');
  const tPrice = useTranslations('modBilling.priceFields');
  const locale = useLocale();
  const pricePolicy = usePricePolicy(CURRENCY_OPTIONS);
  const emptyDraft = (): PlanDraft => ({
    ...EMPTY_DRAFT,
    currency: pricePolicy?.defaultCurrency ?? EMPTY_DRAFT.currency,
  });
  const [marketErrors, setMarketErrors] = useState<PriceDraftError[]>([]);
  const [plans, setPlans] = useState<MembershipAdminPlan[] | null>(null);
  const [config, setConfig] = useState<MembershipConfig | null>(null);
  const [groups, setGroups] = useState<AccessGroupListItem[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(false);
  // null mientras carga; false si ni el tenant ni el fallback global tienen
  // Stripe configurado — la config de planes/página se guarda igual, pero el
  // checkout real de /join fallará hasta que se configure.
  const [stripeReady, setStripeReady] = useState<boolean | null>(null);
  /** Modo plataforma (cobros de Didacta): `true` si la cuenta aún no puede vender. */
  const [payoutsNotReady, setPayoutsNotReady] = useState(false);
  /**
   * Niveles de la membresía (los trae la tarjeta «Niveles»). Con algún nivel de
   * pago, cada nivel da su grupo y sus precios: la tarjeta «Planes» solo enseña
   * los que se quedaran sin nivel y el «Grupo de acceso» de la página se oculta.
   * Sin niveles (o solo con el gratis) la página es la de siempre.
   */
  const [tierData, setTierData] = useState<MembershipAdminTiers | null>(null);
  const hasPaidTiers = tierData?.tiers.some((tier) => !tier.isFree) ?? false;
  const shownPlans = plans && hasPaidTiers ? plans.filter((p) => !p.tierId) : plans;
  const plansCardHidden = hasPaidTiers && shownPlans?.length === 0;

  // Alta/edición de plan
  const [draft, setDraft] = useState<PlanDraft>(EMPTY_DRAFT);
  const [editingId, setEditingId] = useState<string | null>(null);
  useEffect(() => {
    // Cobros de plataforma: un plan nuevo nace en la moneda del creador.
    if (pricePolicy && !editingId && !draft.amountRaw && !draft.name) {
      setDraft((d) => ({ ...d, currency: pricePolicy.defaultCurrency }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando llega la política
  }, [pricePolicy]);

  // Config editable
  const [headline, setHeadline] = useState('');
  const [subheadline, setSubheadline] = useState('');
  const [accessGroupId, setAccessGroupId] = useState('');
  const [showCourses, setShowCourses] = useState(true);
  // Drip del trial: nº de lecciones visibles por curso durante la prueba ('' = 0 = sin límite).
  const [trialLessonLimit, setTrialLessonLimit] = useState('5');
  const [active, setActive] = useState(false);
  const [priceByCourse, setPriceByCourse] = useState<Record<string, string>>({});
  const [tQuote, setTQuote] = useState('');
  const [tAuthor, setTAuthor] = useState('');
  const [tRole, setTRole] = useState('');

  function token(): string | null {
    return authStorage.getAccessToken();
  }

  function fail(where: Feedback['where'], text: string) {
    setFeedback({ where, kind: 'error', text });
  }

  function done(where: Feedback['where'], text: string) {
    setFeedback({ where, kind: 'ok', text });
  }

  /** El aviso de una zona (el de planes sube arriba si su tarjeta no se pinta). */
  function feedbackAt(where: Feedback['where']) {
    if (!feedback) return null;
    const place = feedback.where === 'plans' && plansCardHidden ? 'top' : feedback.where;
    return place === where ? <FeedbackNote feedback={feedback} /> : null;
  }

  /** Tras un cambio en «Niveles»: sus precios (y los que adopta el primer nivel) cambian. */
  async function reloadPlans() {
    const bearer = token();
    if (!bearer) return;
    try {
      setPlans(await membershipAdminApi.listPlans(bearer));
    } catch (e) {
      fail('top', apiErrorMessage(e, tErrors));
    }
  }

  useEffect(() => {
    const bearer = token();
    if (!bearer) return;
    void (async () => {
      try {
        const [planList, cfg, groupRes, courseList] = await Promise.all([
          membershipAdminApi.listPlans(bearer),
          membershipAdminApi.getConfig(bearer),
          accessGroupsApi.list(bearer),
          coursesApi.list({ status: 'PUBLISHED' }),
        ]);
        setPlans(planList);
        setGroups(groupRes.groups);
        setCourses(courseList);
        applyConfig(cfg, planList[0]?.currency ?? 'eur');
      } catch (e) {
        fail('top', apiErrorMessage(e, tErrors));
      }
      // Aviso proactivo, no bloqueante: guardar planes/página no depende de
      // Stripe, pero el checkout real de /join sí — mejor avisar aquí que
      // dejar que el admin lo descubra cuando un alumno intente pagar.
      try {
        // Cobros de plataforma: no hay claves que pegar; lo que cuenta es si la
        // cuenta del creador ya puede vender. Fuera de ese modo, `null`.
        const payouts = await payoutsApi.status().catch(() => null);
        if (payouts && payouts.mode === 'platform') {
          setPayoutsNotReady(!payouts.ready);
          setStripeReady(null);
        } else {
          const stripe = await adminStripeApi.get();
          setStripeReady(stripe.hasTenantConfig || stripe.hasGlobalFallback);
        }
      } catch {
        setStripeReady(null);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** `currency`: la de los precios de referencia (la del primer plan). */
  function applyConfig(cfg: MembershipConfig, currency = plans?.[0]?.currency ?? 'eur') {
    setConfig(cfg);
    setHeadline(cfg.headline);
    setSubheadline(cfg.subheadline ?? '');
    setAccessGroupId(cfg.accessGroupId ?? '');
    setShowCourses(cfg.showCourses);
    setTrialLessonLimit(String(cfg.trialLessonLimit ?? 5));
    setActive(cfg.active);
    setTQuote(cfg.testimonialQuote ?? '');
    setTAuthor(cfg.testimonialAuthor ?? '');
    setTRole(cfg.testimonialRole ?? '');
    const prices: Record<string, string> = {};
    for (const p of cfg.coursePrices) {
      prices[p.courseId] = centsToAmount(p.amountCents, currency, locale);
    }
    setPriceByCourse(prices);
  }

  const publicUrl = useMemo(
    () => (typeof window !== 'undefined' ? `${window.location.origin}/join` : '/join'),
    [],
  );

  // Los precios de referencia por curso no llevan moneda propia: en /join se
  // muestran junto a los planes, así que heredan la del primer plan del tenant.
  const refCurrency = (plans?.[0]?.currency ?? 'eur').toUpperCase();

  const intervalOptionLabel = (n: number): string => {
    if (n === 1) return tInterval('monthly');
    if (n === 3) return tInterval('quarterly');
    if (n === 6) return tInterval('semiannual');
    if (n === 12) return tInterval('annual');
    return tInterval('everyMonths', { months: n });
  };

  /** Nombre largo de la periodicidad del plan (antes `intervalDescription`). */
  const subscriptionLabel = (n: number): string => {
    if (n === 12) return tSub('annual');
    if (n === 6) return tSub('semiannual');
    if (n === 3) return tSub('quarterly');
    if (n === 1) return tSub('monthly');
    return tSub('everyMonths', { months: n });
  };

  async function savePlan() {
    const bearer = token();
    if (!bearer) return;
    const amountCents = amountToCents(draft.amountRaw, draft.currency, locale);
    if (!draft.name.trim() || amountCents === null) {
      fail('plans', t('planNeedsNamePrice'));
      return;
    }
    const compareAtCents = draft.compareAtRaw.trim()
      ? amountToCents(draft.compareAtRaw, draft.currency, locale)
      : null;
    // Precios fijos por mercado: mismas reglas que el resto de precios.
    const market = pricePolicy?.platform
      ? buildPrice(
          { amount: draft.amountRaw, currency: draft.currency, options: draft.marketPrices },
          locale,
        )
      : null;
    const marketOnlyErrors = (market?.errors ?? []).filter((e) => e.field === 'option');
    setMarketErrors(marketOnlyErrors);
    if (marketOnlyErrors.length) return;
    const trialDays = Number(draft.trialDays) || 0;
    setBusy(true);
    setFeedback(null);
    try {
      const input = {
        name: draft.name.trim(),
        intervalMonths: draft.intervalMonths,
        currency: draft.currency,
        amountCents,
        compareAtCents,
        trialDays,
        isFeatured: draft.isFeatured,
        ...(market ? { currencyOptions: market.currencyOptions } : {}),
      };
      if (editingId) await membershipAdminApi.updatePlan(bearer, editingId, input);
      else await membershipAdminApi.createPlan(bearer, input);
      setPlans(await membershipAdminApi.listPlans(bearer));
      setDraft(emptyDraft());
      setEditingId(null);
      done('plans', editingId ? t('planUpdated') : t('planCreated'));
    } catch (e) {
      fail('plans', apiErrorMessage(e, tErrors));
    } finally {
      setBusy(false);
    }
  }

  async function togglePlanActive(plan: MembershipAdminPlan) {
    const bearer = token();
    if (!bearer) return;
    setBusy(true);
    try {
      await membershipAdminApi.updatePlan(bearer, plan.id, { active: !plan.active });
      setPlans(await membershipAdminApi.listPlans(bearer));
    } catch (e) {
      fail('plans', apiErrorMessage(e, tErrors));
    } finally {
      setBusy(false);
    }
  }

  async function removePlan(plan: MembershipAdminPlan) {
    const bearer = token();
    if (!bearer) return;
    setBusy(true);
    try {
      await membershipAdminApi.deletePlan(bearer, plan.id);
      setPlans(await membershipAdminApi.listPlans(bearer));
      done('plans', t('planDeleted'));
    } catch (e) {
      fail('plans', apiErrorMessage(e, tErrors));
    } finally {
      setBusy(false);
    }
  }

  function startEdit(plan: MembershipAdminPlan) {
    setEditingId(plan.id);
    setDraft({
      name: plan.name,
      intervalMonths: plan.intervalMonths,
      currency: plan.currency,
      amountRaw: centsToAmount(plan.amountCents, plan.currency, locale),
      compareAtRaw: centsToAmount(plan.compareAtCents, plan.currency, locale),
      trialDays: String(plan.trialDays),
      isFeatured: plan.isFeatured,
      marketPrices: Object.entries(plan.currencyOptions ?? {}).map(([code, minor]) => ({
        currency: code,
        amount: minorToInput(minor, code, locale),
      })),
    });
    setMarketErrors([]);
  }

  /**
   * Por qué no se guardó la página. La API valida todo junto: con un campo mal
   * no guarda ninguno, así que se dice eso y qué campo es (el texto de la
   * validación es técnico y está en inglés).
   */
  function configErrorText(e: unknown): string {
    const fields = new Set<string>();
    for (const issue of (e instanceof ApiHttpError && e.issues) || []) {
      const key = issue.path.split('.')[0] as keyof typeof CONFIG_FIELD_LABELS;
      if (key in CONFIG_FIELD_LABELS) fields.add(`«${t(CONFIG_FIELD_LABELS[key])}»`);
    }
    return fields.size > 0
      ? t('configNotSavedFields', { fields: [...fields].join(', ') })
      : t('configNotSaved', { reason: apiErrorMessage(e, tErrors) });
  }

  async function saveConfig() {
    const bearer = token();
    if (!bearer) return;
    // Límite del trial: exigir un número explícito — un campo vacío NO debe
    // guardarse en silencio como 0 (= sin límite, justo lo contrario de lo que
    // el admin probablemente quería).
    const parsedTrialLimit = Number.parseInt(trialLessonLimit, 10);
    if (!Number.isFinite(parsedTrialLimit) || parsedTrialLimit < 0 || parsedTrialLimit > 1000) {
      fail('config', t('trialLimitInvalid'));
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const coursePrices = Object.entries(priceByCourse)
        .map(([courseId, amount]) => ({
          courseId,
          amountCents: amountToCents(amount, plans?.[0]?.currency ?? 'eur', locale),
        }))
        .filter((x): x is { courseId: string; amountCents: number } => x.amountCents !== null);
      const updated = await membershipAdminApi.updateConfig(bearer, {
        active,
        // Vacío = el titular por defecto, que NO se guarda: la página pública lo
        // pone en el idioma del AULA (no en el de quien guarda, ni en español
        // para todas como antes). El placeholder enseña cuál será.
        headline: headline.trim(),
        subheadline: subheadline.trim() || null,
        // Con niveles de pago el grupo lo da cada nivel: no se toca el de la página.
        ...(hasPaidTiers ? {} : { accessGroupId: accessGroupId || null }),
        showCourses,
        trialLessonLimit: parsedTrialLimit,
        coursePrices,
        testimonialQuote: tQuote.trim() || null,
        testimonialAuthor: tAuthor.trim() || null,
        testimonialRole: tRole.trim() || null,
      });
      applyConfig(updated);
      done('config', t('configSaved'));
    } catch (e) {
      fail('config', configErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('title')}</h1>
          <p className="text-sm text-text-muted">
            {t('publicIntro')}{' '}
            <a
              href={publicUrl}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-brand-700 hover:underline"
            >
              {publicUrl}
            </a>
          </p>
        </div>
        <Badge variant={config?.active ? 'success' : 'muted'}>
          {config?.active ? t('badgeActive') : t('badgeInactive')}
        </Badge>
      </div>

      {payoutsNotReady ? (
        <p className="rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-sm text-warning-700">
          {t.rich('payoutsWarning', {
            link: (chunks) => (
              <Link href="/admin/payments" className="font-semibold underline">
                {chunks}
              </Link>
            ),
          })}
        </p>
      ) : null}

      {stripeReady === false ? (
        <p className="rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-sm text-warning-700">
          {t.rich('stripeWarning', {
            link: (chunks) => (
              <Link href="/admin/settings" className="font-semibold underline">
                {chunks}
              </Link>
            ),
          })}
        </p>
      ) : null}

      {feedbackAt('top')}

      {/* ── Niveles (Básico, Pro, Gratis…) ── */}
      <TiersEditor variant="full" onData={setTierData} onMutated={() => void reloadPlans()} />

      {/* ── Planes ── (con niveles de pago, solo los que se quedaran sin nivel) */}
      {plansCardHidden ? null : (
        <Card>
          <CardHeader>
            <CardTitle>{t('plansTitle')}</CardTitle>
            <CardDescription>
              {hasPaidTiers ? t('tiers.page.loosePlansDescription') : t('plansDescription')}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {shownPlans === null ? (
              <p className="text-sm text-text-muted">{t('loading')}</p>
            ) : shownPlans.length === 0 ? (
              <p className="text-sm text-text-muted">{t('plansEmpty')}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {shownPlans.map((plan) => (
                  <li
                    key={plan.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {plan.name}{' '}
                        {plan.isFeatured ? <Badge variant="success">{t('featured')}</Badge> : null}{' '}
                        {!plan.active ? <Badge variant="muted">{t('inactive')}</Badge> : null}
                      </p>
                      <p className="text-sm text-text-muted">
                        {subscriptionLabel(plan.intervalMonths)} ·{' '}
                        {plan.compareAtCents ? (
                          <span className="line-through">
                            {formatCents(plan.compareAtCents, plan.currency.toUpperCase())}
                          </span>
                        ) : null}{' '}
                        <strong>
                          {formatCents(plan.amountCents, plan.currency.toUpperCase())}
                        </strong>
                        {plan.trialDays > 0
                          ? ` · ${t('trialDaysSuffix', { days: plan.trialDays })}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="ghost" size="sm" onClick={() => startEdit(plan)}>
                        {t('edit')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => void togglePlanActive(plan)}
                      >
                        {plan.active ? t('deactivate') : t('activate')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => void removePlan(plan)}
                      >
                        {t('delete')}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {feedbackAt('plans')}

            {/* Alta / edición (con niveles de pago, un plan nuevo va en su nivel) */}
            {hasPaidTiers && !editingId ? null : (
              <div className="grid gap-3 rounded-xl border border-border bg-surface-2 p-4 md:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="plan-name">{t('nameLabel')}</Label>
                  <Input
                    id="plan-name"
                    placeholder={t('namePlaceholder')}
                    maxLength={MAX.planName}
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="plan-interval">{t('intervalLabel')}</Label>
                  <Select
                    id="plan-interval"
                    value={String(draft.intervalMonths)}
                    onChange={(e) => setDraft({ ...draft, intervalMonths: Number(e.target.value) })}
                  >
                    {intervalOptions(draft.intervalMonths).map((n) => (
                      <option key={n} value={String(n)}>
                        {intervalOptionLabel(n)}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="plan-currency">{t('currencyLabel')}</Label>
                  <Select
                    id="plan-currency"
                    value={draft.currency}
                    onChange={(e) => setDraft({ ...draft, currency: e.target.value })}
                  >
                    {(() => {
                      const list = pricePolicy?.currencies ?? CURRENCY_OPTIONS;
                      return list.includes(draft.currency) ? list : [...list, draft.currency];
                    })().map((c) => (
                      <option key={c} value={c}>
                        {pricePolicy?.platform && c === pricePolicy.settlementCurrency
                          ? tPrice('currencyYours', { currency: c.toUpperCase() })
                          : c.toUpperCase()}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="plan-amount">
                    {t('priceLabel', { currency: draft.currency.toUpperCase() })}
                  </Label>
                  <Input
                    id="plan-amount"
                    inputMode="decimal"
                    placeholder="999"
                    value={draft.amountRaw}
                    onChange={(e) => setDraft({ ...draft, amountRaw: e.target.value })}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="plan-compare">{t('compareAtLabel')}</Label>
                  <Input
                    id="plan-compare"
                    inputMode="decimal"
                    placeholder="1188"
                    value={draft.compareAtRaw}
                    onChange={(e) => setDraft({ ...draft, compareAtRaw: e.target.value })}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="plan-trial">{t('trialDaysLabel')}</Label>
                  <Input
                    id="plan-trial"
                    inputMode="numeric"
                    value={draft.trialDays}
                    onChange={(e) => setDraft({ ...draft, trialDays: e.target.value })}
                  />
                </div>
                {pricePolicy?.platform ? (
                  <div className="flex flex-col gap-3 md:col-span-2">
                    <CurrencyNotice policy={pricePolicy} currency={draft.currency} />
                    <MarketPricesFields
                      idPrefix="plan"
                      currency={draft.currency}
                      options={draft.marketPrices}
                      errors={marketErrors}
                      disabled={busy}
                      onOptions={(marketPrices) => setDraft({ ...draft, marketPrices })}
                    />
                  </div>
                ) : null}
                <div className="flex items-end gap-2 pb-1">
                  <Switch
                    id="plan-featured"
                    checked={draft.isFeatured}
                    onCheckedChange={(v) => setDraft({ ...draft, isFeatured: v })}
                  />
                  <Label htmlFor="plan-featured">{t('featuredLabel')}</Label>
                </div>
                <div className="flex items-center gap-2 md:col-span-2">
                  <Button disabled={busy} onClick={() => void savePlan()}>
                    {editingId ? t('saveChanges') : t('createPlan')}
                  </Button>
                  {editingId ? (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setEditingId(null);
                        setDraft(emptyDraft());
                        setMarketErrors([]);
                      }}
                    >
                      {t('cancelEdit')}
                    </Button>
                  ) : null}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Página pública ── */}
      <Card>
        <CardHeader>
          <CardTitle>{t('configTitle')}</CardTitle>
          <CardDescription>{t('configDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Switch id="page-active" checked={active} onCheckedChange={setActive} />
            <Label htmlFor="page-active">{t('pageActiveLabel')}</Label>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cfg-headline">{t('headlineLabel')}</Label>
              <Input
                id="cfg-headline"
                value={headline}
                maxLength={MAX.headline}
                aria-describedby="cfg-headline-count"
                placeholder={t('defaultHeadline')}
                onChange={(e) => setHeadline(e.target.value)}
              />
              <CharCounter id="cfg-headline-count" value={headline} max={MAX.headline} />
            </div>
            {hasPaidTiers ? (
              <p
                className="self-end text-sm text-text-muted"
                data-testid="membresia-grupo-por-nivel"
              >
                {t('tiers.page.groupByTier')}
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cfg-group">{t('groupLabel')}</Label>
                <Select
                  id="cfg-group"
                  value={accessGroupId}
                  onChange={(e) => setAccessGroupId(e.target.value)}
                >
                  <option value="">{t('noGroupOption')}</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <Label htmlFor="cfg-sub">{t('subheadlineLabel')}</Label>
              <Textarea
                id="cfg-sub"
                rows={2}
                maxLength={MAX.subheadline}
                aria-describedby="cfg-sub-count"
                placeholder={t('subheadlinePlaceholder')}
                value={subheadline}
                onChange={(e) => setSubheadline(e.target.value)}
              />
              <CharCounter id="cfg-sub-count" value={subheadline} max={MAX.subheadline} />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Switch id="cfg-courses" checked={showCourses} onCheckedChange={setShowCourses} />
            <Label htmlFor="cfg-courses">{t('showCoursesLabel')}</Label>
          </div>

          <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-surface-2 p-4">
            <Label htmlFor="cfg-trial-limit">{t('trialLimitLabel')}</Label>
            <div className="flex items-center gap-3">
              <Input
                id="cfg-trial-limit"
                type="number"
                min={0}
                max={1000}
                className="w-28"
                value={trialLessonLimit}
                onChange={(e) => setTrialLessonLimit(e.target.value)}
              />
              <p className="text-sm text-text-muted">{t('trialLimitHelp')}</p>
            </div>
          </div>

          {showCourses && (
            <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface-2 p-4">
              <p className="text-sm font-semibold">{t('coursePricesTitle')}</p>
              {courses.length === 0 ? (
                <p className="text-sm text-text-muted">{t('noCoursesPublished')}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {courses.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-sm">{c.title}</span>
                      <div className="flex items-center gap-1">
                        <Input
                          className="w-28 text-right"
                          inputMode="decimal"
                          placeholder="—"
                          value={priceByCourse[c.id] ?? ''}
                          onChange={(e) =>
                            setPriceByCourse((prev) => ({ ...prev, [c.id]: e.target.value }))
                          }
                        />
                        <span className="text-sm text-text-muted">{refCurrency}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="grid gap-3 rounded-xl border border-border bg-surface-2 p-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <Label htmlFor="cfg-tquote">{t('testimonialQuoteLabel')}</Label>
              <Textarea
                id="cfg-tquote"
                rows={3}
                maxLength={MAX.testimonialQuote}
                aria-describedby="cfg-tquote-count"
                value={tQuote}
                onChange={(e) => setTQuote(e.target.value)}
              />
              <CharCounter id="cfg-tquote-count" value={tQuote} max={MAX.testimonialQuote} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cfg-tauthor">{t('testimonialAuthorLabel')}</Label>
              <Input
                id="cfg-tauthor"
                maxLength={MAX.testimonialAuthor}
                value={tAuthor}
                onChange={(e) => setTAuthor(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cfg-trole">{t('testimonialRoleLabel')}</Label>
              <Input
                id="cfg-trole"
                maxLength={MAX.testimonialRole}
                value={tRole}
                onChange={(e) => setTRole(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col items-start gap-3">
            <Button disabled={busy} onClick={() => void saveConfig()}>
              {t('saveConfig')}
            </Button>
            {feedbackAt('config')}
          </div>
        </CardContent>
      </Card>

      {/* Oferta al darse de baja: lo que se ofrece y quién se quiso ir y por
          qué. Las mismas tarjetas que Ajustes y Alumnos del modo sencillo. */}
      <RetentionSettingsCard id="retencion" />
      <RetentionSummaryCard settingsHref="#retencion" />
    </div>
  );
}
