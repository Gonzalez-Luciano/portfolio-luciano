<?php

/*
 * One of several concurrent processes hitting the SAME rate-limiter key, the way the
 * parallel /api/v1 calls of a single page load from one visitor IP do in production.
 *
 * Usage: php RateLimiterRaceWorker.php <mode> <limiter-store> <key> <directory> [rounds]
 *
 *   expired-rounds  for each round r: wait for the coordinator's <directory>/go-r (it
 *                   has just marked the counter rows expired), make ONE hit, then touch
 *                   <directory>/done-r-<pid>. Every round therefore races all workers on
 *                   an expired counter row (read-expired -> delete -> insert ignore), the
 *                   exact path that deadlocked on the plain database store.
 *   count           wait for <directory>/go-1, then hit a fixed number of times, to prove
 *                   that no concurrent hit is lost (the limit stays exact).
 *
 * The limiter is resolved through the container after setting cache.limiter, so the
 * worker exercises the same wiring production uses. Failed hits are reported on stderr
 * and in the exit code (0 = none); they never stop the rounds, so the barrier holds.
 */

use Illuminate\Cache\RateLimiter;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Foundation\Application;

require dirname(__DIR__, 2).'/vendor/autoload.php';

/** @var Application $app */
$app = require dirname(__DIR__, 2).'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

[$mode, $store, $key, $directory] = array_slice($argv, 1, 4);
$rounds = (int) ($argv[5] ?? 1);

config(['cache.limiter' => $store]);
$app->forgetInstance(RateLimiter::class);
$limiter = $app->make(RateLimiter::class);

$pid = getmypid();
touch($directory.'/ready-'.$pid);

$waitFor = static function (string $path): void {
    $deadline = microtime(true) + 30;

    // Tight poll so every worker leaves the barrier within a fraction of a millisecond.
    while (! file_exists($path)) {
        if (microtime(true) > $deadline) {
            fwrite(STDERR, "Timed out waiting for {$path}\n");
            exit(3);
        }
        usleep(100);
    }
};

$failures = 0;
$hit = static function () use ($limiter, $key, &$failures): void {
    try {
        $limiter->hit($key, 60);
    } catch (Throwable $e) {
        $failures++;
        fwrite(STDERR, $e::class.': '.$e->getMessage()."\n");
    }
};

if ($mode === 'expired-rounds') {
    for ($round = 1; $round <= $rounds; $round++) {
        $waitFor("{$directory}/go-{$round}");
        $hit();
        touch("{$directory}/done-{$round}-{$pid}");
    }
} elseif ($mode === 'count') {
    $waitFor("{$directory}/go-1");
    for ($i = 0; $i < 25; $i++) {
        $hit();
    }
} else {
    fwrite(STDERR, "Unknown rate limiter race worker mode.\n");
    exit(2);
}

exit($failures === 0 ? 0 : 1);
