using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Decorazon.Api.Endpoints;
using Decorazon.Contratos.Cuentas;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace Decorazon.Api.Tests;

/// <summary>
/// Un token personal no hace todo lo que hace la sesión: lo que no está en la lista blanca
/// (cambiar la contraseña, borrar la cuenta, administrar, gestionar los propios tokens) responde 403,
/// con un mensaje que dice para qué sirve el token: el programa que lo usa no tiene otra forma de saberlo.
/// </summary>
[Trait("Categoria", "Integracion")]
public class AlcanceDeTokensTests(ApiConAdministradorFixture api) : IClassFixture<ApiConAdministradorFixture>
{
    private const string MensajeFueraDeAlcance =
        "Este token no puede hacer esta operación: solo sirve para tus diseños, compartirlos, leer tu cuenta y enviar sugerencias.";

    [Fact]
    public async Task ConUnToken_LaContrasenaLaBajaYLosTokensResponden403ConMensaje_YNadaCambia()
    {
        var correo = $"alcance-{Guid.NewGuid():N}@ejemplo.com";
        var sesion = await CuentasDePrueba.ConSesionAsync(api, correo, "Ana");
        var cliente = CuentasDePrueba.ConToken(api, await CuentasDePrueba.CrearTokenAsync(sesion));
        var id = Assert.Single((await sesion.GetFromJsonAsync<RespuestaDeToken[]>("/cuentas/tokens"))!).Id;

        var cambio = await cliente.PostAsJsonAsync("/cuentas/contrasena", new PeticionDeCambioDeContrasena
        {
            Actual = CuentasDePrueba.Contrasena,
            Nueva = "otra-contrasena-larga-y-distinta"
        });
        var baja = await cliente.SendAsync(new HttpRequestMessage(HttpMethod.Delete, "/cuentas/yo")
        {
            Content = JsonContent.Create(new PeticionDeBaja { Contrasena = CuentasDePrueba.Contrasena })
        });
        var listar = await cliente.GetAsync("/cuentas/tokens");
        var crear = await cliente.PostAsJsonAsync("/cuentas/tokens",
            new PeticionDeToken { Nombre = "Otro", DiasDeVigencia = 90, Contrasena = CuentasDePrueba.Contrasena });
        var revocar = await cliente.DeleteAsync($"/cuentas/tokens/{id}");

        await ComprobarFueraDeAlcanceAsync(cambio);
        await ComprobarFueraDeAlcanceAsync(baja);
        await ComprobarFueraDeAlcanceAsync(listar);
        await ComprobarFueraDeAlcanceAsync(crear);
        await ComprobarFueraDeAlcanceAsync(revocar);

        // La contraseña es la misma, la cuenta sigue, el token también y no ha nacido otro.
        var conLaDeSiempre = await api.CreateClient().PostAsJsonAsync("/sesiones",
            new PeticionDeInicioDeSesion { Correo = correo, Contrasena = CuentasDePrueba.Contrasena });
        Assert.Equal(HttpStatusCode.OK, conLaDeSiempre.StatusCode);
        Assert.Single((await sesion.GetFromJsonAsync<RespuestaDeToken[]>("/cuentas/tokens"))!);
        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync("/cuentas/yo")).StatusCode);
    }

    [Fact]
    public async Task ConElTokenDeUnaCuentaAdministradora_LaAdministracionResponde403ConMensaje()
    {
        var administrador = await api.AdministradorAsync();
        var cliente = CuentasDePrueba.ConToken(api, await CuentasDePrueba.CrearTokenAsync(administrador));

        await ComprobarFueraDeAlcanceAsync(await cliente.GetAsync("/administracion/usuarios"));
        Assert.False((await cliente.GetFromJsonAsync<RespuestaDeMiCuenta>("/cuentas/yo"))!.EsAdministrador);

        // Con su sesión, sí.
        Assert.Equal(HttpStatusCode.OK, (await administrador.GetAsync("/administracion/usuarios")).StatusCode);
    }

    /// <summary>El mensaje es solo para los tokens: el 403 de una sesión que no administra sigue sin cuerpo.</summary>
    [Fact]
    public async Task ConLaSesionDeUnaCuentaQueNoAdministra_LaAdministracionResponde403SinCuerpo()
    {
        var sesion = await CuentasDePrueba.ConSesionAsync(api);

        var respuesta = await sesion.GetAsync("/administracion/usuarios");

        Assert.Equal(HttpStatusCode.Forbidden, respuesta.StatusCode);
        Assert.Null(respuesta.Content.Headers.ContentType);
        Assert.Empty(await respuesta.Content.ReadAsByteArrayAsync());
    }

    /// <summary>403 con el cuerpo de cualquier error de la API, <c>{ "mensaje": "…" }</c>, y nada más.</summary>
    private static async Task ComprobarFueraDeAlcanceAsync(HttpResponseMessage respuesta)
    {
        Assert.Equal(HttpStatusCode.Forbidden, respuesta.StatusCode);
        Assert.Equal("application/json", respuesta.Content.Headers.ContentType?.MediaType);

        using var cuerpo = JsonDocument.Parse(await respuesta.Content.ReadAsStringAsync());
        var propiedad = Assert.Single(cuerpo.RootElement.EnumerateObject());
        Assert.Equal("mensaje", propiedad.Name);
        Assert.Equal(MensajeFueraDeAlcance, propiedad.Value.GetString());
    }
}

