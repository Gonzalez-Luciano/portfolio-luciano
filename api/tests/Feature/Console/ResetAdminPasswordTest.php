<?php

namespace Tests\Feature\Console;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

final class ResetAdminPasswordTest extends TestCase
{
    use RefreshDatabase;

    private const NEW_PASSWORD = 'rotation-plaintext-sentinel';

    public function test_non_interactive_invocation_is_refused_without_changes(): void
    {
        $admin = User::factory()->create(['is_admin' => true]);
        $original = $admin->password;

        $this->artisan('portfolio:reset-admin-password', ['email' => $admin->email, '--no-interaction' => true])
            ->assertExitCode(1);

        $this->assertSame($original, $admin->fresh()->password);
    }

    public function test_unknown_email_is_refused_generically(): void
    {
        $this->artisan('portfolio:reset-admin-password', ['email' => 'nobody@example.test'])
            ->expectsOutputToContain('No administrator with that email.')
            ->assertExitCode(1);
    }

    public function test_non_admin_user_is_refused_with_the_same_message_and_not_changed(): void
    {
        $user = User::factory()->create(['is_admin' => false]);
        $original = $user->password;

        $this->artisan('portfolio:reset-admin-password', ['email' => $user->email])
            ->expectsOutputToContain('No administrator with that email.')
            ->assertExitCode(1);

        $this->assertSame($original, $user->fresh()->password);
    }

    public function test_valid_rotation_updates_hash_token_and_only_that_users_sessions(): void
    {
        $admin = User::factory()->create(['is_admin' => true, 'remember_token' => 'old-token']);
        $other = User::factory()->create(['is_admin' => false]);
        $this->ensureSessionsTable();
        $this->insertSession('sess-admin', $admin->id);
        $this->insertSession('sess-other', $other->id);

        $logPath = storage_path('logs/reset-admin-test.log');
        @unlink($logPath);
        config(['logging.default' => 'single', 'logging.channels.single.path' => $logPath]);

        $this->artisan('portfolio:reset-admin-password', ['email' => $admin->email])
            ->expectsQuestion('New password', self::NEW_PASSWORD)
            ->expectsQuestion('Confirm new password', self::NEW_PASSWORD)
            ->doesntExpectOutputToContain(self::NEW_PASSWORD)
            ->assertExitCode(0);

        $admin->refresh();
        $this->assertTrue(Hash::check(self::NEW_PASSWORD, $admin->password));
        $this->assertNotSame('old-token', $admin->remember_token);
        $this->assertDatabaseMissing('sessions', ['id' => 'sess-admin']);
        $this->assertDatabaseHas('sessions', ['id' => 'sess-other']);
        $this->assertStringNotContainsString(self::NEW_PASSWORD, file_exists($logPath) ? (string) file_get_contents($logPath) : '');
    }

    public function test_mismatched_confirmation_changes_nothing(): void
    {
        $admin = User::factory()->create(['is_admin' => true]);
        $original = $admin->password;

        $this->artisan('portfolio:reset-admin-password', ['email' => $admin->email])
            ->expectsQuestion('New password', self::NEW_PASSWORD)
            ->expectsQuestion('Confirm new password', 'something-else-entirely')
            ->assertExitCode(1);

        $this->assertSame($original, $admin->fresh()->password);
    }

    public function test_policy_violation_fails_without_changes(): void
    {
        $admin = User::factory()->create(['is_admin' => true]);
        $original = $admin->password;

        $this->artisan('portfolio:reset-admin-password', ['email' => $admin->email])
            ->expectsQuestion('New password', 'short')
            ->assertExitCode(1);

        $this->assertSame($original, $admin->fresh()->password);
    }

    private function ensureSessionsTable(): void
    {
        if (! Schema::hasTable('sessions')) {
            Schema::create('sessions', function ($table): void {
                $table->string('id')->primary();
                $table->foreignId('user_id')->nullable()->index();
                $table->string('ip_address', 45)->nullable();
                $table->text('user_agent')->nullable();
                $table->longText('payload');
                $table->integer('last_activity')->index();
            });
        }
    }

    private function insertSession(string $id, int $userId): void
    {
        DB::table('sessions')->insert([
            'id' => $id,
            'user_id' => $userId,
            'payload' => 'x',
            'last_activity' => time(),
        ]);
    }
}
