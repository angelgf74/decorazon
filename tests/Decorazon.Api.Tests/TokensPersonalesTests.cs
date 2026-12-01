using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Decorazon.Contratos;
using Decorazon.Contratos.Cuentas;
using Decorazon.Contratos.Disenos;
using Decorazon.Contratos.Sugerencias;
using Microsoft.AspNetCore.Http;

namespace Decorazon.Api.Tests;

/// <summary>
/// Tokens personales de acceso: se crean con la sesión (y la contraseña), y con ellos un programa
/// gestiona los diseños de la cuenta sin la sesión. La sesión JWT sigue funcionando como antes.
/// </summary>
[Trait("Categoria", "Integracion")]
public class TokensPersonalesTests(ApiConRelojAjustable api) : IClassFixture<ApiConRelojAjustable>
{
    // xUnit crea una instancia por test: el reloj vuelve a la hora real (un test anterior lo adelantó).
    private readonly bool _relojEnHora = Poner(api);
    private static bool Poner(ApiConRelojAjustable api) { api.Reloj.Ahora = DateTimeOffset.UtcNow; return true; }

    [Fact]
    public async Task Crear_Devuelve201ConElValor_YElListadoTraeNombreYFechasPeroNoElValor()
    {
        var sesion = await CuentasDePrueba.ConSesionAsync(api);

        var respuesta = await sesion.PostAsJsonAsync("/cuentas/tokens", new PeticionDeToken
        {
            Nombre = "  Mi script  de copias ",
            DiasDeVigencia = 90,
            Contrasena = CuentasDePrueba.Contrasena
        });

        Assert.Equal(HttpStatusCode.Created, respuesta.StatusCode);
        var creado = (await respuesta.Content.ReadFromJsonAsync<RespuestaDeTokenCreado>())!;
        Assert.StartsWith("dcz_", creado.Token);
        Assert.Equal(4 + 43, creado.Token.Length);
        Assert.Equal("Mi script de copias", creado.Nombre);
        Assert.Equal(api.Reloj.Ahora.AddDays(90), creado.FechaDeCaducidad!.Value, TimeSpan.FromMilliseconds(1));

        var cuerpo = await sesion.GetStringAsync("/cuentas/tokens");
        Assert.DoesNotContain(creado.Token[4..], cuerpo);
        Assert.DoesNotContain("hash", cuerpo, StringComparison.OrdinalIgnoreCase);

        var token = Assert.Single(JsonSerializer.Deserialize<RespuestaDeToken[]>(cuerpo, JsonSerializerOptions.Web)!);
        Assert.Equal(creado.Id, token.Id);
        Assert.Equal("Mi script de copias", token.Nombre);
        Assert.Equal(api.Reloj.Ahora, token.FechaDeCreacion, TimeSpan.FromMilliseconds(1));
        Assert.Equal(creado.FechaDeCaducidad.Value, token.FechaDeCaducidad!.Value, TimeSpan.FromMilliseconds(1));
        Assert.Null(token.FechaDeUltimoUso);
    }

    [Fact]
    public async Task SinCaducidad_NoCaduca()
    {
        var sesion = await CuentasDePrueba.ConSesionAsync(api);

        var respuesta = await sesion.PostAsJsonAsync("/cuentas/tokens",
            new PeticionDeToken { Nombre = "Para siempre", DiasDeVigencia = null, Contrasena = CuentasDePrueba.Contrasena });

        Assert.Equal(HttpStatusCode.Created, respuesta.StatusCode);
        var creado = (await respuesta.Content.ReadFromJsonAsync<RespuestaDeTokenCreado>())!;
        Assert.Null(creado.FechaDeCaducidad);

        api.Reloj.Adelantar(TimeSpan.FromDays(1000));
        Assert.Equal(HttpStatusCode.OK, (await CuentasDePrueba.ConToken(api, creado.Token).GetAsync("/disenos")).StatusCode);
    }

