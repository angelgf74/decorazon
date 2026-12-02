# Plan 32: Servidor MCP (M-48)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un agente (Claude Code, Claude Desktop, claude.ai) maneja Decorazon con un token personal: diseños, edición con las reglas del editor, conflictos, compartir y sugerencias.

**Índice:** fila M-48 de [`docs/mejoras.md`](../../mejoras.md). Depende del [plan 31](2026-12-01-31-tokens-personales.md): no se empieza hasta que esté en verde.

**Spec:** [`docs/superpowers/specs/2026-12-01-tokens-personales-y-mcp-design.md`](../specs/2026-12-01-tokens-personales-y-mcp-design.md), sección «Servidor MCP». Quien ejecute lee las dos.

## Diagnóstico (2026-12-01)

- La edición vive solo en el navegador. `web/src/nucleo` son funciones puras sin React ni DOM; su única salida de la carpeta es `web/src/textos.ts`. Empaquetado con rolldown desde fuera de `web/` (219 kB) se ejecuta en Node: comprobado con crear estancia, añadir mueble y puerta, conflictos, serializar y validar.
- El servidor valida solo el envoltorio del contenido, y `validarDocumento` no mira el catálogo: comprobar que el tipo existe y que las medidas caben es trabajo de las herramientas.
- `srv` publica una API Node (`api.node` + `api.inicio`; la unidad pone `PORT`, `HOST=127.0.0.1`), pero una app lleva una sola `api`: hace falta una segunda app, con `srv.json` en `mcp/`. De una API Node `srv` copia solo lo que git tiene y el servidor ejecuta `npm ci --omit=dev`; un paso propio puede sustituir `$SRV_PAQUETE/api` por lo compilado, como hace `deploy/construir-web.mjs` con la web. El servidor tiene Node v22.22.2.
- SDK, leído en sus tipos: `createMcpHandler(fabrica, opciones)` de `@modelcontextprotocol/server` 2.4.0 crea un servidor por petición (`McpRequestContext` trae `authInfo` y `requestInfo`), con `responseMode: 'json'`; `toNodeHandler`, `hostHeaderValidation` y `originValidation` vienen de `@modelcontextprotocol/node` 2.1.2.
- Claude Code admite cabecera propia (documentado). Claude Desktop y claude.ai, según su página de soporte, también; no está probado a mano y se prueba con el servidor publicado (tarea 7).

| Decisión | Opción elegida | A favor | En contra |
|---|---|---|---|
| SDK | v2 (`@modelcontextprotocol/server` 2.4.0) | Un servidor por petición sin sesiones es su modo natural; atiende también a clientes de 2025 | Más reciente que la v1; si diera guerra, la v1 1.32.2 sigue publicada |
| Empaquetado | Todo en un fichero (`servidor.mjs`) y un `package.json` sin dependencias en el paquete | El servidor no descarga nada de npm al publicar | El paso de build tiene que dejar un `package-lock.json` mínimo coherente |
| Llamadas a la API | Por el dominio público | Sin acoplarse al puerto interno | Una vuelta por Cloudflare en cada llamada |
| Token | Se comprueba en cada petición con `GET /cuentas/yo` | Un token revocado falla al conectar | Una llamada más por petición |
| 412 | Releer y repetir una vez | Dos herramientas seguidas no fallan por una carrera | Algo más de código y un test |

### Entradas que deja el plan 31 (revisión de rama, 2026-12-01)

Antes de la tarea 1, o dentro de la que toque:

- **El 403 de un token fuera de su alcance va sin cuerpo** y sin declarar en OpenAPI. El MCP es el primer programa que lo recibirá, y un 403 de Cloudflare sería otro 403 distinto. Sobrescribir `HandleForbiddenAsync` en el manejador de `src/Decorazon.Api/Autenticacion/AutenticacionConTokenPersonal.cs` para responder con `RespuestaDeMensaje`, declararlo, y que `exigir` (tarea 1) lo traduzca.
- **OpenAPI dice `bearerFormat: JWT`**, que ya no es toda la verdad.
- **`ApuntarUsoAsync` hace un viaje a la base en cada petición con token**, aunque no escriba. Con el MCP cada herramienta son dos o tres peticiones: si pesa, traer la fecha de último uso en la búsqueda y saltarse la sentencia.
- **Cada 401 y 403 con token escribe líneas `Information`** (la categoría del manejador es `Decorazon.Api…` y no la calla el filtro que sí calla al JWT). Deducido del código, sin ver en ejecución: comprobarlo y bajar el nivel si es ruido.
- **El CSS de arranque está a 13 bytes de su tope de 48 000** (`web/pruebas-build/presupuesto.test.ts`): la sección «Cómo conectar un agente» de la tarea 7 tiene que reutilizar clases existentes o habrá que decidir si se sube el tope.
- **`e2e:cuentas` ya tiene margen de inicios de sesión** (límite subido a 50 en `playwright.cuentas.config.ts`).
- Los tokens van ligados a la versión de credenciales de la cuenta: cambiar o restablecer la contraseña los deja sin valer en el acto. Las instrucciones de la tarea 7 tienen que decir que tras cambiar la contraseña hay que generar un token nuevo y volver a configurar el agente.
- Sin hacer, por si se quiere: `Cache-Control: no-store` en el 201 de `crearToken` (y en `/sesiones`), el contador de tokens en `ResultadoDeLimpieza`, y mirar si el gestor de contraseñas del navegador ofrece guardar el formulario de generar.

