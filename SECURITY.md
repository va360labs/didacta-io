# Security Policy

## Reportar una vulnerabilidad

Si descubres una vulnerabilidad de seguridad en Didacta, **por favor NO abras una issue pública** en GitHub.

### Cómo reportar

Manda un email a **`security@didacta.io`** con:

- **Descripción** del problema y su impacto.
- **Pasos para reproducirlo**, idealmente con un PoC mínimo.
- **Versión afectada** (`docker compose images` o tag de la imagen).
- **Tu nombre + manera de reconocerte** si quieres aparecer en los créditos de seguridad ([`SECURITY-CREDITS.md`](SECURITY-CREDITS.md)) (opcional).

Si la vulnerabilidad es crítica y prefieres cifrar, pide la PGP key en el mismo email.

### Qué pasa después

| Plazo                        | Acción                                                                     |
| ---------------------------- | -------------------------------------------------------------------------- |
| **48 h hábiles**             | Acuse de recibo + asignación de severidad.                                 |
| **7 días**                   | Plan de mitigación + ETA del parche.                                       |
| **Variable según severidad** | Parche desarrollado y testeado.                                            |
| **Tras parche en main**      | Aviso público (sin detalle de exploit) y crédito al reporter si lo aceptó. |
| **+30 días**                 | Detalle técnico publicado en advisory.                                     |

## Severidad

| Nivel       | Ejemplos                                                                                                      | SLA parche    |
| ----------- | ------------------------------------------------------------------------------------------------------------- | ------------- |
| **Crítica** | RCE, SQL injection en endpoint público, leak de credenciales / claves privadas, bypass de autenticación / RLS | 72 h          |
| **Alta**    | XSS persistente, escalación de privilegios entre tenants, leak de PII                                         | 7 días        |
| **Media**   | XSS reflejado, IDOR no crítico, denegación de servicio limitada                                               | 30 días       |
| **Baja**    | Information disclosure menor, problema de rate limit, mensaje de error con info técnica                       | Próxima minor |

## Modelo de confianza de los módulos

Léelo antes de instalar un módulo que no hayas escrito tú.

**El código de un módulo se ejecuta dentro del proceso de la API, con sus
mismos permisos.** El `node:vm` que usa el sandbox reduce la superficie, pero
no es una frontera de seguridad — [la propia documentación de Node lo dice][vm].
Cualquier objeto del proceso anfitrión que llegue al contexto de la VM
(`Buffer`, `console`, lo que devuelve `require()`) permite volver al realm del
host. Instalar un módulo es, a efectos prácticos, ejecutar código arbitrario
en tu servidor.

Por eso:

- **Sólo se ejecuta código con firma verificable.** Un paquete sin firma
  válida se rechaza con `403 MODULE_SIGNATURE_REQUIRED` antes de instalar
  nada: sin fila en base de datos, sin blob en el object storage y sin migrar.
  Los módulos instalados sin firma antes de esta política tampoco se vuelven a
  cargar al arrancar.
- `DIDACTA_ALLOW_UNVERIFIED_MODULES=true` levanta esa puerta. Existe para
  desarrollar un módulo propio antes de firmarlo. **No la actives en
  producción**: quien suba un ZIP obtiene `AUTH_SECRET`, `ADMIN_DATABASE_URL`,
  la clave de cifrado de secretos de tenant del volumen persistente y una
  conexión cuyo rol puede hacer `SET ROLE` y saltarse RLS.
- Instalar módulos requiere `super_admin`. Trata ese rol como lo que es.

El aislamiento de verdad —proceso aparte, usuario sin privilegios, entorno sin
credenciales, IPC explícito— es trabajo pendiente y está en la hoja de ruta.
`worker_threads` no sirve para esto: es el mismo proceso, comparte memoria y
hereda una copia de `process.env`.

[vm]: https://nodejs.org/api/vm.html

## Modelo de confianza de los paquetes SCORM

Léelo antes de dar a alguien permiso para subir contenido.

**Un paquete SCORM es una web, y se ejecuta en el dominio de tu aula.** Para
hablar con el reproductor, el paquete busca la API del LMS en `window.parent`,
y el navegador solo deja leerla entre documentos del mismo origen. Por eso su
HTML y sus scripts se sirven desde el propio dominio del aula, sin aislar:
pueden hacer lo mismo que la sesión de quien abre la lección. Es el mismo
modelo de cualquier LMS que sirve SCORM en su dominio.

Por eso:

- **Subir un paquete es publicar código.** Solo pueden hacerlo quienes
  administran el aula y los formadores (`super_admin`, `tenant_admin`,
  `formador`). Da el rol de formador a quien le confiarías eso, y sube solo
  paquetes de procedencia conocida.
- **Un paquete solo se ejecuta en el aula que lo subió.** Pedido por el dominio
  de otra aula —o por uno que no es de ninguna— se sirve inerte
  (`application/octet-stream`, `nosniff`, `Content-Security-Policy: sandbox`):
  un aula no puede colar código en el origen de otra.
- El resto de lo que se sube (imágenes, adjuntos, avatares) se sirve siempre
  inerte, también en su propia aula.

## Versiones soportadas

Durante alpha cerrada (`v0.0.x-alpha`): solo el último alpha publicado. Si reportas un bug en un alpha viejo, te pedimos actualizar al último primero.

Cuando salgamos a beta y `v1.0.0`, esta tabla se actualizará con la política LTS final.

## Lo que NO contamos como vulnerabilidad

- Bugs funcionales que no comprometen seguridad → reporta como bug normal abriendo una issue en GitHub (plantilla de bug).
- Errores de configuración del usuario (ej. `AUTH_SECRET` débil que él mismo eligió).
- Dependencias con CVEs no explotables en nuestro contexto. Ejecutamos `pnpm audit` regularmente; los CVEs explotables sí los tratamos como vulnerabilidades.
- Bypass del chequeo de licencia EE en código local. La licencia se aplica por **contrato + soporte + parches**, no por DRM.

## Bug bounty

No tenemos programa formal de bug bounty durante alpha. Cuando publiquemos `v1.0.0` evaluaremos lanzar uno (probablemente con HackerOne o Intigriti).

Por ahora: agradecimiento público en [`SECURITY-CREDITS.md`](SECURITY-CREDITS.md) (opt-in) y, en algunos casos, swag de Didacta o invitación a Cloud gratis durante 6 meses.

## Comunicación con clientes Enterprise

Los clientes con licencia Enterprise activa reciben aviso por email a la dirección registrada en su licencia **antes** de que el advisory se haga público. Esto les da margen para parchear sus despliegues self-host.

## Contacto

- **`security@didacta.io`** — reportes y consultas.
- **`legal@didacta.io`** — temas legales relacionados con seguridad.
