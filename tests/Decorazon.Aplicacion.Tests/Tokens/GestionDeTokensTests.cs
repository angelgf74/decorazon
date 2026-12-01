using Decorazon.Aplicacion.Tests.Dobles;
using Decorazon.Aplicacion.Tokens;
using Decorazon.Dominio.Usuarios;

namespace Decorazon.Aplicacion.Tests.Tokens;

public class GestionDeTokensTests
{
    private const string Contrasena = "la de siempre y once";

    private readonly RepositorioDeUsuariosEnMemoria _usuarios = new();
    private readonly RepositorioDeTokensPersonalesEnMemoria _tokens;
    private readonly GeneradorDeTokensPredecible _generador = new();
    private readonly HasheadorFalso _hasheador = new();
    private readonly RelojFalso _reloj = new(new DateTimeOffset(2026, 1, 1, 12, 0, 0, TimeSpan.Zero));

    public GestionDeTokensTests() => _tokens = new RepositorioDeTokensPersonalesEnMemoria(_usuarios);

    private GestionDeTokens CasoDeUso => new(_usuarios, _tokens, _generador, _hasheador, _reloj);

    [Fact]
    public async Task Crear_DevuelveUnValorConPrefijoYGuardaSoloSuHash()
    {
        var usuario = await DarDeAltaUsuario();

        var resultado = await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "Mi script", 90);

