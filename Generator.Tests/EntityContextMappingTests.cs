using Necto.Generator;

public sealed class EntityContextMappingTests
{
    [Fact]
    public void BareReferenceMatchesInvoiceRouteButNotOrderRoute()
    {
        var mappings = Generate("""
            app.MapGet("/invoices", () => new[] { new InvoiceResponse("invoice-1") }).WithName("GetInvoices");
            app.MapGet("/invoices/by-reference", ([Microsoft.AspNetCore.Mvc.FromQuery] string reference) => reference).WithName("GetInvoiceByReference");
            app.MapGet("/orders/by-reference", ([Microsoft.AspNetCore.Mvc.FromQuery] string reference) => reference).WithName("GetOrderByReference");
            record InvoiceResponse(string Reference);
            """);

        Assert.Contains("""new("GetInvoiceByReference", "query", "reference")""", mappings);
        Assert.DoesNotContain("""new("GetOrderByReference", "query", "reference")""", mappings);
    }

    [Fact]
    public void UsesNestedOwnerAndQualifiedNames()
    {
        var mappings = Generate("""
            app.MapGet("/invoices", () => new InvoiceResponse(new OrderModel("order-1"))).WithName("GetInvoice");
            app.MapGet("/orders/by-reference", (string reference) => reference).WithName("GetOrderByReference");
            app.MapGet("/invoices/by-reference", (string reference) => reference).WithName("GetInvoiceByReference");
            app.MapGet("/find-order", (string orderReference) => orderReference).WithName("FindOrder");
            record InvoiceResponse(OrderModel Order);
            record OrderModel(string Reference);
            """);

        Assert.Contains("""ObjectPath = new string?[] { "order" }""", mappings);
        Assert.Contains("""new("GetOrderByReference", "parameter", "reference")""", mappings);
        Assert.Contains("""new("FindOrder", "parameter", "orderReference")""", mappings);
        Assert.DoesNotContain("""new("GetInvoiceByReference", "parameter", "reference")""", mappings);
    }

    [Fact]
    public void PreservesExplicitCrossEntityMapping()
    {
        var mappings = Generate("""
            app.MapGet("/invoices", () => new Invoice("ref")).WithName("GetInvoice");
            app.MapGet("/orders", ([Necto.EndpointValue("shared-reference")] string reference) => reference).WithName("GetOrder");
            record Invoice([property: Necto.EndpointValue("shared-reference")] string Reference);
            """);

        Assert.Contains("new(\"GetOrder\", \"parameter\", \"reference\"), \"attribute\"", mappings);
    }

    private static string Generate(string source) =>
        ContractGeneratorFixture.Generate(new EndpointMappingGenerator(), source)
            .GeneratedTrees.Single(tree => tree.FilePath.EndsWith("EndpointMappings.g.cs", StringComparison.Ordinal))
            .ToString();
}
