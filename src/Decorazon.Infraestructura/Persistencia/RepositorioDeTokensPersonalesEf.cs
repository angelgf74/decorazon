using Decorazon.Dominio.Puertos;
using Decorazon.Dominio.Usuarios;
using Microsoft.EntityFrameworkCore;

namespace Decorazon.Infraestructura.Persistencia;

public sealed class RepositorioDeTokensPersonalesEf(DecorazonDbContext contexto) : IRepositorioDeTokensPersonales
{
    /// <summary>Por debajo de esto no se vuelve a escribir el último uso: no se escribe en cada petición.</summary>
    private static readonly TimeSpan MinimoEntreUsos = TimeSpan.FromMinutes(5);

    public async Task<IReadOnlyList<TokenPersonal>> ListarPorUsuarioAsync(
        Guid usuarioId,
        CancellationToken cancelacion = default) =>
        await contexto.TokensPersonales
            .AsNoTracking()
            .Where(token => token.UsuarioId == usuarioId)
            .OrderByDescending(token => token.FechaDeCreacion)
            .ToListAsync(cancelacion);

    // El tope de TokenPersonal.MaximoPorUsuario lo comprueba el caso de uso contando antes de
    // llamar aquí, y no es atómico: dos creaciones a la vez con 9 tokens pueden dejar 11. Se
    // acepta (plan 31): el tope es de higiene, no de seguridad, y no merece un bloqueo.
    public async Task<bool> AnadirAsync(TokenPersonal token, CancellationToken cancelacion = default)
    {
        await contexto.TokensPersonales.AddAsync(token, cancelacion);

        try
        {
            await contexto.SaveChangesAsync(cancelacion);
            return true;
        }
        catch (DbUpdateException excepcion) when (
            ErroresDePostgres.EsUnicidadViolada(excepcion) || ErroresDePostgres.EsClaveForaneaViolada(excepcion))
        {
            // 23505: el hash ya está guardado (el índice único). 23503: la cuenta se borró entre
            // comprobar la contraseña y guardar. Nada se ha escrito; se olvida lo rastreado para
            // que el siguiente guardado de este contexto no lo reintente.
            contexto.ChangeTracker.Clear();
            return false;
        }
    }

    // Usuario e id en el mismo DELETE: un token ajeno no se toca y responde igual que uno inexistente.
    public async Task<bool> BorrarAsync(Guid usuarioId, Guid id, CancellationToken cancelacion = default) =>
        await contexto.TokensPersonales
            .Where(token => token.UsuarioId == usuarioId && token.Id == id)
            .ExecuteDeleteAsync(cancelacion) > 0;

    // Solo rastrea, como RepositorioDeDisenosEf.Anadir: el DELETE va en el SaveChanges de
    // IRepositorioDeUsuarios.ActualizarAsync, que comparte el contexto. Si ese guardado falla,
    // no se borra ninguno.
    public async Task QuitarTodosDeUsuarioAsync(Guid usuarioId, CancellationToken cancelacion = default)
    {
        var deLaCuenta = await contexto.TokensPersonales
            .Where(token => token.UsuarioId == usuarioId)
            .ToListAsync(cancelacion);

        contexto.TokensPersonales.RemoveRange(deLaCuenta);
    }

    // La caducidad se filtra en la consulta con la misma regla que TokenPersonal.EstaVigente
    // (vale hasta el instante anterior a caducar), y la unión con usuarios trae el correo y
    // deja fuera un token cuya cuenta ya no existe.
    public Task<AccesoConToken?> BuscarVigentePorHashAsync(
        string hash,
        DateTimeOffset ahora,
        CancellationToken cancelacion = default) =>
        contexto.TokensPersonales
            .AsNoTracking()
            .Where(token => token.HashDelToken == hash
                && (token.FechaDeCaducidad == null || token.FechaDeCaducidad > ahora))
            .Join(
                contexto.Usuarios,
                token => token.UsuarioId,
                usuario => usuario.Id,
                (token, usuario) => new AccesoConToken(token.Id, usuario.Id, usuario.Correo.Valor))
            .FirstOrDefaultAsync(cancelacion);

    // Un UPDATE directo, sin cargar el token: la condición de los 5 minutos va en el WHERE, así
    // que no hay lectura previa que se quede vieja si llegan dos peticiones a la vez.
    public Task ApuntarUsoAsync(Guid tokenId, DateTimeOffset ahora, CancellationToken cancelacion = default)
    {
        var limite = ahora - MinimoEntreUsos;

        return contexto.TokensPersonales
            .Where(token => token.Id == tokenId
                && (token.FechaDeUltimoUso == null || token.FechaDeUltimoUso <= limite))
            .ExecuteUpdateAsync(
                cambios => cambios.SetProperty(token => token.FechaDeUltimoUso, (DateTimeOffset?)ahora),
                cancelacion);
    }
}
