using System.Text.Json;
using System.Text.RegularExpressions;

namespace Decorazon.Arquitectura.Tests;

/// <summary>
/// Lo que la publicación con <c>srv</c> lleva escrito a mano en varios sitios y tiene que coincidir.
/// </summary>
public partial class DespliegueTests
{
    /// <summary>
    /// El nginx propio (<c>deploy/nginx.conf</c>) lleva el puerto de la API escrito a mano: <c>srv</c> no lo sustituye.
    /// Si no coincidiera con el de <c>srv.json</c>, la API seguiría respondiendo por su dominio y solo fallarían, sin
    /// que se notara, las tarjetas de los enlaces compartidos.
    /// </summary>
    [Fact]
    public void ElNginxPropio_ApuntaAlPuertoDeLaApiDeSrvJson()
    {
        var raiz = RaizDelRepositorio();
        using var srv = JsonDocument.Parse(File.ReadAllText(Path.Combine(raiz, "srv.json")));
        var puerto = srv.RootElement.GetProperty("api").GetProperty("puerto").GetInt32();
        Assert.Equal("deploy/nginx.conf", srv.RootElement.GetProperty("nginx").GetString());

        var nginx = File.ReadAllText(Path.Combine(raiz, "deploy", "nginx.conf"));
        var puertos = ProxyALocal().Matches(nginx).Select(m => int.Parse(m.Groups[1].Value)).ToList();

        Assert.NotEmpty(puertos);
        Assert.All(puertos, p => Assert.Equal(puerto, p));
    }

    /// <summary>
    /// El nginx propio ya no recibe los cambios de la plantilla de srv: al menos, los dominios y el tamaño máximo de
    /// la API tienen que seguir siendo los de srv.json.
    /// </summary>
    [Fact]
    public void ElNginxPropio_LlevaLosDominiosYElTamanoDeSrvJson()
    {
        var raiz = RaizDelRepositorio();
        using var srv = JsonDocument.Parse(File.ReadAllText(Path.Combine(raiz, "srv.json")));
        var nginx = File.ReadAllText(Path.Combine(raiz, "deploy", "nginx.conf"));

        Assert.Contains($"server_name {srv.RootElement.GetProperty("web").GetProperty("dominio").GetString()};", nginx);
        Assert.Contains($"server_name {srv.RootElement.GetProperty("api").GetProperty("dominio").GetString()};", nginx);
        Assert.Contains($"client_max_body_size {srv.RootElement.GetProperty("api").GetProperty("tamanoMaximo").GetString()};", nginx);
    }

    /// <summary>
    /// Los enlaces de correo llevan un token en la dirección: nginx no registra esas páginas ni deja que su dirección
    /// viaje en Referer. Un enlace nuevo con token tiene que añadirse a los dos <c>map</c>.
    /// </summary>
    [Fact]
    public void ElNginxPropio_NoRegistraLasPaginasQueLlevanUnTokenEnLaDireccion()
    {
        var raiz = RaizDelRepositorio();
        var paginas = Directory.GetFiles(Path.Combine(raiz, "src", "Decorazon.Api", "Endpoints"), "*.cs")
            .SelectMany(f => PaginaConToken().Matches(File.ReadAllText(f)).Select(m => m.Groups[1].Value))
            .Order().ToList();
        Assert.Equal(["contrasena/restablecer", "registro/confirmar"], paginas);

        var nginx = File.ReadAllText(Path.Combine(raiz, "deploy", "nginx.conf"));
        const string patron = "\"~^/(registro/confirmar|contrasena/restablecer)\"";
        Assert.Contains($"{patron} 0;", nginx);
        Assert.Contains($"{patron} \"strict-origin\";", nginx);
        Assert.Contains("decorazon.access.log srv_combined if=$decorazon_se_registra;", nginx);
        Assert.Contains("add_header Referrer-Policy $decorazon_referrer always;", nginx);
    }

    [GeneratedRegex(@"\{baseDeLaWeb\}/([a-z/]+)\?token=")]
    private static partial Regex PaginaConToken();

    /// <summary>
    /// El servidor MCP es otra app de srv (<c>mcp/srv.json</c>). Su dominio aparece en tres sitios: el de srv, la
    /// dirección que la web enseña para conectar un agente (<c>VITE_MCP_URL</c>) y el primero de los hosts que el
    /// servidor admite por defecto. Si uno cambia sin los otros, la web daría una dirección que no existe o el servidor
    /// rechazaría su propio dominio.
    /// </summary>
    [Fact]
    public void ElDominioDelMcp_EsElMismoEnSrvJsonEnLaWebYEnElServidor()
    {
        var raiz = RaizDelRepositorio();
        using var srv = JsonDocument.Parse(File.ReadAllText(Path.Combine(raiz, "mcp", "srv.json")));
        var dominio = srv.RootElement.GetProperty("api").GetProperty("dominio").GetString();

        var entorno = File.ReadAllLines(Path.Combine(raiz, "web", ".env.production"));
        var urlDeLaWeb = entorno.Single(l => l.StartsWith("VITE_MCP_URL=", StringComparison.Ordinal))["VITE_MCP_URL=".Length..];
        Assert.Equal($"https://{dominio}", urlDeLaWeb);

        var arranque = File.ReadAllText(Path.Combine(raiz, "mcp", "src", "arranque.ts"));
        var hosts = HostsPorDefecto().Match(arranque);
        Assert.True(hosts.Success, "No se encuentran los hosts por defecto (DECORAZON_MCP_HOSTS) en mcp/src/arranque.ts.");
        Assert.Equal(dominio, hosts.Groups[1].Value.Split(',')[0]);
    }

    /// <summary>
    /// El servidor MCP llama a la API por su dominio público y da enlaces a la web: sus direcciones por defecto tienen que
    /// ser las de la app <c>decorazon</c>.
    /// </summary>
    [Fact]
    public void ElMcp_LlamaPorDefectoALaApiYALaWebDeSrvJson()
    {
        var raiz = RaizDelRepositorio();
        using var srv = JsonDocument.Parse(File.ReadAllText(Path.Combine(raiz, "srv.json")));
        var arranque = File.ReadAllText(Path.Combine(raiz, "mcp", "src", "arranque.ts"));

        Assert.Contains($"DECORAZON_API_URL ?? 'https://{srv.RootElement.GetProperty("api").GetProperty("dominio").GetString()}'", arranque);
        Assert.Contains($"DECORAZON_WEB_URL ?? 'https://{srv.RootElement.GetProperty("web").GetProperty("dominio").GetString()}'", arranque);
    }

    [GeneratedRegex(@"proxy_pass http://127\.0\.0\.1:(\d+)")]
    private static partial Regex ProxyALocal();

    [GeneratedRegex(@"DECORAZON_MCP_HOSTS \?\? '([^']+)'")]
    private static partial Regex HostsPorDefecto();

    private static string RaizDelRepositorio()
    {
        var directorio = new DirectoryInfo(AppContext.BaseDirectory);
        while (directorio is not null && !File.Exists(Path.Combine(directorio.FullName, "srv.json")))
        {
            directorio = directorio.Parent;
        }

        return directorio?.FullName
            ?? throw new InvalidOperationException("No se encontró srv.json subiendo desde el directorio de salida de los tests.");
    }
}