**Architecture:** `mcp/` es un paquete aparte (no hay workspace). `servidor.ts` monta `node:http` con `/salud` y `/mcp`; antes del SDK valida `Host`, `Origin` y el token. Cada petición crea un `McpServer` con un `Contexto` (cliente de la API ligado al token). Las herramientas son funciones delgadas sobre `editar` (`diseno.ts`), que encapsula leer, aplicar, validar, guardar y reintentar.

**Tech Stack:** Node ≥ 22, TypeScript 6, `@modelcontextprotocol/server` 2.4.0, `@modelcontextprotocol/node` 2.1.2, `zod` 4 (esquemas de entrada; ya es dependencia del SDK), `openapi-fetch` (misma versión que `web/`), rolldown y vitest. `@modelcontextprotocol/client` solo en los e2e de `web/`.

## Global Constraints

- El MCP **no guarda** tokens ni diseños y **no escribe el token** en ningún log ni mensaje de error.
- Nada de `web/src/nucleo` ni de `web/src/api/esquema.d.ts` se copia: se importa por ruta relativa. `web/src/nucleo` no se modifica en este plan.
- Unidades en cm, x a la derecha e y hacia abajo, giro en grados: lo dice la descripción de cada herramienta que lleve coordenadas.
- Una herramienta que no puede aplicar su cambio **no guarda** y responde con `isError` y un texto que el agente pueda usar para corregirse.
- Nombres de herramientas en minúsculas con guiones bajos y en español, los de la spec. Textos en español de España.
- Puerto local 5323. Variables: `PORT`, `HOST`, `DECORAZON_API_URL` (por defecto `https://decorazon-api.angelgf.com.es`), `DECORAZON_WEB_URL` (por defecto `https://decorazon.angelgf.com.es`), `DECORAZON_MCP_HOSTS` (hosts admitidos, por comas; por defecto `decorazon-mcp.angelgf.com.es,localhost,127.0.0.1`).
- Rama `feat/servidor-mcp`. Un commit por tarea, **solo con el sí de Angel**. `srv` solo en ensayo; `srv configurar --publicar` y `srv subir --publicar` no forman parte del plan.

## Review Focus

- **Tipo que no existe o medida fuera de rango:** error con los tipos parecidos o el rango admitido, sin guardar. Tests en la tarea 4.
- **Dos herramientas a la vez sobre el mismo diseño:** la segunda recibe 412, relee y aplica sobre lo nuevo. Test en la tarea 2.
- **Id de diseño que no es un GUID, o de otra cuenta:** «no existe ese diseño», sin distinguir. Test en la tarea 3.
- **Mueble colocado fuera de la estancia o sobre otro:** se guarda, como en el editor, y la respuesta trae el conflicto. Test en la tarea 4.
- **Token revocado a mitad de uso:** 401 HTTP en la siguiente petición, no un error de herramienta. Test en la tarea 1.
- **Límites de la API (100 diseños, 1 MB, 429):** el mensaje de la API llega tal cual al agente. Test en la tarea 3.

---

### Task 0: API — el 403 de un token dice por qué

Viene de «Entradas que deja el plan 31». El MCP es el primer programa que recibirá ese 403.

**Files:**
- Modify: `src/Decorazon.Api/Autenticacion/AutenticacionConTokenPersonal.cs`, `src/Decorazon.Api/Endpoints/TokensEndpoints.cs`, `src/Decorazon.Api/Endpoints/ContrasenasEndpoints.cs`, `src/Decorazon.Api/Endpoints/CuentasEndpoints.cs`, `src/Decorazon.Api/Endpoints/AdministracionEndpoints.cs` (solo si su 403 declarado no lleva ya `RespuestaDeMensaje`), `src/Decorazon.Api/TransformadoresDeOpenApi.cs` (o donde viva el esquema `Bearer`)
- Test: `tests/Decorazon.Api.Tests/AlcanceDeTokensTests.cs`, `tests/Decorazon.Api.Tests/OpenApiTests.cs`
- Generated: `web/src/api/openapi.json`, `web/src/api/esquema.d.ts`

