using Decorazon.Dominio.Usuarios;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Decorazon.Infraestructura.Persistencia.Configuraciones;

public sealed class ConfiguracionDeTokenPersonal : IEntityTypeConfiguration<TokenPersonal>
{
    public void Configure(EntityTypeBuilder<TokenPersonal> constructor)
    {
        constructor.ToTable("tokens_personales");

        constructor.HasKey(token => token.Id);

        constructor.Property(token => token.Id)
            .HasColumnName("id")
            .ValueGeneratedNever();

        constructor.Property(token => token.UsuarioId)
            .HasColumnName("usuario_id")
            .IsRequired();

        // Clave foránea con borrado en cascada: un acceso a la cuenta no debe sobrevivirla.
        constructor.HasOne<Usuario>()
            .WithMany()
            .HasForeignKey(token => token.UsuarioId)
            .OnDelete(DeleteBehavior.Cascade);

        constructor.HasIndex(token => token.UsuarioId)
            .HasDatabaseName("ix_tokens_personales_usuario");

        constructor.Property(token => token.Nombre)
            .HasConversion(
                nombre => nombre.Valor,
                valor => NombreDeToken.Crear(valor))
            .HasColumnName("nombre")
            .HasMaxLength(NombreDeToken.LongitudMaxima)
            .IsRequired();

        constructor.Property(token => token.HashDelToken)
            .HasColumnName("hash_del_token")
            .HasMaxLength(64)
            .IsRequired();

        // Se busca por este campo en cada petición con token personal.
        constructor.HasIndex(token => token.HashDelToken)
            .IsUnique()
            .HasDatabaseName("ix_tokens_personales_hash_del_token");

        constructor.Property(token => token.FechaDeCreacion)
            .HasColumnName("fecha_de_creacion")
            .IsRequired();

        // Nula si el token no caduca.
        constructor.Property(token => token.FechaDeCaducidad)
            .HasColumnName("fecha_de_caducidad");

        // Nula si nunca se ha usado. Solo la escribe ApuntarUsoAsync, con un UPDATE directo.
        constructor.Property(token => token.FechaDeUltimoUso)
            .HasColumnName("fecha_de_ultimo_uso");

        // La de usuarios.version_de_credenciales al crearlo: si ya no coincide, el token no vale.
        // Sin valor por defecto en el modelo: siempre la pone TokenPersonal.Crear.
        constructor.Property(token => token.VersionDeCredenciales)
            .HasColumnName("version_de_credenciales")
            .IsRequired();
    }
}
