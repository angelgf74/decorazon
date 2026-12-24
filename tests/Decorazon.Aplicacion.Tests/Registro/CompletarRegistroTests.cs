using Decorazon.Aplicacion.Disenos;
using Decorazon.Aplicacion.Registro;
using Decorazon.Aplicacion.Tests.Dobles;
using Decorazon.Dominio.Disenos;
using Decorazon.Dominio.Registro;
using Decorazon.Dominio.Usuarios;

namespace Decorazon.Aplicacion.Tests.Registro;

public class CompletarRegistroTests
{
    private const string ContrasenaValida = "una-contrasena-larga";
    private const string NombreValido = "Ana Pérez";

    private const string ContenidoA =
        """{"formato":1,"estancia":{"a":true},"aberturas":[],"estructura":[],"elementos":[]}""";

    private const string ContenidoB =
        """{"formato":1,"estancia":{"b":true},"aberturas":[],"estructura":[],"elementos":[]}""";

    private readonly RepositorioDeUsuariosEnMemoria _usuarios = new();
    private readonly RepositorioDeDisenosEnMemoria _disenos = new();
    private readonly RepositorioDeSolicitudesEnMemoria _solicitudes = new();
    private readonly GeneradorDeTokensPredecible _tokens = new();
    private readonly EnviadorDeCorreoEspia _correo = new();
    private readonly HasheadorFalso _hasheador = new();
    private readonly EmisorDeAccesoFalso _emisor = new();
    private readonly RelojFalso _reloj = new(new DateTimeOffset(2026, 1, 1, 12, 0, 0, TimeSpan.Zero));

    private CompletarRegistro CasoDeUso => new(_usuarios, _disenos, _solicitudes, _tokens, _hasheador, _emisor, _reloj);

    [Fact]
    public async Task TokenValido_CreaElUsuario()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com");