**Interfaces:**
- Produces: con un token personal fuera de su alcance, **403 con cuerpo** `RespuestaDeMensaje` y el texto exacto «Este token no puede hacer esta operación: solo sirve para tus diseños, compartirlos, leer tu cuenta y enviar sugerencias.». El 403 de una sesión sin permiso de administración no cambia.

- [x] Tests en rojo en `AlcanceDeTokensTests`: los cinco endpoints que hoy dan 403 a un token (`POST /cuentas/contrasena`, `DELETE /cuentas/yo`, `GET`, `POST` y `DELETE` de `/cuentas/tokens`) y `GET /administracion/usuarios` con el token de una cuenta administradora responden 403 con `Content-Type` JSON y ese `mensaje`; `GET /administracion/usuarios` con la **sesión** de una cuenta que no administra sigue respondiendo como hoy.
- [x] `OpenApiTests`: esos cinco endpoints declaran el 403 con `RespuestaDeMensaje`; el esquema `Bearer` deja de decir que el formato es solo JWT (descripción: sesión JWT o token personal `dcz_…`).
- [x] Implementar: sobrescribir `HandleForbiddenAsync` en el manejador del esquema `TokenPersonal` (solo afecta a principales de token: el selector reenvía ahí las peticiones con `Bearer dcz_`), declarar los 403 y ajustar el esquema de seguridad.
- [x] Comprobar en ejecución (un test de API con un token inválido y otro fuera de alcance, mirando el log capturado, o `dotnet run` en local) con qué nivel registra el manejador cada 401 y 403. Si escribe líneas `Information` por petición, bajarlas a `Debug` con un filtro de categoría en `appsettings.json`, como el que ya calla a `Microsoft.AspNetCore`; si no, dejarlo y decirlo en el informe.
- [x] `dotnet build Decorazon.slnx -warnaserror`, `cd web && npm run api:tipos`, `dotnet test Decorazon.slnx` y `cd web && npm test` en verde.
- [x] Commit: `feat(api): el 403 de un token personal explica su alcance`.

### Task 1: Paquete, servidor HTTP y autenticación

**Files:**
- Create: `mcp/package.json`, `mcp/package-lock.json`, `mcp/tsconfig.json`, `mcp/vitest.config.ts`, `mcp/construir.mjs`, `mcp/.gitignore` (`dist/`, `node_modules/`), `mcp/src/servidor.ts`, `mcp/src/arranque.ts`, `mcp/src/api.ts`, `mcp/src/contexto.ts`, `mcp/src/herramientas/cuenta.ts`
- Test: `mcp/src/servidor.test.ts`

**Interfaces:**
- Produces:
  - `api.ts`: `type ClienteDeApi` (el de `openapi-fetch` sobre `paths` de `../../web/src/api/esquema`), `crearCliente(urlDeApi: string, token: string, fetchPropio?: typeof fetch): ClienteDeApi`, `class ErrorDeHerramienta extends Error`, `exigir<T>(respuesta): T` (lanza `ErrorDeHerramienta` con el `mensaje` de la API o uno por estado: 404 «No existe ese diseño.», 429, 5xx, red).
  - `contexto.ts`: `interface Contexto { api: ClienteDeApi; urlDeWeb: string }`.
  - `servidor.ts`: `interface Opciones { urlDeApi: string; urlDeWeb: string; hosts: string[]; fetchPropio?: typeof fetch }`, `crearServidorHttp(opciones: Opciones): http.Server`, `const FORMA_DEL_TOKEN = /^dcz_[A-Za-z0-9_-]{43}$/`.
  - `herramientas/cuenta.ts`: `registrarCuenta(servidor: McpServer, contexto: Contexto): void` con `mi_cuenta`.
  - Scripts: `npm test`, `npm run tipos` (`tsc --noEmit`), `npm run build` (deja `dist/servidor.mjs`), `npm start`.

- [x] `package.json` (`"type": "module"`, `"private": true`, `engines.node >= 22`) y `tsconfig.json` con las opciones de `web/tsconfig.app.json` que el núcleo necesita (`moduleResolution: bundler`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `strict`, `noEmit`), `types: ["node"]`, `lib: ["ES2023"]` e `include: ["src"]`. `npm run tipos` tiene que pasar importando `../../web/src/nucleo/index`.
- [x] Tests en rojo (`servidor.test.ts`, servidor en un puerto libre y la API simulada con `fetchPropio`):
  - `GET /salud` responde 200;
  - `POST /mcp` sin `Authorization`, con `Bearer abc` y con un JWT responde 401 con `WWW-Authenticate: Bearer` **sin llamar a la API**;
  - con forma válida y la API respondiendo 401 a `/cuentas/yo`, 401;
  - con token válido, `initialize` y `tools/list` responden por JSON y la lista trae `mi_cuenta`; `tools/call mi_cuenta` devuelve nombre y correo;
  - `Host` que no está en la lista, 403; cabecera `Origin` de un navegador, 403;
  - `GET /mcp`, 405; otra ruta, 404;
  - ninguna línea escrita en el log contiene el token (se captura `console`).
