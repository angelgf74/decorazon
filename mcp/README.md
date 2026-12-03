# Servidor MCP de Decorazon

Un servidor [MCP](https://modelcontextprotocol.io) remoto, por HTTP, con el que un agente (Claude Code, Claude Desktop, claude.ai) maneja los diseños de una cuenta de Decorazon: listarlos, crearlos, amueblarlos, revisar los avisos y compartirlos. Está publicado en `https://decorazon-mcp.angelgf.com.es/mcp` y probado a mano con Claude Code y Claude Desktop (ver «Conectar un agente»).

- **Se autentica con un token personal** (`dcz_…`) que la persona genera en Mi cuenta → Tokens de acceso. Cada petición lo trae en `Authorization: Bearer dcz_…` o, si no viene `Authorization`, en `x-api-key: dcz_…` (el token solo, sin «Bearer»); si vienen las dos, manda `Authorization`. El servidor llama a la API de Decorazon con él, así que puede lo mismo que el token y nada más.
- **No guarda nada**: ni tokens ni diseños. Cada petición crea su propio `McpServer`, con un cliente de la API ligado a su token, y lo descarta al responder. En el log escribe una línea por petición: el método, la ruta, el método MCP y la herramienta, el estado, el motivo si la rechaza (`metodo`, `host`, `origin` con el host del `Origin`, `sin-token`, `token-mal-formado`, `token-rechazado`, `api-caida`, `lote`, `limite-a-la-vez`, `limite-por-minuto`, `limite-de-proceso`) y la duración. Las rutas que no existen también dejan línea (recortada a 80 caracteres y solo con caracteres seguros); `/salud`, no. Nunca el token ni cabeceras completas.
- **Límites para no dejar a nadie sin atender** (un solo proceso, y detectar conflictos es CPU síncrona):
  - No admite lotes JSON-RPC (400, `-32600`).
  - No abre, importa, recupera ni deja un diseño de más de 100 muebles, 50 piezas de estructura, 50 aberturas o 100 vértices en la planta, ni con un id (de mueble, abertura o pieza de estructura) o un tipo de mueble de más de 100 caracteres, un mueble con alguna medida por encima del máximo de su tipo (`ver_tipo`) o una puerta o ventana de más de 2000 cm de ancho (`demasiadoGrande` en `src/diseno.ts`): ese se maneja en la web. Aun así, detectar conflictos puede llevar algo más de 1 s de CPU con un diseño hecho para eso (todo al tope y amontonado); lo medido está en el comentario de `MAXIMO_DE_ELEMENTOS`.
  - Cada respuesta lleva como mucho 50 conflictos, los errores primero; si hay más, `conflictosSinMostrar` dice cuántos quedan fuera. Una respuesta de más de 2 MB no se envía: la herramienta da un error que pide hacerlo desde la web (`src/herramientas/respuesta.ts`).
  - Cada cuenta (sumando todos sus tokens) tiene como mucho 2 peticiones a la vez (las demás esperan su turno en una cola de hasta 8, 30 s como mucho, así que las llamadas en paralelo de un agente no fallan) y 60 por minuto, y como mucho 15 s de tiempo de proceso por minuto: el trabajo síncrono que hace el servidor para ella (leer el cuerpo de la petición, detectar conflictos, validar y copiar el diseño, escribir la respuesta; `src/proceso.ts`), no la espera a la API. Una llamada puede costar algo más de 1 s, pero una cuenta no pasa de unos 15 s de proceso por minuto más lo que tenga en curso, que no se corta; al llegarle el turno, una petición de la cola también se rechaza si el tope ya está gastado. Por encima de cualquiera de los tres responde 429 con `Retry-After` (`src/limites.ts`). La cuenta se conoce por el correo que da `GET /cuentas/yo`; el limitador guarda solo su SHA-256, en memoria, y ni el uno ni el otro van al log.
- **Edita con el núcleo del editor** (`web/src/nucleo`, importado sin copiarlo): cada herramienta que cambia un diseño lo lee, aplica la operación, valida lo que se va a guardar y lo guarda con `If-Match`; ante un 412 lo vuelve a leer y repite una vez.
- Un solo endpoint, `POST /mcp` (Streamable HTTP con respuestas JSON, sin sesiones ni SSE), y `GET /salud`.

Diseño y límites conocidos: [especificación](../docs/superpowers/specs/2026-12-01-tokens-personales-y-mcp-design.md) y [plan 32](../docs/superpowers/plans/2026-12-01-32-servidor-mcp.md); los límites de carga, en su [diseño](../docs/superpowers/specs/2026-12-02-limites-del-mcp-design.md) y el [plan 33](../docs/superpowers/plans/2026-12-02-33-limites-del-mcp.md).

## Herramientas

Todas las medidas van en centímetros, con x a la derecha e y hacia abajo, y los giros en grados; cada descripción lo repite.

| Grupo | Herramientas |
|---|---|
| Cuenta | `mi_cuenta` |
| Diseños | `listar_disenos`, `leer_diseno`, `crear_diseno`, `renombrar_diseno`, `duplicar_diseno`, `borrar_diseno`, `exportar_diseno`, `importar_diseno`, `recuperar_version_anterior` |
| Compartir | `compartir_diseno`, `dejar_de_compartir` |
| Catálogo | `buscar_en_catalogo`, `ver_tipo` |
| Elementos (muebles) | `anadir_elemento`, `mover_elemento`, `editar_elemento`, `duplicar_elemento`, `voltear_elemento`, `quitar_elementos` |
| Estancia | `editar_estancia`, `editar_planta`, `anadir_abertura`, `editar_abertura`, `anadir_estructura`, `editar_estructura`, `quitar_de_estancia` |
| Avisos | `detectar_conflictos` |
| Sugerencias | `enviar_sugerencia` |

Se registran en `src/herramientas/` (`indice.ts` las junta) y `indice.test.ts` vigila la lista y las anotaciones.

## Variables de entorno

| Variable | Por defecto | Qué es |
|---|---|---|
| `PORT` | `5323` | Puerto (en el servidor lo pone `srv`) |
| `HOST` | `127.0.0.1` | Dirección en la que escucha |
| `DECORAZON_API_URL` | `https://decorazon-api.angelgf.com.es` | La API a la que llama, por su dominio público |
| `DECORAZON_WEB_URL` | `https://decorazon.angelgf.com.es` | La web, para las direcciones «abrir en la web» y los enlaces compartidos |
| `DECORAZON_MCP_HOSTS` | `decorazon-mcp.angelgf.com.es,localhost,127.0.0.1` | Valores de `Host` admitidos, separados por comas (sin puerto) |
| `DECORAZON_MCP_ORIGENES` | (vacía) | Valores de `Origin` admitidos, separados por comas (`https://claude.ai`: esquema, host y puerto). Sin `Origin`, la petición pasa; con uno que no está en la lista, 403, y el log apunta su host |

## En local

Con la API en el 5320 (`dotnet run --project src/Decorazon.Api`, ver el `README.md` de la raíz):

```bash
cd mcp
npm ci
npm run build          # deja dist/servidor.mjs, un solo fichero con todo dentro
DECORAZON_API_URL=http://localhost:5320 DECORAZON_WEB_URL=http://localhost:5321 npm start
# MCP en http://127.0.0.1:5323/mcp
```

Para ver «Cómo conectar un agente» en la web de desarrollo hay que darle la dirección: `VITE_MCP_URL=http://localhost:5323 npm run dev -- --port 5321` (en producción sale de `web/.env.production`).

## Pruebas

```bash
cd mcp
npm test               # vitest: cada herramienta por el servidor MCP real contra src/pruebas/apiSimulada.ts
npm run tipos          # tsc --noEmit, también sobre lo que importa de web/
npm run build
```

`src/pruebas/apiSimulada.ts` es la API de Decorazon en memoria y rechaza lo mismo que la real, con los mismos códigos y textos (`apiSimulada.test.ts`): si la API cambia una regla del contenido, hay que cambiarla también allí. El recorrido de extremo a extremo, con la API real y el cliente MCP oficial, va en `cd web && npm run e2e:cuentas` (arranca este servidor en el 5323).

## Conectar un agente

Hace falta un token de Mi cuenta → Tokens de acceso. Da acceso a los diseños de la cuenta: se trata como una contraseña y se revoca si se filtra. **Cambiar o restablecer la contraseña revoca todos los tokens**: hay que generar uno nuevo y volver a configurar el agente.

- **Claude Code:**

  ```bash
  claude mcp add --transport http decorazon https://decorazon-mcp.angelgf.com.es/mcp --header "Authorization: Bearer <token>"
  ```

  Después, `/mcp` dentro de Claude Code enseña si está conectado. El comando lleva el token: queda en el historial de la terminal y en la configuración de Claude Code.

- **Claude Desktop y claude.ai:** «Plugins» → «Añadir» → «Añadir conector personalizado», con la dirección `https://decorazon-mcp.angelgf.com.es/mcp`, la autenticación en «Sin inicio de sesión» («No sign in» en inglés) aunque «Iniciar sesión ahora» salga marcado como «Detectado» (el diálogo tantea la dirección, recibe 401 y lo toma por OAuth), y en «Encabezados de solicitud» `authorization` con el valor `Bearer <token>`. Los valores guardados no se vuelven a mostrar ni se pueden editar: si sale «No se pudo conectar», se quita el conector y se añade de nuevo. El nombre del encabezado se elige de una lista: si algún día `authorization` no estuviera, `x-api-key` con el token solo, sin «Bearer», que el servidor también acepta. En los planes Team y Enterprise la cabecera la pone un Owner y **todos los miembros que usan el conector entran con esa misma credencial**: con un token personal, todos entrarían en los diseños de esa persona. No se usa así.

  > **Probado el 2 dic 2026** con tokens reales en Claude Code, Claude Desktop y claude.ai. Claude Code y Claude Desktop negocian la revisión 2026-07-28 del protocolo (`server/discover` en el log); claude.ai hace `initialize` y después `server/discover`. Ninguno manda `Origin` (`DECORAZON_MCP_ORIGENES` sigue vacía) y Cloudflare no los bloquea. Al escribir la dirección en «Añadir conector personalizado», el diálogo manda un `POST /mcp` sin token (`sin-token`) y busca OAuth en `/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-protected-resource` y `/.well-known/oauth-authorization-server` (los tres 404): de ahí el «Detectado». En la prueba de Desktop llegó además, un minuto antes de conectar, un `token-mal-formado` (una cabecera con un valor que no tenía la forma del token), y Desktop dijo primero «No se pudo conectar» y al poco listó los diseños. En claude.ai, el conector añadido desde Desktop salía como «No se pudo conectar» y mandaba `token-mal-formado` mientras Desktop seguía funcionando con él; un conector nuevo añadido desde claude.ai, con su propio token, conectó a la primera. La causa no se sabe. Si falla, el log (`srv logs api` desde `mcp/`) dice el motivo: `sin-token` si no llega ni `Authorization` ni `x-api-key`; `token-mal-formado` si llega una de las dos con un valor que no es `Bearer dcz_…` (o `dcz_…` en `x-api-key`), como el hueco `<token>` sin cambiar, el token sin «Bearer» o un espacio de más tras «Bearer»; `token-rechazado` si tiene la forma pero la API no lo reconoce (revocado, caducado o anulado por un cambio de contraseña); `origin` y su host si el cliente manda un `Origin` (se admite con `DECORAZON_MCP_ORIGENES`). Si un cliente no admitiera ninguna de las dos cabeceras, la alternativa es el puente local `mcp-remote`.

La web enseña estas instrucciones en Mi cuenta («Cómo conectar un agente», en `TokensDeAcceso.tsx`) con la dirección de `VITE_MCP_URL`; con un token recién creado a la vista, el comando de Claude Code ya lo lleva puesto.

## Publicar

Es una segunda app de `srv` (skill `servidor`), `decorazon-mcp`, con su propio `mcp/srv.json`. `srv` usa el `srv.json` más cercano subiendo desde la carpeta actual: **desde `mcp/` ve `decorazon-mcp`; desde la raíz, `decorazon`** (la web y la API).

```bash
cd mcp
srv configurar              # ensayo; el alta (--publicar) la hace Angel en su terminal
srv subir                   # ensayo
srv subir --publicar
srv logs api
```

No tiene base de datos ni secretos. `srv` copia a `api/` los ficheros versionados de `mcp/` y después ejecuta el paso `desplegar/construir.mjs`, que, a partir del commit (`git archive HEAD` de `mcp/`, `web/src/nucleo` y `web/src/textos.ts`, en una carpeta temporal), hace `npm ci` y `npm run build` y deja en `api/` solo `servidor.mjs`, un `package.json` sin dependencias y su `package-lock.json`. Antes comprueba que `npm ci --omit=dev` funciona con ese par y que `node servidor.mjs` arranca y responde 200 en `/salud` (con el Node de quien publica; el servidor tiene Node 22). En el servidor, `srv` hace `npm ci --omit=dev` y arranca `node servidor.mjs` con `PORT`, `HOST=127.0.0.1` y `NODE_ENV=production`; nginx admite cuerpos de hasta 2 MB (`tamanoMaximo`, como la API), porque `importar_diseno` lleva el diseño entero, que puede pesar 1 MB. Para probar el paso sin `srv`: `SRV_PAQUETE=<carpeta temporal> node desplegar/construir.mjs` desde `mcp/`.

Tras publicar: `https://decorazon-mcp.angelgf.com.es/salud` responde `{"estado":"ok"}`.

El paquete lleva dentro el núcleo (`web/src/nucleo` y `web/src/textos.ts`) del commit con el que se compiló: tras publicar un cambio del núcleo o de sus textos en la web, se publica también esta app, y **nunca** esta con un núcleo más nuevo que el de la web publicada (podría guardar un tipo de mueble que la web no sabe pintar). `@modelcontextprotocol/server` (aquí) y `@modelcontextprotocol/client` (en `web/`, para el e2e) van a la misma versión exacta y suben juntos.
