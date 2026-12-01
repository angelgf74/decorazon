# Plan 31: Tokens personales de acceso (M-47)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El usuario genera en «Mi cuenta» tokens con los que un programa llama a la API en su nombre, con alcance limitado, caducidad y revocación.

**Índice:** fila M-47 de [`docs/mejoras.md`](../../mejoras.md), sección «Cuentas y diseños». Es la primera mitad de la petición «API con token y MCP»; la segunda es el [plan 32](2026-12-01-32-servidor-mcp.md), que depende de este.

**Spec:** [`docs/superpowers/specs/2026-12-01-tokens-personales-y-mcp-design.md`](../specs/2026-12-01-tokens-personales-y-mcp-design.md), sección «Tokens personales». Quien ejecute lee las dos.

## Diagnóstico (2026-12-01)

- La API ya ofrece por HTTP todo lo de cuenta, diseños, versión anterior, compartir y sugerencias (26 operaciones), con JWT de 7 días. `OnTokenValidated` (`src/Decorazon.Api/Program.cs:128-158`) compara `ver_cred` con la base en cada petición.
- No hay nada de tokens personales. El esquema por defecto es `JwtBearerDefaults.AuthenticationScheme`, no hay política por defecto propia y todos los endpoints usan `.RequireAuthorization()` a secas: cualquier credencial nueva que autentique valdría en **todas** las rutas. Limitar el alcance exige cambiar la política por defecto.
- Las piezas para imitar existen: `SolicitudDeContrasena` guarda solo el hash de su token (`IGeneradorDeTokens.Hashear`, SHA-256 sobre 32 bytes aleatorios), `NombreDeUsuario` rechaza caracteres de control, los repositorios guardan ellos y devuelven `false` ante 23505/23503.
- `BorradoDeCuentasEf` borra tabla a tabla y avisa en un comentario de que una tabla nueva tiene que entrar ahí. `FabricaDeContextoEnTiempoDeDisenoTests` falla si hay un cambio de modelo sin migración. `OpenApiTests` lleva listas cerradas de rutas y de `operationId`.
- `Usuario.InvalidarSesiones()` existe y nadie lo llama: no se toca.

| Decisión | Opción elegida | A favor | En contra |
|---|---|---|---|
| Alcance | Lista blanca: la política por defecto excluye los tokens y los endpoints admitidos llevan `sesion-o-token` | Un endpoint futuro nace cerrado a los tokens | Hay que tocar los grupos admitidos y un test vigila la lista |
| Crear un token | Pide la contraseña actual | Una sesión robada no se fabrica un acceso duradero | Un campo más en el formulario |
| Revocar | Borra la fila | Nada que consultar ni limpiar | No queda historial de tokens revocados |
| Cambiar o restablecer la contraseña | Borra todos los tokens | Coherente con «cambiar la contraseña invalida el token» | Hay que volver a configurar los agentes |
| Caducidad | 30, 90, 365 días o sin caducidad; 90 por defecto en la web | Un agente de uso continuo no se corta cada trimestre si el usuario lo decide | Permite tokens eternos |

**Architecture:** Agregado nuevo `TokenPersonal` en las cuatro capas. En la API, un `AuthenticationHandler` propio y un esquema selector que reparte por el prefijo `dcz_`; la política por defecto pasa a exigir sesión (sin claim `tok`) y los endpoints del alcance llevan la política `sesion-o-token`. En la web, un componente `TokensDeAcceso` dentro de Mi cuenta.

**Tech Stack:** .NET 10, minimal APIs, EF Core + PostgreSQL, xUnit + Testcontainers; React 19 + TypeScript 6, openapi-fetch, vitest + Testing Library, Playwright. Sin dependencias nuevas.

## Global Constraints

