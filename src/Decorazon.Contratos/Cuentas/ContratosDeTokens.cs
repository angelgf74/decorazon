using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace Decorazon.Contratos.Cuentas;

/// <summary>
/// <c>POST /cuentas/tokens</c>: crear un token personal de acceso. Pide la contraseña actual,
/// como borrar la cuenta: una sesión robada no puede fabricarse un acceso que la sobreviva.
/// </summary>
public sealed class PeticionDeToken
{
    /// <summary>Con qué lo reconoces («Mi script de copias»). El dominio lo recorta y limita.</summary>
    [Required(ErrorMessage = "Ponle un nombre al token.")]
    public string Nombre { get; set; } = string.Empty;

    /// <summary>
    /// 30, 90 o 365 días, o <c>null</c> para que no caduque. Obligatorio aunque admita <c>null</c>:
    /// sin él, el valor por defecto sería el menos seguro, un token que no caduca.
    /// </summary>
    [JsonRequired]
    public int? DiasDeVigencia { get; set; }

    [Required(ErrorMessage = "Escribe tu contraseña para confirmar.")]
    public string Contrasena { get; set; } = string.Empty;
}

/// <summary>Un token en <c>GET /cuentas/tokens</c>: nunca su valor ni su hash.</summary>
/// <param name="FechaDeCaducidad">Null si no caduca.</param>
/// <param name="FechaDeUltimoUso">Null si no se ha usado nunca. Se apunta como mucho cada 5 minutos.</param>
public sealed record RespuestaDeToken(
    Guid Id,
    string Nombre,
    DateTimeOffset FechaDeCreacion,
    DateTimeOffset? FechaDeCaducidad,
    DateTimeOffset? FechaDeUltimoUso);

/// <summary>201 de <c>POST /cuentas/tokens</c>.</summary>
/// <param name="Token">
/// El valor en claro, para la cabecera <c>Authorization: Bearer</c>. Solo viaja aquí: no se guarda
/// y no se puede volver a ver.
/// </param>
/// <param name="FechaDeCaducidad">Null si no caduca.</param>
public sealed record RespuestaDeTokenCreado(
    Guid Id,
    string Nombre,
    string Token,
    DateTimeOffset? FechaDeCaducidad);
