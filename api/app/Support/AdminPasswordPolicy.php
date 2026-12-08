<?php

namespace App\Support;

use Closure;

final class AdminPasswordPolicy
{
    public const MIN_CHARACTERS = 12;

    /** bcrypt ignores or rejects input beyond 72 bytes. */
    public const MAX_BYTES = 72;

    /**
     * Length-based policy only; no composition rules.
     *
     * @return list<string|Closure>
     */
    public static function rules(string $email): array
    {
        return [
            'required',
            'string',
            'min:'.self::MIN_CHARACTERS,
            static function (string $attribute, mixed $value, Closure $fail): void {
                if (is_string($value) && strlen($value) > self::MAX_BYTES) {
                    $fail('The password may not be longer than '.self::MAX_BYTES.' bytes.');
                }
            },
            static function (string $attribute, mixed $value, Closure $fail) use ($email): void {
                if (is_string($value) && mb_strtolower($value) === mb_strtolower(trim($email))) {
                    $fail('The password must be different from the email.');
                }
            },
        ];
    }
}