    /// <summary>Todo lo que la lista blanca abre a los tokens funciona con uno, sobre la cuenta del token.</summary>
    [Fact]
    public async Task ConElToken_SeGestionanLosDisenosDeLaCuenta_YSeLeeMiCuenta()
    {
        var correo = $"token-{Guid.NewGuid():N}@ejemplo.com";
        var sesion = await CuentasDePrueba.ConSesionAsync(api, correo, "Ana");
        var cliente = CuentasDePrueba.ConToken(api, await CuentasDePrueba.CrearTokenAsync(sesion));

        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync("/disenos")).StatusCode);

        var id = await DisenosDePrueba.CrearAsync(cliente);
        var leido = await cliente.GetAsync($"/disenos/{id}");
        Assert.Equal(HttpStatusCode.OK, leido.StatusCode);
        Assert.Equal("\"1\"", leido.Headers.ETag?.Tag);

        var actualizar = new HttpRequestMessage(HttpMethod.Put, $"/disenos/{id}")
        {
            Content = JsonContent.Create(DisenosDePrueba.Peticion("Renombrado con el token"))
        };
        actualizar.Headers.TryAddWithoutValidation("If-Match", "\"1\"");
        actualizar.Headers.Add("X-Copia-Previa", "1");
        Assert.Equal(HttpStatusCode.OK, (await cliente.SendAsync(actualizar)).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync($"/disenos/{id}/version-anterior")).StatusCode);
        var recuperar = new HttpRequestMessage(HttpMethod.Post, $"/disenos/{id}/version-anterior/recuperar");
        recuperar.Headers.TryAddWithoutValidation("If-Match", "\"2\"");
        Assert.Equal(HttpStatusCode.OK, (await cliente.SendAsync(recuperar)).StatusCode);

        Assert.Equal(HttpStatusCode.Created, (await cliente.PostAsync($"/disenos/{id}/duplicar", null)).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await cliente.PutAsync($"/disenos/{id}/enlace", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await cliente.DeleteAsync($"/disenos/{id}/enlace")).StatusCode);

        var imagen = new ByteArrayContent([0xFF, 0xD8, 0xFF, 0x00]);
        imagen.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        Assert.Equal(HttpStatusCode.NoContent, (await cliente.PutAsync($"/disenos/{id}/vista-previa", imagen)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync($"/disenos/{id}/vista-previa")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await cliente.DeleteAsync($"/disenos/{id}")).StatusCode);

        var cuenta = (await cliente.GetFromJsonAsync<RespuestaDeMiCuenta>("/cuentas/yo"))!;
        Assert.Equal(correo, cuenta.Correo);
        Assert.False(cuenta.EsAdministrador);

        // Lo hecho con el token es de la cuenta: la sesión ve el duplicado y ya no ve el borrado.
        var disenos = (await sesion.GetFromJsonAsync<RespuestaDeResumenDeDiseno[]>("/disenos"))!;
        Assert.NotEqual(id, Assert.Single(disenos).Id);
        Assert.Equal(HttpStatusCode.NotFound, (await sesion.GetAsync($"/disenos/{id}")).StatusCode);
    }

    [Fact]
    public async Task ConElToken_LaSugerenciaLlegaConElCorreoDeLaCuenta()
    {
        var correo = $"token-{Guid.NewGuid():N}@ejemplo.com";
        var sesion = await CuentasDePrueba.ConSesionAsync(api, correo, "Ana");
        var cliente = CuentasDePrueba.ConToken(api, await CuentasDePrueba.CrearTokenAsync(sesion));
        var texto = TextoUnico();

        var respuesta = await cliente.PostAsJsonAsync("/sugerencias",
            new PeticionDeSugerencia { Texto = texto, Tipo = "mejora", Correo = "otro@ejemplo.com" });

        Assert.Equal(HttpStatusCode.NoContent, respuesta.StatusCode);
        Assert.Equal(correo, Assert.Single(api.Sugerencias.ConTexto(texto)).Correo.Valor);
    }

    /// <summary>Como con un JWT que no vale: un 401, no «sin sesión» con el correo del cuerpo.</summary>
    [Fact]
    public async Task ConUnTokenPersonalQueNoVale_LaSugerenciaResponde401YNoSeEnvia()
    {
        var texto = TextoUnico();

        var respuesta = await CuentasDePrueba.ConToken(api, "dcz_basura").PostAsJsonAsync("/sugerencias",
            new PeticionDeSugerencia { Texto = texto, Tipo = "mejora", Correo = "ana@ejemplo.com" });

        Assert.Equal(HttpStatusCode.Unauthorized, respuesta.StatusCode);
        Assert.Empty(api.Sugerencias.ConTexto(texto));
    }

    [Fact]
    public async Task ConElToken_UnDisenoDeOtraCuenta_Responde404()
    {
        var otra = await CuentasDePrueba.ConSesionAsync(api);
        var ajeno = await DisenosDePrueba.CrearAsync(otra);
        var sesion = await CuentasDePrueba.ConSesionAsync(api);
        var cliente = CuentasDePrueba.ConToken(api, await CuentasDePrueba.CrearTokenAsync(sesion));

        Assert.Equal(HttpStatusCode.NotFound, (await cliente.GetAsync($"/disenos/{ajeno}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await cliente.PutAsync($"/disenos/{ajeno}/enlace", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await cliente.DeleteAsync($"/disenos/{ajeno}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await otra.GetAsync($"/disenos/{ajeno}")).StatusCode);
    }

    [Fact]
    public async Task UnTokenRevocado_Responde401_YLaSesionSigue()
    {
        var sesion = await CuentasDePrueba.ConSesionAsync(api);
        var cliente = CuentasDePrueba.ConToken(api, await CuentasDePrueba.CrearTokenAsync(sesion));
        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync("/disenos")).StatusCode);
        var id = Assert.Single(await ListarAsync(sesion)).Id;

        Assert.Equal(HttpStatusCode.NoContent, (await sesion.DeleteAsync($"/cuentas/tokens/{id}")).StatusCode);

        var revocado = await cliente.GetAsync("/disenos");
        Assert.Equal(HttpStatusCode.Unauthorized, revocado.StatusCode);
        // Como el 401 del JWT, dice con qué esquema autenticarse.
        Assert.Equal("Bearer", Assert.Single(revocado.Headers.WwwAuthenticate).Scheme);
        Assert.Empty(await ListarAsync(sesion));
        Assert.Equal(HttpStatusCode.NotFound, (await sesion.DeleteAsync($"/cuentas/tokens/{id}")).StatusCode);
    }

    [Fact]
    public async Task UnTokenCaducado_Responde401_YLaSesionSigue()
    {
        var sesion = await CuentasDePrueba.ConSesionAsync(api);
        var cliente = CuentasDePrueba.ConToken(api, await CuentasDePrueba.CrearTokenAsync(sesion, dias: 90));

        // Vale hasta el instante anterior a caducar.
        api.Reloj.Adelantar(TimeSpan.FromDays(90) - TimeSpan.FromMinutes(1));
        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync("/disenos")).StatusCode);

        api.Reloj.Adelantar(TimeSpan.FromMinutes(1));
        Assert.Equal(HttpStatusCode.Unauthorized, (await cliente.GetAsync("/disenos")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await sesion.GetAsync("/cuentas/yo")).StatusCode);
    }

    /// <summary>
    /// El valor va tal cual llega detrás de <c>Bearer </c>, sin recortar: con un espacio o un salto
    /// de línea al final ya no es el token, y no coincide con ningún hash.
    /// </summary>
    [Fact]
    public async Task UnValorQueNoEsUnTokenVigente_Responde401()
    {
        var sesion = await CuentasDePrueba.ConSesionAsync(api);
        var valor = await CuentasDePrueba.CrearTokenAsync(sesion);

        foreach (var cabecera in new[] { "Bearer dcz_basura", "Bearer dcz_" })
        {
            var peticion = new HttpRequestMessage(HttpMethod.Get, "/disenos");
            Assert.True(peticion.Headers.TryAddWithoutValidation("Authorization", cabecera));

            Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().SendAsync(peticion)).StatusCode);
        }

        // HttpClient quita el espacio del final al leer la cabecera como «Authorization» (y Kestrel quita
        // los espacios de los extremos de cualquier cabecera): se ponen a mano en la petición del servidor
        // de pruebas, para que el manejador reciba exactamente esos bytes.
        foreach (var sufijo in new[] { " ", "\n" })
        {
            var contexto = await api.Server.SendAsync(peticion =>
            {
                peticion.Request.Method = HttpMethods.Get;
                peticion.Request.Path = "/disenos";
                peticion.Request.Headers.Authorization = $"Bearer {valor}{sufijo}";
            });

            Assert.True(
                contexto.Response.StatusCode == StatusCodes.Status401Unauthorized,
                $"{JsonSerializer.Serialize(sufijo)}: {contexto.Response.StatusCode}");
        }

        // El mismo valor sin nada detrás sí vale: lo de arriba no falla por otra cosa. El esquema no
        // distingue mayúsculas (RFC 7235), como con el JWT; el prefijo dcz_ sí.
        Assert.Equal(HttpStatusCode.OK, (await CuentasDePrueba.ConToken(api, valor).GetAsync("/disenos")).StatusCode);
        var enMinusculas = new HttpRequestMessage(HttpMethod.Get, "/disenos");
        enMinusculas.Headers.TryAddWithoutValidation("Authorization", $"bearer {valor}");
        Assert.Equal(HttpStatusCode.OK, (await api.CreateClient().SendAsync(enMinusculas)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await sesion.GetAsync("/cuentas/yo")).StatusCode);
    }

    /// <summary>
    /// Contraseña, nombre y vigencia que no valen: 400 con un mensaje distinto cada uno. 400 y no 401 con la
    /// contraseña equivocada: la sesión vale, y un 401 haría que la web la cerrara.
    /// </summary>
    [Fact]
    public async Task CrearConDatosQueNoValen_Responde400ConSuMensaje_YLaSesionSigue()
    {
        var sesion = await CuentasDePrueba.ConSesionAsync(api);
        var mensajes = new List<string>();

        foreach (var peticion in new[]
        {
            new PeticionDeToken { Nombre = "Script", DiasDeVigencia = 90, Contrasena = "esta no es la contraseña" },
            new PeticionDeToken { Nombre = "", DiasDeVigencia = 90, Contrasena = CuentasDePrueba.Contrasena },
            new PeticionDeToken { Nombre = new string('x', 61), DiasDeVigencia = 90, Contrasena = CuentasDePrueba.Contrasena },
            new PeticionDeToken { Nombre = "Script", DiasDeVigencia = 7, Contrasena = CuentasDePrueba.Contrasena }
        })
        {
            mensajes.Add(await AssertMensajeAsync(
                HttpStatusCode.BadRequest, await sesion.PostAsJsonAsync("/cuentas/tokens", peticion)));
        }

        Assert.Equal(mensajes.Count, mensajes.Distinct().Count());
        Assert.Equal(HttpStatusCode.OK, (await sesion.GetAsync("/cuentas/yo")).StatusCode);
        Assert.Empty(await ListarAsync(sesion));
    }

    /// <summary>
    /// Sin <c>diasDeVigencia</c> no se crea un token que no caduca: lo menos seguro tiene que pedirse a
    /// propósito, con <c>null</c>. Es un 400 con mensaje, como el resto de peticiones que no valen.
    /// </summary>
    [Fact]
    public async Task CrearSinDiasDeVigencia_Responde400ConMensaje_YNoCreaNada()
    {
        var sesion = await CuentasDePrueba.ConSesionAsync(api);
        var json = JsonSerializer.Serialize(new { nombre = "Script", contrasena = CuentasDePrueba.Contrasena });

        var respuesta = await sesion.PostAsync("/cuentas/tokens",
            new StringContent(json, System.Text.Encoding.UTF8, "application/json"));

        // Lo rechaza el JSON ([JsonRequired]) antes del endpoint: el mensaje es el genérico de PeticionesNoValidas.
        Assert.Equal(
            Endpoints.PeticionesNoValidas.MensajePorDefecto,
            await AssertMensajeAsync(HttpStatusCode.BadRequest, respuesta));
        Assert.Empty(await ListarAsync(sesion));
        Assert.Equal(HttpStatusCode.OK, (await sesion.GetAsync("/cuentas/yo")).StatusCode);
    }

    [Fact]
    public async Task ElUndecimo_Responde409()
    {
        var sesion = await CuentasDePrueba.ConSesionAsync(api);
        for (var i = 0; i < 10; i++)
        {
            await CuentasDePrueba.CrearTokenAsync(sesion);
        }

        var respuesta = await sesion.PostAsJsonAsync("/cuentas/tokens",
            new PeticionDeToken { Nombre = "Uno más", DiasDeVigencia = 90, Contrasena = CuentasDePrueba.Contrasena });

        await AssertMensajeAsync(HttpStatusCode.Conflict, respuesta);
        Assert.Equal(10, (await ListarAsync(sesion)).Length);
    }

    [Fact]
    public async Task CambiarLaContrasena_DejaElTokenSinValer()
    {
        var correo = $"token-{Guid.NewGuid():N}@ejemplo.com";
        var sesion = await CuentasDePrueba.ConSesionAsync(api, correo, "Ana");
        var cliente = CuentasDePrueba.ConToken(api, await CuentasDePrueba.CrearTokenAsync(sesion));
        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync("/disenos")).StatusCode);

        var cambio = await sesion.PostAsJsonAsync("/cuentas/contrasena", new PeticionDeCambioDeContrasena
        {
            Actual = CuentasDePrueba.Contrasena,
            Nueva = "otra-contrasena-larga-y-distinta"
        });
        Assert.Equal(HttpStatusCode.NoContent, cambio.StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await cliente.GetAsync("/disenos")).StatusCode);
    }

    [Fact]
    public async Task RestablecerLaContrasenaPorOlvido_DejaElTokenSinValer()
    {
        var correo = $"token-{Guid.NewGuid():N}@ejemplo.com";
        var sesion = await CuentasDePrueba.ConSesionAsync(api, correo, "Ana");
        var cliente = CuentasDePrueba.ConToken(api, await CuentasDePrueba.CrearTokenAsync(sesion, dias: null));
        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync("/disenos")).StatusCode);

        var anonimo = api.CreateClient();
        Assert.Equal(HttpStatusCode.OK, (await anonimo.PostAsJsonAsync("/cuentas/contrasena/olvido",
            new PeticionDeOlvidoDeContrasena { Correo = correo })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await anonimo.PostAsJsonAsync("/cuentas/contrasena/restablecer",
            new PeticionDeRestablecerContrasena
            {
                Token = api.Correo.TokenDeContrasenaEnviadoA(correo),
                Contrasena = "otra-contrasena-larga-y-distinta"
            })).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await cliente.GetAsync("/disenos")).StatusCode);
    }

    [Fact]
    public async Task RevocarElTokenDeOtraCuenta_Responde404_YElTokenSigueValiendo()
    {
        var dueno = await CuentasDePrueba.ConSesionAsync(api);
        var valor = await CuentasDePrueba.CrearTokenAsync(dueno);
        var id = Assert.Single(await ListarAsync(dueno)).Id;
        var otra = await CuentasDePrueba.ConSesionAsync(api);

        await AssertMensajeAsync(HttpStatusCode.NotFound, await otra.DeleteAsync($"/cuentas/tokens/{id}"));

        Assert.Single(await ListarAsync(dueno));
        Assert.Equal(HttpStatusCode.OK, (await CuentasDePrueba.ConToken(api, valor).GetAsync("/disenos")).StatusCode);
    }

    [Fact]
    public async Task ElPrimerUso_ApuntaLaFechaDeUltimoUso()
    {
        var sesion = await CuentasDePrueba.ConSesionAsync(api);
        var cliente = CuentasDePrueba.ConToken(api, await CuentasDePrueba.CrearTokenAsync(sesion));
        Assert.Null(Assert.Single(await ListarAsync(sesion)).FechaDeUltimoUso);

        api.Reloj.Adelantar(TimeSpan.FromMinutes(1));
        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync("/disenos")).StatusCode);

        var uso = Assert.Single(await ListarAsync(sesion)).FechaDeUltimoUso;
        Assert.NotNull(uso);
        Assert.Equal(api.Reloj.Ahora, uso.Value, TimeSpan.FromMilliseconds(1));
    }

    private static async Task<RespuestaDeToken[]> ListarAsync(HttpClient sesion) =>
        (await sesion.GetFromJsonAsync<RespuestaDeToken[]>("/cuentas/tokens"))!;

    private static string TextoUnico() => $"Sugerencia {Guid.NewGuid():N}";

    private static async Task<string> AssertMensajeAsync(HttpStatusCode esperado, HttpResponseMessage respuesta)
    {
        Assert.Equal(esperado, respuesta.StatusCode);
        var mensaje = (await respuesta.Content.ReadFromJsonAsync<RespuestaDeMensaje>())?.Mensaje;
        Assert.False(string.IsNullOrWhiteSpace(mensaje));
        return mensaje!;
    }
}
