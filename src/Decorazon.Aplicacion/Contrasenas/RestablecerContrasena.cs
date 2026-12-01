using Microsoft.Extensions.Logging;
using Decorazon.Dominio.Puertos;
using Decorazon.Dominio.Usuarios;

namespace Decorazon.Aplicacion.Contrasenas;

/// <summary>
/// Paso 2 del restablecimiento: el usuario abre el enlace del correo y elige
/// una contraseña nueva.
/// </summary>
public sealed class RestablecerContrasena(
    IRepositorioDeUsuarios usuarios,
    IRepositorioDeSolicitudesDeContrasena solicitudes,
    IRepositorioDeTokensPersonales tokensPersonales,
    IGeneradorDeTokens generadorDeTokens,
    IHasheadorDeContrasenas hasheador,
    IReloj reloj,
    ILogger<RestablecerContrasena> registro)
{
    public async Task<ResultadoDeRestablecerContrasena> EjecutarAsync(
        string token,
        string contrasenaIndicada,
        CancellationToken cancelacion = default)
    {
        // La contraseña se valida antes de tocar el token: al revés, un error de
        // tecleo quemaría el enlace y obligaría a pedir otro.
        if (!Contrasena.TryCrear(contrasenaIndicada, out var contrasena))
        {
            return ResultadoDeRestablecerContrasena.ContrasenaNoValida;
        }

        if (string.IsNullOrWhiteSpace(token))
        {
            return ResultadoDeRestablecerContrasena.EnlaceNoValido;
        }

        var solicitud = await solicitudes.BuscarPorHashDelTokenAsync(
            generadorDeTokens.Hashear(token), cancelacion);

        // Inexistente, manipulado, caducado o ya usado comparten respuesta: un
        // mensaje distinto para cada caso permitiría sondear qué tokens existieron.
        if (solicitud is null || !solicitud.Consumir(reloj.Ahora))
        {
            return ResultadoDeRestablecerContrasena.EnlaceNoValido;
        }

        var usuario = await usuarios.BuscarPorIdAsync(solicitud.UsuarioId, cancelacion);

        if (usuario is null)
        {
            // La cuenta se ha borrado entre el envío del correo y ahora. Se
            // persiste el consumo igualmente: el token ya se ha gastado.
            await solicitudes.GuardarCambiosAsync(cancelacion);
            return ResultadoDeRestablecerContrasena.EnlaceNoValido;
        }

        var ahora = reloj.Ahora;
        usuario.CambiarContrasena(hasheador.Hashear(contrasena), ahora);

        // Además del enlace usado, caen los demás que siguieran vivos: solo uno cambia la contraseña.
        foreach (var otra in await solicitudes.BuscarVivasPorUsuarioAsync(usuario.Id, cancelacion))
        {
            otra.Invalidar(ahora);
        }

        // Con el adaptador de EF ambas entidades viven en el mismo contexto, así
        // que este guardado escribe también el consumo del token, en una sola
        // transacción. La llamada siguiente es explícita para que la atomicidad no
        // dependa de ese detalle del adaptador.
        if (!await usuarios.ActualizarAsync(usuario, cancelacion))
        {
            // El mismo enlace se usó a la vez en otra petición, que llegó antes, o la cuenta
            // se borró entretanto. No se ha cambiado nada.
            return ResultadoDeRestablecerContrasena.EnlaceNoValido;
        }

        await solicitudes.GuardarCambiosAsync(cancelacion);

        await BorrarTokensPersonalesAsync(usuario.Id, cancelacion);

        return ResultadoDeRestablecerContrasena.Restablecida;
    }

    /// <summary>
    /// Los tokens personales dejaron de valer con el guardado del usuario (su versión de
    /// credenciales ya no es la de la cuenta); esto solo los quita de la tabla. Va al final y su
    /// fallo no deshace nada: la contraseña ya está cambiada y el enlace gastado, y responder con
    /// un error lo ocultaría. Lo que quede lo borra la limpieza periódica.
    /// </summary>
    private async Task BorrarTokensPersonalesAsync(Guid usuarioId, CancellationToken cancelacion)
    {
        try
        {
            await tokensPersonales.BorrarTodosDeUsuarioAsync(usuarioId, cancelacion);
        }
        catch (Exception excepcion) when (excepcion is not OperationCanceledException)
        {
            registro.LogError(excepcion, "No se pudieron borrar los tokens personales tras un restablecimiento de contraseña ya hecho.");
        }
    }
}

public enum ResultadoDeRestablecerContrasena
{
    Restablecida,

    /// <summary>Token inexistente, manipulado, caducado o ya consumido.</summary>
    EnlaceNoValido,

    ContrasenaNoValida
}
