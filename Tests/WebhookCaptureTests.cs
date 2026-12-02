using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Necto;
using Xunit;

namespace Tests;

public sealed class WebhookCaptureTests
{
    [Fact]
    public async Task CaptureKeepsOnlyJsonPostedWithTheReceiverCapability()
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.AddAuthorization(options =>
            options.AddPolicy("Testers", policy => policy.RequireAssertion(_ => true)));
        await using var app = builder.Build();
        app.MapNectoWebhookCapture("Testers");
        await app.StartAsync();
        using var client = app.GetTestClient();

        var created = await client.PostAsync("/necto-webhook-capture", null);
        created.EnsureSuccessStatusCode();
        var session = await created.Content.ReadFromJsonAsync<JsonElement>();
        var id = session.GetProperty("id").GetString();
        var receiver = session.GetProperty("receivePath").GetString();

        using var rejected = await client.PostAsJsonAsync("/necto-webhook-capture/receive/" + new string('0', 64), new { id = 1 });
        Assert.Equal(HttpStatusCode.NotFound, rejected.StatusCode);

        using var accepted = await client.PostAsJsonAsync(receiver, new { id = 42 });
        Assert.Equal(HttpStatusCode.NoContent, accepted.StatusCode);

        var captured = await client.GetFromJsonAsync<JsonElement>("/necto-webhook-capture/" + id);
        Assert.Equal(42, captured[0].GetProperty("body").GetProperty("id").GetInt32());
    }
}
