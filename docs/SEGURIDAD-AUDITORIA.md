# Informe de auditoría de seguridad

> **Actualización de seguridad (2026-11-10):** la revisión posterior confirmó cuatro fallos de lógica
> adicionales y endureció las cargas sin antimalware. Las correcciones y su validación se detallan en §7.
> Las cifras y conclusiones de las secciones anteriores corresponden a la revisión inicial.

Fecha: 2026-11-10 · Alcance: código del repositorio (rama `claude/kind-mendel-0rz0tx`), sitio público, panel, API v1,
base de datos y almacenamiento. Referencias: **OWASP ASVS 4.0.3 nivel 2** (verificación) y **OWASP Top 10 2021** (riesgos).

> Este informe distingue lo **verificado con evidencia ejecutada** de lo **pendiente**. No se afirma seguridad
> absoluta. Las pruebas se ejecutaron en un entorno aislado (bases de datos en memoria y carpetas temporales),
> sin tocar producción ni servicios de terceros.

## 1. Verificaciones ejecutadas

| Verificación | Herramienta / comando | Resultado |
|---|---|---|
| Pruebas automáticas de seguridad y flujos críticos | `npm test` (node:test + supertest), 5 archivos | **71/71 pasan** |
| Prueba de extremo a extremo en navegador real | Playwright/Chromium: login + configuración MFA con QR, códigos de recuperación, multimedia, noticia con imagen publicada en el inicio, edición por bloques, slider, alta de usuario, roles, estadísticas, auditoría, Swagger; editor sin acceso administrativo; 13 vistas en iPhone 13 | **10/10 flujos OK, 0 errores de JavaScript, 0 violaciones de CSP, 0 desbordes en móvil, 0 errores 500** |
| Análisis estático | `npm run lint` (ESLint + `eslint-plugin-security`) | **0 problemas** (excepciones justificadas en el código) |
| Validación de tipos | `npm run typecheck` (TypeScript `checkJs`) | **0 errores** |
| Dependencias | `npm audit` (producción y desarrollo) | **0 vulnerabilidades** |
| Contrato OpenAPI ↔ código | prueba de contrato + `npm run openapi:check` | **48 rutas implementadas = 48 documentadas**; respuestas validadas contra esquemas estrictos en cada prueba |
| Configuración de producción | arranque con `NODE_ENV=production` | Sin secretos o con `APP_URL` http **no arranca**; con migraciones pendientes **no arranca**; HSTS, cookie `__Host-` `Secure` `HttpOnly` `SameSite=Strict`, CSP con `upgrade-insecure-requests`, BD con permisos `0600` |
| Migraciones sobre datos existentes | base de la versión anterior con usuarios, PQRSD, noticias y auditoría | Datos conservados; usuarios mapeados a roles; integridad referencial verificada en cada migración |

## 2. Comprobaciones expresas solicitadas

| Requisito | Evidencia (prueba) | Estado |
|---|---|---|
| Un visitante no accede al dashboard | `authorization.test.js` › "ningún endpoint privado responde a un visitante" (recorre **todas** las rutas privadas) y "el panel redirige al ingreso…" | ✅ Verificado |
| Un editor no ejecuta operaciones administrativas | `authorization.test.js` › matriz del Editor: 16 operaciones administrativas → 403 en la API; E2E: menú sin opciones y `/api/v1/usuarios` → 403 | ✅ Verificado |
| La API no permite saltarse la interfaz | Las pruebas llaman la API directamente (sin interfaz); los servicios vuelven a autorizar sobre cada recurso | ✅ Verificado |
| Borradores y recursos privados no son públicos | `content.test.js` (páginas y noticias en borrador → 404 en sitio y API pública; fechas futuras excluidas); `media.test.js` (archivo privado → 404 aunque se conozca la URL) | ✅ Verificado |
| Login, MFA, recuperación y cierre de sesión | `auth.test.js` (17 pruebas: sin enumeración, bloqueo, TOTP anti-reutilización, códigos de un solo uso, enrolamiento obligatorio, recuperación de un solo uso que no omite MFA, revocación, logout, expiración absoluta) | ✅ Verificado |
| Respuestas y logs sin secretos | `platform.test.js` › "ninguna respuesta… incluye hashes, secretos MFA ni tokens" y "los registros no contienen contraseñas, códigos ni tokens" (captura la consola durante las pruebas) | ✅ Verificado |
| La carga rechaza contenido no permitido | `media.test.js`: SVG con script, HTML disfrazado de JPG, extensión que no coincide, ejecutable, PHP con doble extensión, imagen dañada, tamaño excesivo; EXIF eliminado; archivos no ejecutables | ✅ Verificado |

## 3. Hallazgos

Gravedad: Crítica / Alta / Media / Baja / Informativa. Estado de la nueva verificación entre paréntesis.

