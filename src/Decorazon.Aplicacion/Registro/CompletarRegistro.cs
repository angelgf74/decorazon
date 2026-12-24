using Decorazon.Dominio.Disenos;
using Decorazon.Dominio.Puertos;
using Decorazon.Dominio.Usuarios;

namespace Decorazon.Aplicacion.Registro;

/// <summary>
/// Paso 2 del alta: el usuario abre el enlace, dice su nombre y elige contraseña.
/// Es el único camino por el que nace un <see cref="Usuario"/>. Si la solicitud
/// traía un diseño, la cuenta nace ya con él. Quien la crea recibe también su sesión:
/// ha demostrado que lee ese correo y acaba de elegir la contraseña.
/// </summary>
public sealed class CompletarRegistro(
    IRepositorioDeUsuarios usuarios,
    IRepositorioDeDisenos disenos,
    IRepositorioDeSolicitudesDeRegistro solicitudes,
    IGeneradorDeTokens generadorDeTokens,
    IHasheadorDeContrasenas hasheador,
    IEmisorDeAcceso emisorDeAcceso,
    IReloj reloj)
{
    public async Task<AltaCompletada> EjecutarAsync(
        string token,
        string nombreIndicado,
        string contrasenaIndicada,
        CancellationToken cancelacion = default)
    {
        // Los datos se validan antes de tocar el token: al revés, un error de
        // tecleo quemaría el enlace y obligaría a pedir otro.
        if (!NombreDeUsuario.TryCrear(nombreIndicado, out var nombre))
        {
            return new(ResultadoDeCompletarRegistro.NombreNoValido);
        }

        if (!Contrasena.TryCrear(contrasenaIndicada, out var contrasena))
        {
            return new(ResultadoDeCompletarRegistro.ContrasenaNoValida);
        }

        if (string.IsNullOrWhiteSpace(token))
        {
            return new(ResultadoDeCompletarRegistro.EnlaceNoValido);
        }

        var solicitud = await solicitudes.BuscarPorHashDelTokenAsync(
            generadorDeTokens.Hashear(token), cancelacion);

        // Inexistente, manipulado, caducado o ya usado comparten respuesta: un mensaje
        // distinto para cada caso permitiría sondear qué tokens existieron.
        if (solicitud is null || !solicitud.Consumir(reloj.Ahora))
        {
            return new(ResultadoDeCompletarRegistro.EnlaceNoValido);
        }

        // Carrera posible: dos solicitudes vivas para el mismo correo completadas a la vez.
        // La comprobación cubre el caso normal; el índice único de la base de datos
        // es la red de seguridad ante la simultaneidad real (AnadirAsync devuelve false).
        if (await usuarios.ExisteConCorreoAsync(solicitud.Correo, cancelacion))
        {
            // Se persiste el consumo igualmente: el token ya se ha gastado y no
            // debe poder reintentarse.
            solicitud.DescartarDiseno();
            await solicitudes.GuardarCambiosAsync(cancelacion);
            return new(ResultadoDeCompletarRegistro.EnlaceNoValido);
        }

        var usuario = Usuario.Crear(solicitud.Correo, nombre, hasheador.Hashear(contrasena), reloj.Ahora);

        // El diseño pendiente pasa a ser del usuario nuevo. Anadir solo lo rastrea, igual
        // que DescartarDiseno: nada se persiste hasta usuarios.AnadirAsync, que en producción
        // guarda el DbContext compartido por todos los repositorios, como en jornal. Ese único
        // guardado confirma a la vez usuario, diseño, consumo del token y solicitud sin diseño,
        // y no puede quedar ninguno a medias. solicitudes.GuardarCambiosAsync va después y es la
        // red de seguridad si algún adaptador no comparte contexto.
        Diseno? diseno = null;
        if (solicitud.Diseno is { } pendiente)
        {
            diseno = Diseno.Crear(usuario.Id, pendiente.Nombre, pendiente.Tipo, pendiente.Contenido, reloj.Ahora);
            disenos.Anadir(diseno);
            solicitud.DescartarDiseno();
        }

        // false: otra alta del mismo correo, o el mismo enlace usado a la vez, llegó antes.
        // No se ha escrito nada, y para quien llama es un enlace que ya no sirve.
        if (!await usuarios.AnadirAsync(usuario, cancelacion))
        {
            return new(ResultadoDeCompletarRegistro.EnlaceNoValido);
        }

        await solicitudes.GuardarCambiosAsync(cancelacion);

        // Lo último: sin cuenta guardada no hay sesión.
        return new(ResultadoDeCompletarRegistro.Completado, emisorDeAcceso.Emitir(usuario), usuario.Correo.Valor, diseno?.Id);
    }
}

/// <summary>Cómo ha acabado el alta. Todo lo que no es el resultado solo viene con <see cref="ResultadoDeCompletarRegistro.Completado"/>.</summary>
/// <param name="Acceso">La sesión de la cuenta recién creada.</param>
/// <param name="Correo">El de la cuenta: la web dice con cuál se ha entrado, porque el enlace pudo pedirlo otra persona.</param>
/// <param name="DisenoId">El diseño que viajó con la solicitud, ya en la cuenta.</param>
public sealed record AltaCompletada(
    ResultadoDeCompletarRegistro Resultado,
    AccesoEmitido? Acceso = null,
    string? Correo = null,
    Guid? DisenoId = null);

public enum ResultadoDeCompletarRegistro
{
    Completado,

    /// <summary>Token inexistente, manipulado, caducado o ya consumido.</summary>
    EnlaceNoValido,

    NombreNoValido,

    ContrasenaNoValida
}
