# Tokens personales de acceso y servidor MCP

Fecha: 2026-12-01. Planes: [31, tokens personales](../plans/2026-12-01-31-tokens-personales.md) y [32, servidor MCP](../plans/2026-12-01-32-servidor-mcp.md).

## Para qué

Que un agente (Claude Code, Claude Desktop, claude.ai) pueda manejar Decorazon en nombre de un usuario: listar y crear diseños, amueblar una estancia, revisar los conflictos y compartir el resultado. El usuario genera un token en «Mi cuenta», lo pega en la configuración del agente y lo revoca cuando quiera.

## Decisiones de Angel (2026-12-01)

- La edición no se porta a C#: el servidor MCP, en TypeScript, reutiliza `web/src/nucleo` (lee el diseño, aplica la operación, valida y guarda con `If-Match`). La API solo gana los tokens.
- Un token personal sirve para diseños, versión anterior, enlaces compartidos, sugerencias y leer la cuenta. No sirve para cambiar la contraseña, borrar la cuenta, administración ni gestionar tokens.
- El MCP es un servicio remoto HTTP publicado en agfserver.
- Plano en imagen, imagen 3D y vista previa quedan fuera.

## Comprobado antes de diseñar (2026-12-01)

| Qué | Resultado |
|---|---|
| `srv` publica un servicio Node | Sí: `api.node` + `api.inicio` (`srv/src/config.js`, `plantillas/systemd.js`); la unidad pone `PORT`, `HOST=127.0.0.1` y `NODE_ENV`. Una app lleva **una sola** `api`: el MCP es una segunda app, con su `srv.json` en `mcp/`. El servidor tiene Node v22.22.2. |
| El núcleo se ejecuta en Node desde fuera de `web/` | Sí: empaquetado con rolldown (219 kB) y ejecutado: 59 tipos, `anadirElemento`, `anadirAbertura`, `detectarConflictos`, `serializarDocumento` y `validarDocumento`, sin `window` ni `document`. |
| Claude Code con cabecera propia | Documentado: `claude mcp add --transport http <nombre> <url> --header "Authorization: Bearer <token>"`; `.mcp.json` con `type: "http"`, `url`, `headers` y expansión `${VAR}`. |
| Claude Desktop y claude.ai con cabecera propia | La página de soporte de conectores personalizados describe cabeceras de petición fijas para tokens («including `Bearer` if it needs it»). **No probado a mano**: se prueba con el servidor publicado (plan 32, tarea 7). Si fallara, la alternativa es el puente local `mcp-remote`. |
| SDK de MCP | Leído en los tipos del paquete: `@modelcontextprotocol/server` 2.4.0 (Node ≥ 20) trae `createMcpHandler(fabrica, opciones)`, que crea un servidor por petición (sin sesiones) y admite `responseMode: 'json'`; `@modelcontextprotocol/node` 2.1.2 trae `toNodeHandler`, `hostHeaderValidation` y `originValidation`. La v1 (`@modelcontextprotocol/sdk` 1.32.2) sigue publicada. |

Lo que no encaja del todo: la especificación de MCP solo describe la autorización con OAuth 2.1; un Bearer fijo no está prohibido pero tampoco descrito. Los clientes lo admiten como cabecera configurada a mano, que es lo que usamos.

## Tokens personales

### Modelo

Tabla `tokens_personales`: `id`, `usuario_id` (FK con borrado en cascada), `nombre` (1 a 60 caracteres, sin caracteres de control), `hash_del_token` (único), `fecha_de_creacion`, `fecha_de_caducidad` (nula = no caduca), `fecha_de_ultimo_uso` (nula = sin usar) y `version_de_credenciales` (la de la cuenta al crearlo; ver «Cuándo se borran»).

- **Valor:** `dcz_` + 43 caracteres Base64url (los 32 bytes aleatorios de `IGeneradorDeTokens.GenerarToken`). El prefijo distingue un token personal de un JWT sin consultar nada y permite reconocerlo si aparece en un log o en un repositorio.
- **Se guarda solo el hash** (`IGeneradorDeTokens.Hashear`: SHA-256, como las solicitudes de contraseña). El valor se devuelve una única vez, al crearlo.
- **Caducidad:** 30, 90 o 365 días, o sin caducidad. La web propone 90.
- **Tope:** 10 por cuenta, contando los caducados.
- **Revocar es borrar la fila.** No hay estado «revocado» que consultar ni que limpiar.
- **Último uso:** se apunta como mucho una vez cada 5 minutos por token, para no escribir en cada petición.

### Cuándo se borran

