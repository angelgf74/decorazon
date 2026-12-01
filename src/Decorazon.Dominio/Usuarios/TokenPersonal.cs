namespace Decorazon.Dominio.Usuarios;

/// <summary>
/// Token personal de acceso: un secreto de larga duración con el que un programa
/// llama a la API en nombre de un usuario. Solo se guarda su hash; el token en
/// claro se enseña una vez, al crearlo.
/// </summary>
public sealed class TokenPersonal
{
    /// <summary>Prefijo reconocible del token en claro, para distinguirlo de un JWT de sesión.</summary>
    public const string Prefijo = "dcz_";

    public const int MaximoPorUsuario = 10;

    private static readonly int[] VigenciasEnDias = [30, 90, 365];

    private TokenPersonal(
        Guid id,
        Guid usuarioId,
        NombreDeToken nombre,
        string hashDelToken,
        DateTimeOffset fechaDeCreacion,
        DateTimeOffset? fechaDeCaducidad,
        int versionDeCredenciales)
    {
        Id = id;
        UsuarioId = usuarioId;
        Nombre = nombre;
        HashDelToken = hashDelToken;
        FechaDeCreacion = fechaDeCreacion;
        FechaDeCaducidad = fechaDeCaducidad;
        VersionDeCredenciales = versionDeCredenciales;
    }

    /// <summary>Constructor para EF Core.</summary>
    private TokenPersonal()
    {
        Nombre = null!;
        HashDelToken = null!;
    }

    public Guid Id { get; private set; }

    public Guid UsuarioId { get; private set; }

    public NombreDeToken Nombre { get; private set; }

    /// <summary>Hash del token, nunca el token: quien lea esta tabla no debe poder usarlos.</summary>
    public string HashDelToken { get; private set; }

    public DateTimeOffset FechaDeCreacion { get; private set; }

    /// <summary>Nula si el token no caduca.</summary>
    public DateTimeOffset? FechaDeCaducidad { get; private set; }

    /// <summary>Nula si nunca se ha usado. La actualiza la base con una sentencia directa.</summary>
    public DateTimeOffset? FechaDeUltimoUso { get; private set; }

    /// <summary>
    /// La <see cref="Usuario.VersionDeCredenciales"/> de la cuenta al crearlo. El token solo vale
    /// mientras coincida con la del usuario: cambiar o restablecer la contraseña (o
    /// <see cref="Usuario.InvalidarSesiones"/>) la sube y lo deja muerto en el mismo guardado,
    /// igual que al JWT, aunque se cree a la vez que el cambio.
    /// </summary>
    public int VersionDeCredenciales { get; private set; }

    /// <summary>Vigencias admitidas: 30, 90 o 365 días, o sin caducidad (<c>null</c>).</summary>
    public static bool EsVigenciaAdmitida(int? dias) =>
        dias is null || VigenciasEnDias.Contains(dias.Value);

    public static TokenPersonal Crear(
        Guid usuarioId,
        NombreDeToken nombre,
        string hashDelToken,
        DateTimeOffset ahora,
        int? diasDeVigencia,
        int versionDeCredenciales)
    {
        if (usuarioId == Guid.Empty)
        {
            throw new ArgumentException("El token necesita un usuario.", nameof(usuarioId));
        }

        ArgumentNullException.ThrowIfNull(nombre);
        ArgumentException.ThrowIfNullOrWhiteSpace(hashDelToken);

        if (!EsVigenciaAdmitida(diasDeVigencia))
        {
            throw new ArgumentException(
                $"Vigencia no admitida: {diasDeVigencia} días.", nameof(diasDeVigencia));
        }

        // Usuario.VersionDeCredenciales empieza en 1: un 0 no coincidiría con ninguna cuenta.
        ArgumentOutOfRangeException.ThrowIfLessThan(versionDeCredenciales, 1);

        DateTimeOffset? caducidad = diasDeVigencia is { } dias ? ahora.AddDays(dias) : null;

        return new TokenPersonal(
            Guid.NewGuid(), usuarioId, nombre, hashDelToken, ahora, caducidad, versionDeCredenciales);
    }

    public bool EstaVigente(DateTimeOffset ahora) =>
        FechaDeCaducidad is null || ahora < FechaDeCaducidad;
}
