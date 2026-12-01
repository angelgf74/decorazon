using Decorazon.Dominio.Usuarios;

namespace Decorazon.Dominio.Puertos;

/// <summary>Quién es el dueño de un token personal vigente y cuál es el token.</summary>
public sealed record AccesoConToken(Guid TokenId, Guid UsuarioId, string Correo);

public interface IRepositorioDeTokensPersonales
{
    /// <summary>
    /// Tokens de la cuenta que siguen valiendo para sus credenciales actuales (su
    /// <see cref="TokenPersonal.VersionDeCredenciales"/> es la del usuario), del más nuevo al
    /// más viejo. Los caducados también aparecen: la limpieza los conserva unos días.
    /// </summary>
    Task<IReadOnlyList<TokenPersonal>> ListarPorUsuarioAsync(
        Guid usuarioId,
        CancellationToken cancelacion = default);

    /// <summary>Guarda el token.</summary>
    /// <returns><c>false</c> si la cuenta ya no existe o el hash ya está guardado.</returns>
    Task<bool> AnadirAsync(TokenPersonal token, CancellationToken cancelacion = default);

    /// <summary>Borra el token y guarda.</summary>
    /// <returns><c>false</c> si no existe o es de otra cuenta.</returns>
    Task<bool> BorrarAsync(Guid usuarioId, Guid id, CancellationToken cancelacion = default);

    /// <summary>
    /// Borra todos los tokens de la cuenta y guarda, en una sola sentencia. No falla si no hay
    /// ninguno (o si otro los borró antes).
    /// </summary>
    /// <remarks>
    /// Es limpieza inmediata, no lo que los invalida: tras cambiar o restablecer la contraseña
    /// ya no valen desde el mismo guardado del usuario, porque su versión de credenciales deja
    /// de coincidir. Se llama después de ese guardado, y uno creado a la vez que el cambio que
    /// se escape de este borrado lo recoge la limpieza periódica.
    /// </remarks>
    Task BorrarTodosDeUsuarioAsync(Guid usuarioId, CancellationToken cancelacion = default);

    /// <summary>
    /// El acceso del token con ese hash si existe, no ha caducado, su cuenta sigue viva y su
    /// versión de credenciales es la de la cuenta.
    /// </summary>
    Task<AccesoConToken?> BuscarVigentePorHashAsync(
        string hash,
        DateTimeOffset ahora,
        CancellationToken cancelacion = default);

    /// <summary>Apunta el último uso. No escribe si el anterior tiene menos de 5 minutos.</summary>
    Task ApuntarUsoAsync(Guid tokenId, DateTimeOffset ahora, CancellationToken cancelacion = default);
}
