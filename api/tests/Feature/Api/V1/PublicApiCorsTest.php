<?php

namespace Tests\Feature\Api\V1;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * CORS contract of config/cors.php: GET only, a single allowed origin (APP_URL),
 * Accept/Content-Type request headers and no credentials.
 */
final class PublicApiCorsTest extends TestCase
{
    use RefreshDatabase;

    private const EVIL = 'https://evil.example';

    /** @return array<string, string> */
    private function preflight(string $origin, string $method = 'GET', string $headers = 'accept,content-type'): array
    {
        return [
            'HTTP_ORIGIN' => $origin,
            'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => $method,
            'HTTP_ACCESS_CONTROL_REQUEST_HEADERS' => $headers,
        ];
    }

    public function test_preflight_from_the_allowed_origin_permits_get_and_the_documented_headers(): void
    {
        $origin = config('app.url');

        $response = $this->call('OPTIONS', '/api/v1/es/profile', [], [], [], $this->preflight($origin));

        $response->assertSuccessful();
        $response->assertHeader('Access-Control-Allow-Origin', $origin);
        $this->assertSame('GET', $response->headers->get('Access-Control-Allow-Methods'));
        $allowed = strtolower((string) $response->headers->get('Access-Control-Allow-Headers'));
        $this->assertSame(['accept', 'content-type'], array_map('trim', explode(',', $allowed)));
    }

    public function test_a_rejected_origin_is_never_echoed_and_never_receives_a_wildcard(): void
    {
        $allowed = config('app.url');
        $this->assertNotSame(self::EVIL, $allowed);

        foreach ([
            $this->call('OPTIONS', '/api/v1/es/profile', [], [], [], $this->preflight(self::EVIL)),
            $this->call('GET', '/api/v1', [], [], [], ['HTTP_ORIGIN' => self::EVIL]),
        ] as $response) {
            $header = $response->headers->get('Access-Control-Allow-Origin');
            $this->assertNotSame(self::EVIL, $header);
            $this->assertNotSame('*', $header);
            // With a single allowed origin Laravel answers with that configured origin only.
            $this->assertContains($header, [null, $allowed]);
        }
    }

    public function test_a_non_get_preflight_is_not_permitted_and_no_credentials_are_ever_allowed(): void
    {
        $origin = config('app.url');

        $post = $this->call('OPTIONS', '/api/v1/es/profile', [], [], [], $this->preflight($origin, 'POST'));
        $this->assertSame('GET', $post->headers->get('Access-Control-Allow-Methods'));
        $this->assertStringNotContainsStringIgnoringCase('POST', (string) $post->headers->get('Access-Control-Allow-Methods'));

        $this->assertFalse(config('cors.supports_credentials'));

        foreach ([$post, $this->call('OPTIONS', '/api/v1/es/profile', [], [], [], $this->preflight($origin))] as $response) {
            $this->assertFalse($response->headers->has('Access-Control-Allow-Credentials'));
        }

        $this->call('GET', '/api/v1', [], [], [], ['HTTP_ORIGIN' => $origin])
            ->assertOk()
            ->assertHeaderMissing('Access-Control-Allow-Credentials');
    }
}