- Valor del token: `dcz_` + `IGeneradorDeTokens.GenerarToken()` (43 caracteres Base64url). Se guarda solo `IGeneradorDeTokens.Hashear(valor)`.
- Nombre: de 1 a 60 caracteres tras recortar, sin caracteres de control. Vigencias admitidas: 30, 90, 365 días o `null` (sin caducidad). Tope: 10 por cuenta.
- La identidad sale del token, nunca del cuerpo. Diseño ajeno o inexistente: 404. Token personal fuera de su alcance: 403. Token desconocido, caducado o mal formado: 401.
- Errores con `RespuestaDeMensaje`, textos en español de España. Contraseña incorrecta al crear: **400**, no 401.
- Las flechas entre capas son las de `CLAUDE.md`; Aplicacion e Infraestructura referencian solo Dominio. Si falla `Decorazon.Arquitectura.Tests`, se corrige la dependencia.
- Tras tocar un contrato: `dotnet build Decorazon.slnx -warnaserror` y `cd web && npm run api:tipos`. `openapi.json` y `esquema.d.ts` no se editan a mano.
- Tests de integración con `[Trait("Categoria","Integracion")]`. Dobles a mano, sin librería de mocks.
- Rama `feat/tokens-personales`. Un commit por tarea, **solo con el sí de Angel**; sin push ni publicación.

## Review Focus

- **Endpoint nuevo sin política explícita:** tiene que quedar cerrado a los tokens. Test en la tarea 4 que recorre los endpoints.
- **Restablecer la contraseña por olvido** (no solo cambiarla) también borra los tokens. Test en la tarea 2.
- **Token pegado con espacios o saltos de línea** alrededor: la web lo copia limpio; la API responde 401 sin excepción. Test en la tarea 4.
- **Token usado en el instante en que caduca:** vigente mientras `ahora < FechaDeCaducidad`; en el instante exacto ya no. Tests en las tareas 1 y 4.
- **Contraseña incorrecta al crear:** 400 y la sesión de la web sigue abierta. Tests en las tareas 4 y 5.
- **Dos creaciones a la vez con 9 tokens:** puede quedar en 11. Se acepta (el tope es de higiene, no de seguridad) y se deja escrito en el repositorio; sin test.

---

### Task 1: Dominio

**Files:**
- Create: `src/Decorazon.Dominio/Usuarios/NombreDeToken.cs`, `src/Decorazon.Dominio/Usuarios/TokenPersonal.cs`
- Test: `tests/Decorazon.Dominio.Tests/Usuarios/NombreDeTokenTests.cs`, `tests/Decorazon.Dominio.Tests/Usuarios/TokenPersonalTests.cs`

**Interfaces:**
- Produces:
  - `NombreDeToken`: `const int LongitudMaxima = 60`, `string Valor`, `static bool TryCrear(string?, out NombreDeToken)`, `static NombreDeToken Crear(string)`; igualdad por valor, mismo molde que `NombreDeUsuario`.
  - `TokenPersonal`: `const string Prefijo = "dcz_"`, `const int MaximoPorUsuario = 10`, `static bool EsVigenciaAdmitida(int? dias)`, `static TokenPersonal Crear(Guid usuarioId, NombreDeToken nombre, string hashDelToken, DateTimeOffset ahora, int? diasDeVigencia)`, `bool EstaVigente(DateTimeOffset ahora)`; propiedades `Id`, `UsuarioId`, `Nombre`, `HashDelToken`, `FechaDeCreacion`, `FechaDeCaducidad` (`DateTimeOffset?`), `FechaDeUltimoUso` (`DateTimeOffset?`), con `private set` y constructor privado sin parámetros para EF.

- [x] Tests en rojo de `NombreDeToken`: recorta y colapsa espacios; rechaza vacío, solo espacios, 61 caracteres y un carácter de control (la cadena con `\u0000` se arma dentro del test); acepta 60.
- [x] Tests en rojo de `TokenPersonal`: `Crear` con 90 días pone `FechaDeCaducidad = ahora + 90 días`; con `null`, nula; con 7 días lanza `ArgumentException`; hash vacío lanza; `EstaVigente` es verdadero un tic antes de caducar y falso en el instante exacto; sin caducidad siempre vigente; `EsVigenciaAdmitida` acepta 30, 90, 365 y `null`.
- [x] Implementar las dos clases.
- [x] `dotnet test tests/Decorazon.Dominio.Tests` en verde.
- [x] Commit: `feat(dominio): token personal de acceso`.

