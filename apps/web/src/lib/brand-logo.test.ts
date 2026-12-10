import { describe, expect, it } from 'vitest';
import { logoOnDark } from './brand-logo';

const NORMAL = '/api/v1/modules/theming/tenants/t1/logo?v=1';
const OSCURO = '/api/v1/modules/theming/tenants/t1/logo-dark?v=2';

describe('logoOnDark · el logo que va sobre un fondo oscuro', () => {
  it('con logo para fondos oscuros, ese', () => {
    expect(logoOnDark({ logoUrl: NORMAL, logoDarkUrl: OSCURO })).toBe(OSCURO);
  });

  it('sin él, el de siempre: un aula que no lo pone no cambia', () => {
    expect(logoOnDark({ logoUrl: NORMAL, logoDarkUrl: null })).toBe(NORMAL);
    // Una API anterior a esta función ni siquiera manda el campo.
    expect(logoOnDark({ logoUrl: NORMAL })).toBe(NORMAL);
  });

  it('vacío o en blanco cuenta como «no lo ha puesto»', () => {
    expect(logoOnDark({ logoUrl: NORMAL, logoDarkUrl: '' })).toBe(NORMAL);
    expect(logoOnDark({ logoUrl: NORMAL, logoDarkUrl: '   ' })).toBe(NORMAL);
  });

  it('solo con el de fondos oscuros, sobre oscuro se pinta ese', () => {
    expect(logoOnDark({ logoUrl: null, logoDarkUrl: OSCURO })).toBe(OSCURO);
  });

  it('sin ninguno, o sin aula resuelta, no hay logo (salen las iniciales)', () => {
    expect(logoOnDark({ logoUrl: null, logoDarkUrl: null })).toBeNull();
    expect(logoOnDark({})).toBeNull();
    expect(logoOnDark(null)).toBeNull();
    expect(logoOnDark(undefined)).toBeNull();
  });
});
