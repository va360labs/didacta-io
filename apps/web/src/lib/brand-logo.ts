/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

/**
 * Qué logo del aula toca según el FONDO sobre el que se pinta.
 *
 * El aula tiene un logo (`logoUrl`) y, si quiere, una segunda versión para
 * fondos oscuros (`logoDarkUrl`): un logo con el nombre en azul marino no se
 * lee sobre el panel de las pantallas de acceso, y su versión en blanco
 * desaparece en la comunidad o en la página de compra.
 *
 * Las superficies OSCURAS —el panel de marca de `(auth)/layout.tsx` y de
 * `subscription-gate.tsx`, y la barra lateral de `app-sidebar.tsx`, las tres
 * sobre `--sidebar-bg`— piden el suyo con `logoOnDark`. Todo lo demás (fondos
 * claros) sigue leyendo `logoUrl` tal cual.
 *
 * Solo cambia la IMAGEN: el modo «Solo el logo» / «Logo y nombre» es uno para
 * las dos versiones.
 */
export interface BrandLogos {
  logoUrl?: string | null;
  logoDarkUrl?: string | null;
}

/**
 * El logo para un fondo oscuro: el de fondos oscuros si el aula lo ha puesto;
 * si no, el de siempre. `null` = el aula no tiene logo (salen sus iniciales).
 */
export function logoOnDark(brand: BrandLogos | null | undefined): string | null {
  return brand?.logoDarkUrl?.trim() || brand?.logoUrl?.trim() || null;
}
