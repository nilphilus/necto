using System.Text;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace Necto.Generator;

[Generator]
public sealed partial class EndpointMappingGenerator : IIncrementalGenerator
{
    public void Initialize(IncrementalGeneratorInitializationContext context)
    {
        RegisterDiagnostics(context);
        RegisterContractDiagnostics(context);
        var endpoints = context.SyntaxProvider.CreateSyntaxProvider(
            static (node, _) => node is InvocationExpressionSyntax
            {
                Expression: MemberAccessExpressionSyntax { Name.Identifier.ValueText: "WithName" }
            },
            static (context, cancellationToken) => ReadEndpoint(context, cancellationToken))
            .Where(static endpoint => endpoint is not null);

        var fastEndpoints = context.SyntaxProvider.CreateSyntaxProvider(
            static (node, _) => node is TypeDeclarationSyntax { BaseList: not null },
            static (context, cancellationToken) => ReadFastEndpoint(context, cancellationToken))
            .Where(static endpoint => endpoint is not null);
        context.RegisterSourceOutput(endpoints.Collect().Combine(fastEndpoints.Collect()).Combine(GeneratedScope.For(context,"Mappings")), static (context, data) =>
            Emit(context, data.Left.Left.Concat(data.Left.Right).OfType<Endpoint>(),data.Right));
    }

    private static Endpoint? ReadEndpoint(GeneratorSyntaxContext context, CancellationToken cancellationToken) =>
        MinimalApiRegistration.FromName(context, cancellationToken) is { Id: { } id, Handler: { } handler } registration
            ? CreateEndpoint(id, handler, registration.Pattern)
            : null;

    private static Endpoint CreateEndpoint(string id, IMethodSymbol handler, string? route) =>
        new(id, ReadResponse(handler).ToArray(), handler.Parameters.SelectMany(ReadRequest).ToArray(), Route: route);

    private static IEnumerable<Field> ReadResponse(IMethodSymbol handler) => ReadResponse(handler.ReturnType);

    private static IEnumerable<Field> ReadResponse(ITypeSymbol responseType)
    {
        var type = Unwrap(responseType, "System.Threading.Tasks.Task<TResult>", "System.Threading.Tasks.ValueTask<TResult>");
        if (type is INamedTypeSymbol results && results.ContainingNamespace.ToDisplayString() == "Microsoft.AspNetCore.Http.HttpResults"
            && results.Name == "Results" && results.IsGenericType)
        {
            return results.TypeArguments
                .Where(result => !SymbolEqualityComparer.Default.Equals(result, UnwrapSuccess(result)))
                .SelectMany(ReadResponseFields)
                .Distinct();
        }
        return ReadResponseFields(type);
    }

    private static ITypeSymbol UnwrapSuccess(ITypeSymbol type) =>
        Unwrap(type, "Microsoft.AspNetCore.Http.HttpResults.Ok<TValue>", "Microsoft.AspNetCore.Http.HttpResults.Created<TValue>");

    private static IEnumerable<Field> ReadResponseFields(ITypeSymbol type)
    {
        type = UnwrapSuccess(type);

        var itemType = type is IArrayTypeSymbol { Rank: 1 } array ? array.ElementType : EnumerableItem(type);
        type = NonNullable(itemType ?? type);
        var eachItem = itemType is not null;

        if (IsTypedId(type))
        {
            yield return new Field(type, null, null, null, "", eachItem);
            yield break;
        }

        foreach (var field in ReadObjectFields(type, eachItem ? new string?[] { null } : Array.Empty<string?>(),
                     new HashSet<ITypeSymbol>(SymbolEqualityComparer.Default), eachItem))
            yield return field;
    }

