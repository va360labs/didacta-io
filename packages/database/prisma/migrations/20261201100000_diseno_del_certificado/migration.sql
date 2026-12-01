-- Diseño del certificado: tipografía, marco, distribución e imagen de fondo.
--
-- Solo AÑADE una columna a una tabla que ya existe. Guarda, como JSON, lo que
-- el aula cambia de cómo se ve su certificado (`modules/certificates/src/
-- design.ts` dice qué campos lleva y los valida). Vacío = el diseño de
-- siempre: ninguna plantilla existente cambia de aspecto con esta migración.
--
-- Va en JSON y no en columnas sueltas porque es un conjunto que se lee y se
-- escribe entero, se congela tal cual en cada certificado emitido y va a
-- crecer; no se filtra ni se ordena por ninguno de sus campos.
--
-- La tabla ya tiene `tenant_id` y su política de RLS: no hace falta tocar
-- `rls.sql` ni `grants.sql`.

-- AlterTable
ALTER TABLE "mod_certificates_template" ADD COLUMN "design" JSONB NOT NULL DEFAULT '{}';
