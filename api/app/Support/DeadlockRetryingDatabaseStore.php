<?php

namespace App\Support;

use Closure;
use Illuminate\Cache\DatabaseStore;
use Illuminate\Database\DetectsConcurrencyErrors;
use Illuminate\Database\QueryException;

/**
 * Laravel's database cache store, re-issuing a statement that InnoDB aborted as a
 * deadlock (1213) or lock-wait timeout instead of surfacing it as an HTTP 500.
 *
 * Used by the rate limiter: the parallel /api/v1 calls of one page load share a single
 * per-IP limiter key, and once that counter row has expired each request reads it as
 * expired, deletes it and runs `insert ignore` for the same primary key. The concurrent
 * duplicate-key checks take gap locks on the same index gap and their insert-intention
 * locks deadlock. MySQL rolls the victim back and expects the client to retry it.
 *
 * Every wrapped operation is a single autocommit statement or a self-contained
 * transaction, so re-running it after a rollback is safe and keeps the counter exact.
 * Inside an outer transaction a deadlock has already rolled the whole outer unit back,
 * so it is never retried there.
 */
final class DeadlockRetryingDatabaseStore extends DatabaseStore
{
    use DetectsConcurrencyErrors;

    public const ATTEMPTS = 5;

    public function many(array $keys)
    {
        return $this->retryOnConcurrencyError(fn () => parent::many($keys));
    }

    public function add($key, $value, $seconds)
    {
        return $this->retryOnConcurrencyError(fn () => parent::add($key, $value, $seconds));
    }

    public function putMany(array $values, $seconds)
    {
        return $this->retryOnConcurrencyError(fn () => parent::putMany($values, $seconds));
    }

    public function forget($key)
    {
        return $this->retryOnConcurrencyError(fn () => parent::forget($key));
    }

    protected function incrementOrDecrement($key, $value, Closure $callback)
    {
        return $this->retryOnConcurrencyError(fn () => parent::incrementOrDecrement($key, $value, $callback));
    }

    /**
     * @template T
     *
     * @param  Closure(): T  $operation
     * @return T
     */
    public function retryOnConcurrencyError(Closure $operation): mixed
    {
        for ($attempt = 1; ; $attempt++) {
            try {
                return $operation();
            } catch (QueryException $e) {
                if ($attempt >= self::ATTEMPTS
                    || $this->getConnection()->transactionLevel() > 0
                    || ! $this->causedByConcurrencyError($e)) {
                    throw $e;
                }

                // Short jittered backoff so the retried statements do not collide again in lockstep.
                usleep(random_int(1_000, 5_000) * $attempt);
            }
        }
    }
}