### 3.1 Hallazgos de la revisión inicial (ver `01-DIAGNOSTICO-INICIAL.md`)

| ID | Gravedad | Hallazgo | Corrección | Nueva verificación |
|---|---|---|---|---|
| D-01 | Media | El editor podía eliminar definitivamente noticias y documentos | Permisos `*.delete` solo para Administrador, en ruta y servicio | ✅ `authorization.test.js`, `content.test.js`, `media.test.js` |
| D-02 | Alta | Sin segundo factor | TOTP obligatorio para todo el panel; sin acceso hasta completarlo | ✅ `auth.test.js` |
| D-03 | Media | scrypt en lugar de Argon2id | Argon2id (m=64 MiB, t=3, p=1) con migración transparente de hashes antiguos | ✅ "las contraseñas se guardan con Argon2id…" |
| D-04 | Media | No bloqueaba contraseñas comunes | zxcvbn-ts con diccionarios de contraseñas comunes/filtradas + datos del usuario; mínimo 12, máximo 128 | ✅ "rechaza contraseñas comunes o débiles" |
| D-05 | Media | Las sesiones no se revocaban | Versión de autenticación por usuario revalidada en cada petición + borrado de sesiones | ✅ pruebas de revocación |
| D-06 | Baja | Sin duración máxima de sesión | 30 min de inactividad + 8 h absolutas | ✅ "la sesión expira al superar la duración máxima…" |
| D-07 | Baja | Auditoría modificable e incompleta | Tabla solo-inserción (triggers), cadena HMAC, campos recurso/resultado, accesos denegados registrados | ✅ "la bitácora no admite modificaciones y detecta manipulaciones" |
| D-08 | Media | Sin recuperación de acceso | Token aleatorio de 256 bits, hash HMAC, 30 min, un solo uso, sin enumeración, revoca sesiones | ✅ pruebas de recuperación |
| D-09 | Baja | Límites en memoria | Se mantiene (una instancia). Ver P-01 | ⏳ Riesgo pendiente aceptado |
| D-10 | Baja | Sin migraciones | Migrador versionado con suma de verificación y `foreign_key_check` | ✅ migración de base existente |
| D-11 | Info | Mensajes con `<%-` | Se escapan con `escapeHtml`; mensajes generados por Zod | ✅ Revisado |

### 3.2 Hallazgos durante el desarrollo (código generado revisado antes de integrar)

| ID | Gravedad | Ubicación | Hallazgo y evidencia | Corrección | Verificación |
|---|---|---|---|---|---|
| N-01 | **Alta** (pérdida de datos) | `migrations/002_roles_y_usuarios.js` | Reconstruir `usuarios` con claves foráneas activas habría ejecutado `ON DELETE SET NULL` y borrado el autor de noticias y documentos. Detectado en revisión antes de ejecutar. | El migrador desactiva FK durante la migración y ejecuta `PRAGMA foreign_key_check` antes de confirmar | ✅ Migración de base existente: autores conservados |
| N-02 | Media | `views/partials/blocks.ejs` | El HTML de páginas sembradas por migración se imprimía sin pasar por el sanitizador | Sanitización también al leer (defensa en profundidad) | ✅ "el HTML de los bloques se sanitiza…" |
| N-03 | Media (disponibilidad) | `infrastructure/database/query.js` | Ordenar el listado de usuarios devolvía 500 (`ambiguous column name: id`). Encontrado por la prueba E2E | Columna de desempate calificada por tabla | ✅ Nueva prueba que recorre **todos** los órdenes documentados |
| N-04 | Baja | `api/defineRoute.js` | Descarga de archivos del panel respondía 204 vacío (envío asíncrono) | Las rutas de archivo gestionan su respuesta | ✅ `media.test.js` |
| N-05 | Baja | `web/routes.js` | En formularios públicos el CSRF se verificaba antes de leer el cuerpo (rechazo de envíos legítimos) | Lectura del formulario (≤ 20 KB) antes de verificar | ✅ prueba PQRSD |
| N-06 | Baja | `application/auditService.js` | El filtro de secretos por palabras clave ocultaba detalles legítimos ("contraseña incorrecta") | Detección por forma (códigos de 6+ dígitos, tokens largos, hashes) | ✅ Revisado |
| N-08 | Media (DoS) | `middleware/upload.js` | Un solo envío podía cargar en memoria 10 archivos × 20 MB (200 MB). Detectado al revisar la guía de despliegue | Límite del tamaño total de la solicitud (25 MB, `MAX_UPLOAD_REQUEST_MB`) verificado antes de leer el cuerpo; además `client_max_body_size` en Nginx; en producción la app escucha solo en `127.0.0.1` | ✅ "rechaza una solicitud cuyo tamaño total supera el máximo" |
| N-07 | Info | panel | `null` visible en pantallas por nodos vacíos | Utilidad `mount()` que descarta nodos vacíos | ✅ E2E |

