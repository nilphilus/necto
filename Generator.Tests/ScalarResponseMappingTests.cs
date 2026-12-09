using Necto.Generator;

public sealed class ScalarResponseMappingTests
{
    [Theory]
    [InlineData("DateTime")]
    [InlineData("DateTimeOffset")]
    [InlineData("DateOnly")]
    [InlineData("TimeOnly")]
    [InlineData("TimeSpan")]
    [InlineData("Guid")]
    public void MapsScalarAndNullableFieldsWithoutTraversingTheirProperties(string type)
    {
        var mappings = Generate($$"""
            app.MapGet("/reports", () => new Report(default, null)).WithName("Report");
            app.MapGet("/reports/filter", ({{type}} createdAt, {{type}}? updatedAt, int day, long ticks) => day).WithName("Filter");
            record Report({{type}} CreatedAt, {{type}}? UpdatedAt);
            """);

        Assert.Equal(2, mappings.Length);
        Assert.Contains(mappings, line => line.Contains("""ResponseValue("Report", false, "createdAt")"""));
        Assert.Contains(mappings, line => line.Contains("""ResponseValue("Report", false, "updatedAt")"""));
        Assert.All(mappings, line => Assert.DoesNotContain("ObjectPath", line));
    }

    [Fact]
    public void EmitsIdenticalMappingsOnceAndRetainsDistinctObjectPaths()
    {
        var mappings = Generate("""
            app.MapGet("/report", GetReport).WithName("Report");
            app.MapGet("/report/{path}", (string path) => path).WithName("Detail");
            Microsoft.AspNetCore.Http.HttpResults.Results<
                Microsoft.AspNetCore.Http.HttpResults.Ok<Report>,
                Microsoft.AspNetCore.Http.HttpResults.Created<Report>> GetReport() =>
                    TypedResults.Ok(new Report(new Item("a"), new Item("b")));
            record Report(Item First, Item Second);
            record Item(string Path);
            """);

        Assert.Equal(2, mappings.Length);
        Assert.Contains(mappings, line => line.Contains("""ObjectPath = new string?[] { "first" }"""));
        Assert.Contains(mappings, line => line.Contains("""ObjectPath = new string?[] { "second" }"""));
    }

    private static string[] Generate(string source) =>
        ContractGeneratorFixture.Generate(new EndpointMappingGenerator(), source)
            .GeneratedTrees.Single(tree => tree.FilePath.EndsWith("EndpointMappings.g.cs", StringComparison.Ordinal))
            .ToString().Split('\n').Where(line => line.Contains("new(new ResponseValue")).ToArray();
}
