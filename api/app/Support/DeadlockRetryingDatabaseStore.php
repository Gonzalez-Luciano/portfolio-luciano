<?php

namespace App\Support;

use Closure;
use Illuminate\Cache\DatabaseStore;
use Illuminate\Database\QueryException;

/**
 * Laravel's database cache store, re-issuing an operation that InnoDB aborted as a
 * deadlock (MySQL 1213, SQLSTATE 40001) instead of surfacing it as an HTTP 500.
 *
 * Used by the rate limiter: the parallel /api/v1 calls of one page load share a single
 * per-IP limiter key, and once that counter row has expired each request reads it as
 * expired, deletes it and runs `insert ignore` for the same primary key. The concurrent
 * duplicate-key checks take gap locks on the same index gap and their insert-intention
 * locks deadlock. MySQL rolls the victim back and expects the client to retry it.
 *
 * Only deadlocks are retried. A lock-wait timeout (1205) already cost
 * innodb_lock_wait_timeout, so repeating it would hold the request far longer; it
 * surfaces at once, like any other error.
 *
 * Every wrapped operation is a single autocommit statement or a self-contained
 * transaction, so re-running it after a rollback is safe and keeps the counter exact.
 * Inside an outer transaction a deadlock has already rolled the whole outer unit back,
 * so it is never retried there. Nested wrapped calls (add() reads through many()) run
 * inside the outermost retry, so the bound is ATTEMPTS per public operation.
 */
final class DeadlockRetryingDatabaseStore extends DatabaseStore
{
    public const ATTEMPTS = 5;

    private const MYSQL_DEADLOCK = 1213;

    private bool $retrying = false;

    public function many(array $keys)
    {
        return $this->retryOnDeadlock(fn () => parent::many($keys));
    }

    public function add($key, $value, $seconds)
    {
        return $this->retryOnDeadlock(fn () => parent::add($key, $value, $seconds));
    }

    public function putMany(array $values, $seconds)
    {
        return $this->retryOnDeadlock(fn () => parent::putMany($values, $seconds));
    }

    public function forget($key)
    {
        return $this->retryOnDeadlock(fn () => parent::forget($key));
    }

    protected function incrementOrDecrement($key, $value, Closure $callback)
    {
        return $this->retryOnDeadlock(fn () => parent::incrementOrDecrement($key, $value, $callback));
    }

    /**
     * @template T
     *
     * @param  Closure(): T  $operation
     * @return T
     */
    public function retryOnDeadlock(Closure $operation): mixed
    {
        if ($this->retrying) {
            return $operation();
        }

        $this->retrying = true;

        try {
            for ($attempt = 1; ; $attempt++) {
                try {
                    return $operation();
                } catch (QueryException $e) {
                    if ($attempt >= self::ATTEMPTS
                        || $this->getConnection()->transactionLevel() > 0
                        || ! self::isDeadlock($e)) {
                        throw $e;
                    }

                    // Short jittered backoff so the retried statements do not collide again in lockstep.
                    usleep(random_int(1_000, 5_000) * $attempt);
                }
            }
        } finally {
            $this->retrying = false;
        }
    }

    private static function isDeadlock(QueryException $e): bool
    {
        if (isset($e->errorInfo[1])) {
            return (int) $e->errorInfo[1] === self::MYSQL_DEADLOCK;
        }

        return str_contains($e->getMessage(), self::MYSQL_DEADLOCK.' Deadlock found when trying to get lock');
    }
}
