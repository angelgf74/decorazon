using Decorazon.Dominio.Usuarios;

namespace Decorazon.Dominio.Puertos;

/// <summary>Quién es el dueño de un token personal vigente y cuál es el token.</summary>
public sealed record AccesoConToken(Guid TokenId, Guid UsuarioId, string Correo);

public interface IRepositorioDeTokensPersonales
{
    /// <summary>Tokens de la cuenta, del más nuevo al más viejo.</summary>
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
    /// Marca para borrar todos los tokens de la cuenta. Solo hace seguimiento: lo confirma
    /// el <see cref="IRepositorioDeUsuarios.ActualizarAsync"/> del usuario, en la misma
    /// transacción que el cambio de contraseña.
    /// </summary>
    Task QuitarTodosDeUsuarioAsync(Guid usuarioId, CancellationToken cancelacion = default);

    /// <summary>El acceso del token con ese hash si existe, no ha caducado y su cuenta sigue viva.</summary>
    Task<AccesoConToken?> BuscarVigentePorHashAsync(
        string hash,
        DateTimeOffset ahora,
        CancellationToken cancelacion = default);

    /// <summary>Apunta el último uso. No escribe si el anterior tiene menos de 5 minutos.</summary>
    Task ApuntarUsoAsync(Guid tokenId, DateTimeOffset ahora, CancellationToken cancelacion = default);
}
