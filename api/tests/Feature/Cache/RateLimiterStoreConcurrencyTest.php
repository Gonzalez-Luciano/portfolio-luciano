<?php

namespace Tests\Feature\Cache;

use Illuminate\Cache\RateLimiter;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Symfony\Component\Process\Process;
use Tests\TestCase;

/**
 * Regression for the v1.0.0 Phase D defect: the parallel /api/v1 calls of one page load
 * from one IP share a single limiter key, and on the plain database cache store the
 * concurrent `insert ignore into cache` after an expired counter row was read-deleted
 * deadlocked in InnoDB (1213), turning public requests into HTTP 500.
 *
 * Real processes against the real MySQL test database: nothing here is simulated.
 */
final class RateLimiterStoreConcurrencyTest extends TestCase
{
    use DatabaseMigrations;

    private const STORE = 'limiter';

    private const WORKERS = 10;

    public function test_concurrent_hits_racing_on_an_expiring_key_never_fail(): void
    {
        $results = $this->race('expiring-window', 'race:expiring');

        foreach ($results as $index => [$ok, $errors]) {
            $this->assertTrue($ok, "Worker {$index} had failed limiter hits:\n{$errors}");
        }
    }

    /**
     * Inside an open window every concurrent hit must be counted (a plain file store, whose
     * increment is a non-atomic read-modify-write, loses most of them). The window is opened
     * first because Laravel's RateLimiter itself may reset a counter that another request
     * created in the same instant at the very start of a window; that is framework behavior,
     * bounded by the concurrency of the first burst, and not what this test is about.
     */
    public function test_concurrent_hits_inside_an_open_window_are_all_counted(): void
    {
        $key = 'race:count';
        $limiter = $this->limiter();
        $limiter->hit($key, 60);

        $results = $this->race('count', $key);

        foreach ($results as $index => [$ok, $errors]) {
            $this->assertTrue($ok, "Worker {$index} had failed limiter hits:\n{$errors}");
        }

        $this->assertSame(1 + self::WORKERS * 25, $limiter->attempts($key));
    }

    private function limiter(): RateLimiter
    {
        config(['cache.limiter' => self::STORE]);
        $this->app->forgetInstance(RateLimiter::class);

        return $this->app->make(RateLimiter::class);
    }

    /**
     * @return list<array{bool, string}>
     */
    private function race(string $mode, string $key): array
    {
        $directory = storage_path('framework/testing/limiter-race-'.bin2hex(random_bytes(8)));
        mkdir($directory, 0700, true);
        $processes = [];

        try {
            for ($i = 0; $i < self::WORKERS; $i++) {
                $process = new Process([
                    PHP_BINARY,
                    base_path('tests/Support/RateLimiterRaceWorker.php'),
                    $mode,
                    self::STORE,
                    $key,
                    $directory,
                ], base_path());
                $process->setTimeout(60);
                $process->start();
                $processes[] = $process;
            }

            $deadline = microtime(true) + 30;
            while (count(glob($directory.'/ready-*') ?: []) < self::WORKERS && microtime(true) < $deadline) {
                usleep(25_000);
            }
            $this->assertCount(self::WORKERS, glob($directory.'/ready-*') ?: [], 'Not every race worker became ready.');

            touch($directory.'/go');

            $results = [];
            foreach ($processes as $process) {
                $process->wait();
                $results[] = [$process->isSuccessful(), $process->getErrorOutput()];
            }

            return $results;
        } finally {
            foreach ($processes as $process) {
                $process->stop();
            }
            foreach (glob($directory.'/*') ?: [] as $file) {
                unlink($file);
            }
            rmdir($directory);
        }
    }
}
