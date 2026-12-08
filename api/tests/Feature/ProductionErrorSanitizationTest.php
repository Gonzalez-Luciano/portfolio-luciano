<?php

namespace Tests\Feature;

use App\Models\User;
use Filament\Auth\Pages\Login;
use Filament\Facades\Filament;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route;
use Livewire\Livewire;
use ReflectionProperty;
use RuntimeException;
use Tests\TestCase;
use Throwable;

/**
 * Locking tests (no production gap was found): with APP_DEBUG disabled neither
 * the HTML nor the JSON error responses reveal internals. Filament/admin
 * notifications are covered separately by SafeFailureMessageTest.
 */
final class ProductionErrorSanitizationTest extends TestCase
{
    use RefreshDatabase;

    private const PATH = '/var/www/html/app/Secret.php';

    private const SQL = 'SELECT * FROM users WHERE password';

    private const SECRET = 'DB_PASSWORD=hunter2';

    protected function setUp(): void
    {
        parent::setUp();

        config(['app.debug' => false, 'app.env' => 'production']);

        $message = 'boom '.self::PATH.' '.self::SQL.' '.self::SECRET;

        Route::middleware('web')->get('/__b13/web-boom', static function () use ($message): never {
            throw new RuntimeException($message);
        });
        Route::get('/api/v1/__b13/boom', static function () use ($message): never {
            throw new RuntimeException($message);
        });
        Route::get('/api/v1/__b13/query', static function (): never {
            throw new QueryException(
                'mysql',
                'select 1',
                [],
                new RuntimeException("SQLSTATE[HY000] [1045] Access denied for user 'portfolio_app'@'10.9.8.7' (using password: YES) host db.internal.example"),
            );
        });
        Route::middleware('web')->post('/__b13/post-boom', static function (): never {
            throw new RuntimeException('post failure');
        });
    }

    /**
     * @return list<string>
     */
    private function forbidden(): array
    {
        return [
            RuntimeException::class,
            'RuntimeException',
            self::PATH,
            'Secret.php',
            self::SQL,
            'hunter2',
            self::SECRET,
            'Stack trace',
            'vendor/',
            'portfolio_app',
            '10.9.8.7',
            'db.internal.example',
            'SQLSTATE',
            'Access denied',
        ];
    }

    private function assertLeaksNothing(string $body): void
    {
        foreach ($this->forbidden() as $needle) {
            $this->assertStringNotContainsString($needle, $body, "Response leaked [{$needle}].");
        }
    }

    public function test_a_forced_exception_on_a_web_route_returns_a_generic_500(): void
    {
        $response = $this->get('/__b13/web-boom');

        $response->assertStatus(500);
        $this->assertLeaksNothing($response->getContent());
        $this->assertStringContainsString('Server Error', $response->getContent());
    }

    public function test_a_forced_exception_on_an_api_route_returns_only_the_generic_message(): void
    {
        $response = $this->getJson('/api/v1/__b13/boom');

        $response->assertStatus(500);
        $this->assertLeaksNothing($response->getContent());

        $payload = $response->json();
        $this->assertSame(['message' => 'Server Error'], $payload);
    }

    public function test_an_api_route_without_json_accept_header_is_also_sanitized(): void
    {
        $response = $this->get('/api/v1/__b13/boom');

        $response->assertStatus(500);
        $this->assertLeaksNothing($response->getContent());
        $this->assertArrayNotHasKey('exception', $response->json() ?? []);
        $this->assertArrayNotHasKey('trace', $response->json() ?? []);
    }

    public function test_a_query_exception_message_never_reaches_the_client(): void
    {
        $response = $this->getJson('/api/v1/__b13/query');

        $response->assertStatus(500);
        $this->assertLeaksNothing($response->getContent());
    }

    public function test_a_real_database_connection_failure_leaks_no_host_or_credentials(): void
    {
        Route::middleware('web')->get('/__b13/db-down', static fn () => DB::select('select 1'));

        $original = config('database.connections.mysql');
        $originalDefault = config('database.default');

        config([
            'database.connections.mysql.host' => '127.0.0.1',
            'database.connections.mysql.port' => '1',
            'database.connections.mysql.username' => 'leaky_user_b13',
            'database.connections.mysql.password' => 'leaky_pass_b13',
            'database.connections.mysql.url' => null,
        ]);
        config(['database.default' => 'mysql']);
        DB::purge('mysql');

        $reported = [];
        Event::listen(MessageLogged::class, static function (MessageLogged $event) use (&$reported): void {
            if (($event->context['exception'] ?? null) instanceof Throwable) {
                $reported[] = $event->context['exception'];
            }
        });

        try {
            $response = $this->get('/__b13/db-down');
        } finally {
            // Restore the working connection so teardown does not roll back
            // against the deliberately broken one.
            config(['database.connections.mysql' => $original, 'database.default' => $originalDefault]);
            DB::purge('mysql');
        }

        $this->assertNotEmpty($reported, 'The connection failure was expected to be reported.');
        $this->assertInstanceOf(QueryException::class, $reported[0]);
        $this->assertStringContainsString('Connection refused', $reported[0]->getMessage());

        $response->assertStatus(500);
        $body = $response->getContent();
        foreach (['leaky_user_b13', 'leaky_pass_b13', '127.0.0.1', 'SQLSTATE', 'Connection refused', 'PDOException', 'QueryException'] as $needle) {
            $this->assertStringNotContainsString($needle, $body);
        }
    }