- Al revocarlos el usuario.
- Al cambiar la contraseña o restablecerla por olvido: todos los de la cuenta **dejan de valer en el mismo guardado que el usuario** y se borran a continuación. Cada token guarda la versión de credenciales de la cuenta al crearlo (la misma que lleva el JWT en `ver_cred`); el cambio la sube, y un token cuya versión ya no es la de su cuenta ni autentica ni se lista. Así vale también para uno que se esté creando a la vez que el cambio y llegue a la tabla después del borrado. Quien cambia la contraseña porque sospecha de un acceso ajeno no tiene que acordarse de los tokens.
- Al borrar la cuenta (`BorradoDeCuentasEf`, que borra en orden y no se apoya en las cascadas).
- En la limpieza periódica (`LimpiezaDeCaducadosEf`): los caducados y los que hayan quedado sueltos con una versión de credenciales que ya no es la de su cuenta.

### Autenticación

Un esquema nuevo, `TokenPersonal`, junto al JWT. Un esquema selector decide por el prefijo: `Authorization: Bearer dcz_…` va al esquema de tokens y el resto al JWT de siempre. El principal lleva `sub` (el usuario), `email` y el claim `tok` (el id del token); nunca lleva `admin`. Token desconocido, caducado o mal formado: 401.

### Alcance, por lista blanca

La política **por defecto** pasa a ser «con sesión»: autenticado y **sin** el claim `tok`. Los endpoints que admiten token personal lo dicen explícitamente con la política `sesion-o-token`:

- todo el grupo `/disenos` (listar, crear, leer, actualizar, duplicar, borrar, versión anterior y recuperarla);
- enlace compartido y vista previa del dueño (`/disenos/{id}/enlace`, `/disenos/{id}/vista-previa`);
- `GET /cuentas/yo`;
- `POST /sugerencias`, que no pide autorización: con un token responde al correo de la cuenta, igual que con sesión.

Todo lo demás responde **403** con un token personal: cambiar la contraseña, borrar la cuenta, administración y los propios endpoints de tokens. Un endpoint que se añada mañana queda cerrado a los tokens mientras nadie lo abra a propósito; un test recorre todos los endpoints con autorización y falla si alguno admite token sin estar en la lista.

### Endpoints (solo con sesión)

| Método y ruta | Operación | Respuestas |
|---|---|---|
| `GET /cuentas/tokens` | `listarTokens` | 200 con id, nombre y las tres fechas; nunca el valor ni el hash |
| `POST /cuentas/tokens` | `crearToken` | 201 con el valor; 400 (contraseña incorrecta, nombre o vigencia no válidos); 409 al llegar a 10; 429 |
| `DELETE /cuentas/tokens/{id}` | `revocarToken` | 204; 404 si no existe o es de otra cuenta |

Crear pide la **contraseña actual** en el cuerpo, como borrar la cuenta: una sesión robada (el JWT vive en `localStorage`) no puede fabricarse un acceso que la sobreviva. Contraseña incorrecta es 400 y no 401, porque con un 401 la web cerraría la sesión. Crear lleva el límite `CambioDeContrasena` (verifica una contraseña); revocar, `Escrituras`.

### Web

Sección «Tokens de acceso» en Mi cuenta (`TokensDeAcceso.tsx`), entre el cambio de contraseña y los botones:

- lista con nombre, creado, caduca y último uso, y «Revocar» con confirmación;
- formulario «Generar token»: nombre, caducidad (90 días por defecto) y contraseña actual;
- al crear, el valor se enseña una sola vez en un campo de solo lectura con «Copiar» (mismo patrón que `DialogoCompartir`) y el aviso de que no se volverá a ver; desaparece al salir de la página y no se guarda en `localStorage`;
- «Cómo conectar un agente»: las instrucciones del MCP (plan 32).

La política de privacidad dice que se guardan el nombre y las fechas de los tokens, no su valor.

## Servidor MCP

### Forma

Paquete Node en `mcp/` (TypeScript), publicado como app `decorazon-mcp` en `decorazon-mcp.angelgf.com.es`. Un solo endpoint, `POST /mcp` (Streamable HTTP, respuestas JSON, sin sesiones ni SSE), más `GET /salud`.

- **Sin estado:** cada petición trae su token en `Authorization`; el servidor crea un `McpServer` para esa petición con un cliente de la API ligado a ese token y lo descarta. No guarda tokens ni diseños.
- **Autenticación:** sin cabecera, o con algo que no sea `Bearer dcz_` + 43 caracteres, responde 401 con `WWW-Authenticate: Bearer` sin llamar a la API. Con forma válida, comprueba el token con `GET /cuentas/yo` antes de atender: un token revocado falla al conectar, no en la primera herramienta.
- **Nunca escribe el token** en los logs: solo método, herramienta, estado y duración.
- **Importa `web/src/nucleo`** (y `web/src/textos.ts`, su única dependencia) y los tipos de `web/src/api/esquema.d.ts`, sin copiarlos. El build (rolldown) lo deja todo en un fichero.
- **Llama a la API por su dominio público** (`DECORAZON_API_URL`, por defecto `https://decorazon-api.angelgf.com.es`): no se acopla al puerto interno y los límites por usuario de la API valen igual.