### Task 2: Aplicación

**Files:**
- Create: `src/Decorazon.Dominio/Puertos/IRepositorioDeTokensPersonales.cs`, `src/Decorazon.Aplicacion/Tokens/GestionDeTokens.cs`, `src/Decorazon.Aplicacion/Tokens/AccesoConTokenPersonal.cs`
- Modify: `src/Decorazon.Aplicacion/Contrasenas/CambiarContrasena.cs`, `src/Decorazon.Aplicacion/Contrasenas/RestablecerContrasena.cs`, `src/Decorazon.Aplicacion/InyeccionDeDependencias.cs`
- Test: `tests/Decorazon.Aplicacion.Tests/Tokens/GestionDeTokensTests.cs`, `tests/Decorazon.Aplicacion.Tests/Tokens/AccesoConTokenPersonalTests.cs`, `tests/Decorazon.Aplicacion.Tests/Dobles/DoblesDeTokens.cs`, y los tests existentes de cambiar y restablecer contraseña

**Interfaces:**
- Consumes: Task 1; `IRepositorioDeUsuarios.BuscarPorIdAsync`, `IHasheadorDeContrasenas.Verificar`, `IGeneradorDeTokens`, `IReloj`.
- Produces:
  - `record AccesoConToken(Guid TokenId, Guid UsuarioId, string Correo)` (en el fichero del puerto).
  - `IRepositorioDeTokensPersonales`:
    - `Task<IReadOnlyList<TokenPersonal>> ListarPorUsuarioAsync(Guid usuarioId, CancellationToken)`: del más nuevo al más viejo.
    - `Task<bool> AnadirAsync(TokenPersonal token, CancellationToken)`: guarda; `false` si la cuenta ya no existe o el hash se repite.
    - `Task<bool> BorrarAsync(Guid usuarioId, Guid id, CancellationToken)`: guarda; `false` si no existe o es de otra cuenta.
    - `Task QuitarTodosDeUsuarioAsync(Guid usuarioId, CancellationToken)`: **solo seguimiento**; lo confirma el `ActualizarAsync` del usuario.
    - `Task<AccesoConToken?> BuscarVigentePorHashAsync(string hash, DateTimeOffset ahora, CancellationToken)`.
    - `Task ApuntarUsoAsync(Guid tokenId, DateTimeOffset ahora, CancellationToken)`: no escribe si el último uso tiene menos de 5 minutos.
  - `enum EstadoDeCrearToken { Creado, ContrasenaIncorrecta, NombreNoValido, VigenciaNoValida, LimiteAlcanzado }` y `record ResultadoDeCrearToken(EstadoDeCrearToken Estado, TokenPersonal? Token = null, string? Valor = null)`.
  - `GestionDeTokens`: `ListarAsync(Guid usuarioId, ct)`, `CrearAsync(Guid usuarioId, string contrasena, string nombre, int? diasDeVigencia, ct)`, `Task<bool> RevocarAsync(Guid usuarioId, Guid id, ct)`.
  - `AccesoConTokenPersonal`: `Task<AccesoConToken?> AutenticarAsync(string valor, ct)`.

