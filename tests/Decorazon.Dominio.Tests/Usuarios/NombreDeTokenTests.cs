using Decorazon.Dominio.Usuarios;

namespace Decorazon.Dominio.Tests.Usuarios;

public class NombreDeTokenTests
{
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void RechazaUnNombreVacio(string? entrada)
    {
        Assert.False(NombreDeToken.TryCrear(entrada, out _));
    }

    [Fact]
    public void RechazaCaracteresDeControl()
    {
        // Se arma aquí: xUnit serializa InlineData y un nulo no sobrevive.
        var conNulo = "Port\u0000til";

        Assert.False(NombreDeToken.TryCrear(conNulo, out _));
        Assert.False(NombreDeToken.TryCrear("Aviso\u0007", out _));
    }

    [Fact]
    public void RechazaUnNombreDemasiadoLargo()
    {
        var largo = new string('a', NombreDeToken.LongitudMaxima + 1);

        Assert.Equal(61, largo.Length);
        Assert.False(NombreDeToken.TryCrear(largo, out _));
    }

    [Fact]
    public void AceptaUnNombreDeLaLongitudMaxima()
    {
        var justo = new string('a', NombreDeToken.LongitudMaxima);

        Assert.Equal(60, NombreDeToken.LongitudMaxima);
        Assert.True(NombreDeToken.TryCrear(justo, out var nombre));
        Assert.Equal(justo, nombre.Valor);
    }

    [Fact]
    public void RecortaYColapsaLosEspacios()
    {
        Assert.True(NombreDeToken.TryCrear("  Mi   script\tde  copias ", out var nombre));

        Assert.Equal("Mi script de copias", nombre.Valor);
    }

    [Fact]
    public void LaIgualdadEsPorValor()
    {
        Assert.Equal(NombreDeToken.Crear("Mi script"), NombreDeToken.Crear("  Mi   script "));
        Assert.NotEqual(NombreDeToken.Crear("Mi script"), NombreDeToken.Crear("mi script"));
    }

    [Fact]
    public void Crear_ConUnNombreInvalido_Lanza()
    {
        Assert.Throws<ArgumentException>(() => NombreDeToken.Crear(" "));
    }
}
