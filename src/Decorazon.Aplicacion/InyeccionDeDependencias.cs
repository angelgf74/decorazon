using Decorazon.Aplicacion.Administracion;
using Decorazon.Aplicacion.Contrasenas;
using Decorazon.Aplicacion.Cuentas;
using Decorazon.Aplicacion.Disenos;
using Decorazon.Aplicacion.Limpieza;
using Decorazon.Aplicacion.Registro;
using Decorazon.Aplicacion.Salud;
using Decorazon.Aplicacion.Sesiones;
using Decorazon.Aplicacion.Sugerencias;
using Decorazon.Aplicacion.Tokens;
using Microsoft.Extensions.DependencyInjection;

namespace Decorazon.Aplicacion;

public static class InyeccionDeDependencias
{
    public static IServiceCollection AddAplicacion(this IServiceCollection servicios)
    {
        servicios.AddScoped<ConsultarSalud>();
        servicios.AddScoped<SolicitarRegistro>();
        servicios.AddScoped<CompletarRegistro>();
        servicios.AddScoped<IniciarSesion>();
        servicios.AddScoped<ConsultarMiCuenta>();
        servicios.AddScoped<SolicitarRestablecerContrasena>();
        servicios.AddScoped<RestablecerContrasena>();
        servicios.AddScoped<CambiarContrasena>();
        servicios.AddScoped<BorrarCuenta>();
        servicios.AddScoped<GestionDeTokens>();
        servicios.AddScoped<AccesoConTokenPersonal>();
        servicios.AddScoped<GestionDeDisenos>();
        servicios.AddScoped<CompartirDisenos>();
        servicios.AddScoped<LimpiarCaducados>();
        servicios.AddScoped<EnviarSugerencia>();
        servicios.AddScoped<ListarUsuarios>();

        return servicios;
    }
}