- [x] Dobles: `RepositorioDeTokensPersonalesEnMemoria` (con la regla de los 5 minutos y contador de escrituras de uso).
- [x] Tests en rojo de `GestionDeTokens`: crea y devuelve un valor que empieza por `dcz_` y cuyo hash es el guardado; contraseña incorrecta no crea nada; cuenta inexistente es `ContrasenaIncorrecta`; nombre vacío y vigencia de 7 días; con 10 tokens, `LimiteAlcanzado`; el orden de comprobación es contraseña, nombre, vigencia, tope; `RevocarAsync` de otra cuenta es `false`.
- [x] Tests en rojo de `AccesoConTokenPersonal`: valor sin prefijo devuelve `null` **sin consultar el repositorio**; desconocido y caducado, `null`; vigente devuelve el acceso y apunta el uso; dos usos seguidos escriben una sola vez.
- [x] Tests en rojo en los de `CambiarContrasena` y `RestablecerContrasena`: tras el cambio correcto la cuenta se queda sin tokens; con la contraseña actual incorrecta los conserva.
- [x] Implementar. `CrearAsync` arma el valor como `TokenPersonal.Prefijo + generador.GenerarToken()`. En los dos casos de uso de contraseña, `QuitarTodosDeUsuarioAsync` va antes de `usuarios.ActualizarAsync`, junto a la invalidación de solicitudes. Registrar las dos clases en `AddAplicacion`.
- [x] `dotnet test tests/Decorazon.Aplicacion.Tests` en verde.
- [x] Commit: `feat(aplicacion): gestión y acceso con tokens personales`.

### Task 3: Infraestructura

**Files:**
- Create: `src/Decorazon.Infraestructura/Persistencia/Configuraciones/ConfiguracionDeTokenPersonal.cs`, `src/Decorazon.Infraestructura/Persistencia/Repositorios/RepositorioDeTokensPersonalesEf.cs` (en la carpeta donde vivan los demás repositorios), migración `TokensPersonales`
- Modify: `DecorazonDbContext.cs` (`DbSet<TokenPersonal> TokensPersonales`), `BorradoDeCuentasEf.cs`, `LimpiezaDeCaducadosEf.cs`, `src/Decorazon.Infraestructura/InyeccionDeDependencias.cs`
- Test: `tests/Decorazon.Infraestructura.Tests/RepositorioDeTokensPersonalesEfTests.cs` y los tests existentes de borrado de cuenta y de limpieza

**Interfaces:**
- Consumes: el puerto de la Task 2.
- Produces: tabla `tokens_personales` (`id`, `usuario_id`, `nombre` de 60, `hash_del_token` de 64, `fecha_de_creacion`, `fecha_de_caducidad`, `fecha_de_ultimo_uso`); índices `ix_tokens_personales_hash_del_token` (único) e `ix_tokens_personales_usuario`; FK a `usuarios` con borrado en cascada.

- [x] Tests de integración en rojo: añadir y listar por orden; hash repetido devuelve `false`; añadir a una cuenta borrada devuelve `false`; `BorrarAsync` de otra cuenta devuelve `false` y no borra; `BuscarVigentePorHashAsync` devuelve el correo de la cuenta, y `null` para un caducado; `ApuntarUsoAsync` escribe la primera vez y no la segunda dentro de 5 minutos; `QuitarTodosDeUsuarioAsync` no borra hasta que se guarda el contexto.
- [x] Tests en rojo: borrar la cuenta borra sus tokens; la limpieza borra los caducados antes del límite y conserva los vigentes y los que no caducan.
- [x] Implementar configuración (mismo molde que `ConfiguracionDeSolicitudDeContrasena`, con `HasConversion` para el nombre), repositorio (`ExecuteUpdateAsync` condicionado para el uso; traducir 23505 y 23503 a `false` como `RepositorioDeUsuariosEf`), `BorradoDeCuentasEf` (antes de `Usuarios`), limpieza y registro en `AddInfraestructura`.
- [x] Migración: `dotnet ef migrations add TokensPersonales -p src/Decorazon.Infraestructura -s src/Decorazon.Api`. Revisar que solo crea la tabla y sus índices.
- [x] `dotnet test tests/Decorazon.Infraestructura.Tests` y `FabricaDeContextoEnTiempoDeDisenoTests` en verde.
- [x] Commit: `feat(infraestructura): tabla y repositorio de tokens personales`.

### Task 4: API

