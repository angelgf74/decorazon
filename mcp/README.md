# Servidor MCP de Decorazon

Un servidor [MCP](https://modelcontextprotocol.io) remoto, por HTTP, con el que un agente (Claude Code, Claude Desktop, claude.ai) maneja los diseños de una cuenta de Decorazon: listarlos, crearlos, amueblarlos, revisar los avisos y compartirlos. Se publica en `https://decorazon-mcp.angelgf.com.es/mcp`.

- **Se autentica con un token personal** (`dcz_…`) que la persona genera en Mi cuenta → Tokens de acceso. Cada petición lo trae en `Authorization: Bearer dcz_…`; el servidor llama a la API de Decorazon con él, así que puede lo mismo que el token y nada más.
- **No guarda nada**: ni tokens ni diseños. Cada petición crea su propio `McpServer`, con un cliente de la API ligado a su token, y lo descarta al responder. En el log solo escribe el método, la herramienta, el estado y la duración; nunca el token.
- **Edita con el núcleo del editor** (`web/src/nucleo`, importado sin copiarlo): cada herramienta que cambia un diseño lo lee, aplica la operación, valida lo que se va a guardar y lo guarda con `If-Match`; ante un 412 lo vuelve a leer y repite una vez.
- Un solo endpoint, `POST /mcp` (Streamable HTTP con respuestas JSON, sin sesiones ni SSE), y `GET /salud`.

Diseño y límites conocidos: [especificación](../docs/superpowers/specs/2026-12-01-tokens-personales-y-mcp-design.md) y [plan 32](../docs/superpowers/plans/2026-12-01-32-servidor-mcp.md).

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

  Después, `/mcp` dentro de Claude Code enseña si está conectado.

- **Claude Desktop y claude.ai:** un conector personalizado con la dirección `https://decorazon-mcp.angelgf.com.es/mcp` y la cabecera de petición `Authorization` con el valor `Bearer <token>`.

  > **Pendiente de probar con el servidor publicado.** Está escrito a partir de la página de soporte de los conectores personalizados, no comprobado a mano. Si el cliente no admite la cabecera, o Cloudflare rechaza las peticiones que llegan desde la nube de Anthropic, la alternativa es el puente local `mcp-remote`. Tras probarlo hay que corregir aquí y en la web (`textos.cuenta.tokens.conectar`).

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