- [x] Implementar. `createMcpHandler(fabrica, { responseMode: 'json' })` envuelto con `toNodeHandler`; la fábrica saca el token de `ctx.authInfo` (que pone `servidor.ts` tras comprobarlo) y registra las herramientas. `arranque.ts` lee el entorno y escucha.
- [x] `construir.mjs`: rolldown con `platform: 'node'`, entrada `src/arranque.ts`, salida `dist/servidor.mjs`, todo incluido. Comprobar con `node dist/servidor.mjs` y `curl http://localhost:5323/salud`.
- [x] `npm test`, `npm run tipos` y `npm run build` en verde.
- [x] Commit: `feat(mcp): servidor HTTP con token personal`.

### Task 2: Leer, editar y guardar un diseño

**Files:**
- Create: `mcp/src/diseno.ts`, `mcp/src/resumen.ts`
- Test: `mcp/src/diseno.test.ts`, `mcp/src/resumen.test.ts`, `mcp/src/pruebas/apiSimulada.ts`

**Interfaces:**
- Consumes: `ClienteDeApi`, `exigir`, `ErrorDeHerramienta`; del núcleo, `validarDocumento`, `serializarDocumento`, `detectarConflictos`, `catalogoBase`, `nombreDeElemento`, `longitudPared`, `ResultadoEdicion`, `DocumentoDiseno`.
- Produces:
  - `interface DisenoAbierto { id: string; nombre: string; tipoEstancia: TipoEstancia; documento: DocumentoDiseno; version: string }`.
  - `abrirDiseno(api: ClienteDeApi, id: string): Promise<DisenoAbierto>`: valida lo leído con `validarDocumento`; un id que no es un GUID lanza «No existe ese diseño.» sin llamar a la API.
  - `type Cambio = (doc: DocumentoDiseno) => DocumentoDiseno | ResultadoEdicion`.
  - `editar(api: ClienteDeApi, id: string, cambio: Cambio, datos?: { nombre?: string }): Promise<DisenoAbierto>`: los seis pasos de la spec.
  - `resumenDeDiseno(abierto: DisenoAbierto, urlDeWeb: string): ResumenDeDiseno` y `resumenDeConflictos(doc): { gravedad; mensaje; ids }[]`.
  - `apiSimulada(disenos?): { fetch: typeof fetch; peticiones: Request[]; disenos: Map<…> }`: una API en memoria con `ETag`, `If-Match` y 412, para todas las tareas siguientes.

- [x] Tests en rojo de `editar`: guarda con el `If-Match` leído y con `nombre`, `tipoEstancia` y `contenido`; un cambio que devuelve `{ ok: false, motivo }` lanza ese motivo y **no hace PUT**; un documento que no valida tampoco; ante un 412 relee, aplica el cambio sobre el documento nuevo y guarda; ante dos 412 seguidos lanza «El diseño ha cambiado mientras tanto…»; un 404 lanza «No existe ese diseño.».
- [x] Tests en rojo de `resumenDeDiseno`: paredes numeradas desde 0 con longitud y extremos; aberturas y estructura con su pared; elementos con id, tipo, nombre (`nombreDeElemento`), posición, giro, medidas, variantes, colores y `bloqueado`; conflictos con su mensaje; `abrirEnLaWeb` = `<urlDeWeb>/disenos/<id>`.
- [x] Implementar.
- [x] `npm test` y `npm run tipos` en verde.
- [x] Commit: `feat(mcp): leer y editar diseños con If-Match`.

### Task 3: Diseños, compartir y sugerencias

**Files:**
- Create: `mcp/src/herramientas/disenos.ts`, `mcp/src/herramientas/compartir.ts`, `mcp/src/herramientas/sugerencias.ts`, `mcp/src/herramientas/indice.ts`
- Modify: `mcp/src/servidor.ts` (la fábrica llama a `registrarTodas`)
- Test: un `.test.ts` junto a cada fichero

**Interfaces:**
- Consumes: Task 2; del núcleo, `documentoNuevo`, `plantaDeForma`, `validarDocumento`, `serializarDocumento`.
- Produces: `registrarDisenos`, `registrarCompartir`, `registrarSugerencias` (misma firma que `registrarCuenta`) y `registrarTodas(servidor, contexto)`. Herramientas: `listar_disenos`, `leer_diseno`, `crear_diseno` (`nombre`, `tipoEstancia`, `ancho`, `largo`, `alto`, y para una L, `entranteAncho` y `entranteLargo`), `renombrar_diseno`, `duplicar_diseno`, `borrar_diseno`, `exportar_diseno` (el JSON de «Descargar diseño»), `importar_diseno` (`nombre`, `documento`), `recuperar_version_anterior`, `compartir_diseno` (devuelve `<urlDeWeb>/compartido/<enlace>`), `dejar_de_compartir`, `enviar_sugerencia` (`tipo`, `texto`).

