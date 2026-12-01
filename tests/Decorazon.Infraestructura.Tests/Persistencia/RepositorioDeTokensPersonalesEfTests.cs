using Decorazon.Dominio.Puertos;
using Decorazon.Dominio.Usuarios;
using Decorazon.Infraestructura.Persistencia;
using Microsoft.EntityFrameworkCore;

namespace Decorazon.Infraestructura.Tests.Persistencia;

[Collection(ColeccionPostgres.Nombre)]
[Trait("Categoria", "Integracion")]
public sealed class RepositorioDeTokensPersonalesEfTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset Ahora = new(2026, 12, 1, 12, 0, 0, TimeSpan.Zero);

    private static Usuario NuevoUsuario(string correo) =>
        Usuario.Crear(CorreoElectronico.Crear(correo), NombreDeUsuario.Crear("Ana"), "hash", Ahora);

    private static TokenPersonal NuevoToken(
        Guid usuarioId,
        string hash,
        DateTimeOffset? creado = null,
        int? dias = 90,
        string nombre = "Mi script",
        int version = 1) =>
        TokenPersonal.Crear(usuarioId, NombreDeToken.Crear(nombre), hash, creado ?? Ahora, dias, version);

    /// <summary>Sube la versión de credenciales de la cuenta, como cambiar la contraseña, y la guarda.</summary>
    private static async Task InvalidarSesionesAsync(string cadena, Guid usuarioId)
    {
        await using var contexto = PostgresFixture.Contexto(cadena);
        var usuarios = new RepositorioDeUsuariosEf(contexto);
        var usuario = (await usuarios.BuscarPorIdAsync(usuarioId))!;
        usuario.InvalidarSesiones();
        Assert.True(await usuarios.ActualizarAsync(usuario));
    }

    private async Task<(string Cadena, Usuario Ana, Usuario Luis)> BaseConDosCuentasAsync()
    {
        var cadena = await postgres.NuevaBaseAsync();
        var ana = NuevoUsuario("ana@example.com");
        var luis = NuevoUsuario("luis@example.com");

        await using var contexto = PostgresFixture.Contexto(cadena);
        contexto.Usuarios.AddRange(ana, luis);
        await contexto.SaveChangesAsync();

        return (cadena, ana, luis);
    }

    private static async Task AnadirAsync(string cadena, params TokenPersonal[] tokens)
    {
        await using var contexto = PostgresFixture.Contexto(cadena);
        var repositorio = new RepositorioDeTokensPersonalesEf(contexto);

        foreach (var token in tokens)
        {
            Assert.True(await repositorio.AnadirAsync(token));
        }
    }

    /// <summary>Cuenta en otro contexto, otra conexión: lo que de verdad hay en la base.</summary>
    private static async Task<int> ContarAsync(string cadena, Guid usuarioId)
    {
        await using var lectura = PostgresFixture.Contexto(cadena);
        return await lectura.TokensPersonales.CountAsync(token => token.UsuarioId == usuarioId);
    }

    private static async Task<DateTimeOffset?> UltimoUsoAsync(string cadena, Guid tokenId)
    {
        await using var lectura = PostgresFixture.Contexto(cadena);
        return await lectura.TokensPersonales
            .Where(token => token.Id == tokenId)
            .Select(token => token.FechaDeUltimoUso)
            .SingleAsync();
    }

    // ------------------------------------------------------------ Añadir y listar

    [Fact]
    public async Task Los_tokens_anadidos_se_listan_por_cuenta_del_mas_nuevo_al_mas_viejo()
    {
        var (cadena, ana, luis) = await BaseConDosCuentasAsync();
        var viejo = NuevoToken(ana.Id, "h1", Ahora.AddDays(-2), dias: 90, nombre: "Viejo");
        var nuevo = NuevoToken(ana.Id, "h2", Ahora, dias: null, nombre: "Nuevo");
        var medio = NuevoToken(ana.Id, "h3", Ahora.AddDays(-1), nombre: "Medio");
        await AnadirAsync(cadena, viejo, nuevo, medio, NuevoToken(luis.Id, "h4", nombre: "De Luis"));

        await using var lectura = PostgresFixture.Contexto(cadena);
        var listado = await new RepositorioDeTokensPersonalesEf(lectura).ListarPorUsuarioAsync(ana.Id);

        Assert.Equal(["Nuevo", "Medio", "Viejo"], listado.Select(token => token.Nombre.Valor));

        var leido = listado[0];
        Assert.Equal(nuevo.Id, leido.Id);
        Assert.Equal(ana.Id, leido.UsuarioId);
        Assert.Equal("h2", leido.HashDelToken);
        Assert.Equal(Ahora, leido.FechaDeCreacion);
        Assert.Null(leido.FechaDeCaducidad);
        Assert.Null(leido.FechaDeUltimoUso);
        Assert.Equal(1, leido.VersionDeCredenciales);
        Assert.Equal(Ahora.AddDays(88), listado[2].FechaDeCaducidad);
    }

    /// <summary>
    /// Un token de credenciales anteriores ya no vale: no se lista (Mi cuenta y el tope de 10 no lo
    /// ven) ni autentica, aunque siga en la tabla hasta que alguien lo borre.
    /// </summary>
    [Fact]
    public async Task Ni_listar_ni_buscar_por_hash_devuelven_un_token_de_otra_version_de_credenciales()
    {
        var (cadena, ana, _) = await BaseConDosCuentasAsync();
        await AnadirAsync(cadena, NuevoToken(ana.Id, "de-la-version-1", dias: null, nombre: "Viejo"));
        await InvalidarSesionesAsync(cadena, ana.Id);
        var actual = NuevoToken(ana.Id, "de-la-version-2", nombre: "Actual", version: 2);
        await AnadirAsync(cadena, actual);

        await using var lectura = PostgresFixture.Contexto(cadena);
        var repositorio = new RepositorioDeTokensPersonalesEf(lectura);

        Assert.Null(await repositorio.BuscarVigentePorHashAsync("de-la-version-1", Ahora));
        Assert.Equal(
            new AccesoConToken(actual.Id, ana.Id, "ana@example.com"),
            await repositorio.BuscarVigentePorHashAsync("de-la-version-2", Ahora));
        Assert.Equal(["Actual"], (await repositorio.ListarPorUsuarioAsync(ana.Id)).Select(token => token.Nombre.Valor));
        Assert.Equal(2, await ContarAsync(cadena, ana.Id));
    }

    [Fact]
    public async Task Anadir_un_hash_ya_guardado_devuelve_false_y_el_repositorio_sigue_sirviendo()
    {
        var (cadena, ana, luis) = await BaseConDosCuentasAsync();
        await using var contexto = PostgresFixture.Contexto(cadena);
        var repositorio = new RepositorioDeTokensPersonalesEf(contexto);
        Assert.True(await repositorio.AnadirAsync(NuevoToken(ana.Id, "repetido")));

        Assert.False(await repositorio.AnadirAsync(NuevoToken(luis.Id, "repetido")));

        // Lo que no se pudo guardar no queda rastreado: el siguiente guardado no lo reintenta.
        Assert.True(await repositorio.AnadirAsync(NuevoToken(luis.Id, "otro")));
        Assert.Equal(1, await ContarAsync(cadena, ana.Id));
        Assert.Equal(1, await ContarAsync(cadena, luis.Id));
    }

    [Fact]
    public async Task Anadir_a_una_cuenta_borrada_devuelve_false()
    {
        var (cadena, ana, _) = await BaseConDosCuentasAsync();
        await using var contexto = PostgresFixture.Contexto(cadena);
        var repositorio = new RepositorioDeTokensPersonalesEf(contexto);
        await contexto.Usuarios.Where(usuario => usuario.Id == ana.Id).ExecuteDeleteAsync();

        Assert.False(await repositorio.AnadirAsync(NuevoToken(ana.Id, "h1")));

        Assert.Equal(0, await ContarAsync(cadena, ana.Id));
    }

    // ------------------------------------------------------------ Borrar

    [Fact]
    public async Task Borrar_solo_borra_el_token_si_es_de_la_cuenta()
    {
        var (cadena, ana, luis) = await BaseConDosCuentasAsync();
        var token = NuevoToken(ana.Id, "h1");
        await AnadirAsync(cadena, token);
        await using var contexto = PostgresFixture.Contexto(cadena);
        var repositorio = new RepositorioDeTokensPersonalesEf(contexto);

        Assert.False(await repositorio.BorrarAsync(luis.Id, token.Id));
        Assert.False(await repositorio.BorrarAsync(ana.Id, Guid.NewGuid()));
        Assert.Equal(1, await ContarAsync(cadena, ana.Id));

        Assert.True(await repositorio.BorrarAsync(ana.Id, token.Id));
        Assert.Equal(0, await ContarAsync(cadena, ana.Id));
        Assert.False(await repositorio.BorrarAsync(ana.Id, token.Id));
    }

    // ------------------------------------------------------------ Buscar por hash

    [Fact]
    public async Task Buscar_por_hash_devuelve_el_acceso_con_el_correo_de_la_cuenta_sin_rastrear_nada()
    {
        var (cadena, ana, luis) = await BaseConDosCuentasAsync();
        var deAna = NuevoToken(ana.Id, "de-ana", Ahora.AddDays(-10), dias: 30);
        var sinCaducidad = NuevoToken(luis.Id, "de-luis", Ahora.AddYears(-3), dias: null);
        await AnadirAsync(cadena, deAna, sinCaducidad);

        await using var lectura = PostgresFixture.Contexto(cadena);
        var repositorio = new RepositorioDeTokensPersonalesEf(lectura);

        Assert.Equal(
            new AccesoConToken(deAna.Id, ana.Id, "ana@example.com"),
            await repositorio.BuscarVigentePorHashAsync("de-ana", Ahora));
        Assert.Equal(
            new AccesoConToken(sinCaducidad.Id, luis.Id, "luis@example.com"),
            await repositorio.BuscarVigentePorHashAsync("de-luis", Ahora));
        Assert.Null(await repositorio.BuscarVigentePorHashAsync("desconocido", Ahora));
        Assert.Empty(lectura.ChangeTracker.Entries());
    }

    [Fact]
    public async Task Buscar_por_hash_no_devuelve_un_token_caducado()
    {
        var (cadena, ana, _) = await BaseConDosCuentasAsync();
        await AnadirAsync(cadena, NuevoToken(ana.Id, "h1", Ahora, dias: 30));
        var caducidad = Ahora.AddDays(30);

        await using var lectura = PostgresFixture.Contexto(cadena);
        var repositorio = new RepositorioDeTokensPersonalesEf(lectura);

        Assert.NotNull(await repositorio.BuscarVigentePorHashAsync("h1", caducidad.AddSeconds(-1)));
        // En el instante de caducar ya no vale, como en TokenPersonal.EstaVigente.
        Assert.Null(await repositorio.BuscarVigentePorHashAsync("h1", caducidad));
        Assert.Null(await repositorio.BuscarVigentePorHashAsync("h1", caducidad.AddDays(1)));
    }

    // ------------------------------------------------------------ Apuntar el uso

    [Fact]
    public async Task Apuntar_el_uso_escribe_la_primera_vez_y_no_vuelve_a_escribir_hasta_pasados_5_minutos()
    {
        var (cadena, ana, _) = await BaseConDosCuentasAsync();
        var token = NuevoToken(ana.Id, "h1");
        var otro = NuevoToken(ana.Id, "h2");
        await AnadirAsync(cadena, token, otro);
        await using var contexto = PostgresFixture.Contexto(cadena);
        var repositorio = new RepositorioDeTokensPersonalesEf(contexto);

        await repositorio.ApuntarUsoAsync(token.Id, Ahora);
        Assert.Equal(Ahora, await UltimoUsoAsync(cadena, token.Id));

        await repositorio.ApuntarUsoAsync(token.Id, Ahora.AddMinutes(5).AddSeconds(-1));
        Assert.Equal(Ahora, await UltimoUsoAsync(cadena, token.Id));

        await repositorio.ApuntarUsoAsync(token.Id, Ahora.AddMinutes(5));
        Assert.Equal(Ahora.AddMinutes(5), await UltimoUsoAsync(cadena, token.Id));

        Assert.Null(await UltimoUsoAsync(cadena, otro.Id));
        Assert.Empty(contexto.ChangeTracker.Entries());
    }

    // ------------------------------------------------------------ Borrar todos

    [Fact]
    public async Task Borrar_todos_borra_al_momento_solo_los_de_la_cuenta_sin_rastrear_nada()
    {
        var (cadena, ana, luis) = await BaseConDosCuentasAsync();
        await AnadirAsync(cadena, NuevoToken(ana.Id, "h1"), NuevoToken(ana.Id, "h2"), NuevoToken(luis.Id, "h3"));
        await using var contexto = PostgresFixture.Contexto(cadena);

        await new RepositorioDeTokensPersonalesEf(contexto).BorrarTodosDeUsuarioAsync(ana.Id);

        Assert.Equal(0, await ContarAsync(cadena, ana.Id));
        Assert.Equal(1, await ContarAsync(cadena, luis.Id));
        Assert.Empty(contexto.ChangeTracker.Entries());
    }

    [Fact]
    public async Task Borrar_todos_de_una_cuenta_sin_tokens_no_falla()
    {
        var (cadena, ana, luis) = await BaseConDosCuentasAsync();
        await AnadirAsync(cadena, NuevoToken(luis.Id, "h1"));
        await using var contexto = PostgresFixture.Contexto(cadena);

        await new RepositorioDeTokensPersonalesEf(contexto).BorrarTodosDeUsuarioAsync(ana.Id);

        Assert.Equal(1, await ContarAsync(cadena, luis.Id));
    }
}
