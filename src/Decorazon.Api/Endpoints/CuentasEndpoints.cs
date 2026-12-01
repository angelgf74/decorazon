using System.Security.Claims;
using Decorazon.Aplicacion.Cuentas;
using Decorazon.Contratos;
using Decorazon.Contratos.Cuentas;
using Microsoft.AspNetCore.Mvc;

namespace Decorazon.Api.Endpoints;

/// <summary>La cuenta de la sesión: quién soy y darme de baja.</summary>
public static class CuentasEndpoints
{
    public static void MapearEndpointsDeCuentas(this IEndpointRouteBuilder rutas)
    {
        // La política va en cada endpoint y no en el grupo: las de grupo y endpoint se suman, y la de
        // por defecto en el grupo cerraría a los tokens también la lectura.
        var grupo = rutas.MapGroup("/cuentas/yo")
            .WithTags("Cuentas");

        // En la lista blanca de los tokens personales: un programa puede saber de qué cuenta es.
        grupo.MapGet("", MiCuentaAsync)
            .RequireAuthorization(Politicas.SesionOToken)
            .WithName("obtenerMiCuenta")
            .Produces<RespuestaDeMiCuenta>()
            .Produces(StatusCodes.Status401Unauthorized);

        // Borrar la cuenta comprueba la contraseña: misma superficie que cambiarla,
        // y mismo cubo.
        grupo.MapDelete("", BorrarmeAsync)
            .RequireAuthorization()
            .RequireRateLimiting(LimitesDePeticiones.CambioDeContrasena)
            .WithName("borrarMiCuenta")
            .Produces(StatusCodes.Status204NoContent)
            .Produces<RespuestaDeMensaje>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces<RespuestaDeMensaje>(StatusCodes.Status429TooManyRequests);
    }

    private static async Task<IResult> MiCuentaAsync(
        ClaimsPrincipal usuario,
        ConsultarMiCuenta casoDeUso,
        CancellationToken cancelacion)
    {
        if (!usuario.TryObtenerId(out var usuarioId))
        {
            return Results.Unauthorized();
        }

        var datos = await casoDeUso.EjecutarAsync(usuarioId, cancelacion);

        return datos is null
            ? Results.Unauthorized()
            // Del token, no de la base de datos: es el mismo claim que abre la administración.
            : Results.Ok(new RespuestaDeMiCuenta(datos.Nombre, datos.Correo, usuario.EsAdministrador()));
    }

    private static async Task<IResult> BorrarmeAsync(
        [FromBody] PeticionDeBaja peticion,
        ClaimsPrincipal usuario,
        BorrarCuenta casoDeUso,
        CancellationToken cancelacion)
    {
        if (!usuario.TryObtenerId(out var usuarioId))
        {
            return Results.Unauthorized();
        }

        var resultado = await casoDeUso.EjecutarAsync(usuarioId, peticion.Contrasena, cancelacion);

        // 400 y no 401 con la contraseña equivocada: la sesión vale, y un 401
        // haría que la web la cerrara.
        return resultado == ResultadoDeBaja.Correcto
            ? Results.NoContent()
            : Results.BadRequest(new RespuestaDeMensaje("La contraseña no es correcta."));
    }
}
