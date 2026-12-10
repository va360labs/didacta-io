/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/messages/en';
import es from '@/i18n/messages/es';
import pt from '@/i18n/messages/pt';
import { modeSwitchOffer } from '@/lib/mode-switch';
import { ModeSwitchMenuEntry } from './mode-switch';

/**
 * Entrada del menú del avatar para cambiar de modo (ticket de un creador: no
 * sabía cómo alternar entre el panel sencillo y el completo). Se pinta con lo
 * que decide `modeSwitchOffer` en cada armazón: el avatar del sencillo y la
 * tira de usuario (expandida o en iconos) de la barra lateral del completo.
 */

type Variant = 'avatar' | 'sidebar' | 'rail';

function render(
  node: React.ReactNode,
  messages: typeof es = es,
  locale: 'es-ES' | 'en-US' | 'pt-BR' = 'es-ES',
) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={messages}>
      {node}
    </NextIntlClientProvider>,
  );
}

/** Lo que pinta cada armazón: el sencillo, el avatar; el completo, su barra. */
function entry(simpleMode: boolean, roles: string[], variant?: Variant) {
  const v = variant ?? (simpleMode ? 'avatar' : 'sidebar');
  return render(<ModeSwitchMenuEntry target={modeSwitchOffer(simpleMode, roles)} variant={v} />);
}

describe('ModeSwitchMenuEntry según rol y modo', () => {
  it('admin en el modo sencillo: «Cambiar al modo completo» en el menú del avatar', () => {
    for (const roles of [['tenant_admin'], ['super_admin']]) {
      const html = entry(true, roles);
      expect(html).toContain('Cambiar al modo completo');
      expect(html).toContain('data-target="full"');
      expect(html).toContain('data-testid="menu-cambio-modo"');
      expect(html).not.toContain('Volver al modo sencillo');
    }
  });

  it('admin en el modo completo: «Volver al modo sencillo» en la barra lateral', () => {
    for (const roles of [['tenant_admin'], ['super_admin']]) {
      const html = entry(false, roles);
      expect(html).toContain('Volver al modo sencillo');
      expect(html).toContain('data-target="simple"');
      expect(html).not.toContain('Cambiar al modo completo');
    }
  });

  it('con la barra plegada a iconos, el texto va en el tooltip y la etiqueta accesible', () => {
    const html = entry(false, ['tenant_admin'], 'rail');
    expect(html).toContain('aria-label="Volver al modo sencillo"');
    expect(html).toContain('title="Volver al modo sencillo"');
  });

  it('control: alumno y formador no ven ninguna de las dos, en ningún modo ni variante', () => {
    for (const roles of [['alumno'], ['formador'], []]) {
      for (const simpleMode of [true, false]) {
        for (const variant of ['avatar', 'sidebar', 'rail'] as const) {
          expect(entry(simpleMode, roles, variant)).toBe('');
        }
      }
    }
  });

  it('los mismos textos que los botones de Ajustes, en inglés y en portugués', () => {
    const cases = [
      [en, 'en-US', 'Switch to the full mode', 'Back to the simple mode'],
      [pt, 'pt-BR', 'Mudar para o modo completo', 'Voltar ao modo simples'],
    ] as const;
    for (const [messages, locale, toFull, toSimple] of cases) {
      const full = render(
        <ModeSwitchMenuEntry target="full" variant="avatar" />,
        messages as unknown as typeof es,
        locale,
      );
      const simple = render(
        <ModeSwitchMenuEntry target="simple" variant="sidebar" />,
        messages as unknown as typeof es,
        locale,
      );
      expect(full).toContain(toFull);
      expect(simple).toContain(toSimple);
      expect(full).not.toContain('Cambiar al modo completo');
      expect(simple).not.toContain('Volver al modo sencillo');
    }
  });
});
