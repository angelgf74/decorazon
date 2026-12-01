using Decorazon.Aplicacion.Tests.Dobles;
using Decorazon.Aplicacion.Tokens;
using Decorazon.Dominio.Usuarios;

namespace Decorazon.Aplicacion.Tests.Tokens;

public class AccesoConTokenPersonalTests
{
    private const string Correo = "alguien@ejemplo.com";

    private readonly RepositorioDeUsuariosEnMemoria _usuarios = new();
    private readonly RepositorioDeTokensPersonalesEnMemoria _tokens;
    private readonly GeneradorDeTokensPredecible _generador = new();
    private readonly RelojFalso _reloj = new(new DateTimeOffset(2026, 1, 1, 12, 0, 0, TimeSpan.Zero));

    public AccesoConTokenPersonalTests() => _tokens = new RepositorioDeTokensPersonalesEnMemoria(_usuarios);

    private AccesoConTokenPersonal CasoDeUso => new(_tokens, _generador, _reloj);

    [Fact]
    public async Task ValorSinPrefijo_NullSinConsultarElRepositorio()
    {
        var resultado = await CasoDeUso.AutenticarAsync("eyJhbGciOi.un.jwt");

        Assert.Null(resultado);
        Assert.Equal(0, _tokens.Busquedas);
        Assert.Equal(0, _tokens.EscriturasDeUso);
    }

    [Fact]
    public async Task ValorVacio_Null()
    {
        Assert.Null(await CasoDeUso.AutenticarAsync(""));
        Assert.Equal(0, _tokens.Busquedas);
    }

    [Fact]
    public async Task TokenDesconocido_Null()
    {
        Assert.Null(await CasoDeUso.AutenticarAsync("dcz_no-existe"));
        Assert.Equal(1, _tokens.Busquedas);
        Assert.Equal(0, _tokens.EscriturasDeUso);
    }

    [Fact]
    public async Task TokenCaducado_Null()
    {
        var (_, valor) = await DarDeAltaTokenAsync(30);
        _reloj.Avanzar(TimeSpan.FromDays(30));

        Assert.Null(await CasoDeUso.AutenticarAsync(valor));
        Assert.Equal(0, _tokens.EscriturasDeUso);
    }

    [Fact]
    public async Task TokenVigente_DevuelveElAccesoYApuntaElUso()
    {
        var (usuario, valor) = await DarDeAltaTokenAsync(30);

        var acceso = await CasoDeUso.AutenticarAsync(valor);

        Assert.NotNull(acceso);
        Assert.Equal(usuario.Id, acceso.UsuarioId);
        Assert.Equal(Correo, acceso.Correo);
        Assert.Equal(_tokens.Todos[0].Id, acceso.TokenId);
        Assert.Equal(_reloj.Ahora, _tokens.UltimoUsoDe(acceso.TokenId));
    }

    [Fact]
    public async Task TokenSinCaducidad_SigueValiendoConElTiempo()
    {
        var (_, valor) = await DarDeAltaTokenAsync(null);
        _reloj.Avanzar(TimeSpan.FromDays(3650));

        Assert.NotNull(await CasoDeUso.AutenticarAsync(valor));
    }

    /// <summary>Como el JWT: si la cuenta cambió de credenciales después de crearlo, el token ya no vale.</summary>
    [Fact]
    public async Task TokenDeUnaVersionDeCredencialesAnterior_Null()
    {
        var (usuario, valor) = await DarDeAltaTokenAsync(null);
        usuario.InvalidarSesiones();
        await _usuarios.ActualizarAsync(usuario);

        Assert.Null(await CasoDeUso.AutenticarAsync(valor));
        Assert.Equal(0, _tokens.EscriturasDeUso);
    }

    [Fact]
    public async Task DosUsosSeguidos_EscribenUnaSolaVez()
    {
        var (_, valor) = await DarDeAltaTokenAsync(30);

        await CasoDeUso.AutenticarAsync(valor);
        _reloj.Avanzar(TimeSpan.FromMinutes(1));
        await CasoDeUso.AutenticarAsync(valor);

        Assert.Equal(1, _tokens.EscriturasDeUso);
    }

    [Fact]
    public async Task PasadosCincoMinutos_VuelveAEscribir()
    {
        var (_, valor) = await DarDeAltaTokenAsync(30);

        await CasoDeUso.AutenticarAsync(valor);
        _reloj.Avanzar(TimeSpan.FromMinutes(5));
        await CasoDeUso.AutenticarAsync(valor);

        Assert.Equal(2, _tokens.EscriturasDeUso);
    }

    private async Task<(Usuario Usuario, string Valor)> DarDeAltaTokenAsync(int? dias)
    {
        var usuario = Usuario.Crear(
            CorreoElectronico.Crear(Correo), NombreDeUsuario.Crear("Ana"), "hash(x)", _reloj.Ahora);
        await _usuarios.AnadirAsync(usuario);

        var valor = TokenPersonal.Prefijo + _generador.GenerarToken();
        await _tokens.AnadirAsync(
            TokenPersonal.Crear(
                usuario.Id, NombreDeToken.Crear("Mi script"), _generador.Hashear(valor), _reloj.Ahora, dias,
                usuario.VersionDeCredenciales));

        return (usuario, valor);
    }
}