**No quedan vulnerabilidades críticas ni altas confirmadas sin resolver.**

## 4. Cobertura OWASP ASVS 4.0.3 (nivel 2)

| Capítulo | Controles implementados | Estado |
|---|---|---|
| V1 Arquitectura | Capas, composición, autorización centralizada en servicios, secretos fuera del código | ✅ |
| V2 Autenticación | Argon2id, 12–128 caracteres, contraseñas comunes bloqueadas, bloqueo por intentos, sin enumeración, TOTP obligatorio, anti-reutilización, códigos de recuperación con hash, reautenticación para cambios de MFA, recuperación de un solo uso | ✅ |
| V3 Sesiones | Cookie HttpOnly/Secure/SameSite=Strict/`__Host-`, rotación al iniciar y al completar MFA, inactividad + máxima absoluta, revocación por eventos, logout en servidor | ✅ |
| V4 Control de acceso | Denegación por defecto, permiso por ruta y por recurso, sin escalada, protección del último administrador, CSRF | ✅ |
| V5 Validación y codificación | Zod estricto (lista blanca de campos), escape en vistas, sanitizador de HTML con lista blanca, enlaces seguros, SQL parametrizado, `ORDER BY` por lista blanca | ✅ |
| V6 Criptografía | AES-256-GCM, HMAC-SHA256, HKDF por propósito, `crypto.randomBytes`, comparación en tiempo constante | ✅ (rotación de claves: P-10) |
| V7 Errores y registros | Errores genéricos con ID, sin trazas; auditoría con usuario/fecha/acción/recurso/resultado, solo inserción e íntegra | ✅ (envío a SIEM: P-14) |
| V8 Protección de datos | PQRSD cifradas, `no-store` en datos privados, minimización en estadísticas | ✅ |
| V9 Comunicaciones | HTTPS obligatorio en producción, HSTS, `upgrade-insecure-requests` | ✅ (TLS lo configura el proxy) |
| V10 Código malicioso | Dependencias auditadas, sin `eval`, CSP sin scripts en línea | ✅ |
| V11 Lógica de negocio | Límites por endpoint, transacciones, confirmaciones de operaciones destructivas | ✅ |
| V12 Archivos | Tipo real por firma, lista blanca, SVG rechazado, re-codificación, límites, nombres aleatorios, fuera de `/public`, `0640`, `nosniff` + CSP `sandbox`, privado por defecto | ✅ (antimalware: P-02) |
| V13 API | Versionado, OpenAPI sincronizado, esquemas estrictos, CORS cerrado, métodos coherentes | ✅ |
| V14 Configuración | Sin debug en producción, migraciones explícitas, cabeceras de seguridad, `.env` fuera del repositorio | ✅ |

## 5. OWASP Top 10 2021

| Riesgo | Mitigación principal |
|---|---|
| A01 Control de acceso roto | Permisos por ruta y recurso, pruebas que recorren todas las rutas privadas, IDOR cubierto (recursos por ID con permiso), CSRF |
| A02 Fallas criptográficas | Argon2id, AES-256-GCM, HMAC, HTTPS/HSTS, claves por entorno |
| A03 Inyección | SQL parametrizado, `LIKE` escapado, orden por lista blanca, sanitización HTML, CSP |
| A04 Diseño inseguro | Reglas en el dominio (último admin, sin escalada), MFA obligatorio, privado por defecto |
| A05 Configuración incorrecta | Arranque de producción falla sin secretos/HTTPS, cabeceras, CORS cerrado, Swagger restringido |
| A06 Componentes vulnerables | `npm audit` = 0; dependencias mínimas y mantenidas |
| A07 Fallas de autenticación | Ver V2/V3 |
| A08 Integridad | Migraciones con suma de verificación, auditoría encadenada, sin deserialización insegura |
| A09 Registro y monitoreo | Auditoría completa; alertas externas pendientes (P-14) |
| A10 SSRF | El sistema **no descarga recursos desde URL** proporcionadas por usuarios; los enlaces solo se renderizan. Si se agrega esa función, debe validar destino y bloquear redes internas |

## 6. Riesgos pendientes y cómo comprobarlos

