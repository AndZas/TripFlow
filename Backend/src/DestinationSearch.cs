using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.WebUtilities;

namespace TripFlow.Backend;

internal static class DestinationEndpoints
{
    public static async Task<IResult> Search(string? q, DestinationCatalog catalog, GeoapifyClient geoapify,
        PostgresStore store, CancellationToken cancellationToken)
    {
        var query = q?.Trim();
        if (query is not { Length: > 0 and <= 120 })
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["q"] = ["Enter 1 to 120 characters."] });

        var bundled = catalog.Destinations.Where(destination =>
            destination.City.Contains(query, StringComparison.OrdinalIgnoreCase)).ToArray();
        var found = await geoapify.Search(query, cancellationToken);
        if (found is null)
            return bundled.Length > 0 ? Results.Ok(bundled)
                : Results.Problem(statusCode: 503, title: "City search is unavailable.");

        var suggestions = found.Where(destination => !bundled.Any(local =>
            local.CountryCode == destination.CountryCode &&
            string.Equals(local.City, destination.City, StringComparison.OrdinalIgnoreCase) &&
            Math.Abs(local.Coordinates.Latitude - destination.Coordinates.Latitude) < 0.1 &&
            Math.Abs(local.Coordinates.Longitude - destination.Coordinates.Longitude) < 0.1))
            .Take(GeoapifyClient.Limit - bundled.Length).ToArray();
        if (suggestions.Length == 0)
            return Results.Ok(bundled);

        return store.Change(data =>
        {
            var ids = suggestions.Select(destination => destination.Id).ToArray();
            var saved = data.Destinations.Where(destination => ids.Contains(destination.Id))
                .ToDictionary(destination => destination.Id, destination => destination.Value);
            var result = new List<Destination>(bundled);
            foreach (var destination in suggestions)
            {
                if (saved.TryGetValue(destination.Id, out var existing))
                    result.Add(existing);
                else
                {
                    data.Destinations.Add(new StoredDestination(destination.Id, destination));
                    result.Add(destination);
                }
            }
            return Results.Ok(result.ToArray());
        });
    }
}

internal sealed class GeoapifyClient(IHttpClientFactory factory, IConfiguration configuration, IWebHostEnvironment environment)
{
    public const int Limit = 7;
    public const string ClientName = "Geoapify";
    public const string DestinationIdPrefix = "geoapify-";

    private readonly string? _key = (configuration["Geoapify:ApiKey"] ?? configuration["GEOAPIFY_API_KEY"]
        ?? LocalEnvironment.ReadValue(LocalEnvironment.ConfigPath(environment.ContentRootPath), "GEOAPIFY_API_KEY"))?.Trim();

    private readonly Uri _baseUri = environment.IsDevelopment()
        && Uri.TryCreate(configuration["Geoapify:BaseUrl"], UriKind.Absolute, out var local)
        && local.IsLoopback && local.Scheme is "http" or "https"
        ? local
        : new Uri("https://api.geoapify.com");

    public async Task<Destination[]?> Search(string query, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(_key))
            return null;

        var path = QueryHelpers.AddQueryString("/v1/geocode/autocomplete", new Dictionary<string, string?>
        {
            ["text"] = query, ["type"] = "city", ["lang"] = "ru", ["limit"] = Limit.ToString(),
            ["format"] = "json", ["apiKey"] = _key
        });
        using var client = factory.CreateClient(ClientName);
        try
        {
            var response = await client.GetFromJsonAsync<SearchResponse>(new Uri(_baseUri, path), cancellationToken);
            return response?.Results?.OfType<CityRow>().Select(ToDestination)
                .OfType<Destination>().DistinctBy(destination => destination.Id).Take(Limit).ToArray();
        }
        catch (Exception error) when (error is HttpRequestException or JsonException ||
            error is OperationCanceledException && !cancellationToken.IsCancellationRequested)
        {
            return null;
        }
    }

    private static Destination? ToDestination(CityRow row)
    {
        var city = Clean(row.City);
        var countryCode = Clean(row.CountryCode)?.ToUpperInvariant();
        if (row.ResultType is not (null or "city") || city is null ||
            countryCode is not [>= 'A' and <= 'Z', >= 'A' and <= 'Z'] ||
            row.Latitude is not double latitude || latitude is < -90 or > 90 ||
            row.Longitude is not double longitude || longitude is < -180 or > 180)
            return null;

        var identity = Clean(row.PlaceId) ?? FormattableString.Invariant($"{countryCode}:{city}:{latitude:R}:{longitude:R}");
        return new Destination(DestinationIdPrefix + SecretTokens.Hash(identity), city, Clean(row.State),
            countryCode, Clean(row.Country) ?? countryCode, new Coordinates(latitude, longitude));
    }

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private sealed record SearchResponse(CityRow?[]? Results);

    private sealed record CityRow(string? City, string? State, string? Country,
        [property: JsonPropertyName("country_code")] string? CountryCode,
        [property: JsonPropertyName("place_id")] string? PlaceId,
        [property: JsonPropertyName("result_type")] string? ResultType,
        [property: JsonPropertyName("lat")] double? Latitude,
        [property: JsonPropertyName("lon")] double? Longitude);
}