    private static IEnumerable<Field> ReadObjectFields(ITypeSymbol type, string?[] path,
        HashSet<ITypeSymbol> ancestors, bool eachItem)
    {
        // Recursive DTOs cannot be expanded into a finite set of wire paths.
        if (path.Length > 16 || !ancestors.Add(type))
            yield break;
        foreach (var property in JsonProperties(type))
        {
            var entity = EntityName(type.Name);
            var name = property.Name.Equals("Id", StringComparison.OrdinalIgnoreCase) && entity is not null
                ? entity + "Id" : property.Name;
            var propertyType = NonNullable(property.Type);
            yield return new Field(propertyType, JsonName(property), name,
                ValueKey(property), "", eachItem, path.Length > (eachItem ? 1 : 0) ? path : null,
                entity is null ? null : entity + property.Name, type.ToDisplayString(), property.Name,
                ReadRelation(property), Attribute(property,"System.Text.Json.Serialization.JsonConverterAttribute") is not null);
            if (IsScalar(propertyType) || IsTypedId(propertyType))
                continue;
            var item = propertyType is IArrayTypeSymbol { Rank: 1 } array
                ? array.ElementType : EnumerableItem(propertyType);
            var childPath = path.Concat(new string?[] { JsonName(property) });
            if (item is not null)
                childPath = childPath.Concat(new string?[] { null });
            foreach (var field in ReadObjectFields(NonNullable(item ?? propertyType), childPath.ToArray(), ancestors, eachItem))
                yield return field;
        }
        ancestors.Remove(type);
    }

    private static IEnumerable<Field> ReadArrayRequestFields(ITypeSymbol type, IPropertySymbol? root = null)
    {
        var path = Array.Empty<string?>();
        if (root is not null)
        {
            var rootType = NonNullable(root.Type);
            var item = rootType is IArrayTypeSymbol { Rank: 1 } array ? array.ElementType : EnumerableItem(rootType);
            type = NonNullable(item ?? rootType);
            path = item is null ? new string?[] { JsonName(root) } : new string?[] { JsonName(root), null };
        }

        foreach (var field in ReadObjectFields(type, path, new HashSet<ITypeSymbol>(SymbolEqualityComparer.Default), false))
            if (field.ObjectPath?.Contains(null) == true && (IsScalar(field.Type) || IsTypedId(field.Type) || field.Key is not null))
                yield return field with { Location = "body", ConventionName = field.ClrProperty };
    }

    private static IEnumerable<Field> ReadRequest(IParameterSymbol parameter)
    {
        var type = NonNullable(parameter.Type);
        if (Attribute(parameter, "Microsoft.AspNetCore.Mvc.FromBodyAttribute") is not null)
        {
            if (IsTypedId(type) || IsScalar(type) || ValueKey(parameter) is not null)
            {
                yield return new Field(type, null, parameter.Name, ValueKey(parameter), "body");
                yield break;
            }
            foreach (var property in JsonProperties(type))
                yield return new Field(NonNullable(property.Type), JsonName(property), property.Name,
                    ValueKey(property), "body", Owner: type.ToDisplayString(), ClrProperty: property.Name, Relation: ReadRelation(property), Opaque: Attribute(property,"System.Text.Json.Serialization.JsonConverterAttribute") is not null);
            foreach (var field in ReadArrayRequestFields(type))
                yield return field;
            yield break;
        }

        if (parameter.GetAttributes().Any(attribute => attribute.AttributeClass?.AllInterfaces.Any(
                contract => contract.ToDisplayString() is "Microsoft.AspNetCore.Http.Metadata.IFromServiceMetadata"
                    or "Microsoft.AspNetCore.Http.Metadata.IFromFormMetadata") == true)
            || Attribute(parameter, "Microsoft.AspNetCore.Http.AsParametersAttribute") is not null)
            yield break;

        var binding = parameter.GetAttributes().FirstOrDefault(attribute =>
            attribute.AttributeClass?.ToDisplayString() is "Microsoft.AspNetCore.Mvc.FromQueryAttribute"
                or "Microsoft.AspNetCore.Mvc.FromRouteAttribute" or "Microsoft.AspNetCore.Mvc.FromHeaderAttribute");
        var location = binding?.AttributeClass?.Name switch
        {
            "FromQueryAttribute" => "query",
            "FromRouteAttribute" => "path",
            "FromHeaderAttribute" => "header",
            _ => "parameter"
        };
        if (!IsScalar(type) && !(IsTypedId(type) && type.GetMembers("TryParse").OfType<IMethodSymbol>()
                .Any(method => method.IsStatic && method.DeclaredAccessibility == Accessibility.Public)))
            yield break;

        var name = binding?.NamedArguments.FirstOrDefault(pair => pair.Key == "Name").Value.Value as string
            ?? parameter.Name;
        yield return new Field(type, name, IdentifierName(name) ?? IdentifierName(parameter.Name) ?? name,
            ValueKey(parameter), location);
    }

