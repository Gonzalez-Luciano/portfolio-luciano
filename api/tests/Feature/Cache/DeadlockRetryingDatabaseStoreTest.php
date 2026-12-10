<?php

namespace Tests\Feature\Cache;

use App\Support\DeadlockRetryingDatabaseStore;
use Illuminate\Cache\RateLimiter;
use Illuminate\Cache\Repository;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use PDOException;
use Tests\TestCase;

/** Wiring and retry policy of the rate limiter's database cache store. */
final class DeadlockRetryingDatabaseStoreTest extends TestCase
{
    public function test_the_limiter_store_used_in_production_is_the_deadlock_retrying_database_store(): void
    {
        config(['cache.limiter' => 'limiter']);
        $this->app->forgetInstance(RateLimiter::class);

        $cache = (fn (): Repository => $this->cache)->call($this->app->make(RateLimiter::class));

        $this->assertInstanceOf(DeadlockRetryingDatabaseStore::class, $cache->getStore());
        $this->assertSame('cache', (fn (): string => $this->table)->call($cache->getStore()));
        $this->assertSame(Cache::store('database')->getStore()->getPrefix(), $cache->getStore()->getPrefix());
    }

    public function test_a_deadlocked_statement_is_reissued_until_it_succeeds(): void
    {
        $calls = 0;

        $result = $this->store()->retryOnConcurrencyError(function () use (&$calls): string {
            if (++$calls < 3) {
                throw $this->deadlock();
            }

            return 'done';
        });

        $this->assertSame('done', $result);
        $this->assertSame(3, $calls);
    }

    public function test_it_gives_up_after_the_bounded_number_of_attempts(): void
    {
        $calls = 0;

        try {
            $this->store()->retryOnConcurrencyError(function () use (&$calls): never {
                $calls++;

                throw $this->deadlock();
            });
            $this->fail('The deadlock must surface once the attempts are exhausted.');
        } catch (QueryException) {
            $this->assertSame(DeadlockRetryingDatabaseStore::ATTEMPTS, $calls);
        }
    }

    public function test_a_non_concurrency_error_is_never_retried(): void
    {
        $calls = 0;

        try {
            $this->store()->retryOnConcurrencyError(function () use (&$calls): never {
                $calls++;

                throw new QueryException('mysql', 'select 1', [], new PDOException("SQLSTATE[42S02]: Base table or view not found: 1146 Table 'cache' doesn't exist"));
            });
            $this->fail('A non-concurrency error must surface immediately.');
        } catch (QueryException) {
            $this->assertSame(1, $calls);
        }
    }

    public function test_a_deadlock_inside_an_outer_transaction_is_not_retried(): void
    {
        $calls = 0;
        DB::beginTransaction();

        try {
            $this->store()->retryOnConcurrencyError(function () use (&$calls): never {
                $calls++;

                throw $this->deadlock();
            });
            $this->fail('A deadlock inside an outer transaction must surface to that transaction.');
        } catch (QueryException) {
            $this->assertSame(1, $calls);
        } finally {
            DB::rollBack();
        }
    }

    private function store(): DeadlockRetryingDatabaseStore
    {
        $store = Cache::store('limiter')->getStore();
        $this->assertInstanceOf(DeadlockRetryingDatabaseStore::class, $store);

        return $store;
    }

    private function deadlock(): QueryException
    {
        return new QueryException(
            'mysql',
            'insert ignore into `cache` (`key`, `value`, `expiration`) values (?, ?, ?)',
            [],
            new PDOException('SQLSTATE[40001]: Serialization failure: 1213 Deadlock found when trying to get lock; try restarting transaction'),
        );
    }
}
