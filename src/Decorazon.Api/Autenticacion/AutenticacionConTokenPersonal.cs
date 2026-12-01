using System.Security.Claims;
using System.Text.Encodings.Web;
using Decorazon.Aplicacion.Tokens;
using Decorazon.Dominio.Usuarios;
using Decorazon.Infraestructura.Seguridad;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;

namespace Decorazon.Api.Autenticacion;

/// <summary>Los esquemas de autenticación, además del JWT de sesión (<see cref="JwtBearerDefaults.AuthenticationScheme"/>).</summary>
public static class EsquemasDeAutenticacion
{
    /// <summary>Token personal de acceso: <c>Authorization: Bearer dcz_…</c>.</summary>
    public const string TokenPersonal = "TokenPersonal";

    /// <summary>
    /// El esquema por defecto: no autentica, decide por el prefijo a cuál de los otros dos le toca.
    /// Así un JWT nunca pasa por la tabla de tokens ni un token por la validación del JWT.
    /// </summary>
    public const string Selector = "SesionOToken";
}

public static class AutenticacionConTokenPersonal
{
    /// <summary>
    /// Añade el esquema de tokens personales y el selector que reparte entre él y el JWT. El JWT
    /// se configura aparte, igual que antes.
    /// </summary>
    public static AuthenticationBuilder AnadirTokensPersonales(this AuthenticationBuilder autenticacion) =>
        autenticacion
            .AddScheme<AuthenticationSchemeOptions, ManejadorDeTokenPersonal>(EsquemasDeAutenticacion.TokenPersonal, null)
            .AddPolicyScheme(EsquemasDeAutenticacion.Selector, null, opciones =>
                opciones.ForwardDefaultSelector = contexto =>
                    ManejadorDeTokenPersonal.TryLeerValor(contexto.Request, out _)
                        ? EsquemasDeAutenticacion.TokenPersonal
                        : JwtBearerDefaults.AuthenticationScheme);
}

/// <summary>
/// Reconoce un token personal en la cabecera <c>Authorization</c>. El principal lleva <c>sub</c>,
/// <c>email</c> y <c>tok</c> (el id del token), con los mismos tipos de claim que el JWT de sesión;
/// nunca <c>admin</c>. Lo que puede hacer lo deciden las políticas (<c>Politicas</c>), no este manejador.
/// </summary>
public sealed class ManejadorDeTokenPersonal(
    IOptionsMonitor<AuthenticationSchemeOptions> opciones,
    ILoggerFactory registro,
    UrlEncoder codificador)
    : AuthenticationHandler<AuthenticationSchemeOptions>(opciones, registro, codificador)
{
    private const string Esquema = "Bearer ";

    /// <summary>
    /// El valor que va detrás de <c>Bearer </c>, si empieza por el prefijo de los tokens personales.
    /// Sin recortar: con un espacio o un salto de línea al final ya no es el token, y no coincide con
    /// ningún hash. El esquema no distingue mayúsculas (RFC 7235), como en el JWT; el prefijo sí.
    /// </summary>
    public static bool TryLeerValor(HttpRequest peticion, out string valor)
    {
        var cabecera = peticion.Headers.Authorization.ToString();

        if (cabecera.StartsWith(Esquema, StringComparison.OrdinalIgnoreCase)
            && cabecera.AsSpan(Esquema.Length).StartsWith(TokenPersonal.Prefijo, StringComparison.Ordinal))
        {
            valor = cabecera[Esquema.Length..];
            return true;
        }

        valor = string.Empty;
        return false;
    }

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        // Sin cabecera o con otra cosa: no es asunto de este esquema.
        if (!TryLeerValor(Request, out var valor))
        {
            return AuthenticateResult.NoResult();
        }

        // Resuelto en cada petición: el caso de uso es de alcance de petición, y el manejador no.
        var acceso = await Context.RequestServices.GetRequiredService<AccesoConTokenPersonal>()
            .AutenticarAsync(valor, Context.RequestAborted);

        // Desconocido, caducado, revocado o de una cuenta borrada: no se distinguen.
        if (acceso is null)
        {
            return AuthenticateResult.Fail("El token personal no vale.");
        }

        var identidad = new ClaimsIdentity(
        [
            new Claim(JwtRegisteredClaimNames.Sub, acceso.UsuarioId.ToString()),
            new Claim(JwtRegisteredClaimNames.Email, acceso.Correo),
            new Claim(ClaimsPropios.TokenPersonal, acceso.TokenId.ToString())
        ], Scheme.Name);

        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identidad), Scheme.Name));
    }

    /// <summary>El 401 dice con qué esquema autenticarse, como el del JWT.</summary>
    protected override Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        Response.Headers.WWWAuthenticate = "Bearer";
        return base.HandleChallengeAsync(properties);
    }
}
