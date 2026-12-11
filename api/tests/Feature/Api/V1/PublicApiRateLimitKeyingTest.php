<?php

namespace Tests\Feature\Api\V1;

use App\Models\CvDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Per-IP keying and Retry-After of the public-api and cv-download limiters. */
final class PublicApiRateLimitKeyingTest extends TestCase
{
    use RefreshDatabase;

    private const IP_A = '203.0.113.10';

    private const IP_B = '203.0.113.20';

    public function test_public_api_counters_are_independent_per_ip_and_the_429_carries_retry_after(): void
    {
        for ($request = 0; $request < 300; $request++) {
            $this->withServerVariables(['REMOTE_ADDR' => self::IP_A])->getJson('/api/v1')->assertOk();
        }

        $limited = $this->withServerVariables(['REMOTE_ADDR' => self::IP_A])->getJson('/api/v1');
        $limited->assertTooManyRequests()->assertJsonPath('error.code', 'rate_limited');
        $this->assertGreaterThan(0, (int) $limited->headers->get('Retry-After'));
        $this->assertLessThanOrEqual(60, (int) $limited->headers->get('Retry-After'));

        $this->withServerVariables(['REMOTE_ADDR' => self::IP_B])->getJson('/api/v1')->assertOk();
    }

    public function test_cv_download_counters_are_independent_per_ip(): void
    {
        // No CV row exists: every request is a plain 404, which is still counted by the limiter.
        $this->assertSame(0, CvDocument::query()->count());

        for ($request = 0; $request < 30; $request++) {
            $this->withServerVariables(['REMOTE_ADDR' => self::IP_A])->get('/cv/luciano-gonzalez-es.pdf')->assertNotFound();
        }

        $limited = $this->withServerVariables(['REMOTE_ADDR' => self::IP_A])->get('/cv/luciano-gonzalez-es.pdf');
        $limited->assertTooManyRequests();
        $this->assertNotNull($limited->headers->get('Retry-After'));

        $this->withServerVariables(['REMOTE_ADDR' => self::IP_B])->get('/cv/luciano-gonzalez-es.pdf')->assertNotFound();
    }
}