/// <summary>
/// La lista blanca, sacada de los endpoints de verdad: un endpoint que se abra a los tokens sin
/// tocar esta lista hace fallar el test, y también uno que nazca sin autorización sin apuntarlo
/// en la de públicos. No toca la base de datos, así que no necesita Docker.
/// </summary>
public class ListaBlancaDeTokensTests(ApiSinBaseDeDatos api) : IClassFixture<ApiSinBaseDeDatos>
{
    /// <summary>Los únicos que admiten un token personal (<see cref="Politicas.SesionOToken"/>).</summary>
    private static readonly string[] AdmitenToken =
    [
        "listarDisenos", "crearDiseno", "obtenerDiseno", "actualizarDiseno", "duplicarDiseno",
        "leerVersionAnterior", "recuperarVersionAnterior", "borrarDiseno",
        "compartirDiseno", "dejarDeCompartirDiseno",
        "leerVistaPreviaDelDueno", "subirVistaPrevia",
        "obtenerMiCuenta"
    ];

    [Fact]
    public void SoloLosDeLaListaAdmitenToken_YElRestoConAutorizacionPideSesionOAdministrador()
    {
        var endpoints = api.Services.GetRequiredService<EndpointDataSource>().Endpoints;

        // Una política en línea o un requisito suelto se evaluarían sin la política por defecto: la
        // única forma de autorizar es una política con nombre, que es lo que este test sabe leer.
        Assert.All(endpoints, endpoint =>
        {
            Assert.Empty(endpoint.Metadata.GetOrderedMetadata<AuthorizationPolicy>());
            Assert.Empty(endpoint.Metadata.GetOrderedMetadata<IAuthorizationRequirementData>());
        });

        Assert.All(endpoints, endpoint =>
        {
            var nombre = endpoint.Metadata.GetMetadata<IEndpointNameMetadata>()?.EndpointName ?? endpoint.DisplayName;
            var datos = endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>();

            // AllowAnonymous gana a cualquier política: dentro de un grupo cerrado, el endpoint
            // figuraría abajo como cerrado y estaría abierto a todos, token incluido.
            Assert.False(
                datos.Any() && endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null,
                $"{nombre}: pide autorización y a la vez lleva AllowAnonymous.");

            // Con Roles ya no se aplica la política por defecto (la que deja fuera los tokens), y con
            // AuthenticationSchemes se autenticaría con otro esquema que el selector: este test solo
            // sabe leer políticas con nombre.
            Assert.All(datos, dato => Assert.True(
                string.IsNullOrEmpty(dato.Roles) && string.IsNullOrEmpty(dato.AuthenticationSchemes),
                $"{nombre}: Roles «{dato.Roles}», AuthenticationSchemes «{dato.AuthenticationSchemes}»."));
        });

        var conAutorizacion = endpoints
            .Select(endpoint => new
            {
                Nombre = endpoint.Metadata.GetMetadata<IEndpointNameMetadata>()?.EndpointName ?? endpoint.DisplayName,
                Politicas = endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Select(dato => dato.Policy).ToList()
            })
            .Where(endpoint => endpoint.Politicas.Count > 0)
            .ToList();

        var abiertos = conAutorizacion.Where(endpoint => endpoint.Politicas.Contains(Politicas.SesionOToken)).ToList();
        var cerrados = conAutorizacion.Where(endpoint => !endpoint.Politicas.Contains(Politicas.SesionOToken)).ToList();

        Assert.Equal(AdmitenToken.Order(), abiertos.Select(endpoint => endpoint.Nombre).Order());

        // Las políticas se acumulan: una por defecto en el grupo cerraría a escondidas lo que el endpoint abre.
        Assert.All(abiertos, endpoint =>
            Assert.True(endpoint.Politicas.All(politica => politica == Politicas.SesionOToken), endpoint.Nombre));

        Assert.NotEmpty(cerrados);
        Assert.All(cerrados, endpoint =>
            Assert.True(
                endpoint.Politicas.All(politica => politica is null || politica == Politicas.Administrador),
                $"{endpoint.Nombre}: {string.Join(", ", endpoint.Politicas)}"));
    }

