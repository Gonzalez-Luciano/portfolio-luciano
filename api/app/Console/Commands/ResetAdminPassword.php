<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Support\AdminPasswordPolicy;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

use function Laravel\Prompts\password;

class ResetAdminPassword extends Command
{
    private const LOCK_NAME = 'portfolio:reset-admin-password';

    protected $signature = 'portfolio:reset-admin-password {email : Email of the administrator}';

    protected $description = 'Rotate an administrator password interactively and invalidate its sessions';

    public function handle(): int
    {
        if (! $this->input->isInteractive()) {
            $this->error('This command is interactive only. Run it with a TTY (docker compose exec -it). No password was changed.');

            return self::FAILURE;
        }

        if (! $this->acquireLock()) {
            $this->error('A password rotation is already in progress. No password was changed.');

            return self::FAILURE;
        }

        try {
            $email = trim((string) $this->argument('email'));
            $admin = User::query()->where('email', $email)->where('is_admin', true)->first();

            if ($admin === null) {
                $this->error('No administrator with that email.');

                return self::FAILURE;
            }

            $newPassword = password(
                label: 'New password',
                required: true,
                validate: function (string $value) use ($email): ?string {
                    $validator = Validator::make(['password' => $value], ['password' => AdminPasswordPolicy::rules($email)]);

                    return $validator->errors()->first('password') ?: null;
                },
            );
            $confirmation = password(label: 'Confirm new password', required: true);

            if (! hash_equals($newPassword, $confirmation)) {
                $this->error('Password confirmation does not match. No password was changed.');

                return self::FAILURE;
            }

            $updated = DB::transaction(function () use ($admin, $newPassword): bool {
                $locked = User::query()->whereKey($admin->getKey())->where('is_admin', true)->lockForUpdate()->first();

                if ($locked === null) {
                    return false;
                }

                $locked->password = Hash::make($newPassword);
                $locked->remember_token = Str::random(60);
                $locked->save();

                if (Schema::hasTable('sessions')) {
                    DB::table('sessions')->where('user_id', $locked->getKey())->delete();
                }

                return true;
            });

            if (! $updated) {
                $this->error('No administrator with that email.');

                return self::FAILURE;
            }

            $this->info('Administrator password updated. Existing sessions were invalidated.');

            return self::SUCCESS;
        } finally {
            $this->releaseLock();
        }
    }

    private function acquireLock(): bool
    {
        $result = DB::selectOne('SELECT GET_LOCK(?, 0) AS acquired', [self::LOCK_NAME]);

        return (int) $result->acquired === 1;
    }

    private function releaseLock(): void
    {
        DB::selectOne('SELECT RELEASE_LOCK(?) AS released', [self::LOCK_NAME]);
    }
}
