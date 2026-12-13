<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Temporary file uploads (admin panel)
    |--------------------------------------------------------------------------
    |
    | Only the keys below override Livewire's published defaults (Livewire
    | merges this file into its own configuration at the top level, so every
    | `temporary_file_upload` key is restated here to keep the stock values).
    |
    | The one deliberate change is `rules`. Livewire's default accepts ANY file
    | up to 12 MiB into `livewire-tmp` before a Filament form even runs. The
    | panel only ever uploads the asset classes handled by
    | App\Domain\Assets\AssetLifecycleService (JPEG/PNG/WebP images up to 8 MiB
    | and PDF CVs up to 5 MiB), so the temporary stage is limited to the same
    | content types and the largest allowed size. `mimetypes` sniffs the real
    | content server-side; the per-class limits and the authoritative checks
    | remain in AssetLifecycleService and the Filament field rules.
    |
    */

    'temporary_file_upload' => [
        'disk' => env('LIVEWIRE_TEMPORARY_FILE_UPLOAD_DISK'),
        'rules' => [
            'required',
            'file',
            'max:8192',
            'mimetypes:image/jpeg,image/png,image/webp,application/pdf',
        ],
        'directory' => null,
        'middleware' => null,
        'preview_mimes' => [
            'png', 'gif', 'bmp', 'svg', 'wav', 'mp4',
            'mov', 'avi', 'wmv', 'mp3', 'm4a',
            'jpg', 'jpeg', 'mpga', 'webp', 'wma',
        ],
        'max_upload_time' => 5,
        'cleanup' => true,
    ],

];