    private static IEnumerable<IPropertySymbol> JsonProperties(ITypeSymbol type)
    {
        if (type.TypeKind is not (TypeKind.Class or TypeKind.Struct or TypeKind.Interface)
            || IsScalar(type) || Attribute(type, "System.Text.Json.Serialization.JsonConverterAttribute") is not null)
            yield break;

        var seen = new HashSet<string>(StringComparer.Ordinal);
        for (var current = type; current is not null; current = current.BaseType)
        {
            foreach (var property in current.GetMembers().OfType<IPropertySymbol>())
            {
                if (property.IsStatic || property.IsIndexer || property.GetMethod?.DeclaredAccessibility != Accessibility.Public
                    || !seen.Add(property.Name)
                    || Attribute(property, "System.Text.Json.Serialization.JsonExtensionDataAttribute") is not null
                    || Attribute(property, "Necto.NectoSensitiveAttribute") is not null)
                    continue;

                var ignore = Attribute(property, "System.Text.Json.Serialization.JsonIgnoreAttribute");
                if (ignore is null || ignore.NamedArguments.Any(pair => pair.Key == "Condition" && pair.Value.Value is int value && value != 1))
                    yield return property;
            }
        }
    }

    private static ITypeSymbol Unwrap(ITypeSymbol type, params string[] wrappers) =>
        type is INamedTypeSymbol { TypeArguments.Length: 1 } named
        && wrappers.Contains(named.OriginalDefinition.ToDisplayString()) ? named.TypeArguments[0] : type;

    private static ITypeSymbol? EnumerableItem(ITypeSymbol type)
    {
        const string enumerable = "System.Collections.Generic.IEnumerable<T>";
        if (IsScalar(type))
            return null;
        var contracts = type.AllInterfaces.AsEnumerable();
        if (type is INamedTypeSymbol named)
            contracts = contracts.Prepend(named);
        var items = contracts.Where(contract => contract.OriginalDefinition.ToDisplayString() == enumerable)
            .Select(contract => contract.TypeArguments[0]).Distinct<ITypeSymbol>(SymbolEqualityComparer.Default).Take(2).ToArray();
        // Dictionaries have a JSON object shape.
        return items.Length == 1 && !type.AllInterfaces.Any(contract =>
            contract.OriginalDefinition.ToDisplayString() is "System.Collections.Generic.IDictionary<TKey, TValue>"
                or "System.Collections.Generic.IReadOnlyDictionary<TKey, TValue>") ? items[0] : null;
    }

    private static ITypeSymbol NonNullable(ITypeSymbol type) =>
        type is INamedTypeSymbol named && named.OriginalDefinition.SpecialType == SpecialType.System_Nullable_T
            ? named.TypeArguments[0] : type;

    private static bool IsScalar(ITypeSymbol type) =>
        type.SpecialType is SpecialType.System_String or SpecialType.System_Byte or SpecialType.System_SByte
            or SpecialType.System_Int16 or SpecialType.System_UInt16 or SpecialType.System_Int32 or SpecialType.System_UInt32
            or SpecialType.System_Int64 or SpecialType.System_UInt64 or SpecialType.System_DateTime
        || type.ToDisplayString() is "System.DateTimeOffset" or "System.DateOnly" or "System.TimeOnly"
            or "System.TimeSpan" or "System.Guid";

    private static bool IsTypedId(ITypeSymbol type) =>
        type is INamedTypeSymbol { Arity: 0, TypeKind: TypeKind.Class or TypeKind.Struct }
        && IdentifierName(type.Name) is not null;

