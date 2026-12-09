<?php

namespace Tests\Feature\Database;

use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Runs against the disposable Compose test database only. It deliberately does not use
 * RefreshDatabase (which wraps tests in a transaction that DDL would break) and always
 * leaves the schema fully migrated, so other tests keep working.
 */
final class MigrationsFromEmptyTest extends TestCase
{
    protected function tearDown(): void
    {
        Artisan::call('migrate', ['--force' => true]);

        parent::tearDown();
    }

    public function test_migrate_fresh_a_second_migrate_and_a_rollback_cycle_all_succeed(): void
    {
        $this->assertSame('mysql-test', config('database.connections.mysql.host'));

        $this->assertSame(0, Artisan::call('migrate:fresh', ['--force' => true]));
        $this->assertTrue(Schema::hasTable('profiles'));
        $this->assertTrue(Schema::hasTable('migrations'));
        $this->assertSame(0, DB::table('users')->count());
        $migrated = DB::table('migrations')->count();
        $this->assertGreaterThan(0, $migrated);

        $this->assertSame(0, Artisan::call('migrate', ['--force' => true]));
        $this->assertStringContainsString('Nothing to migrate', Artisan::output());
        $this->assertSame($migrated, DB::table('migrations')->count());

        $this->assertSame(0, Artisan::call('migrate:rollback', ['--force' => true]));
        $this->assertFalse(Schema::hasTable('profiles'));

        $this->assertSame(0, Artisan::call('migrate', ['--force' => true]));
        $this->assertTrue(Schema::hasTable('profiles'));
        $this->assertSame($migrated, DB::table('migrations')->count());
        $this->assertSame(1, DB::table('profiles')->where('singleton_key', 'default')->count());
    }
}
