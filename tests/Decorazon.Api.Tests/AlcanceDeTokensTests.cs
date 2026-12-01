using System.Net;
using System.Net.Http.Json;
using Decorazon.Api.Endpoints;
using Decorazon.Contratos.Cuentas;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace Decorazon.Api.Tests;

/// <summary>
/// Un token personal no hace todo lo que hace la sesión: lo que no está en la lista blanca
/// (cambiar la contraseña, borrar la cuenta, administrar, gestionar los propios tokens) responde 403.
/// </summary>
[Trait("Categoria", "Integracion")]
public class AlcanceDeTokensTests(ApiConAdministradorFixture api) : IClassFixture<ApiConAdministradorFixture>
{
    [Fact]
    public async Task ConUnToken_LaContrasenaLaBajaYLosTokensResponden403_YNadaCambia()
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

        Assert.Equal(HttpStatusCode.Forbidden, cambio.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, baja.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, listar.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, crear.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, revocar.StatusCode);

        // La contraseña es la misma, la cuenta sigue, el token también y no ha nacido otro.
        var conLaDeSiempre = await api.CreateClient().PostAsJsonAsync("/sesiones",
            new PeticionDeInicioDeSesion { Correo = correo, Contrasena = CuentasDePrueba.Contrasena });
        Assert.Equal(HttpStatusCode.OK, conLaDeSiempre.StatusCode);
        Assert.Single((await sesion.GetFromJsonAsync<RespuestaDeToken[]>("/cuentas/tokens"))!);
        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync("/cuentas/yo")).StatusCode);
    }

    [Fact]
    public async Task ConElTokenDeUnaCuentaAdministradora_LaAdministracionResponde403()
    {
        var administrador = await api.AdministradorAsync();
        var cliente = CuentasDePrueba.ConToken(api, await CuentasDePrueba.CrearTokenAsync(administrador));

        Assert.Equal(HttpStatusCode.Forbidden, (await cliente.GetAsync("/administracion/usuarios")).StatusCode);
        Assert.False((await cliente.GetFromJsonAsync<RespuestaDeMiCuenta>("/cuentas/yo"))!.EsAdministrador);

        // Con su sesión, sí.
        Assert.Equal(HttpStatusCode.OK, (await administrador.GetAsync("/administracion/usuarios")).StatusCode);
    }
}

/// <summary>
/// La lista blanca, sacada de los endpoints de verdad: un endpoint que se abra a los tokens sin
/// tocar esta lista hace fallar el test. No toca la base de datos, así que no necesita Docker.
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
}