**Files:**
- Create: `src/Decorazon.Api/Autenticacion/AutenticacionConTokenPersonal.cs`, `src/Decorazon.Api/Endpoints/TokensEndpoints.cs`, `src/Decorazon.Contratos/ContratosDeTokens.cs`
- Modify: `src/Decorazon.Api/Program.cs` (autenticación, autorización, mapeo), `Endpoints/Politicas.cs`, `Endpoints/DisenosEndpoints.cs`, `Endpoints/CompartirEndpoints.cs`, `Endpoints/CuentasEndpoints.cs`, `src/Decorazon.Infraestructura/Seguridad/ClaimsPropios.cs`
- Test: `tests/Decorazon.Api.Tests/TokensPersonalesTests.cs`, `tests/Decorazon.Api.Tests/AlcanceDeTokensTests.cs`, `OpenApiTests.cs`, `CuentasDePrueba.cs` (ayuda `CrearTokenAsync`)
- Generated: `web/src/api/openapi.json`, `web/src/api/esquema.d.ts`

**Interfaces:**
- Consumes: `GestionDeTokens`, `AccesoConTokenPersonal`.
- Produces:
  - `ClaimsPropios.TokenPersonal = "tok"`.
  - Esquemas: `EsquemasDeAutenticacion.TokenPersonal = "TokenPersonal"` y `EsquemasDeAutenticacion.Selector = "SesionOToken"` (el nuevo esquema por defecto; reenvía a `TokenPersonal` si la cabecera empieza por `Bearer dcz_`, y si no a `JwtBearerDefaults.AuthenticationScheme`).
  - Políticas: la política por defecto exige usuario autenticado **sin** claim `tok`; `Politicas.SesionOToken = "sesion-o-token"` exige solo usuario autenticado; `Politicas.Administrador` añade «sin claim `tok`».
  - Contratos: `PeticionDeToken { Nombre, DiasDeVigencia (int?), Contrasena }`, `RespuestaDeToken(Id, Nombre, FechaDeCreacion, FechaDeCaducidad, FechaDeUltimoUso)`, `RespuestaDeTokenCreado(Id, Nombre, Token, FechaDeCaducidad)`.
  - Endpoints, grupo `/cuentas/tokens` con la política por defecto: `GET` `listarTokens`; `POST` `crearToken` (201; 400; 401; 409; 429 con `LimitesDePeticiones.CambioDeContrasena`); `DELETE /{id:guid}` `revocarToken` (204; 404; 429 con `Escrituras`).
  - `CuentasDePrueba.CrearTokenAsync(HttpClient conSesion, int? dias = 90) → string`.

- [x] Tests de integración en rojo, `TokensPersonalesTests`:
  - crear devuelve 201 con un valor `dcz_…` que no aparece en el listado; el listado trae nombre y fechas;
  - con el token: `GET /disenos` 200, crear, leer, actualizar con `If-Match`, duplicar y borrar un diseño; compartir y dejar de compartir; `GET /cuentas/yo` con `esAdministrador` falso;
  - `POST /sugerencias` con el token llega al espía con el correo de la cuenta;
  - el diseño de otra cuenta responde 404;
  - revocado, 401; caducado, 401 (`ApiConRelojAjustable`, adelantando 90 días); `Bearer dcz_basura`, `Bearer dcz_` y el valor con un espacio o un salto de línea al final, 401;
  - contraseña incorrecta al crear, 400 y la sesión sigue valiendo; nombre vacío y `diasDeVigencia: 7`, 400; el undécimo, 409;
  - cambiar la contraseña deja el token en 401;
  - revocar el token de otra cuenta, 404;
  - la sesión JWT sigue funcionando en todo lo anterior y `fechaDeUltimoUso` deja de ser nula tras el primer uso.
