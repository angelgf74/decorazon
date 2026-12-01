using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Decorazon.Infraestructura.Migrations
{
    /// <inheritdoc />
    public partial class TokensConVersionDeCredenciales : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // El 0 rellena las filas que ya hubiera, y a propósito: ninguna cuenta tiene la versión
            // 0, así que esos tokens dejan de valer y los borra la limpieza. El modelo no lleva valor
            // por defecto (EF siempre escribe la versión de la cuenta); el DEFAULT 0 que queda en la
            // columna solo lo usaría un INSERT a mano sin ella, y daría un token que no vale.
            migrationBuilder.AddColumn<int>(
                name: "version_de_credenciales",
                table: "tokens_personales",
                type: "integer",
                nullable: false,
                defaultValue: 0);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "version_de_credenciales",
                table: "tokens_personales");
        }
    }
}
