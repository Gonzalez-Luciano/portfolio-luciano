<?php

namespace Tests\Feature\Cache;

use Closure;
use Illuminate\Cache\RateLimiter;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\DB;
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

    private const ROUNDS = 40;

    /**
     * Each round reproduces a returning visitor: the counter rows are marked expired, then
     * every worker is released from a barrier for exactly one hit, so all of them race on
     * the expired row. Forty such rounds make the plain database store fail every run.
     */
    public function test_concurrent_hits_racing_on_an_expired_counter_never_fail(): void
    {
        $results = $this->race('expired-rounds', 'race:expired', self::ROUNDS, static function (): void {
            DB::table('cache')->update(['expiration' => 0]);
        });

        $failedHits = 0;
        $report = '';
        foreach ($results as $index => [$ok, $errors]) {
            $failedHits += substr_count($errors, "\n");
            if (! $ok) {
                $report .= "Worker {$index}:\n{$errors}";
            }
        }

        $this->assertSame('', $report, "{$failedHits} limiter hits failed across ".self::ROUNDS." rounds:\n{$report}");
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

        $results = $this->race('count', $key, 1);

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
     * @param  (Closure(): void)|null  $beforeRound
     * @return list<array{bool, string}>
     */
    private function race(string $mode, string $key, int $rounds, ?Closure $beforeRound = null): array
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
                    (string) $rounds,
                ], base_path());
                $process->setTimeout(120);
                $process->start();
                $processes[] = $process;
            }

            $this->awaitFiles($directory.'/ready-*', $processes, 'Not every race worker became ready.');

            for ($round = 1; $round <= $rounds; $round++) {
                if ($beforeRound !== null) {
                    $beforeRound();
                }

                touch("{$directory}/go-{$round}");

                if ($mode === 'expired-rounds') {
                    $this->awaitFiles("{$directory}/done-{$round}-*", $processes, "Not every race worker finished round {$round}.");
                }
            }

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

    /**
     * Waits until one file per worker matches; if a worker crashes first, its stderr is shown.
     *
     * @param  list<Process>  $processes
     */
    private function awaitFiles(string $pattern, array $processes, string $message): void
    {
        $deadline = microtime(true) + 30;

        while (count(glob($pattern) ?: []) < self::WORKERS && microtime(true) < $deadline) {
            foreach ($processes as $process) {
                // Exit 1 means "finished every round with failed hits" (reported afterwards);
                // anything else non-zero is a crash, shown now with its stderr.
                if (! $process->isRunning() && ! in_array($process->getExitCode(), [0, 1], true)) {
                    $this->fail("{$message} A worker exited with {$process->getExitCode()}:\n{$process->getErrorOutput()}");
                }
            }
            usleep(1_000);
        }

        $this->assertCount(self::WORKERS, glob($pattern) ?: [], $message);
    }
}
