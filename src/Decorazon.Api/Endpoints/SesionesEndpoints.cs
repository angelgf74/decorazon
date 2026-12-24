using Decorazon.Aplicacion.Sesiones;
using Decorazon.Contratos;
using Decorazon.Contratos.Cuentas;
using Microsoft.AspNetCore.Mvc;

namespace Decorazon.Api.Endpoints;

public static class SesionesEndpoints
{
    /// <summary>
    /// Un único mensaje para "ese correo no existe" y "la contraseña es incorrecta".
    /// Distinguirlos revelaría qué direcciones tienen cuenta.
    /// </summary>
    private const string MensajeDeCredencialesIncorrectas = "Correo o contraseña incorrectos.";

    public static void MapearEndpointsDeSesiones(this IEndpointRouteBuilder rutas)
    {
        rutas.MapPost("/sesiones", IniciarAsync)
            .RequireRateLimiting(LimitesDePeticiones.InicioDeSesion)
            .WithTags("Sesiones")
            .WithName("iniciarSesion")
            .Produces<RespuestaDeInicioDeSesion>()
            .Produces<RespuestaDeMensaje>(StatusCodes.Status400BadRequest)
            .Produces<RespuestaDeMensaje>(StatusCodes.Status401Unauthorized)
            .Produces<RespuestaDeMensaje>(StatusCodes.Status429TooManyRequests);
    }

    private static async Task<IResult> IniciarAsync(
        [FromBody] PeticionDeInicioDeSesion peticion,
        IniciarSesion casoDeUso,
        HttpResponse respuesta,
        CancellationToken cancelacion)
    {
        var acceso = await casoDeUso.EjecutarAsync(peticion.Correo, peticion.Contrasena, cancelacion);

        if (acceso is null)
        {
            return Results.Json(
                new RespuestaDeMensaje(MensajeDeCredencialesIncorrectas),
                statusCode: StatusCodes.Status401Unauthorized);
        }

        // Lleva el acceso a la cuenta: que no se quede en ninguna caché.
        respuesta.Headers.CacheControl = "no-store";
        return Results.Ok(new RespuestaDeInicioDeSesion(acceso.Token, acceso.Caducidad));
    }
}
