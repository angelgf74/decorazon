using System.Security.Claims;
using Decorazon.Aplicacion.Tokens;
using Decorazon.Contratos;
using Decorazon.Contratos.Cuentas;
using Decorazon.Dominio.Usuarios;
using Microsoft.AspNetCore.Mvc;

namespace Decorazon.Api.Endpoints;

/// <summary>
/// Los tokens personales de la cuenta: listarlos, crearlos y revocarlos. Solo con sesión (la política
/// por defecto): un token no puede fabricar otros ni revocar los demás.
/// </summary>
public static class TokensEndpoints
{
    public static void MapearEndpointsDeTokens(this IEndpointRouteBuilder rutas)
    {
        var grupo = rutas.MapGroup("/cuentas/tokens")
            .RequireAuthorization()
            .WithTags("Tokens");

        // Los tres, con un token personal: 403 con mensaje.
        grupo.MapGet("", ListarAsync)
            .WithName("listarTokens")
            .Produces<RespuestaDeToken[]>()
            .Produces<RespuestaDeMensaje>(StatusCodes.Status403Forbidden);

        // Comprueba la contraseña: misma superficie que cambiarla, y mismo cubo.
        grupo.MapPost("", CrearAsync)
            .RequireRateLimiting(LimitesDePeticiones.CambioDeContrasena)
            .WithName("crearToken")
            .Produces<RespuestaDeTokenCreado>(StatusCodes.Status201Created)
            .Produces<RespuestaDeMensaje>(StatusCodes.Status400BadRequest)
            .Produces(StatusCodes.Status401Unauthorized)
            .Produces<RespuestaDeMensaje>(StatusCodes.Status403Forbidden)
            .Produces<RespuestaDeMensaje>(StatusCodes.Status409Conflict)
            .Produces<RespuestaDeMensaje>(StatusCodes.Status429TooManyRequests);

        grupo.MapDelete("/{id:guid}", RevocarAsync)
            .RequireRateLimiting(LimitesDePeticiones.Escrituras)
            .WithName("revocarToken")
            .Produces(StatusCodes.Status204NoContent)
            .Produces<RespuestaDeMensaje>(StatusCodes.Status403Forbidden)
            .Produces<RespuestaDeMensaje>(StatusCodes.Status404NotFound)
            .Produces<RespuestaDeMensaje>(StatusCodes.Status429TooManyRequests);
    }

    private static async Task<IResult> ListarAsync(
        ClaimsPrincipal usuario,
        GestionDeTokens casoDeUso,
        CancellationToken cancelacion)
    {
        if (!usuario.TryObtenerId(out var usuarioId))
        {
            return Results.Unauthorized();
        }

        var tokens = await casoDeUso.ListarAsync(usuarioId, cancelacion);

        return Results.Ok(tokens.Select(token => new RespuestaDeToken(
            token.Id,
            token.Nombre.Valor,
            token.FechaDeCreacion,
            token.FechaDeCaducidad,
            token.FechaDeUltimoUso)));
    }

    private static async Task<IResult> CrearAsync(
        [FromBody] PeticionDeToken peticion,
        ClaimsPrincipal usuario,
        GestionDeTokens casoDeUso,
        CancellationToken cancelacion)
    {
        if (!usuario.TryObtenerId(out var usuarioId))
        {
            return Results.Unauthorized();
        }

        var resultado = await casoDeUso.CrearAsync(
            usuarioId, peticion.Contrasena, peticion.Nombre, peticion.DiasDeVigencia, cancelacion);

        return resultado.Estado switch
        {
            // Sin Location: no hay un GET de un token suelto.
            EstadoDeCrearToken.Creado => Results.Created((string?)null, new RespuestaDeTokenCreado(
                resultado.Token!.Id,
                resultado.Token.Nombre.Valor,
                resultado.Valor!,
                resultado.Token.FechaDeCaducidad)),

            // 400 y no 401 con la contraseña equivocada: la sesión vale, y un 401 haría que la web la cerrara.
            EstadoDeCrearToken.ContrasenaIncorrecta => Mensaje("La contraseña no es correcta."),
            EstadoDeCrearToken.NombreNoValido => Mensaje(
                $"Ponle al token un nombre de {NombreDeToken.LongitudMaxima} caracteres como mucho, sin caracteres de control."),
            EstadoDeCrearToken.VigenciaNoValida => Mensaje("Elige una vigencia de 30, 90 o 365 días, o sin caducidad."),
            EstadoDeCrearToken.LimiteAlcanzado => Results.Conflict(new RespuestaDeMensaje(
                $"Ya tienes {TokenPersonal.MaximoPorUsuario} tokens, el máximo. Revoca alguno para crear otro.")),
            _ => throw new InvalidOperationException($"Resultado sin respuesta: {resultado.Estado}.")
        };
    }

    private static async Task<IResult> RevocarAsync(
        Guid id,
        ClaimsPrincipal usuario,
        GestionDeTokens casoDeUso,
        CancellationToken cancelacion)
    {
        if (!usuario.TryObtenerId(out var usuarioId))
        {
            return Results.Unauthorized();
        }

        // Uno de otra cuenta responde igual que uno que no existe.
        return await casoDeUso.RevocarAsync(usuarioId, id, cancelacion)
            ? Results.NoContent()
            : Results.NotFound(new RespuestaDeMensaje("Ese token no existe."));
    }

    private static IResult Mensaje(string texto) => Results.BadRequest(new RespuestaDeMensaje(texto));
}