- [x] Leer cómo arma la web estas llamadas (`web/src/disenos/servidor.ts`, y el cuerpo de `POST /sugerencias` en `esquema.d.ts`) y usar los mismos cuerpos.
- [x] Tests en rojo, con `apiSimulada` y llamando a la herramienta por el servidor MCP en memoria: cada herramienta hace la petición esperada y devuelve lo esperado; `crear_diseno` guarda lo que da `documentoNuevo`; `importar_diseno` rechaza sin guardar un documento que no valida y uno con un `tipo` que no está en `catalogoBase`; `borrar_diseno` y `leer_diseno` con un id que no es GUID responden «No existe ese diseño.»; un 409 por el tope de 100 y un 429 devuelven el mensaje de la API; `recuperar_version_anterior` manda `If-Match`; `enviar_sugerencia` manda el tipo por nombre.
- [x] Implementar. `borrar_diseno` lleva la anotación `destructiveHint`; las de solo lectura, `readOnlyHint`.
- [x] `npm test` y `npm run tipos` en verde.
- [x] Commit: `feat(mcp): herramientas de diseños, compartir y sugerencias`.

### Task 4: Catálogo y elementos

**Files:**
- Create: `mcp/src/herramientas/catalogo.ts`, `mcp/src/herramientas/elementos.ts`, `mcp/src/tipos.ts`
- Modify: `mcp/src/herramientas/indice.ts`
- Test: un `.test.ts` junto a cada fichero

**Interfaces:**
- Consumes: Task 2; del núcleo, `catalogoBase`, `catalogoDeEstancia`, `ajustarMedidas`, `sePuedeVoltear`, `anadirElemento`, `moverElemento`, `editarElemento`, `cambiarTipo`, `duplicarElemento`, `voltearElemento`, `quitarElemento`, `bloquearElemento`, `renombrarElemento`, `vincularTienda`, `desvincularTienda`.
- Produces:
  - `tipos.ts`: `tipoDelCatalogo(id: string): DefinicionTipo` (lanza `ErrorDeHerramienta` con hasta cinco ids parecidos), `fichaDeTipo(def): FichaDeTipo` (id, nombre, categoría, estancias, rangos de medidas, variantes con sus valores y etiquetas, zonas de color con sus materiales), `comprobarCambios(def, cambios): void` (variante, valor, zona de color o material que el tipo no ofrece; medida fuera de rango).
  - Herramientas: `buscar_en_catalogo` (`texto?`, `tipoEstancia?`; sin tildes ni mayúsculas), `ver_tipo` (`tipo`), `anadir_elemento` (`disenoId`, `tipo`, `x`, `y`, `rotacion?`, `medidas?`, `variantes?`, `colores?`, `nombre?`), `mover_elemento` (`disenoId`, `elementoId`, `x?`, `y?`, `rotacion?`, `conIman?` verdadero por defecto), `editar_elemento` (`medidas?`, `alturaSuelo?`, `variantes?`, `colores?`, `materiales?`, `nombre?`, `bloqueado?`, `tipo?`, `producto?` o `sinProducto?`), `duplicar_elemento`, `voltear_elemento`, `quitar_elementos` (`elementoIds`).

- [x] Leer las firmas exactas de las operaciones en `web/src/nucleo/edicion/elementos.ts` antes de escribir los tests: lo que el núcleo ya rechaza o ajusta no se duplica.
- [x] Tests en rojo:
  - `buscar_en_catalogo` encuentra «sofa» sin tilde, filtra por estancia y sin texto devuelve los de la estancia primero;
  - `anadir_elemento` con un tipo inexistente responde con parecidos y **no guarda**; con una medida fuera de rango, el rango admitido; correcto, devuelve el id nuevo y los conflictos;
  - un mueble añadido fuera de la estancia **se guarda** y la respuesta trae el conflicto `fueraDeEstancia`;
  - `mover_elemento` sobre un bloqueado responde que está bloqueado y no guarda; `rotacion` sola gira sin mover;
  - `editar_elemento` rechaza una variante, un valor, una zona de color o un material que el tipo no ofrece; `bloqueado: false` libera; `nombre: ""` quita el nombre;
  - `voltear_elemento` sobre un tipo que no se puede voltear lo dice;
  - `quitar_elementos` con un id que no existe no guarda y dice cuál;
  - varias propiedades en una sola llamada a `editar_elemento` son **un** `PUT`.