| ID | Gravedad | Pendiente | Acción recomendada / cómo verificar |
|---|---|---|---|
| P-01 | Baja | **Parcialmente resuelto en v4:** los límites sensibles (login, MFA, recuperación, cargas, PQRSD) se comparten en PostgreSQL; los generales siguen por instancia | Con muchas instancias, dividir los límites generales entre instancias o limitar también en el proxy |
| P-02 | Media | Antimalware **no configurado por defecto** | Instalar ClamAV y definir `MALWARE_SCAN_COMMAND=/usr/bin/clamdscan`. Verificar subiendo el archivo de prueba EICAR en preproducción (debe responder 422) |
| P-03 | Media (operación) | Sin SMTP no se envían invitaciones ni recuperaciones en producción | Configurar `SMTP_URL` con el servidor institucional y SPF/DKIM. Verificar solicitando una recuperación |
| P-04 | Info | País solo con cabecera del proxy | Configurar `STATS_GEO_HEADER` si el proxy/CDN la provee |
| P-05 | Baja (privacidad) | Fuentes tipográficas desde Google Fonts | Alojar Montserrat/Work Sans localmente y quitar los dominios de la CSP |
| P-06 | Baja | Swagger UI requiere `style-src 'unsafe-inline'` en sus dos rutas | Aceptado: solo estilos, nunca scripts; la documentación completa exige sesión |
| P-07 | Media (futuro) | Credenciales para integraciones externas no implementadas | Diseño: tabla `clientes_api` con clave aleatoria (hash HMAC), rol técnico de mínimo privilegio, expiración, rotación, auditoría y límites propios; autenticación `Authorization: Bearer` sin cookies |
| P-08 | Info | Solo TOTP (sin WebAuthn/llaves de seguridad) | Evaluar WebAuthn para administradores |
| P-09 | Media (operación) | Copias de seguridad y restauración de PostgreSQL no probadas sobre la infraestructura real (sí el respaldo/restauración de SQLite y la migración, en las pruebas) | Seguir `DESPLIEGUE.md` §9 y registrar una prueba de restauración trimestral |
| P-10 | Baja | Sin herramienta de rotación de `DATA_ENCRYPTION_KEY` | El formato cifrado está versionado (`v1:`); una rotación requiere un script de re-cifrado |
| P-11 | Media | No se ejecutó un pentest externo ni un escáner DAST (p. ej. OWASP ZAP) | Ejecutar ZAP en modo autenticado contra **preproducción** antes de publicar y repetir en cada versión mayor |
| P-12 | Info | El editor de texto usa `document.execCommand` (obsoleto pero soportado) | Reemplazar por un editor mantenido cuando se requiera más formato; la seguridad no depende del editor (sanitización en servidor) |
| P-13 | Baja | La clave del HMAC de auditoría deriva de `DATA_ENCRYPTION_KEY`: quien obtenga clave y base podría reescribir la cadena | Exportar la bitácora periódicamente a un sistema externo de solo escritura (SIEM) |
| P-14 | Baja | Sin alertas automáticas (p. ej. ráfagas de `login` fallidos) | Integrar los registros con el monitoreo de la Alcaldía |
| P-15 | Info | Contenido oficial pendiente (misión/visión, directorio, enlaces SAC/Humano) | Cargar desde el panel |

## 7. Auditoría de la versión 4 (TypeScript + NestJS + PostgreSQL)

### 7.1 Controles verificados con pruebas automatizadas

| Control | Evidencia |
|---|---|
| Cuenta de aplicación sin superusuario, sin DDL, sin crear objetos en `public` | `platform.test.ts` → "PostgreSQL: mínimo privilegio" |
| Credenciales de migración separadas de las de ejecución | `data-source.ts` (`forMigrations`), arnés de pruebas (migra como `semibague_migrator`, ejecuta como `semibague_app`) |
| Bitácora: la app no puede UPDATE/DELETE/TRUNCATE; triggers; manipulación del DBA detectada por la cadena HMAC | `platform.test.ts` → "Auditoría" |
| Cadena de auditoría consistente con escrituras concurrentes (bloqueo consultivo) | `platform.test.ts` |
| TLS obligatorio con validación de certificado para PostgreSQL remoto (el arranque falla sin `verify-full`) | `auth.test.ts` → configuración de producción |
| Consultas parametrizadas; orden/agrupación por lista blanca; comodines de búsqueda escapados | `infrastructure.test.ts` (Where/orderBy/likePattern), `platform.test.ts` (inyección SQL), `media.test.ts` |
| Registros sin parámetros SQL, contraseñas, códigos ni tokens | `platform.test.ts` → "los registros…" |
| Sesiones en PostgreSQL con la clave como HMAC del ID; revocación por usuario | `auth.test.ts` |
| Denegación por defecto (rutas sin declaración rechazadas), permisos también al llamar la API directamente | `authorization.test.ts`, E2E "Permisos" |
| Límites sensibles compartidos y sin IP en claro | `rate-limit.test.ts` |
| Bloqueo optimista y unicidad con concurrencia real (slugs, último administrador, ediciones) | `content.test.ts`, `authorization.test.ts`, prueba de carga |
| Respuestas privadas `no-store`; caché solo de contenido publicado e invalidada al publicar/despublicar | `platform.test.ts`, `content.test.ts`, `infrastructure.test.ts` |
| Errores de BD (timeout, bloqueo, interbloqueo, pool agotado) → 503 sin detalles | `infrastructure.test.ts` |
| Dependencias sin vulnerabilidades conocidas | `npm audit`: 0 |