### Edición

Cada herramienta que cambia un diseño hace lo mismo (`editar` en `mcp/src/diseno.ts`):

1. `GET /disenos/{id}` (contenido y `ETag`);
2. aplica la operación del núcleo; si devuelve `{ ok: false, motivo }`, error con ese motivo y no se guarda;
3. `validarDocumento` sobre lo que se va a guardar;
4. `PUT /disenos/{id}` con `If-Match`;
5. ante un 412, vuelve a leer y repite **una** vez (la operación se aplica sobre el documento nuevo, no se pisa nada); si vuelve a fallar, error claro;
6. responde con lo cambiado y con los conflictos que quedan (`detectarConflictos`).

`validarDocumento` no mira el catálogo, así que las herramientas comprueban antes que el tipo existe y pasan las medidas por `ajustarMedidas`; variantes, colores y materiales se aceptan solo si el tipo los ofrece.

### Herramientas

| Grupo | Herramientas |
|---|---|
| Cuenta | `mi_cuenta` |
| Diseños | `listar_disenos`, `leer_diseno`, `crear_diseno`, `renombrar_diseno`, `duplicar_diseno`, `borrar_diseno`, `exportar_diseno`, `importar_diseno`, `recuperar_version_anterior` |
| Compartir | `compartir_diseno`, `dejar_de_compartir` |
| Catálogo | `buscar_en_catalogo`, `ver_tipo` |
| Elementos | `anadir_elemento`, `mover_elemento`, `editar_elemento`, `duplicar_elemento`, `voltear_elemento`, `quitar_elementos` |
| Estancia | `editar_estancia`, `editar_planta`, `anadir_abertura`, `editar_abertura`, `anadir_estructura`, `editar_estructura`, `quitar_de_estancia` |
| Avisos | `detectar_conflictos` |
| Sugerencias | `enviar_sugerencia` |

`leer_diseno` devuelve lo que un agente necesita para colocar cosas: paredes numeradas con su longitud y sus extremos, aberturas, estructura, elementos (id, tipo, nombre, posición, giro, medidas, variantes, colores, bloqueado), conflictos y la dirección para abrirlo en la web. Las descripciones explican que todo va en centímetros, con x a la derecha e y hacia abajo, y el giro en grados.

### Instalación (lo que dirá la web)

- **Claude Code:** `claude mcp add --transport http decorazon https://decorazon-mcp.angelgf.com.es/mcp --header "Authorization: Bearer <token>"`.
- **Claude Desktop y claude.ai:** Ajustes, Conectores, «Añadir conector personalizado», con la dirección del MCP y la cabecera `Authorization` con valor `Bearer <token>`. Los pasos exactos se escriben tras probarlo con el servidor publicado.

## Límites conocidos

- **La miniatura y la imagen del enlace compartido no se rehacen** cuando edita el agente: las hace el navegador del dueño al guardar desde el editor.
- **Una pestaña con el diseño abierto no ve los cambios del agente** hasta recargar; si edita antes, salta el aviso de conflicto de siempre (412).
- **Cada operación es un guardado.** Amueblar con diez muebles son diez `PUT`; cabe de sobra en el límite de 120 escrituras por minuto. Un lote de operaciones en una sola llamada queda para después si hace falta.
- **El servidor sigue sin validar los elementos.** Quien llame a la API con un token y sin el MCP puede guardar un documento con elementos sin sentido, como ya puede con el JWT.
- **Cloudflare** está delante del dominio: si su protección frente a bots rechazara las peticiones de la nube de Anthropic, los conectores de Claude Desktop fallarían. Se ve en la prueba a mano.

## Fuera de alcance

Portar la edición o la validación de elementos a C#, imágenes del plano y de la 3D, vista previa, OAuth, publicar en npm, permisos por token (solo lectura), un lote de operaciones, y el acceso con token a contraseña, borrado de cuenta y administración.

## Pruebas

- **Dominio y aplicación:** nombre y vigencia del token, tope, contraseña incorrecta, revocación al cambiar y al restablecer la contraseña.
- **API (integración):** crear, usar, revocar y caducar (con `ApiConRelojAjustable`); cada endpoint fuera del alcance responde 403; diseño ajeno 404; la sesión JWT sigue funcionando; el token de una cuenta administradora no administra; un test recorre los endpoints y vigila la lista blanca.
- **Web:** tests de la sección de tokens y un paso en `e2e:cuentas` (crear, usar contra la API, revocar).
- **MCP:** vitest con la API simulada para cada herramienta (qué se guarda, qué se rechaza sin guardar, reintento del 412, 401 sin token) y un recorrido de extremo a extremo en `e2e:cuentas` con la API real y un token creado desde la web.