        var resultado = await CasoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);

        Assert.Equal(ResultadoDeCompletarRegistro.Completado, resultado.Resultado);
        var usuario = Assert.Single(_usuarios.Todos);
        Assert.Equal("alguien@ejemplo.com", usuario.Correo.Valor);
        Assert.Equal(NombreValido, usuario.Nombre.Valor);

        // La contraseña pasa por el hasheador, no se guarda tal cual. Que el
        // resultado sea criptográficamente sólido se comprueba donde toca,
        // en los tests del hasheador real: aquí el hasheador es un doble.
        Assert.NotEqual(ContrasenaValida, usuario.HashDeContrasena);
        Assert.Equal(_hasheador.Hashear(CrearContrasena(ContrasenaValida)), usuario.HashDeContrasena);
    }

    [Fact]
    public async Task Completado_DevuelveElAccesoElCorreoYElDisenoDeLaCuentaNueva()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com", new PeticionDeDiseno("Mi salón", "salon", ContenidoA));

        var alta = await CasoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);

        Assert.Equal("acceso-de-alguien@ejemplo.com", alta.Acceso?.Token);
        Assert.Equal("alguien@ejemplo.com", alta.Correo);
        Assert.Equal(Assert.Single(_disenos.Todos).Id, alta.DisenoId);
    }

    /// <summary>Quien no crea la cuenta no recibe sesión, sea cual sea el motivo.</summary>
    [Theory]
    [InlineData("caducado")]
    [InlineData("nombre")]
    [InlineData("contrasena")]
    [InlineData("conCuenta")]
    [InlineData("otroSeAdelanta")]
    [InlineData("usado")]
    public async Task SinCompletar_NoSeEmiteNingunAcceso(string caso)
    {
        var token = await PedirAltaDe("alguien@ejemplo.com", new PeticionDeDiseno("Mi salón", "salon", ContenidoA));
        switch (caso)
        {
            case "caducado": _reloj.Avanzar(SolicitudDeRegistro.Vigencia + TimeSpan.FromMinutes(1)); break;
            case "otroSeAdelanta": _usuarios.OtroSeAdelanta = true; break;
            case "usado": await CasoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida); break;
            case "conCuenta":
                await _usuarios.AnadirAsync(Usuario.Crear(
                    CorreoElectronico.Crear("alguien@ejemplo.com"), NombreDeUsuario.Crear("Otro"), "hash", _reloj.Ahora));
                break;
        }

        var emitidosAntes = _emisor.Emitidos;
        var alta = await CasoDeUso.EjecutarAsync(
            token, caso == "nombre" ? " " : NombreValido, caso == "contrasena" ? "corta" : ContrasenaValida);

        Assert.NotEqual(ResultadoDeCompletarRegistro.Completado, alta.Resultado);
        Assert.Equal(new AltaCompletada(alta.Resultado), alta);
        Assert.Equal(emitidosAntes, _emisor.Emitidos);
    }

    [Fact]
    public async Task SinDiseno_NoCreaDisenos()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com");

        await CasoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);

        Assert.Empty(_disenos.Todos);
    }

    [Fact]
    public async Task ElMismoToken_NoSirveDosVeces()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com");
        var casoDeUso = CasoDeUso;

        await casoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);
        var segundoIntento = await casoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);

        Assert.Equal(ResultadoDeCompletarRegistro.EnlaceNoValido, segundoIntento.Resultado);
        Assert.Single(_usuarios.Todos);
    }

    [Fact]
    public async Task SiOtraAltaDelMismoCorreoLlegaAntesAlGuardar_EnlaceNoValido()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com");
        _usuarios.OtroSeAdelanta = true;

        var resultado = await CasoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);

        Assert.Equal(ResultadoDeCompletarRegistro.EnlaceNoValido, resultado.Resultado);
        Assert.Empty(_usuarios.Todos);
    }

    [Fact]
    public async Task TokenCaducado_NoCreaCuenta()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com");

        _reloj.Avanzar(SolicitudDeRegistro.Vigencia + TimeSpan.FromMinutes(1));

        var resultado = await CasoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);

        Assert.Equal(ResultadoDeCompletarRegistro.EnlaceNoValido, resultado.Resultado);
        Assert.Empty(_usuarios.Todos);
    }

    [Fact]
    public async Task TokenInexistente_DevuelveElMismoErrorQueUnoCaducado()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com");
        _reloj.Avanzar(SolicitudDeRegistro.Vigencia + TimeSpan.FromMinutes(1));

        var caducado = await CasoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);
        var inventado = await CasoDeUso.EjecutarAsync("token-que-nunca-existio", NombreValido, ContrasenaValida);

        // Distinguirlos permitiría sondear qué tokens existieron alguna vez.
        Assert.Equal(caducado, inventado);
    }

    [Fact]
    public async Task ContrasenaDemasiadoCorta_NoCreaCuenta()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com");

        var resultado = await CasoDeUso.EjecutarAsync(token, NombreValido, "corta");

        Assert.Equal(ResultadoDeCompletarRegistro.ContrasenaNoValida, resultado.Resultado);
        Assert.Empty(_usuarios.Todos);
    }

    [Fact]
    public async Task ContrasenaInvalida_NoConsumeElToken()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com");
        var casoDeUso = CasoDeUso;

        await casoDeUso.EjecutarAsync(token, NombreValido, "corta");
        var reintento = await casoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);

        // Equivocarse al elegir contraseña no puede quemar el enlace: si lo hiciera,
        // un error de tecleo obligaría a pedir el alta otra vez.
        Assert.Equal(ResultadoDeCompletarRegistro.Completado, reintento.Resultado);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task NombreVacio_NoCreaCuenta(string nombre)
    {
        var token = await PedirAltaDe("alguien@ejemplo.com");

        var resultado = await CasoDeUso.EjecutarAsync(token, nombre, ContrasenaValida);

        Assert.Equal(ResultadoDeCompletarRegistro.NombreNoValido, resultado.Resultado);
        Assert.Empty(_usuarios.Todos);
    }

    [Fact]
    public async Task NombreInvalido_NoConsumeElToken()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com");
        var casoDeUso = CasoDeUso;

        await casoDeUso.EjecutarAsync(token, " ", ContrasenaValida);
        var reintento = await casoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);

        Assert.Equal(ResultadoDeCompletarRegistro.Completado, reintento.Resultado);
    }

    [Fact]
    public async Task SolicitudConDiseno_ElUsuarioNaceConEseDisenoYLaSolicitudQuedaSinEl()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com", new PeticionDeDiseno("Mi salón", "salon", ContenidoA));

        var resultado = await CasoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);

        Assert.Equal(ResultadoDeCompletarRegistro.Completado, resultado.Resultado);
        var usuario = Assert.Single(_usuarios.Todos);
        var diseno = Assert.Single(_disenos.Todos);
        Assert.Equal(usuario.Id, diseno.UsuarioId);
        Assert.Equal("Mi salón", diseno.Nombre.Valor);
        Assert.Equal(TipoDeEstancia.Salon, diseno.Tipo);
        Assert.Equal(ContenidoA, diseno.Contenido.Json);
        Assert.Equal(1, diseno.Version);
        Assert.Null(Assert.Single(_solicitudes.Todas).Diseno);
    }

    /// <summary>
    /// Review Focus 1: pedir el alta dos veces con diseños distintos. Solo el
    /// último enlace sirve y solo su diseño llega a la cuenta.
    /// </summary>
    [Fact]
    public async Task DosSolicitudesConDisenosDistintos_SoloVale_ElUltimoEnlaceYSuDiseno()
    {
        var tokenA = await PedirAltaDe("alguien@ejemplo.com", new PeticionDeDiseno("A", "salon", ContenidoA));
        var tokenB = await PedirAltaDe("alguien@ejemplo.com", new PeticionDeDiseno("B", "cocina", ContenidoB));
        var casoDeUso = CasoDeUso;

        var conLaPrimera = await casoDeUso.EjecutarAsync(tokenA, NombreValido, ContrasenaValida);

        Assert.Equal(ResultadoDeCompletarRegistro.EnlaceNoValido, conLaPrimera.Resultado);
        Assert.Empty(_usuarios.Todos);
        Assert.Empty(_disenos.Todos);

        var conLaSegunda = await casoDeUso.EjecutarAsync(tokenB, NombreValido, ContrasenaValida);

        Assert.Equal(ResultadoDeCompletarRegistro.Completado, conLaSegunda.Resultado);
        var diseno = Assert.Single(_disenos.Todos);
        Assert.Equal(ContenidoB, diseno.Contenido.Json);
        Assert.Equal("B", diseno.Nombre.Valor);
    }

    [Fact]
    public async Task ConDatosInvalidos_NoSeCreaElDisenoNiSeDescartaDeLaSolicitud()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com", new PeticionDeDiseno("A", "salon", ContenidoA));

        await CasoDeUso.EjecutarAsync(token, NombreValido, "corta");

        Assert.Empty(_disenos.Todos);
        Assert.NotNull(Assert.Single(_solicitudes.Todas).Diseno);
    }

    [Fact]
    public async Task UsuarioCreadoEntreSolicitudYFinalizacion_EnlaceNoValidoYElTokenQuedaGastado()
    {
        var token = await PedirAltaDe("alguien@ejemplo.com", new PeticionDeDiseno("A", "salon", ContenidoA));
        var guardadosAntes = _solicitudes.GuardadosSolicitados;
        var otro = Usuario.Crear(CorreoElectronico.Crear("alguien@ejemplo.com"), NombreDeUsuario.Crear("Otro"), "hash", _reloj.Ahora);
        await _usuarios.AnadirAsync(otro);
        var casoDeUso = CasoDeUso;

        var resultado = await casoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida);

        Assert.Equal(ResultadoDeCompletarRegistro.EnlaceNoValido, resultado.Resultado);
        Assert.Single(_usuarios.Todos);
        Assert.Empty(_disenos.Todos);
        Assert.Equal(guardadosAntes + 1, _solicitudes.GuardadosSolicitados);
        var solicitud = Assert.Single(_solicitudes.Todas);
        Assert.True(solicitud.EstaConsumida);
        Assert.Null(solicitud.Diseno);
        Assert.Equal(new AltaCompletada(ResultadoDeCompletarRegistro.EnlaceNoValido), await casoDeUso.EjecutarAsync(token, NombreValido, ContrasenaValida));
    }

    private static Contrasena CrearContrasena(string valor)
    {
        Assert.True(Contrasena.TryCrear(valor, out var contrasena));
        return contrasena;
    }

    private async Task<string> PedirAltaDe(string correo, PeticionDeDiseno? diseno = null)
    {
        var solicitar = new SolicitarRegistro(_usuarios, _solicitudes, _tokens, _correo, _reloj);
        await solicitar.EjecutarAsync(correo, diseno, token => token);

        return _tokens.UltimoTokenGenerado;
    }
}
