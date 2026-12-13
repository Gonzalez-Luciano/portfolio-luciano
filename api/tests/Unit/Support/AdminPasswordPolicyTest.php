<?php

namespace Tests\Unit\Support;

use App\Support\AdminPasswordPolicy;
use Illuminate\Support\Facades\Validator;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

final class AdminPasswordPolicyTest extends TestCase
{
    private const EMAIL = 'luciano@example.test';

    /**
     * @return array<string, array{string, bool}>
     */
    public static function cases(): array
    {
        return [
            '11 characters rejected' => [str_repeat('a', 11), false],
            '12 characters accepted' => [str_repeat('a', 12), true],
            'exactly 72 bytes accepted' => [str_repeat('a', 72), true],
            '73 bytes rejected' => [str_repeat('a', 73), false],
            '37 two-byte characters (74 bytes) rejected' => [str_repeat('ñ', 37), false],
            'under 72 characters but over 72 bytes rejected' => [str_repeat('ñ', 36).'a', false],
            '36 two-byte characters (72 bytes) accepted' => [str_repeat('ñ', 36), true],
            '40 chars multibyte over 72 bytes rejected' => [str_repeat('ñ', 40), false],
        ];
    }

    #[DataProvider('cases')]
    public function test_password_length_rules(string $password, bool $valid): void
    {
        $this->assertSame($valid, $this->passes($password));
    }

    public function test_password_equal_to_email_is_rejected_case_insensitively(): void
    {
        $this->assertFalse($this->passes('luciano@example.test'));
        $this->assertFalse($this->passes('LUCIANO@Example.Test'));
    }

    public function test_no_composition_rules_are_applied(): void
    {
        $this->assertTrue($this->passes('alllowercaseletters'));
    }

    private function passes(string $password): bool
    {
        return Validator::make(['password' => $password], ['password' => AdminPasswordPolicy::rules(self::EMAIL)])->passes();
    }
}