        Assert.Equal(EstadoDeCrearToken.Creado, resultado.Estado);
        Assert.StartsWith(TokenPersonal.Prefijo, resultado.Valor);
        Assert.Equal(TokenPersonal.Prefijo + _generador.UltimoTokenGenerado, resultado.Valor);
        var guardado = Assert.Single(_tokens.Todos);
        Assert.Same(guardado, resultado.Token);
        Assert.Equal(_generador.Hashear(resultado.Valor!), guardado.HashDelToken);
        Assert.NotEqual(resultado.Valor, guardado.HashDelToken);
        Assert.Equal("Mi script", guardado.Nombre.Valor);
        Assert.Equal(_reloj.Ahora.AddDays(90), guardado.FechaDeCaducidad);
    }

    [Fact]
    public async Task Crear_LlevaLaVersionDeCredencialesDeLaCuenta()
    {
        var usuario = await DarDeAltaUsuario();
        usuario.InvalidarSesiones();
        await _usuarios.ActualizarAsync(usuario);

        var resultado = await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "Mi script", 90);

        Assert.Equal(2, resultado.Token!.VersionDeCredenciales);
        Assert.Single(await CasoDeUso.ListarAsync(usuario.Id));
    }

    [Fact]
    public async Task Crear_SinCaducidad_NoPoneFecha()
    {
        var usuario = await DarDeAltaUsuario();

        var resultado = await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "Eterno", null);

        Assert.Equal(EstadoDeCrearToken.Creado, resultado.Estado);
        Assert.Null(resultado.Token!.FechaDeCaducidad);
    }

    [Fact]
    public async Task ConContrasenaIncorrecta_NoCreaNada()
    {
        var usuario = await DarDeAltaUsuario();

        var resultado = await CasoDeUso.CrearAsync(usuario.Id, "esta no es", "Mi script", 30);

        Assert.Equal(EstadoDeCrearToken.ContrasenaIncorrecta, resultado.Estado);
        Assert.Null(resultado.Token);
        Assert.Null(resultado.Valor);
        Assert.Empty(_tokens.Todos);
    }

    [Fact]
    public async Task ConCuentaInexistente_EsContrasenaIncorrecta()
    {
        var resultado = await CasoDeUso.CrearAsync(Guid.NewGuid(), Contrasena, "Mi script", 30);

        Assert.Equal(EstadoDeCrearToken.ContrasenaIncorrecta, resultado.Estado);
    }

    [Fact]
    public async Task ConNombreVacio_NombreNoValido()
    {
        var usuario = await DarDeAltaUsuario();

        var resultado = await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "   ", 30);

        Assert.Equal(EstadoDeCrearToken.NombreNoValido, resultado.Estado);
        Assert.Empty(_tokens.Todos);
    }

    [Fact]
    public async Task ConVigenciaDeSieteDias_VigenciaNoValida()
    {
        var usuario = await DarDeAltaUsuario();

        var resultado = await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "Mi script", 7);

        Assert.Equal(EstadoDeCrearToken.VigenciaNoValida, resultado.Estado);
        Assert.Empty(_tokens.Todos);
    }

    [Fact]
    public async Task ConDiezTokens_LimiteAlcanzado()
    {
        var usuario = await DarDeAltaUsuario();
        await LlenarHastaElTope(usuario);

        var resultado = await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "El undécimo", 30);

        Assert.Equal(EstadoDeCrearToken.LimiteAlcanzado, resultado.Estado);
        Assert.Equal(TokenPersonal.MaximoPorUsuario, _tokens.Todos.Count);
    }

    /// <summary>Los de credenciales anteriores ya no valen: no cuentan para el tope aunque sigan en la tabla.</summary>
    [Fact]
    public async Task ElTope_NoCuentaLosDeUnaVersionDeCredencialesAnterior()
    {
        var usuario = await DarDeAltaUsuario();
        await LlenarHastaElTope(usuario);
        usuario.InvalidarSesiones();
        await _usuarios.ActualizarAsync(usuario);

        var resultado = await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "El primero de la versión nueva", 30);

        Assert.Equal(EstadoDeCrearToken.Creado, resultado.Estado);
    }

    [Fact]
    public async Task ElTopeEsPorCuenta()
    {
        var usuario = await DarDeAltaUsuario();
        var otra = await DarDeAltaUsuario("otra@ejemplo.com");
        await LlenarHastaElTope(otra);

        var resultado = await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "El primero", 30);

        Assert.Equal(EstadoDeCrearToken.Creado, resultado.Estado);
    }

    [Fact]
    public async Task OrdenDeComprobacion_ContrasenaAntesQueNombre()
    {
        var usuario = await DarDeAltaUsuario();
        await LlenarHastaElTope(usuario);

        Assert.Equal(
            EstadoDeCrearToken.ContrasenaIncorrecta,
            (await CasoDeUso.CrearAsync(usuario.Id, "mal", "", 7)).Estado);
    }

    [Fact]
    public async Task OrdenDeComprobacion_NombreAntesQueVigencia()
    {
        var usuario = await DarDeAltaUsuario();
        await LlenarHastaElTope(usuario);

        Assert.Equal(
            EstadoDeCrearToken.NombreNoValido,
            (await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "", 7)).Estado);
    }

    [Fact]
    public async Task OrdenDeComprobacion_VigenciaAntesQueTope()
    {
        var usuario = await DarDeAltaUsuario();
        await LlenarHastaElTope(usuario);

        Assert.Equal(
            EstadoDeCrearToken.VigenciaNoValida,
            (await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "Nombre", 7)).Estado);
    }

    [Fact]
    public async Task Listar_DevuelveLosDeLaCuentaDelMasNuevoAlMasViejo()
    {
        var usuario = await DarDeAltaUsuario();
        var otra = await DarDeAltaUsuario("otra@ejemplo.com");
        await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "Viejo", 30);
        _reloj.Avanzar(TimeSpan.FromHours(1));
        await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "Nuevo", 30);
        await CasoDeUso.CrearAsync(otra.Id, Contrasena, "Ajeno", 30);

        var lista = await CasoDeUso.ListarAsync(usuario.Id);

        Assert.Equal(["Nuevo", "Viejo"], lista.Select(token => token.Nombre.Valor));
    }

    [Fact]
    public async Task Listar_NoDevuelveLosDeUnaVersionDeCredencialesAnterior()
    {
        var usuario = await DarDeAltaUsuario();
        await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "De antes", 30);
        usuario.InvalidarSesiones();
        await _usuarios.ActualizarAsync(usuario);

        Assert.Empty(await CasoDeUso.ListarAsync(usuario.Id));
    }

    [Fact]
    public async Task Revocar_BorraElTokenPropio()
    {
        var usuario = await DarDeAltaUsuario();
        var creado = (await CasoDeUso.CrearAsync(usuario.Id, Contrasena, "Mi script", 30)).Token!;

        Assert.True(await CasoDeUso.RevocarAsync(usuario.Id, creado.Id));
        Assert.Empty(_tokens.Todos);
    }

    [Fact]
    public async Task Revocar_UnoDeOtraCuenta_EsFalseYNoLoBorra()
    {
        var usuario = await DarDeAltaUsuario();
        var otra = await DarDeAltaUsuario("otra@ejemplo.com");
        var ajeno = (await CasoDeUso.CrearAsync(otra.Id, Contrasena, "Ajeno", 30)).Token!;

        Assert.False(await CasoDeUso.RevocarAsync(usuario.Id, ajeno.Id));
        Assert.Single(_tokens.Todos);
    }

    [Fact]
    public async Task Revocar_UnoInexistente_EsFalse()
    {
        var usuario = await DarDeAltaUsuario();

        Assert.False(await CasoDeUso.RevocarAsync(usuario.Id, Guid.NewGuid()));
    }

    private async Task LlenarHastaElTope(Usuario usuario)
    {
        for (var i = 0; i < TokenPersonal.MaximoPorUsuario; i++)
        {
            var resultado = await CasoDeUso.CrearAsync(usuario.Id, Contrasena, $"Token {i}", 30);
            Assert.Equal(EstadoDeCrearToken.Creado, resultado.Estado);
        }
    }

    private async Task<Usuario> DarDeAltaUsuario(string correo = "alguien@ejemplo.com")
    {
        var usuario = Usuario.Crear(
            CorreoElectronico.Crear(correo), NombreDeUsuario.Crear("Ana"),
            $"hash({Contrasena})", _reloj.Ahora);
        await _usuarios.AnadirAsync(usuario);

        return usuario;
    }
}
