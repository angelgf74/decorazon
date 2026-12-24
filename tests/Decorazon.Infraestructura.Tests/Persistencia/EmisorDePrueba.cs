using Decorazon.Dominio.Puertos;
using Decorazon.Dominio.Usuarios;

namespace Decorazon.Infraestructura.Tests.Persistencia;

/// <summary>Para los tests de lo que se guarda al completar el alta; el JWT de verdad tiene los suyos.</summary>
internal sealed class EmisorDePrueba : IEmisorDeAcceso
{
    public AccesoEmitido Emitir(Usuario usuario) => new("acceso", DateTimeOffset.UtcNow.AddDays(1));
}
