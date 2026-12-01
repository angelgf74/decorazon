using System.Text.RegularExpressions;

namespace Decorazon.Dominio.Usuarios;

/// <summary>
/// Nombre con el que el usuario reconoce un token personal («Mi script de copias»).
/// Se guarda tal cual lo escribió, solo sin espacios sobrantes.
/// </summary>
public sealed partial class NombreDeToken : IEquatable<NombreDeToken>
{
    public const int LongitudMaxima = 60;

    private NombreDeToken(string valor) => Valor = valor;

    public string Valor { get; }

    public static bool TryCrear(string? entrada, out NombreDeToken nombre)
    {
        nombre = null!;

        if (string.IsNullOrWhiteSpace(entrada))
        {
            return false;
        }

        var normalizado = EspaciosSeguidos().Replace(entrada.Trim(), " ");

        // Se mira ya normalizado: tabuladores y saltos de línea son espacios y se
        // han convertido en uno. Cualquier otro carácter de control se rechaza; el
        // nulo, además, no cabe en una columna de texto de PostgreSQL (22021).
        if (normalizado.Length > LongitudMaxima || normalizado.Any(char.IsControl))
        {
            return false;
        }

        nombre = new NombreDeToken(normalizado);
        return true;
    }

    public static NombreDeToken Crear(string entrada) =>
        TryCrear(entrada, out var nombre)
            ? nombre
            : throw new ArgumentException($"Nombre de token no válido: '{entrada}'.", nameof(entrada));

    public bool Equals(NombreDeToken? otro) =>
        otro is not null && string.Equals(Valor, otro.Valor, StringComparison.Ordinal);

    public override bool Equals(object? obj) => Equals(obj as NombreDeToken);

    public override int GetHashCode() => Valor.GetHashCode(StringComparison.Ordinal);

    public override string ToString() => Valor;

    [GeneratedRegex(@"\s+", RegexOptions.CultureInvariant)]
    private static partial Regex EspaciosSeguidos();
}