    private static string? IdentifierName(string name) =>
        name.Length > 2 && (name.EndsWith("Id", StringComparison.Ordinal) || name.EndsWith("ID", StringComparison.Ordinal))
            ? name : null;

    private static AttributeData? Attribute(ISymbol symbol, string name) =>
        symbol.GetAttributes().FirstOrDefault(attribute => attribute.AttributeClass?.ToDisplayString() == name);

    private static string? AttributeString(ISymbol symbol, string name) =>
        Attribute(symbol, name)?.ConstructorArguments.FirstOrDefault().Value as string;

    private static string? ValueKey(ISymbol symbol)
    {
        var key = AttributeString(symbol, "Necto.EndpointValueAttribute");
        return string.IsNullOrWhiteSpace(key) ? null : key;
    }

    private static string JsonName(IPropertySymbol property)
    {
        var explicitName = AttributeString(property, "System.Text.Json.Serialization.JsonPropertyNameAttribute");
        if (explicitName is not null)
            return explicitName;
        var chars = property.Name.ToCharArray();
        for (var index = 0; index < chars.Length && char.IsUpper(chars[index]); index++)
        {
            if (index > 0 && index + 1 < chars.Length && !char.IsUpper(chars[index + 1]))
            {
                if (chars[index + 1] == ' ')
                    chars[index] = char.ToLowerInvariant(chars[index]);
                break;
            }
            chars[index] = char.ToLowerInvariant(chars[index]);
        }
        return new string(chars);
    }

    private static string? Match(Field source, Field target, Endpoint consumer)
    {
        if (!SymbolEqualityComparer.Default.Equals(source.Type, target.Type))
            return null;
        if (source.Key is not null || target.Key is not null)
            return string.Equals(source.Key ?? source.ConventionName, target.Key ?? target.ConventionName,
                StringComparison.OrdinalIgnoreCase) && !ContainsSensitiveValue(source.Type) ? "attribute" : null;
        if (IsTypedId(source.Type))
            return ContainsSensitiveValue(source.Type) ? null : "type";
        if (!IsScalar(source.Type))
            return null;

        var qualifiedName = source.QualifiedName;
        if (SameName(qualifiedName, target.ConventionName) || SameName(qualifiedName, target.WireName))
            return "name";

        // Keep named foreign keys such as AssetId usable across DTO boundaries.
        if (source.ClrProperty is { } property && IdentifierName(property) is not null
            && (SameName(property, target.ConventionName) || SameName(property, target.WireName)))
            return "name";

        var entity = EntityFromOwner(source.Owner);
        var namesMatch = SameName(source.ConventionName, target.ConventionName)
            || SameName(source.ConventionName, target.WireName)
            || (!SameName(source.WireName, "Id") && SameName(source.WireName, target.WireName));
        if (!namesMatch || entity is null)
            return null;

        return HasEntityContext(entity, target, consumer) ? "name" : null;
    }

    private static readonly string[] EntitySuffixes = { "Response", "Result", "Request", "Model" };

    private static string? EntityName(string name)
    {
        foreach (var suffix in EntitySuffixes)
        {
            if (name.EndsWith(suffix, StringComparison.Ordinal))
                return name.Length == suffix.Length ? null : name.Substring(0, name.Length - suffix.Length);
        }
        return name;
    }

    private static string? EntityFromOwner(string? owner)
    {
        if (owner is null)
            return null;
        var genericStart = owner.IndexOf('<');
        if (genericStart >= 0)
            owner = owner.Substring(0, genericStart);
        return EntityName(owner.Substring(owner.LastIndexOf('.') + 1));
    }

    private static bool HasEntityContext(string entity, Field target, Endpoint consumer)
    {
        if (SameName(entity, EntityFromOwner(target.Owner)))
            return true;

        if (consumer.ResponseEntities.Contains(entity))
            return true;

        return consumer.RouteSegments.Any(segment =>
            SameName(entity, segment) || SameName(entity + "s", segment)
            || SameName(entity + "es", segment)
            || (entity.EndsWith("y", StringComparison.OrdinalIgnoreCase)
                && SameName(entity.Substring(0, entity.Length - 1) + "ies", segment)));
    }

