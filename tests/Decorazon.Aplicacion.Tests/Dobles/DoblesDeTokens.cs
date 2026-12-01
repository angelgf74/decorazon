using Decorazon.Dominio.Puertos;
using Decorazon.Dominio.Usuarios;

namespace Decorazon.Aplicacion.Tests.Dobles;

/// <summary>
/// Tokens en memoria con las reglas del puerto: el último uso solo se escribe si el anterior
/// tiene 5 minutos o más, y <see cref="QuitarTodosDeUsuarioAsync"/> solo hace seguimiento: los
/// tokens desaparecen cuando el <see cref="RepositorioDeUsuariosEnMemoria"/> confirma un guardado.
/// </summary>
public sealed class RepositorioDeTokensPersonalesEnMemoria : IRepositorioDeTokensPersonales
{
    private static readonly TimeSpan MinimoEntreUsos = TimeSpan.FromMinutes(5);

    private readonly RepositorioDeUsuariosEnMemoria _usuarios;
    private readonly List<TokenPersonal> _tokens = [];
    private readonly Dictionary<Guid, DateTimeOffset> _ultimoUso = [];
    private readonly HashSet<Guid> _pendientesDeQuitar = [];

    public RepositorioDeTokensPersonalesEnMemoria(RepositorioDeUsuariosEnMemoria usuarios)
    {
        _usuarios = usuarios;
        _usuarios.Confirmado += usuario =>
        {
            if (_pendientesDeQuitar.Remove(usuario.Id))
            {
                _tokens.RemoveAll(token => token.UsuarioId == usuario.Id);
            }
        };
    }

    public IReadOnlyList<TokenPersonal> Todos => _tokens;

    /// <summary>Cuántas veces se escribió el último uso en «base de datos».</summary>
    public int EscriturasDeUso { get; private set; }

    /// <summary>Cuántas búsquedas por hash se han hecho: permite afirmar que no se consultó.</summary>
    public int Busquedas { get; private set; }

    public DateTimeOffset? UltimoUsoDe(Guid tokenId) =>
        _ultimoUso.TryGetValue(tokenId, out var uso) ? uso : null;

    public Task<IReadOnlyList<TokenPersonal>> ListarPorUsuarioAsync(
        Guid usuarioId,
        CancellationToken cancelacion = default) =>
        Task.FromResult<IReadOnlyList<TokenPersonal>>(
            _tokens.Where(token => token.UsuarioId == usuarioId)
                .OrderByDescending(token => token.FechaDeCreacion)
                .ToList());

    public Task<bool> AnadirAsync(TokenPersonal token, CancellationToken cancelacion = default)
    {
        if (_usuarios.Todos.All(usuario => usuario.Id != token.UsuarioId)
            || _tokens.Any(existente => existente.HashDelToken == token.HashDelToken))
        {
            return Task.FromResult(false);
        }

        _tokens.Add(token);
        return Task.FromResult(true);
    }

    public Task<bool> BorrarAsync(Guid usuarioId, Guid id, CancellationToken cancelacion = default) =>
        Task.FromResult(_tokens.RemoveAll(token => token.Id == id && token.UsuarioId == usuarioId) > 0);

    public Task QuitarTodosDeUsuarioAsync(Guid usuarioId, CancellationToken cancelacion = default)
    {
        _pendientesDeQuitar.Add(usuarioId);
        return Task.CompletedTask;
    }

    public Task<AccesoConToken?> BuscarVigentePorHashAsync(
        string hash,
        DateTimeOffset ahora,
        CancellationToken cancelacion = default)
    {
        Busquedas++;

        var token = _tokens.FirstOrDefault(t => t.HashDelToken == hash && t.EstaVigente(ahora));
        var usuario = token is null ? null : _usuarios.Todos.FirstOrDefault(u => u.Id == token.UsuarioId);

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
}
