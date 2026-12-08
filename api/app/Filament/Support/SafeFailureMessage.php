<?php

namespace App\Filament\Support;

use App\Domain\Assets\AssetOperationException;
use App\Domain\Assets\AssetValidationException;
use App\Domain\Content\EditorFacingException;
use Illuminate\Validation\ValidationException;

/**
 * The single gate between an exception and the text an editor sees. Only
 * messages written in this codebase pass through; any other exception may
 * carry SQL, paths or driver detail, so it is reported and replaced.
 */
final class SafeFailureMessage
{
    public const GENERIC = 'The operation could not be completed.';

    public static function for(\Throwable $exception): string
    {
        if ($exception instanceof ValidationException) {
            return collect($exception->errors())->flatten()->implode("\n");
        }

        if (
            $exception instanceof AssetOperationException
            || $exception instanceof AssetValidationException
            || $exception instanceof EditorFacingException
        ) {
            return $exception->getMessage();
        }

        report($exception);

        return self::GENERIC;
    }
}