    public function test_not_found_on_web_and_api_paths_leaks_nothing(): void
    {
        foreach ([
            $this->get('/__b13/does-not-exist'),
            $this->get('/api/v1/__b13/does-not-exist'),
            $this->getJson('/api/v1/es/__b13-unknown'),
            $this->getJson('/api/nope'),
        ] as $response) {
            $response->assertNotFound();
            $body = $response->getContent();
            $this->assertStringNotContainsString('NotFoundHttpException', $body);
            $this->assertStringNotContainsString('vendor/', $body);
            $this->assertStringNotContainsString('Stack trace', $body);
            $this->assertStringNotContainsString(base_path(), $body);
        }
    }

    public function test_the_effective_dont_flash_list_covers_password_fields(): void
    {
        $property = new ReflectionProperty(app(ExceptionHandler::class), 'dontFlash');
        $effective = $property->getValue(app(ExceptionHandler::class));

        foreach (['password', 'password_confirmation', 'current_password'] as $field) {
            $this->assertContains($field, $effective);
        }
    }

    public function test_dont_flash_is_effective_on_a_failed_validation_redirect(): void
    {
        Route::middleware('web')->post('/__b13/form', static function (Request $request): never {
            $request->validate(['email' => 'required']);
            throw new RuntimeException('unreachable');
        });

        $this->post('/__b13/form', [
            'name' => 'visible-name-b13',
            'password' => 'flash-secret-b13',
            'password_confirmation' => 'flash-secret-b13',
            'current_password' => 'flash-old-secret-b13',
        ])->assertSessionHasErrors('email');

        $old = session()->get('_old_input');
        $this->assertIsArray($old);
        $this->assertSame('visible-name-b13', $old['name'] ?? null);
        foreach (['password', 'password_confirmation', 'current_password'] as $field) {
            $this->assertArrayNotHasKey($field, $old, "[{$field}] was flashed to the session.");
        }
    }

    public function test_a_reported_exception_log_never_contains_submitted_password_values(): void
    {
        // Laravel's report context only carries the exception (and optional
        // Context/user id), never request input. This locks that behaviour.
        $records = [];
        Event::listen(MessageLogged::class, static function (MessageLogged $event) use (&$records): void {
            $records[] = [
                'message' => $event->message,
                'context' => $event->context,
                'exception' => isset($event->context['exception']) && $event->context['exception'] instanceof Throwable
                    ? $event->context['exception']::class
                    : null,
            ];
        });

        $this->post('/__b13/post-boom', [
            'password' => 'typed-secret-b13',
            'password_confirmation' => 'typed-secret-b13',
            'current_password' => 'typed-old-secret-b13',
        ])->assertStatus(500);

        $this->assertNotEmpty($records, 'The exception was expected to be reported.');
        $this->assertContains(RuntimeException::class, array_column($records, 'exception'));

        $joined = json_encode($records, JSON_PARTIAL_OUTPUT_ON_ERROR);
        $this->assertStringNotContainsString('typed-secret-b13', $joined);
        $this->assertStringNotContainsString('typed-old-secret-b13', $joined);
    }

    public function test_a_failed_filament_login_is_rejected_and_logs_no_password(): void
    {
        Filament::setCurrentPanel(Filament::getPanel('admin'));

        $logged = [];
        Event::listen(MessageLogged::class, static function (MessageLogged $event) use (&$logged): void {
            $logged[] = $event->message.' '.json_encode($event->context, JSON_PARTIAL_OUTPUT_ON_ERROR);
        });

        $admin = User::factory()->create([
            'is_admin' => true,
            'password' => Hash::make('the-correct-password'),
        ]);

        Livewire::test(Login::class)
            ->set('data.email', $admin->email)
            ->set('data.password', 'typed-wrong-password-b13')
            ->call('authenticate')
            ->assertHasErrors(['data.email']);

        $this->assertGuest();
        $this->assertStringNotContainsString('typed-wrong-password-b13', implode("\n", $logged));
    }
}
