using Decorazon.Dominio.Puertos;
using Decorazon.Dominio.Usuarios;

namespace Decorazon.Aplicacion.Tokens;

/// <summary>Reconoce a quien llama con un token personal en lugar de una sesión.</summary>
public sealed class AccesoConTokenPersonal(
    IRepositorioDeTokensPersonales tokens,
    IGeneradorDeTokens generador,
    IReloj reloj)
{
    /// <returns>
    /// El acceso, o <c>null</c> si el valor no es un token personal o es desconocido, caducado,
    /// de una cuenta borrada o de credenciales anteriores (se cambió la contraseña después de
    /// crearlo): todos son un 401 y no se distinguen.
    /// </returns>
    public async Task<AccesoConToken?> AutenticarAsync(string valor, CancellationToken cancelacion = default)
    {
        // En la API solo llega aquí lo que empieza por el prefijo (el selector manda el JWT a su
        // propio esquema); se comprueba igual para no gastar una consulta en un valor que no lo es.
        if (valor is null || !valor.StartsWith(TokenPersonal.Prefijo, StringComparison.Ordinal))
        {
            return null;
        }

        var ahora = reloj.Ahora;
        var acceso = await tokens.BuscarVigentePorHashAsync(generador.Hashear(valor), ahora, cancelacion);

        if (acceso is not null)
        {
            await tokens.ApuntarUsoAsync(acceso.TokenId, ahora, cancelacion);
        }

        return acceso;
    }
}