- [x] Implementar. Cada herramienta compone su `Cambio` y llama a `editar`; la respuesta es el elemento afectado (como en `resumenDeDiseno`) más `resumenDeConflictos`.
- [x] `npm test` y `npm run tipos` en verde.
- [x] Commit: `feat(mcp): catálogo y edición de elementos`.

### Task 5: Estancia, aberturas, estructura y conflictos

**Files:**
- Create: `mcp/src/herramientas/estancia.ts`, `mcp/src/herramientas/conflictos.ts`
- Modify: `mcp/src/herramientas/indice.ts`
- Test: un `.test.ts` junto a cada fichero

**Interfaces:**
- Consumes: Task 2; del núcleo, `editarEstancia`, `redimensionarRectangulo`, `cambiarLongitudPared`, `moverVertice`, `partirPared`, `quitarVertice`, `esRectangular`, `anadirAbertura`, `editarAbertura`, `anadirEstructura`, `editarEstructura`, `quitarDeEstancia`, `detectarConflictos`.
- Produces: herramientas `editar_estancia` (`alto?`, `grosorPared?`, `colorParedes?`, `colorSuelo?`, `ancho?` y `largo?` solo si la planta es rectangular), `editar_planta` (`operacion`: `cambiar_longitud` | `mover_vertice` | `partir_pared` | `quitar_vertice`, con sus parámetros), `anadir_abertura` (`tipo`: `puerta` | `ventana`, `pared`, y los campos editables opcionales), `editar_abertura`, `anadir_estructura` (`tipo`: `columna` | `viga` | `radiador`, `pared`), `editar_estructura`, `quitar_de_estancia` (`id`), `detectar_conflictos` (`disenoId`).

- [x] Leer las firmas en `web/src/nucleo/edicion/estancia.ts` y `planta.ts`. Los colores de paredes y suelo: ver cómo los cambia el editor (`web/src/editor/estado/`) y usar la misma operación.
- [x] Tests en rojo: cada herramienta guarda lo que devuelve la operación del núcleo; `{ ok: false, motivo }` llega como error con ese motivo y sin `PUT` (una puerta en una pared donde no cabe, un vértice que cruza la planta); `ancho` con una planta en L responde que no es rectangular; pared fuera de rango dice cuántas paredes hay; `anadir_abertura` con campos opcionales es **un** `PUT`; `detectar_conflictos` no guarda y devuelve los mismos mensajes que el editor.
- [x] Implementar.
- [x] `npm test` y `npm run tipos` en verde.
- [x] Commit: `feat(mcp): estancia, aberturas, estructura y conflictos`.

### Task 6: Extremo a extremo con la API real y CI

**Files:**
- Create: `web/e2e/cuentas/mcp.ts` (cliente MCP de prueba)
- Modify: `web/e2e/cuentas/cuentas.spec.ts`, `web/playwright.cuentas.config.ts`, `web/package.json` (`@modelcontextprotocol/client` en `devDependencies`), `.github/workflows/verificar.yml`, `CLAUDE.md` (puerto 5323 libre para `e2e:cuentas`)

**Interfaces:**
- Consumes: el token que el paso del plan 31 genera en Mi cuenta.
- Produces: `conectarMcp(token: string): Promise<{ llamar(nombre: string, argumentos: object): Promise<unknown>; cerrar(): Promise<void> }>`.

- [x] Tercer `webServer` en `playwright.cuentas.config.ts`: `npm --prefix ../mcp ci && npm --prefix ../mcp run build && node ../mcp/dist/servidor.mjs`, con `PORT=5323`, `DECORAZON_API_URL=http://localhost:5320`, `DECORAZON_WEB_URL=http://localhost:5322`, salud en `/salud`, `reuseExistingServer: false`.
- [x] Paso nuevo en `cuentas.spec.ts`, tras generar el token y antes de revocarlo: por MCP, `crear_diseno` (salón de 400 × 300), `anadir_elemento` (un sofá), `anadir_abertura` (una puerta) y `compartir_diseno`; después, en el navegador, Mis diseños enseña el diseño, al abrirlo el plano tiene el sofá y la puerta, y la dirección compartida carga la vista compartida. Tras revocar el token, `conectarMcp` falla con 401.
- [x] CI: job `mcp` (Node 24: `npm ci`, `npm run tipos`, `npm test`, `npm run build`) y `npm ci` de `mcp/` en el job `e2e-cuentas`.
- [x] `docker compose up -d` y `cd web && npm run e2e:cuentas` en verde; `npm run e2e` sigue en verde.
- [x] Commit: `test(e2e): recorrido por MCP con la API real`.

### Task 7: Despliegue, instrucciones y documentación

**Files:**
- Create: `mcp/srv.json`, `mcp/desplegar/construir.mjs`, `mcp/README.md`
- Modify: `web/src/cuenta/paginas/TokensDeAcceso.tsx` y su test, `web/src/textos.ts`, `web/.env.production` (`VITE_MCP_URL`), `README.md`, `CLAUDE.md`, `docs/mejoras.md`, y un test en `tests/Decorazon.Arquitectura.Tests/DespliegueTests.cs`