### 7.2 Hallazgos de esta fase y corrección

| ID | Severidad | Hallazgo | Corrección | Verificación |
|---|---|---|---|---|
| F4-01 | Alta | El registro de errores por defecto de TypeORM escribía las consultas fallidas **con sus parámetros** (podían incluir hashes, datos cifrados o tokens) | `SafeQueryLogger`: solo código de error y tipo de sentencia, nunca parámetros | Prueba de registros sin `PARAMETERS:` |
| F4-02 | Media | Tras migrar desde v3, el rol Administrador (inmutable desde el panel) no podía recibir el permiso nuevo `system.read` | La herramienta de migración agrega los permisos nuevos del rol del sistema y lo informa | `migration.test.ts` |
| F4-03 | Media | Los ID de sesión se guardaban en claro (v3): una lectura de la tabla permitía secuestrar sesiones | Clave = HMAC del ID | `auth.test.ts` |
| F4-04 | Media | Límites de intentos por proceso: con varias instancias se multiplicaban | Límites sensibles en PostgreSQL | `rate-limit.test.ts` |
| F4-05 | Baja | La exportación de archivos en simulacro podía dejar copias sin referencia | Documentado en el runbook (las copias son idénticas e inofensivas) | — |

Hallazgos de la revisión de QA independiente: ver `docs/QA-INFORME.md` §5.

## 8. Correcciones de la revisión posterior en `main` (versión 3, 2026-11-10) y su traslado a la versión 4

Los cuatro fallos de lógica se reprodujeron primero con datos ficticios, base de datos en memoria y archivos
temporales. Después se añadieron pruebas de regresión que exigen su rechazo, junto con flujos legítimos.

| Hallazgo | Corrección | Evidencia |
|---|---|---|
| Un rol con `users.update` podía tomar una cuenta de administrador mediante cambio de correo, reset MFA e invitación | Todas las modificaciones, eliminaciones, resets MFA e invitaciones comprueban el rol actual de la cuenta objetivo. Solo un administrador gestiona a otro administrador; para otras cuentas se exige poseer todos sus permisos | Respuestas 403 sin cambios ni correo enviado; administración legítima permitida |
| Una segunda sesión pendiente podía sobrescribir el MFA recién activado | El primer factor guarda `authVersion`; las sesiones pendientes se revalidan. La activación comprueba estado y versión dentro de una transacción, distingue alta inicial de reemplazo y revoca las demás sesiones | Segunda activación rechazada por HTTP y por servicio; el cambio legítimo con reautenticación conserva el acceso |
| Un enlace anterior al cambio de contraseña seguía vigente | Cambio y recuperación de contraseña invalidan los tokens anteriores de forma transaccional. Cambiar correo, rol, desactivar o resetear MFA también revoca enlaces | Token anterior rechazado; uno nuevo permite recuperar acceso y sigue exigiendo MFA |
| Los archivos privados de noticias futuras eran públicos antes de la fecha | La descarga comprueba la fecha y estado actuales de la noticia, además del registro de usos | Imagen y miniatura: 404 antes de la fecha, 200 al llegar, 404 al volver a borrador; se respeta la visibilidad pública explícita |
| P-02: se permitían cargas sin escáner en producción | `NODE_ENV=production` exige antimalware en cada carga: ausencia/error/timeout devuelve 503; infección se rechaza. Desarrollo y pruebas mantienen el modo local | Pruebas de limpio, infectado, error, timeout, eliminación del temporal y selección automática de la política de producción |

Validación: **78/78 pruebas** en Windows con Node.js 24.14.1; ESLint y comprobación de tipos sin errores.
`npm audit --json`: **0 vulnerabilidades conocidas**. Pruebas nuevas en `tests/security-regressions.test.js`.
La prueba del límite total de carga verifica directamente el middleware antes de leer bytes: el envío de 28 MB
contra una conexión rechazada temprano producía `ECONNRESET` en el cliente de pruebas de Windows.

La integración con ClamAV real y sus firmas se debe configurar y probar en preproducción; las pruebas locales
simulan los resultados del ejecutable y comprueban la política real de producción sin un comando configurado.
No se ha ejecutado un pentest contra infraestructura desplegada ni un escaneo DAST en esta revisión.

**Traslado a la versión 4 (TypeScript + NestJS + PostgreSQL).** Las cinco correcciones se implementaron también en
la versión 4: `UserService.requireManageableUser`, `AuthService.confirmEnrollment` (transacción con bloqueo de fila,
versión de autenticación y modo alta/reemplazo), descarte del primer ingreso pendiente en `app.setup.ts`,
`CredentialRepository.revokeResetTokens` y `createMalwareScan` (obligatorio en producción, 503). La regla de la
imagen de noticias futuras ya existía en v4 (QA-13). Regresiones contra PostgreSQL real en
`test/integration/seguridad-regresiones.test.ts` y del escáner en `test/unit/infrastructure.test.ts`.