    /// <summary>
    /// Los que no piden ninguna autorización. Un token personal (y cualquiera) puede llamarlos: los
    /// que leen el usuario lo hacen con <c>TryObtenerId</c>, que con un token también da su id.
    /// </summary>
    private static readonly string[] SinAutorizacion =
    [
        // Salud y el documento OpenAPI.
        "consultarSalud", "HEAD /salud", "GET /openapi/{documentName}.json",
        // Antes de tener sesión: alta, inicio de sesión y contraseña olvidada.
        "solicitarRegistro", "confirmarRegistro", "iniciarSesion",
        "solicitarOlvidoDeContrasena", "restablecerContrasena",
        // Lo que ve quien tiene un enlace compartido (y los lectores de tarjetas, que preguntan con HEAD).
        "leerDisenoCompartido", "leerVistaPrevia", "leerTarjeta",
        "HEAD /compartidos/{enlace}/imagen", "HEAD /compartidos/{enlace}/tarjeta",
        // Con sesión, con token personal o sin nada: con usuario, responde a su correo.
        "enviarSugerencia"
    ];

    /// <summary>
    /// Un endpoint sin autorización también admite un token personal, y sin sesión parece protegido si
    /// su manejador responde 401 al no ver usuario (como <c>/sugerencias</c>). Olvidar
    /// <c>RequireAuthorization()</c> no puede pasar sin que nadie lo decida.
    /// </summary>
    [Fact]
    public void LosQueNoPidenAutorizacion_EstanApuntados()
    {
        var sinAutorizacion = api.Services.GetRequiredService<EndpointDataSource>().Endpoints
            .Where(endpoint => !endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Any())
            .Select(Identificador)
            .ToList();

        var sinApuntar = sinAutorizacion.Except(SinAutorizacion).Order().ToList();
        var sobran = SinAutorizacion.Except(sinAutorizacion).Order().ToList();

        Assert.True(sinApuntar.Count == 0,
            $"Sin autorización y sin apuntar: {string.Join("; ", sinApuntar)}. Ponle RequireAuthorization() (sesión) "
            + "o la política que toque; o, si de verdad es público, apúntalo en SinAutorizacion sabiendo que un "
            + "token personal también podrá llamarlo.");
        Assert.True(sobran.Count == 0,
            $"Apuntados en SinAutorizacion que ya no existen o ya piden autorización: {string.Join("; ", sobran)}. Quítalos.");
    }

    /// <summary>El nombre de la operación si lo tiene; si no, los métodos y el patrón de la ruta.</summary>
    private static string Identificador(Endpoint endpoint)
    {
        if (endpoint.Metadata.GetMetadata<IEndpointNameMetadata>() is { } nombre)
        {
            return nombre.EndpointName;
        }

        var metodos = endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()?.HttpMethods ?? ["*"];
        var ruta = (endpoint as RouteEndpoint)?.RoutePattern.RawText ?? endpoint.DisplayName;
        return $"{string.Join(",", metodos)} {ruta}";
    }
}
