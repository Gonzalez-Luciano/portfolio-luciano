<?php

/*
 * One of several concurrent processes hitting the SAME rate-limiter key, the way the
 * parallel /api/v1 calls of a single page load from one visitor IP do in production.
 *
 * Usage: php RateLimiterRaceWorker.php <mode> <limiter-store> <key> <directory>
 *
 *   expiring-window  hit with a 1 s decay for ~3 s, so every worker repeatedly races
 *                    on an expired counter row (read-expired -> delete -> insert ignore),
 *                    the exact path that deadlocked on the database store.
 *   count            hit with a 60 s decay a fixed number of times, to prove that no
 *                    concurrent hit is lost (the limit stays exact under parallelism).
 *
 * The limiter is resolved through the container after setting cache.limiter, so the
 * worker exercises the same wiring production uses. Exit code 0 = no failed hit.
 */

use Illuminate\Cache\RateLimiter;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Foundation\Application;

require dirname(__DIR__, 2).'/vendor/autoload.php';

/** @var Application $app */
$app = require dirname(__DIR__, 2).'/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

[$mode, $store, $key, $directory] = array_slice($argv, 1);

config(['cache.limiter' => $store]);
$app->forgetInstance(RateLimiter::class);
$limiter = $app->make(RateLimiter::class);

touch($directory.'/ready-'.getmypid());

while (! file_exists($directory.'/go')) {
    usleep(1_000);
}

$failures = 0;
$hit = static function (int $decaySeconds) use ($limiter, $key, &$failures): void {
    try {
        $limiter->hit($key, $decaySeconds);
    } catch (Throwable $e) {
        $failures++;
        fwrite(STDERR, $e::class.': '.$e->getMessage()."\n");
    }
};

if ($mode === 'expiring-window') {
    $deadline = microtime(true) + 3.0;

    while (microtime(true) < $deadline) {
        $hit(1);
    }
} elseif ($mode === 'count') {
    for ($i = 0; $i < 25; $i++) {
        $hit(60);
    }
} else {
    fwrite(STDERR, "Unknown rate limiter race worker mode.\n");
    exit(2);
}

exit($failures === 0 ? 0 : 1);