## 9. Análisis estático de SonarQube Cloud (PR #4)

La puerta de calidad de SonarQube Cloud falló con 23 hallazgos y 4,3 % de duplicación en código nuevo. Se corrigieron así:

| Hallazgo | Corrección |
|---|---|
| Contraseñas de PostgreSQL escritas en `.github/workflows/ci.yml` (bloqueante) | El servidor de pruebas efímero usa autenticación `trust` (solo escucha en el runner) y las contraseñas de los roles se generan al azar en cada ejecución |
| `npm ci` y `npx` podían ejecutar scripts de instalación o descargar paquetes al vuelo | `npm ci --ignore-scripts` (argon2 y sharp usan binarios precompilados); Playwright, TypeScript y TypeORM se ejecutan desde la versión exacta del lockfile |
| Contraseñas fijas de los roles en el arnés de pruebas | Aleatorias por proceso (o `TEST_DB_APP_PASSWORD` / `TEST_DB_MIGRATOR_PASSWORD`) |
| `psql` se buscaba en el `PATH` | Ruta absoluta en `PSQL_PATH` o en directorios fijos de instalación |
| Promesas sin esperar en el editor de sliders (un error al redibujar quedaba sin aviso) | `await` en reordenar, activar y eliminar diapositivas |
| `sort()` sin función de comparación | Comparación explícita: numérica, `localeCompare` o por unidades de código (huellas de migración estables) |
| Expresiones regulares con retroceso superlineal | Recorte sin expresión regular y validación de correo en tiempo lineal |
| Conexión SMTP sin TLS obligatorio | `requireTLS` siempre, con TLS 1.2 como mínimo y validación de certificado (el servidor SMTP debe admitir STARTTLS o `smtps://`) |
| Duplicación (migraciones con el contenido inicial y lista del buscador) | Excluidos solo del análisis de duplicados en `.sonarcloud.properties`; se siguen analizando por seguridad y confiabilidad |

## 10. Gestión de secretos y rotación de claves

| Control | Implementación | Evidencia |
|---|---|---|
| Secretos fuera del código, de Git, del frontend y de `.env` | `SecretSource` lee archivos del gestor de secretos (`NOMBRE_FILE`, `SECRETS_DIR`, systemd `LoadCredential`); en producción rechaza secretos en variables de entorno | `auth.test.ts` (configuración de producción), `secretos.test.ts` (unitarias) |
| Archivos de secretos protegidos | Rechazo si cualquier usuario puede escribirlos; aviso si cualquiera puede leerlos; escritura atómica 0600 | `secretos.test.ts` |
| Rotación de la clave de datos sin interrupciones | Llavero `DATA_ENCRYPTION_KEYS` con identificadores; cifrado `v2:<id>:…`; tokens, códigos, sesiones e índices se verifican con todas las claves activas; `recifrar` por lotes y con control optimista | `test/integration/secretos.test.ts` |
| Auditoría verificable tras rotar | Cada evento guarda `clave_id`; una clave retirada solo verifica la auditoría antigua | `secretos.test.ts` |
| Contraseña de PostgreSQL dinámica | Se relee del archivo en cada conexión nueva; `rotar-bd` la cambia sin reiniciar | `secretos.test.ts` |
| Rotación del secreto de sesión | `SESSION_SECRETS`: el primero firma, los anteriores verifican | `rotar-sesion` (prueba de la herramienta) |
| Identificación sin revelar valores | Huella SHA-256 de cada clave; la herramienta y los errores nunca muestran valores | `secretos.test.ts` |
| Política de vigencia | Aviso al arrancar si la clave vigente supera `SECRETS_MAX_AGE_DAYS` (90 por defecto) | `secretos.test.ts` |

Procedimientos en [`SECRETOS.md`](SECRETOS.md). Pendiente de la entidad: elegir y configurar el gestor de secretos
(Vault, nube o systemd) y programar las rotaciones.

## 11. Informe consolidado de QA y seguridad (2026-12-07)

Una revisión externa con Playwright, pruebas automatizadas y lectura de código encontró seis hallazgos y dos
observaciones de diseño. Ninguno era crítico explotable. Todos se corrigieron con su prueba:

| ID | Severidad | Hallazgo | Corrección | Verificación |
|---|---|---|---|---|
| A-1 | Alta (entorno) | La suite de integración cambiaba las contraseñas de `semibague_app` y `semibague_migrator`, globales del servidor, y dejaba sin acceso la aplicación de desarrollo alojada en el mismo PostgreSQL | Con `TEST_DB_APP_PASSWORD` y `TEST_DB_MIGRATOR_PASSWORD` la suite usa esas contraseñas y **nunca** las cambia (comprueba que inician sesión). Sin ellas solo las reasigna en un servidor exclusivo de pruebas; si hay otras bases, se detiene con un mensaje explicativo | Ejecutado: servidor compartido sin variables → la suite se detiene (código 1) y la base de desarrollo sigue accesible; con variables → 142/142 y la base de desarrollo sigue accesible |
| A-2 | Media | `cross-spawn` 7.0.6 (vía `argon2 → cross-env`) con tres avisos (solo afectan a Windows) | `overrides`: `cross-spawn` 7.1.2 (contiene las correcciones y mantiene la API y CommonJS). También `minimatch` 11.0.10 y `glob` 14.0.7 para avisos nuevos en dependencias de desarrollo | `npm audit` y `npm audit --omit=dev`: 0 vulnerabilidades; todas las suites pasan (argon2 funciona) |
| A-3 | Media | Mensajes de validación de Zod en inglés y técnicos ("Too small: expected string…") | `zod-es.ts`: mensajes en español claro para todos los esquemas (respaldo: traducción oficial de Zod). Nunca repiten el valor recibido; los mensajes propios de un esquema tienen prioridad | `mensajes-validacion.test.ts` |
| A-4 | Baja | El motivo de una contraseña débil aparecía dos veces | El mensaje general es "La contraseña no cumple la política de seguridad." y el motivo va solo en el detalle del campo; el panel no repite en el aviso lo que ya muestra bajo el campo | `auth.test.ts` (mensaje distinto del detalle); E2E |
| A-5 | Baja | El contrato de salida de la API solo se validaba fuera de producción | Se valida en **todos** los entornos: una respuesta con un campo no documentado (p. ej. un hash) no se envía; el cliente recibe un 500 genérico y el registro indica ruta y campos, nunca valores | `contrato-salida.test.ts` en modo producción; comprobado que falla si se restaura la condición anterior |
| A-6 | Baja | Directiva `interest-cohort` obsoleta en `Permissions-Policy` (advertencia en la consola) | Eliminada | `platform.test.ts` |
| O-2 | Diseño | El límite de inicio de sesión por IP contaba también los intentos correctos: una oficina detrás de una misma IP pública podía quedar bloqueada | Los intentos correctos de login y MFA se descuentan: el límite por IP cuenta solo **fallos** (20 cada 15 min). El bloqueo por cuenta (5 fallos → 15 min) no cambia | `rate-limit.test.ts`: 8 inicios correctos sin 429 con límite 5; los fallos siguen bloqueando al sexto; comprobado que falla sin el descuento |

La observación O-1 (la cuenta de aplicación puede borrar usuarios) es intencional: el panel permite eliminar usuarios
y la autorización se exige en el guard y en el servicio. El mínimo privilegio en la base es por tabla.

## 12. Auditoría AppSec con el OWASP Top 10 (2026-12-28)

Revisión completa del código con seis frentes: secretos, control de acceso, inyecciones y validación, abuso (DoS y
fuerza bruta), configuración web y API, y dependencias. No apareció ningún hallazgo crítico ni ninguna vulnerabilidad
explotable desde internet sin sesión. Lo encontrado se corrigió con su prueba:

| ID | Severidad | Hallazgo | Corrección | Verificación |
|---|---|---|---|---|
| B-1 | Alta (según `npm audit`); impacto real medio | `sanitize-html` 2.18.1: evasión del filtro con atributos SMIL (GHSA-8g6g-w2rq-xcmc). `domutils` 4.0.2 (vía `htmlparser2`): seis avisos de consumo de CPU o desbordamiento de pila con HTML muy anidado. Con la lista blanca del portal (sin SVG ni SMIL) la evasión no era aprovechable; el anidamiento sí era alcanzable por un editor autenticado | `sanitize-html` 2.19.0 y `@types/sanitize-html` 2.16.2; `domutils` 4.1.2 | `npm audit`: 0 vulnerabilidades; cargas de XSS conocidas probadas contra el sanitizador |
| B-2 | Alta (según `npm audit`); impacto real bajo | `es-toolkit` 1.52.0 (vía `@nestjs/swagger`): inyección de código en `compat.template` (GHSA-mc5p-3gj7-h877). El portal no le pasa datos del usuario | `@nestjs/swagger` 12.2.0 (trae `es-toolkit` 1.53.2) y `swagger-ui-dist` 5.36.0 | `npm run openapi:check`: contrato sin cambios (70 + 6 operaciones) |
| B-3 | Baja (defensa en profundidad) | Las vistas previas `/admin/vista-previa/*` estaban declaradas `auth: 'public'` en el guard y dependían de que el controlador comprobara el permiso. El acceso estaba bien protegido, pero un cambio futuro del controlador podía abrirlas | El guard exige `pages.read` o `news.read` (y `dashboard.access`) y el servicio lo vuelve a comprobar | `authorization.test.ts`: las rutas `/admin` que el guard deja pasar sin permiso forman una lista cerrada (ingreso, armazón y documentación). `content.test.ts`: una cuenta sin el permiso recibe 403. Comprobado que falla si se revierte |
| B-4 | Baja | El directorio público de instituciones (`/api/v1/public/instituciones` y bloque de Comunidad) no tenía un tope de filas | Tope `MAX_INSTITUCIONES` = 1000 en la consulta, con y sin búsqueda | `content.test.ts` con 1005 filas; comprobado que falla sin el tope |
| B-5 | Baja (defensa en profundidad) | El editor de texto del panel cargaba el contenido con `innerHTML`. El servidor ya lo sanitizaba y la CSP bloquea scripts en línea | El contenido se analiza en un documento inerte (`DOMParser`) y solo se copian las etiquetas y enlaces de la lista blanca; SVG, MathML y similares se descartan con su contenido | Chromium: `onerror`, `javascript:`, `<svg onload>`, `<script>` y `onclick` no se ejecutan ni se copian; E2E y aceptación (editar noticias y páginas) pasan |

