using Decorazon.Dominio.Puertos;
using Decorazon.Dominio.Usuarios;

namespace Decorazon.Aplicacion.Tokens;

public enum EstadoDeCrearToken
{
    Creado,

    /// <summary>Contraseña equivocada o cuenta inexistente: no se distinguen.</summary>
    ContrasenaIncorrecta,

    NombreNoValido,
    VigenciaNoValida,
    LimiteAlcanzado
}

/// <param name="Token">El token guardado, solo si se creó.</param>
/// <param name="Valor">El token en claro: solo existe aquí, no se guarda y no se puede recuperar.</param>
public sealed record ResultadoDeCrearToken(
    EstadoDeCrearToken Estado,
    TokenPersonal? Token = null,
    string? Valor = null);

/// <summary>Crea, lista y revoca los tokens personales de una cuenta.</summary>
public sealed class GestionDeTokens(
    IRepositorioDeUsuarios usuarios,
    IRepositorioDeTokensPersonales tokens,
    IGeneradorDeTokens generador,
    IHasheadorDeContrasenas hasheador,
    IReloj reloj)
{
    public Task<IReadOnlyList<TokenPersonal>> ListarAsync(
        Guid usuarioId,
        CancellationToken cancelacion = default) =>
        tokens.ListarPorUsuarioAsync(usuarioId, cancelacion);

    public async Task<ResultadoDeCrearToken> CrearAsync(
        Guid usuarioId,
        string contrasena,
        string nombre,
        int? diasDeVigencia,
        CancellationToken cancelacion = default)
    {
        // Crear un acceso permanente no basta con tener la sesión abierta: igual que borrar
        // la cuenta, pide la contraseña. Primero quién eres, luego qué pides.
        var usuario = await usuarios.BuscarPorIdAsync(usuarioId, cancelacion);

        if (usuario is null || !hasheador.Verificar(contrasena, usuario.HashDeContrasena))
        {
            return new ResultadoDeCrearToken(EstadoDeCrearToken.ContrasenaIncorrecta);
        }

        if (!NombreDeToken.TryCrear(nombre, out var nombreValido))
        {
            return new ResultadoDeCrearToken(EstadoDeCrearToken.NombreNoValido);
        }

        if (!TokenPersonal.EsVigenciaAdmitida(diasDeVigencia))
        {
            return new ResultadoDeCrearToken(EstadoDeCrearToken.VigenciaNoValida);
        }

        if ((await tokens.ListarPorUsuarioAsync(usuarioId, cancelacion)).Count >= TokenPersonal.MaximoPorUsuario)
        {
            return new ResultadoDeCrearToken(EstadoDeCrearToken.LimiteAlcanzado);
        }

        var valor = TokenPersonal.Prefijo + generador.GenerarToken();

        // La versión de credenciales es la del usuario con el que se ha comprobado la contraseña. Si
        // la contraseña cambia entre esa lectura y el guardado, el token nace con la versión vieja y
        // no vale nunca: no hace falta volver a leer la cuenta.
        var token = TokenPersonal.Crear(
            usuarioId, nombreValido, generador.Hashear(valor), reloj.Ahora, diasDeVigencia,
            usuario.VersionDeCredenciales);

        // false: la cuenta se borró entretanto (o, con 256 bits, un hash repetido). No se guardó nada.
        if (!await tokens.AnadirAsync(token, cancelacion))
        {
            return new ResultadoDeCrearToken(EstadoDeCrearToken.ContrasenaIncorrecta);
        }

        return new ResultadoDeCrearToken(EstadoDeCrearToken.Creado, token, valor);
    }

    /// <returns><c>false</c> si no existe o es de otra cuenta.</returns>
    public Task<bool> RevocarAsync(Guid usuarioId, Guid id, CancellationToken cancelacion = default) =>
        tokens.BorrarAsync(usuarioId, id, cancelacion);
}
