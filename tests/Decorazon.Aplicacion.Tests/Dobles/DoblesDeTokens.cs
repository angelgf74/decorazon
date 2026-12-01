using Decorazon.Dominio.Puertos;
using Decorazon.Dominio.Usuarios;

namespace Decorazon.Aplicacion.Tests.Dobles;

/// <summary>
/// Tokens en memoria con las reglas del puerto: el último uso solo se escribe si el anterior
/// tiene 5 minutos o más, y un token solo vale (y solo se lista) si su versión de credenciales es
/// la que tiene guardada su cuenta en el <see cref="RepositorioDeUsuariosEnMemoria"/>.
/// </summary>
public sealed class RepositorioDeTokensPersonalesEnMemoria(RepositorioDeUsuariosEnMemoria usuarios)
    : IRepositorioDeTokensPersonales
{
    private static readonly TimeSpan MinimoEntreUsos = TimeSpan.FromMinutes(5);

    private readonly List<TokenPersonal> _tokens = [];
    private readonly Dictionary<Guid, DateTimeOffset> _ultimoUso = [];

    public IReadOnlyList<TokenPersonal> Todos => _tokens;

    /// <summary>Cuántas veces se escribió el último uso en «base de datos».</summary>
    public int EscriturasDeUso { get; private set; }

    /// <summary>Cuántas búsquedas por hash se han hecho: permite afirmar que no se consultó.</summary>
    public int Busquedas { get; private set; }

    /// <summary>
    /// Si está a <c>true</c>, <see cref="BorrarTodosDeUsuarioAsync"/> revienta como una base caída.
    /// Sirve para comprobar que el cambio de contraseña sobrevive a que falle ese borrado.
    /// </summary>
    public bool FallaAlBorrarTodos { get; set; }

    public DateTimeOffset? UltimoUsoDe(Guid tokenId) =>
        _ultimoUso.TryGetValue(tokenId, out var uso) ? uso : null;

    public Task<IReadOnlyList<TokenPersonal>> ListarPorUsuarioAsync(
        Guid usuarioId,
        CancellationToken cancelacion = default) =>
        Task.FromResult<IReadOnlyList<TokenPersonal>>(
            _tokens.Where(token => token.UsuarioId == usuarioId && DeLaVersionGuardada(token))
                .OrderByDescending(token => token.FechaDeCreacion)
                .ToList());

    public Task<bool> AnadirAsync(TokenPersonal token, CancellationToken cancelacion = default)
    {
        if (usuarios.Todos.All(usuario => usuario.Id != token.UsuarioId)
            || _tokens.Any(existente => existente.HashDelToken == token.HashDelToken))
        {
            return Task.FromResult(false);
        }

        _tokens.Add(token);
        return Task.FromResult(true);
    }

    public Task<bool> BorrarAsync(Guid usuarioId, Guid id, CancellationToken cancelacion = default) =>
        Task.FromResult(_tokens.RemoveAll(token => token.Id == id && token.UsuarioId == usuarioId) > 0);

    public Task BorrarTodosDeUsuarioAsync(Guid usuarioId, CancellationToken cancelacion = default)
    {
        if (FallaAlBorrarTodos)
        {
            throw new InvalidOperationException("Fallo simulado al borrar los tokens.");
        }

        _tokens.RemoveAll(token => token.UsuarioId == usuarioId);
        return Task.CompletedTask;
    }

    public Task<AccesoConToken?> BuscarVigentePorHashAsync(
        string hash,
        DateTimeOffset ahora,
        CancellationToken cancelacion = default)
    {
        Busquedas++;

        var token = _tokens.FirstOrDefault(t =>
            t.HashDelToken == hash && t.EstaVigente(ahora) && DeLaVersionGuardada(t));
        var usuario = token is null ? null : usuarios.Todos.FirstOrDefault(u => u.Id == token.UsuarioId);

        return Task.FromResult(
            token is null || usuario is null
                ? null
                : new AccesoConToken(token.Id, usuario.Id, usuario.Correo.Valor));
    }

    public Task ApuntarUsoAsync(Guid tokenId, DateTimeOffset ahora, CancellationToken cancelacion = default)
    {
        if (!_ultimoUso.TryGetValue(tokenId, out var anterior) || ahora - anterior >= MinimoEntreUsos)
        {
            _ultimoUso[tokenId] = ahora;
            EscriturasDeUso++;
        }

        return Task.CompletedTask;
    }

    private bool DeLaVersionGuardada(TokenPersonal token) =>
        token.VersionDeCredenciales == usuarios.VersionGuardadaDe(token.UsuarioId);
}
