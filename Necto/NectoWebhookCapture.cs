using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Necto;

/// <summary>Opt-in, short-lived capture of JSON webhooks for development and testing.</summary>
public static class NectoWebhookCapture
{
    private const int BodyLimit = 64 * 1024;
    private static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(10);

    private sealed record Event(DateTimeOffset ReceivedAt, string Method, JsonElement Body);
    private sealed record Session(string Key, DateTimeOffset ExpiresAt, Queue<Event> Events);

    /// <summary>Maps a protected capture control panel and a temporary, capability-protected ingestion endpoint.</summary>
    public static void MapNectoWebhookCapture(this IEndpointRouteBuilder endpoints, string authorizationPolicy,
        string pattern = "/necto-webhook-capture")
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(authorizationPolicy);
        ArgumentException.ThrowIfNullOrWhiteSpace(pattern);
        pattern = pattern.TrimEnd('/');
        var sessions = new Dictionary<string, Session>(StringComparer.Ordinal);
        var gate = new object();
        var readers = new SemaphoreSlim(16, 16);

        Session? Find(string id)
        {
            if (!sessions.TryGetValue(id, out var session)) return null;
            if (session.ExpiresAt > DateTimeOffset.UtcNow) return session;
            sessions.Remove(id);
            return null;
        }

        async Task Expire(string id)
        {
            await Task.Delay(Lifetime);
            lock (gate) sessions.Remove(id);
        }

        NectoGeneratedMetadata.Register(endpoints, endpoints.MapPost(pattern, (HttpContext context) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            if (context.Request.Headers["Sec-Fetch-Site"] is var site && site.Count > 0 && site != "same-origin")
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            lock (gate)
            {
                var now = DateTimeOffset.UtcNow;
                foreach (var expiredId in sessions.Where(item => item.Value.ExpiresAt <= now).Select(item => item.Key).ToArray())
                    sessions.Remove(expiredId);
                if (sessions.Count >= 16) return Results.StatusCode(StatusCodes.Status429TooManyRequests);
                var id = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(24));
                var key = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
                var expiresAt = now + Lifetime;
                sessions.Add(id, new Session(key, expiresAt, new Queue<Event>()));
                _ = Expire(id);
                var receivePath = context.Request.PathBase.Add(new PathString(pattern + "/receive/" + key));
                return Results.Json(new { id, receivePath = receivePath.ToUriComponent(), expiresAt });
            }
        }).RequireAuthorization(authorizationPolicy).ExcludeFromDescription(), "webhookCaptureUrl");

        endpoints.MapGet(pattern + "/{id}", (HttpContext context, string id) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            lock (gate)
            {
                var session = Find(id);
                return session is null ? Results.NotFound() : Results.Json(session.Events.ToArray());
            }
        }).RequireAuthorization(authorizationPolicy).ExcludeFromDescription();

        endpoints.MapMethods(pattern + "/receive/{key}", ["POST", "PUT", "PATCH", "DELETE"], async (HttpContext context, string key) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            if (key.Length != 64) return Results.NotFound();
            Session? target;
            lock (gate)
                target = sessions.Values.FirstOrDefault(session => session.ExpiresAt > DateTimeOffset.UtcNow && session.Key == key);
            if (target is null) return Results.NotFound();
            if (!context.Request.HasJsonContentType()) return Results.StatusCode(StatusCodes.Status415UnsupportedMediaType);
            if (context.Request.ContentLength > BodyLimit) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
            timeout.CancelAfter(TimeSpan.FromSeconds(10));
            if (!readers.Wait(0)) return Results.StatusCode(StatusCodes.Status429TooManyRequests);
            try
            {
                var data = new byte[BodyLimit + 1];
                var length = 0;
                while (length < data.Length)
                {
                    var count = await context.Request.Body.ReadAsync(data.AsMemory(length), timeout.Token);
                    if (count == 0) break;
                    length += count;
                }
                if (length > BodyLimit) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
                using var document = JsonDocument.Parse(data.AsMemory(0, length), new JsonDocumentOptions { MaxDepth = 32 });
                lock (gate)
                {
                    if (target.ExpiresAt <= DateTimeOffset.UtcNow) return Results.NotFound();
                    if (target.Events.Count >= 8) target.Events.Dequeue();
                    target.Events.Enqueue(new Event(DateTimeOffset.UtcNow, context.Request.Method, document.RootElement.Clone()));
                }
                return Results.NoContent();
            }
            catch (JsonException) { return Results.BadRequest(); }
            catch (OperationCanceledException) { return Results.StatusCode(StatusCodes.Status408RequestTimeout); }
            finally { readers.Release(); }
        }).AllowAnonymous().ExcludeFromDescription();
    }
}