    private static bool ContainsSensitiveValue(ITypeSymbol root)
    {
        var pending=new Stack<ITypeSymbol>();pending.Push(root);
        var seen=new HashSet<ITypeSymbol>(SymbolEqualityComparer.Default);
        while(pending.Count>0)
        {
            var type=NonNullable(pending.Pop());if(IsScalar(type)||!seen.Add(type))continue;
            if(seen.Count>512)return true;
            if(type is IArrayTypeSymbol array){pending.Push(array.ElementType);continue;}
            if(EnumerableItem(type) is { } item){pending.Push(item);continue;}
            for(var current=type as INamedTypeSymbol;current is not null;current=current.BaseType)
            foreach(var property in current.GetMembers().OfType<IPropertySymbol>())
            {
                if(property.IsStatic||property.IsIndexer||property.GetMethod?.DeclaredAccessibility!=Accessibility.Public)continue;
                var ignore=Attribute(property,"System.Text.Json.Serialization.JsonIgnoreAttribute");
                if(ignore is not null && !ignore.NamedArguments.Any(pair=>pair.Key=="Condition"&&pair.Value.Value is int value&&value!=1))continue;
                if(Attribute(property,"Necto.NectoSensitiveAttribute") is not null)return true;
                pending.Push(property.Type);
            }
        }
        return false;
    }

    private static bool SameName(string? source, string? target) =>
        source is not null && string.Equals(source, target, StringComparison.OrdinalIgnoreCase);

    private static void Emit(SourceProductionContext context, IEnumerable<Endpoint> endpoints,string scope)
    {
        var ordered = endpoints.GroupBy(endpoint => endpoint.Id, StringComparer.Ordinal)
            .Where(group => group.Count() == 1).Select(group => group.Single())
            .OrderBy(endpoint => endpoint.Id, StringComparer.Ordinal).ToArray();
        var hasFastEndpoints = ordered.Any(endpoint => endpoint.FastEndpointType is not null);
        EmitFastEndpointRoutes(context, ordered, scope);
        var code = new StringBuilder("""
            // <auto-generated/>
            #nullable enable
            using Microsoft.AspNetCore.Builder;
            using Microsoft.AspNetCore.Http;
            using Microsoft.AspNetCore.Routing;

            [assembly: Necto.GeneratedNectoMappings]

            namespace Necto;

            internal sealed class GeneratedNectoMappingsAttribute : NectoMappingsAttribute
            {
                public override void Map(IEndpointRouteBuilder endpoints) => GeneratedEndpointMappings.MapNectoEndpointMappings(endpoints);
                public override void MapEntityCatalog(IEndpointRouteBuilder endpoints) => GeneratedEntityCatalog.MapNectoEntityCatalog(endpoints);
            }

            internal static class GeneratedEndpointMappings
            {
                private static readonly EndpointMapping[] Mappings =
                {

            """);
        var emittedMappings = new HashSet<string>(StringComparer.Ordinal);
        foreach (var producer in ordered)
        foreach (var source in producer.Response)
        foreach (var consumer in ordered)
        foreach (var target in consumer.Request)
        {
            if (producer == consumer || Match(source, target, consumer) is not { } match)
                continue;
            var suggestion = IsScalar(source.Type)
                ? IdentifierName(source.ConventionName ?? "") ?? IdentifierName(target.ConventionName ?? "")
                : null;
            var objectPath = source.ObjectPath is null ? "" : " { ObjectPath = new string?[] { "
                + string.Join(", ", source.ObjectPath.Select(Literal)) + " } }";
            var targetPath = target.ObjectPath is null ? "" : " { ObjectPath = new string?[] { "
                + string.Join(", ", target.ObjectPath.Select(Literal)) + " } }";
            var mapping = $"        new(new ResponseValue({Literal(producer.Id)}, {(source.EachItem ? "true" : "false")}, {Literal(source.WireName)}){objectPath}, "
                + $"new({Literal(consumer.Id)}, {Literal(target.Location)}, {Literal(target.WireName)}){targetPath}, {Literal(match)}, {Literal(suggestion)}) {{ Evidence = new({Literal(source.Type.ToDisplayString())}, {Literal(target.Type.ToDisplayString())}, {Literal(source.ConventionName)}, {Literal(target.ConventionName)}, {Literal(source.Key ?? target.Key)}) }},";
            if (emittedMappings.Add(mapping))
                code.AppendLine(mapping);
        }
        code.AppendLine("""
                };

            """);
        if (hasFastEndpoints)
        {
            code.AppendLine("""
                internal static Microsoft.AspNetCore.OpenApi.OpenApiOptions AddNectoGeneratedLinks(this Microsoft.AspNetCore.OpenApi.OpenApiOptions options) =>
                    NectoOpenApiLinks.AddNectoResolvedLinks(options, services => NectoFastEndpointRoutes.ResolveMappings(
                        new[] { Microsoft.Extensions.DependencyInjection.ServiceProviderServiceExtensions.GetRequiredService<EndpointDataSource>(services) }, Mappings));

                internal static RouteHandlerBuilder MapNectoEndpointMappings(
                    this IEndpointRouteBuilder endpoints, string pattern = "/necto/endpoint-mappings") =>
                    EndpointMappingsMetadata.MapResolved(endpoints, pattern,
                        () => NectoFastEndpointRoutes.ResolveMappings(endpoints.DataSources, Mappings));
                }
                """);
        }
        else
        {
            code.AppendLine("""
                internal static Microsoft.AspNetCore.OpenApi.OpenApiOptions AddNectoGeneratedLinks(this Microsoft.AspNetCore.OpenApi.OpenApiOptions options) =>
                    NectoOpenApiLinks.AddNectoLinks(options, Mappings);

                internal static RouteHandlerBuilder MapNectoEndpointMappings(
                    this IEndpointRouteBuilder endpoints, string pattern = "/necto/endpoint-mappings") =>
                    EndpointMappingsMetadata.Map(endpoints, pattern, Mappings);
            }
            """);
        }
        EmitEntityCatalog(context, ordered, hasFastEndpoints, scope);
        context.AddSource("EndpointMappings.g.cs", GeneratedScope.Isolate(code.ToString(),scope));
    }

