using Decorazon.Dominio.Puertos;
using Decorazon.Dominio.Usuarios;
using Microsoft.EntityFrameworkCore;

namespace Decorazon.Infraestructura.Persistencia;

public sealed class RepositorioDeTokensPersonalesEf(DecorazonDbContext contexto) : IRepositorioDeTokensPersonales
{
    /// <summary>Por debajo de esto no se vuelve a escribir el último uso: no se escribe en cada petición.</summary>
    private static readonly TimeSpan MinimoEntreUsos = TimeSpan.FromMinutes(5);

    // La unión con usuarios deja fuera los de otra versión de credenciales: ya no valen, y ni Mi
    // cuenta ni el tope de 10 deben verlos aunque sigan en la tabla hasta la limpieza.
    public async Task<IReadOnlyList<TokenPersonal>> ListarPorUsuarioAsync(
        Guid usuarioId,
        CancellationToken cancelacion = default) =>
        await contexto.TokensPersonales
            .AsNoTracking()
            .Where(token => token.UsuarioId == usuarioId)
            .Join(
                contexto.Usuarios,
                token => token.UsuarioId,
                usuario => usuario.Id,
                (token, usuario) => new { Token = token, Usuario = usuario })
            .Where(par => par.Token.VersionDeCredenciales == par.Usuario.VersionDeCredenciales)
            .Select(par => par.Token)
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

    // Un DELETE directo, sin cargar ni rastrear nada: si otro ya los borró (una revocación, la
    // limpieza) afecta a menos filas y ya está, en vez de una excepción de concurrencia.
    public Task BorrarTodosDeUsuarioAsync(Guid usuarioId, CancellationToken cancelacion = default) =>
        contexto.TokensPersonales
            .Where(token => token.UsuarioId == usuarioId)
            .ExecuteDeleteAsync(cancelacion);

    // La caducidad se filtra en la consulta con la misma regla que TokenPersonal.EstaVigente
    // (vale hasta el instante anterior a caducar), y la unión con usuarios trae el correo, deja
    // fuera un token cuya cuenta ya no existe y uno de otra versión de credenciales: así un
    // token que se cuele después del borrado de un cambio de contraseña nunca autentica.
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
                (token, usuario) => new { Token = token, Usuario = usuario })
            .Where(par => par.Token.VersionDeCredenciales == par.Usuario.VersionDeCredenciales)
            .Select(par => new AccesoConToken(par.Token.Id, par.Usuario.Id, par.Usuario.Correo.Valor))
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
