using System.Security.Claims;
using Decorazon.Infraestructura.Seguridad;
using Microsoft.AspNetCore.Authorization;

namespace Decorazon.Api.Endpoints;

/// <summary>
/// Políticas de autorización. La política por defecto (<c>RequireAuthorization()</c> sin nombre) es
/// «con sesión»: un token personal no pasa. Los endpoints que lo admiten lo dicen con
/// <see cref="SesionOToken"/>, así que uno nuevo nace cerrado a los tokens.
/// </summary>
public static class Politicas
{
    /// <summary>Exige el claim de administrador que el emisor pone a los correos de la configuración.</summary>
    public const string Administrador = "administrador";

    /// <summary>
    /// Admite también un token personal. Solo en los endpoints de la lista blanca, que vigila
    /// <c>ListaBlancaDeTokensTests</c>. Va sola: las políticas de un endpoint y de su grupo se
    /// suman, y con la de por defecto al lado el token seguiría sin pasar.
    /// </summary>
    public const string SesionOToken = "sesion-o-token";

    public static void Anadir(AuthorizationOptions opciones)
    {
        opciones.DefaultPolicy = new AuthorizationPolicyBuilder()
            .RequireAuthenticatedUser()
            .RequireAssertion(SinTokenPersonal)
            .Build();

        opciones.AddPolicy(SesionOToken, politica => politica.RequireAuthenticatedUser());

        // El principal de un token nunca lleva el claim de administrador; «sin token» cierra
        // además la puerta por si algún día lo llevara.
        opciones.AddPolicy(Administrador, politica => politica
            .RequireAuthenticatedUser()
            .RequireAssertion(SinTokenPersonal)
            .RequireClaim(ClaimsPropios.Administrador, ClaimsPropios.ValorDeAdministrador));
    }

    /// <summary>Si el token de la sesión lleva el claim de administrador.</summary>
    public static bool EsAdministrador(this ClaimsPrincipal usuario) =>
        usuario.HasClaim(ClaimsPropios.Administrador, ClaimsPropios.ValorDeAdministrador);

    /// <summary>Con un usuario autenticado, falla en un 403, no en un 401: la web no cierra la sesión.</summary>
    private static bool SinTokenPersonal(AuthorizationHandlerContext contexto) =>
        !contexto.User.HasClaim(claim => claim.Type == ClaimsPropios.TokenPersonal);
}
