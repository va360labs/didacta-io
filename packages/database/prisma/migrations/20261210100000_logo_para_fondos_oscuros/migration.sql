-- Logo para fondos oscuros: la versión en claro de la marca del aula.
--
-- El aula tenía un solo logo y sale sobre dos fondos: oscuro (el panel de las
-- pantallas de acceso y la barra lateral) y claro (comunidad, catálogo, ficha
-- de venta, pago). Un logo con el nombre en oscuro no se lee en el primero; su
-- versión en blanco desaparece en el segundo.
--
-- Solo AÑADE tres columnas a una tabla que ya existe, espejo de las del logo
-- principal (URL pública, key en storage si se subió y su MIME). Las tres
-- nacen a NULL, que significa «sin logo para fondos oscuros»: ahí sigue
-- saliendo el logo de siempre. Ningún aula cambia de aspecto con esta migración.
--
-- La tabla ya tiene `tenant_id` y su política de RLS: no hace falta tocar
-- `rls.sql` ni `grants.sql`.

-- AlterTable
ALTER TABLE "mod_theming_tenant_theme"
  ADD COLUMN "logo_dark_url" TEXT,
  ADD COLUMN "logo_dark_storage_key" TEXT,
  ADD COLUMN "logo_dark_mime_type" TEXT;
