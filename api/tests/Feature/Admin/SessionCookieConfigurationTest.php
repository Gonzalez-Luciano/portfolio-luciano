<?php

namespace Tests\Feature\Admin;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Symfony\Component\HttpFoundation\Cookie;
use Tests\TestCase;

final class SessionCookieConfigurationTest extends TestCase
{
    use RefreshDatabase;

    public function test_session_cookie_defaults_are_http_only_and_lax(): void
    {
        $this->assertTrue(config('session.http_only'));
        $this->assertSame('lax', config('session.same_site'));
    }

    public function test_admin_session_cookie_is_secure_http_only_and_lax_when_secure_is_enabled(): void
    {
        config(['session.secure' => true]);

        $response = $this->get('/admin/login')->assertOk();

        $cookie = collect($response->headers->getCookies())
            ->first(fn (Cookie $cookie): bool => $cookie->getName() === config('session.cookie'));

        $this->assertNotNull($cookie, 'The session cookie was not set.');
        $this->assertTrue($cookie->isSecure());
        $this->assertTrue($cookie->isHttpOnly());
        $this->assertSame('lax', $cookie->getSameSite());
    }
}
