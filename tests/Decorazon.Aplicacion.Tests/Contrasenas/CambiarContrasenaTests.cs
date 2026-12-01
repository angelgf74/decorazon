using Microsoft.Extensions.Logging.Abstractions;
using Decorazon.Aplicacion.Contrasenas;
using Decorazon.Aplicacion.Tests.Dobles;
using Decorazon.Dominio.Usuarios;

namespace Decorazon.Aplicacion.Tests.Contrasenas;

/// <summary>
/// Cambiar la contraseña con la sesión iniciada, sabiendo la actual.
/// </summary>
public class CambiarContrasenaTests
{
    private const string ContrasenaActual = "la de siempre y once";
    private const string ContrasenaNueva = "una frase larga y nueva";
    private const string CorreoDelUsuario = "alguien@ejemplo.com";

    private readonly RepositorioDeUsuariosEnMemoria _usuarios = new();
    private readonly RepositorioDeSolicitudesDeContrasenaEnMemoria _solicitudes = new();
    private readonly EnviadorDeCorreoEspia _correo = new();
    private readonly HasheadorFalso _hasheador = new();
    private readonly RelojFalso _reloj = new(new DateTimeOffset(2026, 1, 1, 12, 0, 0, TimeSpan.Zero));

    private readonly RepositorioDeTokensPersonalesEnMemoria _tokensPersonales;

    public CambiarContrasenaTests() => _tokensPersonales = new RepositorioDeTokensPersonalesEnMemoria(_usuarios);

    private CambiarContrasena CasoDeUso =>
        new(_usuarios, _solicitudes, _tokensPersonales, _hasheador, _correo, _reloj, NullLogger<CambiarContrasena>.Instance);

    [Fact]
    public async Task ConLaActualCorrecta_CambiaLaContrasena()
    {
        var usuario = await DarDeAltaUsuario();

        var resultado = await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);