- [x] Tests en rojo, `AlcanceDeTokensTests`:
  - con un token: `POST /cuentas/contrasena`, `DELETE /cuentas/yo`, `GET`, `POST` y `DELETE` de `/cuentas/tokens` responden 403;
  - con el token de una cuenta administradora (`ApiConAdministradorFixture`), `GET /administracion/usuarios` responde 403;
  - **lista blanca:** el test recorre `EndpointDataSource`, toma los endpoints con `IAuthorizeData` cuya política es `sesion-o-token` y compara sus `operationId` con una lista fija (los ocho de `/disenos`, los dos de enlace, los dos de vista previa y `obtenerMiCuenta`); cualquier otro endpoint con autorización tiene que llevar la política por defecto o `administrador`.
- [x] `OpenApiTests`: añadir las tres rutas a la lista de rutas con Bearer, los tres `operationId` y los 400 y 429 nuevos.
- [x] Implementar el `AuthenticationHandler` (sin cabecera o sin prefijo: `NoResult`; `AccesoConTokenPersonal` devuelve `null`: `Fail`; si no, principal con `sub`, `email` y `tok`), el esquema selector, las políticas, los endpoints y `.RequireAuthorization(Politicas.SesionOToken)` en los grupos del alcance. En `/cuentas/yo`, la política va en el `MapGet`, no en el grupo: el `DELETE` se queda con la de por defecto.
- [x] `dotnet build Decorazon.slnx -warnaserror` y `cd web && npm run api:tipos`.
- [x] `dotnet test Decorazon.slnx` en verde, incluidos arquitectura y OpenAPI.
- [x] Commit: `feat(api): tokens personales con alcance limitado`.

### Task 5: Web

**Files:**
- Create: `web/src/cuenta/paginas/TokensDeAcceso.tsx`, `web/src/cuenta/paginas/TokensDeAcceso.test.tsx`
- Modify: `web/src/cuenta/paginas/MiCuenta.tsx` (monta la sección entre el formulario de contraseña y los botones), `web/src/cuenta/cuenta.css`, `web/src/textos.ts` (`textos.cuenta.tokens` y `textos.privacidad`), `web/src/cuenta/paginas/MiCuenta.test.tsx` (su `fetch` simulado responde al listado)

**Interfaces:**
- Consumes: `api`, `exigir`, `mensajeDeError`, `Confirmar`; rutas `/cuentas/tokens` del esquema generado.
- Produces: `export function TokensDeAcceso(): JSX.Element`, sin props; `textos.cuenta.tokens`.

- [x] Antes de escribir marcado o CSS, consultar la skill `modern-web-guidance` (formularios, portapapeles).
- [x] Tests en rojo (jsdom, `fetch` simulado como en `MiCuenta.test.tsx`):
  - lista los tokens con nombre, «Caduca el …» o «No caduca», y «Sin usar» si no hay último uso; sin tokens, un texto que lo dice;
  - generar manda `nombre`, `diasDeVigencia` 90 por defecto y `contrasena`; «Sin caducidad» manda `null`;
  - tras crear, el valor aparece en un campo de solo lectura con el aviso de que no se volverá a ver, y «Copiar» llama a `navigator.clipboard.writeText` con el valor exacto; si el portapapeles falla, el campo queda seleccionado;
  - el campo de contraseña se vacía tras crear y el valor no se escribe en `localStorage`;
  - un 400 enseña el mensaje del servidor en `role="alert"` y la sesión sigue; un 409 enseña el del tope;
  - «Revocar» pide confirmación con el nombre del token, llama a `DELETE` y lo quita de la lista.
- [x] Implementar. Fechas con `Intl.DateTimeFormat('es-ES')`. El aviso tras crear se anuncia con `role="status"`.
- [x] Privacidad: `textos.privacidad` dice que de cada token se guardan el nombre y las fechas, no el valor, y que se borran con la cuenta.
- [x] `cd web && npm test && npm run lint && npm run build` en verde; `pruebas-build/presupuesto.test.ts` sigue dentro del tope.
- [x] Commit: `feat(web): tokens de acceso en Mi cuenta`.

### Task 6: Extremo a extremo y documentación