    private static RelationHint? ReadRelation(IPropertySymbol property)
    {
        var attribute=Attribute(property,"Necto.NectoRelationAttribute");
        if(attribute?.ConstructorArguments.FirstOrDefault().Value is not INamedTypeSymbol target)return null;
        var name=attribute.ConstructorArguments.Length>1?attribute.ConstructorArguments[1].Value as string:"Id";
        var destination=JsonProperties(target).FirstOrDefault(item=>item.Name==name);
        if(destination is null || Attribute(destination,"System.Text.Json.Serialization.JsonConverterAttribute") is not null || !SymbolEqualityComparer.Default.Equals(NonNullable(property.Type),NonNullable(destination.Type)))return null;
        return new(target.ToDisplayString(),destination.Name,JsonName(destination));
    }

    private static string Literal(string? value) => value is null ? "null" : SymbolDisplay.FormatLiteral(value, quote: true);

    private sealed record Endpoint(string Id, Field[] Response, Field[] Request, string? FastEndpointType = null, string? Route = null)
    {
        public HashSet<string> ResponseEntities { get; } = new(
            Response.Where(field => field.ObjectPath is null).Select(field => EntityFromOwner(field.Owner)).OfType<string>(),
            StringComparer.OrdinalIgnoreCase);

        public string[] RouteSegments { get; } = Route?.Split('/') ?? Array.Empty<string>();
    }
    private sealed record Field(
        ITypeSymbol Type, string? WireName, string? ConventionName, string? Key, string Location,
        bool EachItem = false, string?[]? ObjectPath = null, string? QualifiedName = null, string? Owner = null, string? ClrProperty = null, RelationHint? Relation = null, bool Opaque = false);
    private sealed record RelationHint(string TargetOwner, string TargetProperty, string TargetWire);
}
