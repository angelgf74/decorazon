using Decorazon.Dominio.Usuarios;

namespace Decorazon.Dominio.Tests.Usuarios;

public class TokenPersonalTests
{
    private static readonly DateTimeOffset Momento = new(2026, 1, 1, 12, 0, 0, TimeSpan.Zero);

    private static readonly NombreDeToken Nombre = NombreDeToken.Crear("Mi script");

    private static TokenPersonal Crear(int? dias) =>
        TokenPersonal.Crear(Guid.NewGuid(), Nombre, "hash-del-token", Momento, dias);

    [Fact]
    public void Constantes()
    {
        Assert.Equal("dcz_", TokenPersonal.Prefijo);
        Assert.Equal(10, TokenPersonal.MaximoPorUsuario);
    }

    [Fact]
    public void Crear_ConNoventaDias_CaducaNoventaDiasDespues()
    {
        var token = Crear(90);

        Assert.Equal(Momento.AddDays(90), token.FechaDeCaducidad);
        Assert.Equal(Momento, token.FechaDeCreacion);
        Assert.Null(token.FechaDeUltimoUso);
        Assert.Equal(Nombre, token.Nombre);
        Assert.Equal("hash-del-token", token.HashDelToken);
        Assert.NotEqual(Guid.Empty, token.Id);
    }

    [Fact]
    public void Crear_SinVigencia_NoCaduca()
    {
        Assert.Null(Crear(null).FechaDeCaducidad);
    }

    [Fact]
    public void Crear_ConUnaVigenciaNoAdmitida_Lanza()
    {
        Assert.Throws<ArgumentException>(() => Crear(7));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    public void Crear_ConHashVacio_Lanza(string? hash)
    {
        Assert.ThrowsAny<ArgumentException>(() =>
            TokenPersonal.Crear(Guid.NewGuid(), Nombre, hash!, Momento, 30));
    }

    [Fact]
    public void EstaVigente_UnTicAntesDeCaducar()
    {
        var token = Crear(30);

        Assert.True(token.EstaVigente(Momento.AddDays(30).AddTicks(-1)));
    }

    [Fact]
    public void EstaVigente_EnElInstanteExactoDeCaducar_NoLoEsta()
    {
        var token = Crear(30);

        Assert.False(token.EstaVigente(Momento.AddDays(30)));
    }

    [Fact]
    public void EstaVigente_SinCaducidad_SiempreLoEsta()
    {
        Assert.True(Crear(null).EstaVigente(Momento.AddYears(100)));
    }

    [Theory]
    [InlineData(30)]
    [InlineData(90)]
    [InlineData(365)]
    [InlineData(null)]
    public void EsVigenciaAdmitida_AceptaLasPermitidas(int? dias)
    {
        Assert.True(TokenPersonal.EsVigenciaAdmitida(dias));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(7)]
    [InlineData(-30)]
    [InlineData(366)]
    public void EsVigenciaAdmitida_RechazaLasDemas(int dias)
    {
        Assert.False(TokenPersonal.EsVigenciaAdmitida(dias));
    }
}