**Files:**
- Modify: `web/e2e/cuentas/cuentas.spec.ts`, `CLAUDE.md`, `README.md`, `docs/mejoras.md`

- [x] Paso nuevo en `cuentas.spec.ts`, antes del que borra la cuenta: en Mi cuenta genera un token, lee el valor del campo, comprueba con `request.get('http://localhost:5320/disenos', { headers })` que responde 200 y que `POST /cuentas/contrasena` con el token responde 403; revoca el token desde la página y el mismo `GET` responde 401.
- [x] `docker compose up -d` y `cd web && npm run e2e:cuentas` en verde.
- [x] `CLAUDE.md`: en «Reglas globales», el alcance de un token personal; en «Lecciones que no son obvias», un punto con el prefijo, la lista blanca y su test, el 400 al crear, la regla de los 5 minutos y qué borra los tokens. `README.md`: cómo llamar a la API con un token. `docs/mejoras.md`: fila M-47.
- [x] Commit: `test(e2e): tokens de acceso` y `docs: tokens personales (M-47)`.

## Resultado (2026-12-01)

Hecho con subagentes (una tarea, un implementador y un revisor cada vez) en la rama `feat/tokens-personales`. Cambios sobre lo planeado:

- **Los tokens van ligados a la versión de credenciales** (no estaba en el plan). La revisión de la rama encontró que un token creado mientras se cambiaba la contraseña sobrevivía al cambio: `CrearAsync` verifica la contraseña (decenas de milisegundos) y después inserta. Ahora cada token guarda `version_de_credenciales` y solo vale si coincide con la de la cuenta; el cambio de contraseña los invalida en la misma fila que cambia el hash. Segunda migración, `TokensConVersionDeCredenciales`, aditiva.
- **`QuitarTodosDeUsuarioAsync` (solo seguimiento) pasó a `BorrarTodosDeUsuarioAsync`**: una sentencia por conjunto, después del guardado del usuario y protegida. El borrado rastreado hacía fallar el cambio de contraseña con «credenciales incorrectas» si un token desaparecía entre medias. La limpieza periódica borra además los tokens de otra versión.
- **La lista blanca vigila dos listas**: los endpoints con `sesion-o-token` y los que no piden ninguna autorización. Con solo la primera, un endpoint nuevo sin `.RequireAuthorization()` quedaba abierto a los tokens con el test en verde. Rechaza también `AllowAnonymous`, roles y esquemas.
- **Las políticas de grupo y de endpoint se acumulan**: `GET /cuentas/yo` se mapea fuera de su grupo, que sigue cerrado.
- **`diasDeVigencia` es obligatorio** en el contrato: omitirlo creaba un token sin caducidad.
- **El supuesto «un token pegado con un espacio al final da 401» era falso** (venía de este plan, Review Focus): Kestrel recorta las cabeceras y ese token funciona. El manejador no recorta y el test lo comprueba metiendo los bytes con `api.Server.SendAsync`.
- **Web**: guard propio para generar y para revocar, «Reintentar» si falla la carga, un 404 al revocar quita la fila, «Caducó el …», foco al título tras revocar y aviso de que cambiar la contraseña revoca los tokens.
- **`Confirmar` ya no desborda en móvil** con un texto largo sin espacios (`max-width: min(28rem, 92vw)` y `overflow-wrap` en el mensaje). Lo destapó la comprobación en Chromium real; afectaba a cualquier confirmación con un nombre libre.
- **Lección de proceso**: la tarea 5 rompió un paso de `e2e:cuentas` (dos campos «Tu contraseña…» en la página) y no se vio hasta la 6, porque su batería no incluía los e2e. Una tarea que cambia una página con e2e los ejecuta.

Queda para el plan 32, apuntado en su diagnóstico: el 403 sin cuerpo de un token fuera de alcance, `bearerFormat: JWT`, el viaje a la base de `ApuntarUsoAsync`, los logs del manejador y el margen del presupuesto de CSS (13 bytes).