**Interfaces:**
- Produces:
  - `mcp/srv.json`: `{ "app": "decorazon-mcp", "api": { "node": ".", "inicio": "servidor.mjs", "dominio": "decorazon-mcp.angelgf.com.es", "salud": "/salud", "tamanoMaximo": "2m" }, "pasos": [{ "programa": "node", "argumentos": ["desplegar/construir.mjs"] }] }`.
  - `desplegar/construir.mjs`: como `deploy/construir-web.mjs`. En un temporal, `git archive HEAD mcp web/src/nucleo web/src/textos.ts web/src/api/esquema.d.ts`, `npm ci` y `npm run build` en `mcp/`, y sustituye `$SRV_PAQUETE/api` por `servidor.mjs`, un `package.json` sin dependencias y su `package-lock.json`; comprueba con `npm ci --omit=dev` en esa carpeta que el par es coherente.

- [x] Test en rojo en `DespliegueTests`: el dominio de `mcp/srv.json` es el de `VITE_MCP_URL` en `web/.env.production` y el primero de los hosts por defecto del servidor.
- [x] Tests en rojo en `TokensDeAcceso.test.tsx`: «Cómo conectar un agente» enseña el comando de Claude Code con la dirección de `VITE_MCP_URL` y, recién creado un token, con ese valor ya puesto y su botón de copiar; sin token recién creado, con el hueco `<token>`; sin `VITE_MCP_URL`, la sección no se enseña.
- [x] Implementar la sección y sus textos (`textos.cuenta.tokens.conectar`): Claude Code con `claude mcp add --transport http decorazon <url>/mcp --header "Authorization: Bearer <token>"`; Claude Desktop y claude.ai con los pasos del conector personalizado.
- [x] Ensayos, desde `mcp/` y con todo en un commit: `srv configurar` y `srv subir`. Enseñar a Angel los dos resúmenes (puerto asignado, sitio de nginx, unidad, ficheros del paquete). **No se publica.**
- [x] **Lo hace Angel:** `srv configurar --publicar` y, con su sí, `srv subir --publicar` de `decorazon-mcp`; después, publicar `decorazon` (API con la migración y web; al final sin migración: ver «Publicado y probado»). Comprobar `https://decorazon-mcp.angelgf.com.es/salud`.
- [x] **Prueba a mano con Angel**, con un token real suyo que no pasa por Claude: Claude Code (`claude mcp add …` y `/mcp`), y Claude Desktop con el conector personalizado y la cabecera `Authorization`. Apuntar los pasos exactos que funcionan y corregir las instrucciones de la web. Si Claude Desktop no admite la cabecera o Cloudflare rechaza la conexión, documentar el puente `mcp-remote` y decírselo a Angel antes de seguir.
- [x] `CLAUDE.md`: `mcp/` en «Estructura», sus comandos, el despliegue como segunda app y un punto en «Lecciones que no son obvias» (servidor por petición, token nunca en logs, `editar` y el reintento del 412, por qué las herramientas miran el catálogo, límites conocidos de la spec). `README.md` y `mcp/README.md`: qué es, cómo se arranca en local y cómo se conecta. `docs/mejoras.md`: fila M-48.
- [x] `dotnet test Decorazon.slnx --filter "Categoria!=Integracion"`, `cd web && npm test && npm run build`, `cd mcp && npm test` en verde.
- [x] Commit: `feat(mcp): despliegue con srv e instrucciones de conexión`.

## Resultado (2026-12-02)

Hecho con subagentes en la rama `feat/servidor-mcp`: tareas 0 a 7, revisión de la rama entera y una tanda de arreglos con su re-revisión. Cambios sobre lo planeado:

- **Tarea 0 añadida**: el 403 de un token fuera de su alcance lleva `mensaje` (`HandleForbiddenAsync`), para que el agente sepa por qué.
- **Cableado del SDK**: `responseMode: 'json'` solo vale para la revisión 2026-07-28 del protocolo; las peticiones de la de 2025 van por `isLegacyRequest` a un transporte sin sesión con `enableJsonResponse`. `subscriptions/listen` se rechaza en las dos ramas (abría un SSE compartido entre tokens).
- **La ruta se saca sin `new URL`**: `GET //a:99999/` lanzaba sin autenticar y tumbaba el proceso.
- **`editar` no guarda si nada cambia** (`cambiado: false`), y `apiSimulada` rechaza lo mismo que la API real.
- **Escrituras de resultado incierto**: las altas mandan un id propio y reintentan una vez; sin respuesta, un 5xx o un 429 tras el reintento dan «no se sabe si se ha hecho» (con el id cuando lo hay). Un 4xx sigue siendo un fallo limpio.
- **Protección del proceso único**: los lotes JSON-RPC se rechazan (400, `-32600`) y un diseño de más de 1 500 elementos no se abre ni se importa.
- **Diagnóstico para la primera prueba**: motivo fijo en el log de cada rechazo, línea para 404 y 405, `DECORAZON_MCP_ORIGENES` con el host del `Origin` rechazado en el log, y el token también en `x-api-key` si falta `Authorization`.
- **`editar_elemento`** devuelve `antes` (con `nombrePropio`) y la descripción dice cómo deshacer de verdad.
- **`srv`**: el ensayo de `srv configurar` desde `mcp/` salió bien (app nueva, puerto 54006, unidad con `PORT`/`HOST`, nginx con 2 MB); el ensayo de `srv subir` necesita antes el alta (`srv configurar --publicar`).
- **Node 22**: el CI del MCP corre con 22 y 24; en local, 437 tests con Node 22.23.5 (el servidor tiene 22.22.2).

Queda abierto, apuntado por la re-revisión: con 1 500 muebles superpuestos cada llamada cuesta unos 9 s de CPU, y el MCP no limita las peticiones simultáneas de un token (lo cerraría un tope de conflictos o un límite por token); `hostDelOrigen` no tapa etiquetas largas como hace la ruta del log; `recuperar_version_anterior` no aplica el tope de 1 500 a lo que recupera; `x-api-key` solo se prueba en la rama de 2025.

### Publicado y probado (2 dic 2026)

- PR #93 fusionado en `main` (0efd29a). `decorazon-mcp` publicado desde `mcp/` (release `20261202-145804-0efd29a`, salud 200 con Node 22) y después `decorazon` desde la raíz (release `20261202-155601-0efd29a`: web con «Cómo conectar un agente» y API con el 403 explicado; ninguna migración). La regla de `CLAUDE.md` pide primero la web; se hizo al revés, sin efecto: entre las dos releases de la web no cambió `web/src/nucleo` y de `textos.ts` solo los textos de tokens y privacidad.
- Por fuera: `/salud` 200, `GET /mcp` 405, `POST /mcp` sin token 401 con `WWW-Authenticate: Bearer`, y con un token mal formado 401.
- **Claude Code**, con el comando de Mi cuenta: `/mcp` lo da por conectado con 29 herramientas, negocia la revisión 2026-07-28 (`server/discover`) y Angel le dio órdenes propias; el diseño se ve bien en la web.
- **Claude Desktop**, con un conector personalizado, «No sign in» y `Authorization: Bearer dcz_…`: funciona, también por la revisión 2026-07-28. Antes de conectar, el log (hora del servidor) enseña a las 16:50 un `POST /mcp` sin token (`sin-token`) y la búsqueda de OAuth en tres rutas `/.well-known/oauth-…` (404), a las 16:52:20 un `token-mal-formado` y a las 16:53 la conexión; Claude Desktop dijo primero «No se pudo conectar» y al poco listó los diseños. Angel puso `Authorization: Bearer` y no recuerda un segundo intento. La de las 16:50 llegó sin `Authorization` ni `x-api-key`; la de las 16:52:20 sí llevaba una de las dos, con un valor que no tenía la forma del token (el hueco `<token>`, el token sin «Bearer», un espacio de más…). La primera es el tanteo del diálogo al escribir la dirección (se repitió en claude.ai a las 20:29); qué valor llevaba la segunda no se sabe. No manda `Origin` y Cloudflare no bloquea sus peticiones (de dónde salen no se ha comprobado).
- **claude.ai**: el conector añadido desde Desktop salía como «No se pudo conectar» y mandaba `token-mal-formado` (15 peticiones entre las 20:01 y las 20:04 y otra a las 20:28) mientras Desktop seguía funcionando con él; su menú solo ofrece «Quitar». Un conector nuevo, `decorazon-web`, con su propio token, conectó a las 20:32 (`initialize`, `server/discover`, `tools/list`) y `listar_disenos` dio 200. Al escribir la dirección en el diálogo, a las 20:29, llegó el mismo `sin-token` con la búsqueda de OAuth que en Desktop a las 16:50: es el tanteo del diálogo, y por eso marca «Detectado» en «Iniciar sesión ahora». La causa del conector viejo no se sabe.
- No se ha comprobado en producción el 403 con `mensaje` de un token fuera de su alcance (lo cubren los tests de la API).
- Las instrucciones de la web pasan a pasos con los nombres de la interfaz de Claude en español («Plugins», «Sin inicio de sesión», «Encabezados de solicitud», `authorization`), avisan del «Detectado» y dicen qué hacer con «No se pudo conectar»; la alternativa `x-api-key` queda solo en `mcp/README.md`.
