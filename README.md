# Decorazon

Planificador de habitaciones en el navegador: dibujas la estancia con sus medidas reales, la amueblas y compruebas, antes de comprar nada, que todo cabe, que puertas y cajones se abren y que queda sitio para pasar. Gratis y sin registro.

**[decorazon.angelgf.com.es](https://decorazon.angelgf.com.es)** · [Cómo funciona](https://decorazon.angelgf.com.es/como-funciona)

![Decorazon: diseña tu habitación en 2D y 3D](web/public/imagen-redes.png)

## Qué hace

- **Estancia a medida**: dormitorio, salón, cocina, despacho o baño, rectangular o en L, en centímetros; esquinas que se arrastran, paredes que se parten, puertas, ventanas, radiadores, columnas y vigas.
- **Catálogo de casi sesenta tipos** de muebles y electrodomésticos, cada uno con sus medidas, variantes y colores, y el producto de la tienda con su precio.
- **Avisos mientras amueblas**: solapes, muebles que atraviesan la pared o no caben bajo el techo o una viga, puertas y cajones que chocan al abrirse, ventanas y radiadores tapados y pasos de menos de 60 cm.
- **Vista 3D** con texturas, luces y vista desde dentro; los muebles también se mueven ahí.
- **Guardar y compartir**: sin cuenta, en el navegador; con cuenta, hasta 100 diseños en cualquier dispositivo. Enlace de solo lectura, hoja para imprimir o PDF, y descarga del plano, la imagen 3D o el diseño.
- Funciona en el móvil (se instala como app), con teclado y lector de pantalla, y en modo oscuro.

## Llamar a la API con un token

Para que un programa tuyo maneje tus diseños sin tu contraseña, genera un token en **Mi cuenta → Tokens de acceso**: un nombre, la caducidad (30, 90 o 365 días, o sin caducidad) y tu contraseña actual. El token (`dcz_…`) se enseña una sola vez: cópialo entonces. Cada petición lo lleva en la cabecera `Authorization`:

```bash
curl -H "Authorization: Bearer dcz_TU_TOKEN" https://decorazon-api.angelgf.com.es/disenos
```

- **Puede** listar, crear, leer, guardar, duplicar y borrar tus diseños, recuperar su versión anterior, compartirlos o dejar de compartirlos, leer tu cuenta (`GET /cuentas/yo`) y enviar sugerencias.
- **No puede** cambiar la contraseña, borrar la cuenta, administrar ni crear o revocar tokens: responde 403.
- Revocado, caducado o mal copiado, responde 401. Se revoca en la misma página, y cambiar o restablecer la contraseña revoca todos los de la cuenta.

Las operaciones y sus cuerpos están en [`web/src/api/openapi.json`](web/src/api/openapi.json).

## Conectar un agente (MCP)

Con ese mismo token, un agente como Claude puede manejar tus diseños por el servidor MCP de Decorazon, en `https://decorazon-mcp.angelgf.com.es/mcp` (probado con Claude Code y Claude Desktop): listarlos y crearlos, amueblarlos con el catálogo, cambiar la estancia, revisar los avisos y compartirlos. No guarda nada: cada petición trae el token y el servidor llama a la API con él. En Claude Code (el comando lleva el token, que queda en el historial de la terminal y en la configuración de Claude Code):

```bash
claude mcp add --transport http decorazon https://decorazon-mcp.angelgf.com.es/mcp --header "Authorization: Bearer dcz_TU_TOKEN"
```

En Claude Desktop y claude.ai, «Plugins» → «Añadir» → «Añadir conector personalizado», con esa dirección, la autenticación en «Sin inicio de sesión» (aunque «Iniciar sesión ahora» diga «Detectado») y el encabezado `authorization` con el valor `Bearer dcz_TU_TOKEN`; si sale «No se pudo conectar», se quita y se vuelve a añadir. En un plan Team o Enterprise la cabecera la comparten todos los miembros, así que no se usa con un token personal. Probado en los dos. Mi cuenta enseña los mismos pasos. Las herramientas, cómo se arranca en local y cómo se publica: [`mcp/README.md`](mcp/README.md).

## Stack

| Parte | Tecnología |
|---|---|
| Web (`web/`) | React 19, TypeScript, Vite, Zustand, three.js con react-three-fiber; Vitest y Playwright |
| API (`src/`) | .NET 10, endpoints mínimos, EF Core y PostgreSQL; xUnit y Testcontainers |
| Servidor MCP (`mcp/`) | Node 22 o posterior, TypeScript, SDK de MCP; reutiliza `web/src/nucleo`; Vitest |

La API sigue una arquitectura por capas (Dominio, Aplicación, Infraestructura, Contratos, Api) y `tests/Decorazon.Arquitectura.Tests` vigila que las dependencias solo vayan en el sentido permitido. El núcleo del editor (geometría, catálogo y reglas de los avisos) es TypeScript puro en `web/src/nucleo`, sin React.

## Arrancarlo en local

Hace falta .NET 10, Node 24 y Docker.

```bash
docker compose up -d                       # PostgreSQL en el puerto 5435
cp src/Decorazon.Api/appsettings.Example.json src/Decorazon.Api/appsettings.Development.json
dotnet run --project src/Decorazon.Api     # API en http://localhost:5320 (migra sola en Development)

cd web && npm install
npm run dev -- --port 5321                 # web en http://localhost:5321
```

Sin la API la web funciona igual en modo anónimo (el diseño se guarda en el navegador); la API solo hace falta para las cuentas, los diseños guardados y los enlaces compartidos. En desarrollo los correos no se envían: el enlace aparece en el log de la API.

## Pruebas

```bash
dotnet test Decorazon.slnx                                  # con Docker (Testcontainers)
dotnet test Decorazon.slnx --filter "Categoria!=Integracion" # sin Docker
cd web && npm test                                          # unitarias de la web
cd web && npm run e2e                                       # Playwright sobre el build de producción
cd web && npm run e2e:cuentas                               # cuentas con la API real y el servidor MCP (necesita docker compose)
cd mcp && npm test                                          # el servidor MCP contra una API simulada
```

Más detalle sobre la arquitectura, las decisiones y lo que no es obvio en [`CLAUDE.md`](CLAUDE.md) y en `docs/`.

## Licencia

[MIT](LICENSE).