        Assert.Equal(ResultadoDeCambioDeContrasena.Correcto, resultado);
        Assert.True(_hasheador.Verificar(ContrasenaNueva, usuario.HashDeContrasena));
    }

    /// <summary>Criterio de aceptación explícito: la contraseña anterior deja de valer.</summary>
    [Fact]
    public async Task DespuesDeCambiar_LaContrasenaAnteriorYaNoVale()
    {
        var usuario = await DarDeAltaUsuario();

        Assert.True(_hasheador.Verificar(ContrasenaActual, usuario.HashDeContrasena));

        await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);

        Assert.False(_hasheador.Verificar(ContrasenaActual, usuario.HashDeContrasena));
    }

    [Fact]
    public async Task ConLaActualIncorrecta_NoCambiaNada()
    {
        var usuario = await DarDeAltaUsuario();
        var hashOriginal = usuario.HashDeContrasena;

        var resultado = await CasoDeUso.EjecutarAsync(usuario.Id, "esta no es", ContrasenaNueva);

        Assert.Equal(ResultadoDeCambioDeContrasena.CredencialesIncorrectas, resultado);
        Assert.Equal(hashOriginal, usuario.HashDeContrasena);
        Assert.Empty(_correo.ConfirmacionesDeCambioDeContrasena);
    }

    [Fact]
    public async Task SiLaCuentaSeBorraAntesDeGuardar_CredencialesIncorrectasYSinAviso()
    {
        var usuario = await DarDeAltaUsuario();
        _usuarios.OtroSeAdelanta = true;

        var resultado = await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);

        Assert.Equal(ResultadoDeCambioDeContrasena.CredencialesIncorrectas, resultado);
        Assert.Empty(_correo.ConfirmacionesDeCambioDeContrasena);
    }

    [Fact]
    public async Task UsuarioInexistente_RespondeLoMismoQueUnaContrasenaIncorrecta()
    {
        var resultado = await CasoDeUso.EjecutarAsync(Guid.NewGuid(), ContrasenaActual, ContrasenaNueva);

        Assert.Equal(ResultadoDeCambioDeContrasena.CredencialesIncorrectas, resultado);
    }

    [Fact]
    public async Task ContrasenaNuevaDemasiadoCorta_NoCambiaNada()
    {
        var usuario = await DarDeAltaUsuario();
        var hashOriginal = usuario.HashDeContrasena;

        var resultado = await CasoDeUso.EjecutarAsync(
            usuario.Id, ContrasenaActual, new string('x', Contrasena.LongitudMinima - 1));

        Assert.Equal(ResultadoDeCambioDeContrasena.ContrasenaNoValida, resultado);
        Assert.Equal(hashOriginal, usuario.HashDeContrasena);
        Assert.Empty(_correo.ConfirmacionesDeCambioDeContrasena);
    }

    [Fact]
    public async Task AlCambiar_AvisaPorCorreoALaCuenta()
    {
        var usuario = await DarDeAltaUsuario();

        await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);

        Assert.Equal(CorreoDelUsuario, Assert.Single(_correo.ConfirmacionesDeCambioDeContrasena));
    }

    [Fact]
    public async Task SiElCorreoFalla_ElCambioSeMantiene()
    {
        var usuario = await DarDeAltaUsuario();
        _correo.FallaAlEnviar = true;

        var resultado = await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);

        // El aviso es una cortesía de seguridad, no una condición: si se pierde,
        // la contraseña sigue cambiada.
        Assert.Equal(ResultadoDeCambioDeContrasena.Correcto, resultado);
        Assert.True(_hasheador.Verificar(ContrasenaNueva, usuario.HashDeContrasena));
    }

    [Fact]
    public async Task SeAnotaCuandoSeCambio()
    {
        var usuario = await DarDeAltaUsuario();
        _reloj.Avanzar(TimeSpan.FromMinutes(10));

        await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);

        Assert.Equal(_reloj.Ahora, usuario.FechaDeCambioDeContrasena);
    }

    [Fact]
    public async Task AlCambiar_InvalidaLosEnlacesDeRestablecimientoVivos()
    {
        var usuario = await DarDeAltaUsuario();
        var solicitud = SolicitudDeContrasena.Crear(usuario.Id, "hash(token)", _reloj.Ahora);
        await _solicitudes.AnadirAsync(solicitud);

        await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);

        Assert.False(solicitud.EstaVigente(_reloj.Ahora));
    }

    [Fact]
    public async Task ConLaActualIncorrecta_NoTocaLosEnlacesVivos()
    {
        var usuario = await DarDeAltaUsuario();
        var solicitud = SolicitudDeContrasena.Crear(usuario.Id, "hash(token)", _reloj.Ahora);
        await _solicitudes.AnadirAsync(solicitud);

        await CasoDeUso.EjecutarAsync(usuario.Id, "esta no es", ContrasenaNueva);

        Assert.True(solicitud.EstaVigente(_reloj.Ahora));
    }

    [Fact]
    public async Task AlCambiar_LaCuentaSeQuedaSinTokensPersonales()
    {
        var usuario = await DarDeAltaUsuario();
        await DarDeAltaToken(usuario);

        await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);

        Assert.Empty(_tokensPersonales.Todos);
    }

    [Fact]
    public async Task AlCambiar_NoTocaLosTokensDeOtraCuenta()
    {
        var usuario = await DarDeAltaUsuario();
        var otra = Usuario.Crear(
            CorreoElectronico.Crear("otra@ejemplo.com"), NombreDeUsuario.Crear("Berta"), "hash(x)", _reloj.Ahora);
        await _usuarios.AnadirAsync(otra);
        await DarDeAltaToken(otra);

        await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);

        Assert.Single(_tokensPersonales.Todos);
    }

    [Fact]
    public async Task ConLaActualIncorrecta_ConservaLosTokensPersonales()
    {
        var usuario = await DarDeAltaUsuario();
        await DarDeAltaToken(usuario);

        await CasoDeUso.EjecutarAsync(usuario.Id, "esta no es", ContrasenaNueva);

        Assert.Single(_tokensPersonales.Todos);
    }

    [Fact]
    public async Task SiElGuardadoFalla_LosTokensPersonalesSiguenAhiYSiguenValiendo()
    {
        var usuario = await DarDeAltaUsuario();
        var token = await DarDeAltaToken(usuario);
        _usuarios.OtroSeAdelanta = true;

        await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);

        Assert.Single(_tokensPersonales.Todos);
        Assert.NotNull(await _tokensPersonales.BuscarVigentePorHashAsync(token.HashDelToken, _reloj.Ahora));
        Assert.Single(await _tokensPersonales.ListarPorUsuarioAsync(usuario.Id));
    }

    /// <summary>
    /// Quitar los tokens de la tabla es limpieza: ya no valen desde el guardado del usuario. Si ese borrado
    /// falla, el cambio ya está hecho y tiene que decirse: responder con un error haría creer que la
    /// contraseña no cambió, y la de antes ya no vale.
    /// </summary>
    [Fact]
    public async Task SiFallaElBorradoDeLosTokens_ElCambioSeMantieneYSeAvisa()
    {
        var usuario = await DarDeAltaUsuario();
        var token = await DarDeAltaToken(usuario);
        _tokensPersonales.FallaAlBorrarTodos = true;

        var resultado = await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);

        Assert.Equal(ResultadoDeCambioDeContrasena.Correcto, resultado);
        Assert.True(_hasheador.Verificar(ContrasenaNueva, usuario.HashDeContrasena));
        Assert.Equal(CorreoDelUsuario, Assert.Single(_correo.ConfirmacionesDeCambioDeContrasena));
        // Sigue en la tabla, pero ya no vale: lo borrará la limpieza.
        Assert.Single(_tokensPersonales.Todos);
        Assert.Null(await _tokensPersonales.BuscarVigentePorHashAsync(token.HashDelToken, _reloj.Ahora));
    }

    /// <summary>
    /// La carrera de crear un token mientras se cambia la contraseña: el token se creó con la versión de
    /// credenciales de antes y se guarda después del cambio, cuando el borrado ya pasó. No vale ni se lista.
    /// </summary>
    [Fact]
    public async Task UnTokenDeAntesDelCambioQueSeGuardaDespues_NoValeNiSeLista()
    {
        var usuario = await DarDeAltaUsuario();
        var tardio = TokenPersonal.Crear(
            usuario.Id, NombreDeToken.Crear("Tardío"), "hash(tardio)", _reloj.Ahora, null, usuario.VersionDeCredenciales);

        await CasoDeUso.EjecutarAsync(usuario.Id, ContrasenaActual, ContrasenaNueva);
        Assert.True(await _tokensPersonales.AnadirAsync(tardio));

        Assert.Null(await _tokensPersonales.BuscarVigentePorHashAsync(tardio.HashDelToken, _reloj.Ahora));
        Assert.Empty(await _tokensPersonales.ListarPorUsuarioAsync(usuario.Id));
    }

    private async Task<TokenPersonal> DarDeAltaToken(Usuario usuario)
    {
        var token = TokenPersonal.Crear(
            usuario.Id, NombreDeToken.Crear("Mi script"), $"hash({Guid.NewGuid()})", _reloj.Ahora, 30,
            usuario.VersionDeCredenciales);
        await _tokensPersonales.AnadirAsync(token);

        return token;
    }

    private async Task<Usuario> DarDeAltaUsuario()
    {
        var usuario = Usuario.Crear(
            CorreoElectronico.Crear(CorreoDelUsuario), NombreDeUsuario.Crear("Ana"),
            $"hash({ContrasenaActual})", _reloj.Ahora);
        await _usuarios.AnadirAsync(usuario);

        return usuario;
    }
}