Comprobado sin hallazgos, con la evidencia revisada:

- **Secretos:** no hay credenciales en el código, la documentación ni el historial de Git. `.env` y `.env.*` están en
  `.gitignore`, y solo se versiona `.env.example`, que no tiene valores. El frontend no tiene claves (no usa
  `VITE_`/`NEXT_PUBLIC_`). En producción los secretos se leen de archivos y el portal no arranca si encuentra uno en
  el entorno.
- **Control de acceso:**
  - Denegación por defecto: el guard rechaza cualquier ruta sin declaración. Hay 97 rutas revisadas una por una; las
    privadas exigen sesión, segundo factor, `dashboard.access` y el permiso concreto.
  - Las comprobaciones se repiten en cada servicio.
  - No hay IDOR: los recursos del panel son de la institución y no de cada usuario, y el acceso va por permiso. La
    consulta de PQRSD exige radicado y documento, y tiene límite de peticiones.
  - No hay escalada de privilegios: solo se asignan roles y permisos que la persona ya tiene, y nadie puede cambiar
    su propio rol.
  - No hay BaaS, así que RLS no aplica; la base usa una cuenta de aplicación sin superusuario.
- **Contraseñas y sesiones:**
  - Las contraseñas se guardan con Argon2id.
  - La cookie es `__Host-`, `HttpOnly`, `Secure` y `SameSite=Strict`, y vence por inactividad y por tiempo absoluto.
  - La sesión se regenera al iniciar sesión y el actor se revalida contra la base en cada petición.
  - El token de restablecimiento viaja en el fragmento de la URL y es de un solo uso.
- **Inyección:** todo el SQL va parametrizado (`$1…`). Las columnas de orden y agrupación salen de listas blancas y
  `ILIKE` escapa los comodines.
- **XSS:** las vistas EJS escapan con `<%= %>`. Solo el HTML enriquecido usa `<%- %>`, y se sanitiza al guardar y al
  mostrar. La CSP es estricta: `script-src 'self'`, sin `unsafe-inline` para scripts.
- **Validación:** Zod en params, query y body, con longitudes y formatos. El contrato de salida se valida en todos los
  entornos.
- **Abuso:**
  - Hay un limitador de borde antes de cualquier trabajo, con Redis opcional.
  - Los límites de login, MFA, recuperación, PQRSD, consulta y cargas se guardan en PostgreSQL. También hay bloqueo
    por cuenta.
  - La paginación es obligatoria, con un máximo de 100 por página y 10 000 páginas.
  - El JSON tiene un límite de 1 MB global y uno propio por ruta; los formularios, 20 KB.
  - Las cargas se validan por firma binaria y extensión, con tamaño máximo por tipo, número de archivos y límite de
    píxeles. Las imágenes se vuelven a codificar.
  - Contra conexiones lentas hay tiempos máximos (`headersTimeout` y `requestTimeout`).
- **Configuración:**
  - CORS solo para la API pública de lectura, con orígenes declarados, sin `*` y sin credenciales.
  - Helmet con CSP, HSTS en producción, `X-Frame-Options`/`frame-ancestors 'none'`, `nosniff` y `Referrer-Policy`.
  - Los errores al cliente solo llevan código, mensaje y ID de solicitud, nunca trazas ni SQL. La salud solo devuelve
    `{ estado }`.
  - La documentación completa de la API exige sesión del panel.

Pendiente fuera del código: ver la lista de verificación manual de la sección 6 y `DESPLIEGUE.md` (WAF o CDN, TLS
hacia PostgreSQL, gestor de secretos, ClamAV, Redis en el servidor y prueba de restauración de respaldos).
