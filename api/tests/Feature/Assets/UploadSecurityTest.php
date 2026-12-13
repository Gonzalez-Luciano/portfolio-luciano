<?php

namespace Tests\Feature\Assets;

use App\Domain\Assets\AssetLifecycleService;
use App\Domain\Assets\AssetValidationException;
use App\Domain\Content\Actions\ReplaceOwnedAsset;
use App\Domain\Content\Actions\SyncProjectImages;
use App\Enums\PublicationStatus;
use App\Models\CvDocument;
use App\Models\Profile;
use App\Models\Project;
use App\Models\ProjectImage;
use App\Models\Technology;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * File-security contracts for every owned-asset class (docs/security/FILE_SECURITY.md).
 *
 * Uploads here are REAL Symfony UploadedFile instances backed by temp files, not
 * UploadedFile::fake(): the fake overrides getMimeType() with the declared
 * client MIME, which would hide whether the domain layer sniffs content.
 */
final class UploadSecurityTest extends TestCase
{
    use DatabaseMigrations;

    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL9SAAAAABJRU5ErkJggg==';

    private const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

    /** @var list<string> */
    private array $temporaryFiles = [];

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');
        Storage::fake('public');
        // Livewire swaps its temporary-upload disk to this name while testing.
        Storage::fake('tmp-for-tests');
    }

    protected function tearDown(): void
    {
        foreach ($this->temporaryFiles as $file) {
            @unlink($file);
        }

        parent::tearDown();
    }

    // ---------------------------------------------------------------- content sniffing

    /** @return array<string, array{string, string, string, string}> */
    public static function disguisedContent(): array
    {
        $svg = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>';
        $php = '<?php system($_GET["c"]); ?>';
        $html = '<!doctype html><html><body><script>alert(document.cookie)</script></body></html>';

        return [
            'svg renamed .png as technology icon' => ['technology', 'icon.png', 'image/png', $svg],
            'php payload .jpg image/jpeg as profile photo' => ['profile', 'photo.jpg', 'image/jpeg', $php],
            'php payload .png as technology icon' => ['technology', 'icon.png', 'image/png', $php],
            'html/js renamed .webp as project image' => ['project', 'cover.webp', 'image/webp', $html],
            'js payload .jpg as project image' => ['project', 'cover.jpg', 'image/jpeg', 'alert(document.cookie);'],
            'svg renamed .jpg as profile photo' => ['profile', 'photo.jpg', 'image/jpeg', $svg],
            'gif renamed .png as technology icon' => ['technology', 'icon.png', 'image/png', "GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;"],
            'gif with php trailer is still a gif' => ['technology', 'icon.png', 'image/png', "GIF89a\x01\x00\x01\x00\x00\x00\x00;<?php system('id'); ?>"],
            'jpeg is not an allowed technology icon type' => ['technology', 'icon.png', 'image/png', "\xFF\xD8\xFF\xE0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xFF\xD9"],
            'plain text declared application/pdf as cv' => ['cv', 'cv.pdf', 'application/pdf', "Not really a PDF, just text.\n"],
            'html declared application/pdf as cv' => ['cv', 'cv.pdf', 'application/pdf', $html],
            'php payload declared application/pdf as cv' => ['cv', 'cv.pdf', 'application/pdf', $php],
            'png bytes named .pdf as cv' => ['cv', 'cv.pdf', 'application/pdf', base64_decode(self::PNG)],
            'real pdf with .php extension as cv' => ['cv', 'cv.php', 'application/pdf', "%PDF-1.4\n%synthetic\n"],
            'real pdf with double extension as cv' => ['cv', 'cv.pdf.php', 'application/pdf', "%PDF-1.4\n%synthetic\n"],
            'real pdf without extension as cv' => ['cv', 'cv', 'application/pdf', "%PDF-1.4\n%synthetic\n"],
            'pdf is not an image' => ['profile', 'photo.png', 'image/png', "%PDF-1.4\n%synthetic\n"],
        ];
    }

    #[DataProvider('disguisedContent')]
    public function test_disguised_content_is_rejected_by_real_sniffing_and_never_stored(string $kind, string $name, string $clientMime, string $bytes): void
    {
        $owner = $this->owner($kind);
        $upload = $this->upload($name, $bytes, $clientMime);

        try {
            app(AssetLifecycleService::class)->replace($owner, $upload);
            $this->fail('Content whose real type is not allowed must be rejected whatever its name or client MIME says.');
        } catch (AssetValidationException) {
            $this->assertSame([], Storage::disk('local')->allFiles());
            $this->assertSame([], Storage::disk('public')->allFiles());
            $this->assertNoStoredReference($owner->fresh());
        }
    }

    public function test_the_client_declared_mime_is_ignored_in_favour_of_the_sniffed_one(): void
    {
        // Real PNG declared as text/plain with a hostile name is accepted as a PNG:
        // neither the client MIME nor the extension decides the stored type.
        $technology = Technology::factory()->create();

        $staged = app(AssetLifecycleService::class)->stage($technology, $this->upload('whatever.txt', base64_decode(self::PNG), 'text/plain'));

        $this->assertSame('image/png', $staged->mime);
        $this->assertMatchesRegularExpression('#^technologies/'.self::UUID.'\.png$#', $staged->privatePath);
    }

    public function test_png_polyglot_with_a_php_trailer_is_stored_only_as_an_inert_generated_png(): void
    {
        // Locking test for a documented RESIDUAL RISK (FILE_SECURITY.md): the
        // domain layer sniffs the magic bytes but does not re-encode, so a valid
        // PNG header followed by a script trailer is accepted. The contract that
        // keeps it harmless is the generated .png name (never .php, never the
        // client name) and the absence of a PHP handler on the media paths.
        $technology = Technology::factory()->create();
        $polyglot = base64_decode(self::PNG).'<?php system($_GET["c"]); ?>';

        $staged = app(AssetLifecycleService::class)->stage($technology, $this->upload('shell.php.png', $polyglot, 'image/png'));

        $this->assertSame('image/png', $staged->mime);
        $this->assertMatchesRegularExpression('#^technologies/'.self::UUID.'\.png$#', $staged->privatePath);
        $this->assertStringNotContainsString('php', $staged->privatePath);
    }

    // ---------------------------------------------------------------- size boundaries

    /** @return array<string, array{string, int, string}> */
    public static function sizeLimits(): array
    {
        return [
            'profile photo 5 MiB' => ['profile', 5 * 1024 * 1024, 'png'],
            'project image 8 MiB' => ['project', 8 * 1024 * 1024, 'png'],
            'technology icon 1 MiB' => ['technology', 1024 * 1024, 'png'],
            'cv pdf 5 MiB' => ['cv', 5 * 1024 * 1024, 'pdf'],
        ];
    }

    #[DataProvider('sizeLimits')]
    public function test_the_domain_layer_accepts_exactly_the_maximum_and_rejects_one_byte_more(string $kind, int $maximum, string $type): void
    {
        $service = app(AssetLifecycleService::class);
        $owner = $this->owner($kind);

        $exact = $service->stage($owner, $this->sized($type, $maximum));
        $this->assertSame($maximum, $exact->size);
        Storage::disk('local')->assertExists($exact->privatePath);
        Storage::disk('local')->delete($exact->privatePath);

        try {
            $service->stage($owner, $this->sized($type, $maximum + 1));
            $this->fail('One byte over the maximum must be rejected at the domain layer.');
        } catch (AssetValidationException) {
            $this->assertSame([], Storage::disk('local')->allFiles());
        }
    }

    #[DataProvider('sizeLimits')]
    public function test_an_empty_file_is_rejected_for_every_class(string $kind, int $maximum, string $type): void
    {
        $this->expectException(AssetValidationException::class);

        app(AssetLifecycleService::class)->stage($this->owner($kind), $this->upload('empty.'.$type, '', $type === 'pdf' ? 'application/pdf' : 'image/png'));
    }

    // ---------------------------------------------------------------- generated names and traversal

    /** @return array<string, array{string}> */
    public static function hostileNames(): array
    {
        return [
            'unix traversal' => ['../../../etc/passwd.png'],
            'windows traversal' => ['..\\..\\..\\windows\\evil.png'],
            'absolute path' => ['/var/www/html/public/index.png'],
            'nul byte' => ["evil\0.php.png"],
            'very long unicode' => [str_repeat('ñ漢字🙂', 300).'.png'],
            'client-looking name' => ['Mi Foto Personal 2024 (final).png'],
            'uppercase extension' => ['PHOTO.PNG'],
        ];
    }

    #[DataProvider('hostileNames')]
    public function test_the_stored_path_is_uuid_based_and_never_contains_any_part_of_the_client_name(string $clientName): void
    {
        $technology = Technology::factory()->create();

        $updated = app(ReplaceOwnedAsset::class)($technology, $this->upload($clientName, base64_decode(self::PNG), 'image/png'));

        $path = $updated->icon_private_path;
        $this->assertMatchesRegularExpression('#^technologies/'.self::UUID.'\.png$#', $path);
        $this->assertSame([$path], Storage::disk('local')->allFiles());
        // Nothing escaped the fake roots: the only file is the generated one.
        $this->assertSame([], Storage::disk('public')->allFiles());
        foreach (preg_split('/[^\p{L}\p{N}]+/u', $clientName, -1, PREG_SPLIT_NO_EMPTY) as $fragment) {
            if (mb_strlen($fragment) > 3 && $fragment !== 'png') {
                $this->assertStringNotContainsString($fragment, $path);
            }
        }
    }

    #[DataProvider('hostileNames')]
    public function test_a_hostile_client_name_cannot_redirect_a_cv_outside_its_private_namespace(string $clientName): void
    {
        $document = CvDocument::factory()->create();
        $name = str_replace('.png', '.pdf', str_replace('.PNG', '.pdf', $clientName));

        try {
            $updated = app(ReplaceOwnedAsset::class)($document, $this->upload($name, "%PDF-1.4\n%synthetic\n", 'application/pdf'));
        } catch (AssetValidationException) {
            // Names the extension policy refuses outright never reach storage.
            $this->assertSame([], Storage::disk('local')->allFiles());

            return;
        }

        $this->assertMatchesRegularExpression('#^cv/'.self::UUID.'\.pdf$#', $updated->private_path);
        $this->assertSame([$updated->private_path], Storage::disk('local')->allFiles());
    }

    public function test_project_gallery_uploads_use_generated_names_in_the_projects_namespace(): void
    {
        $project = $this->draftProject();

        $saved = app(SyncProjectImages::class)($project, [[
            'id' => null,
            'upload' => $this->upload('../../hack.png', base64_decode(self::PNG), 'image/png'),
            'alt_es' => 'Alt es', 'alt_en' => 'Alt en',
        ]]);

        $image = $saved->images()->firstOrFail();
        $this->assertMatchesRegularExpression('#^projects/'.self::UUID.'\.png$#', $image->private_path);
        $this->assertNull($image->public_path);
        $this->assertSame([$image->private_path], Storage::disk('local')->allFiles());
    }

    public function test_project_gallery_rejects_disguised_content_without_touching_storage(): void
    {
        $project = $this->draftProject();

        try {
            app(SyncProjectImages::class)($project, [[
                'id' => null,
                'upload' => $this->upload('cover.webp', '<?php echo 1;', 'image/webp'),
                'alt_es' => 'Alt es', 'alt_en' => 'Alt en',
            ]]);
            $this->fail('A script disguised as an image must not enter the gallery.');
        } catch (AssetValidationException) {
            $this->assertSame([], Storage::disk('local')->allFiles());
            $this->assertSame(0, $project->images()->count());
        }
    }

    // ---------------------------------------------------------------- publication / public copies

    public function test_draft_and_hidden_owners_never_get_a_public_copy(): void
    {
        $draft = Technology::factory()->draft()->create();
        $hidden = $this->published(Technology::factory()->create(), false);
        $profile = Profile::query()->firstOrFail();

        foreach ([$draft, $hidden, $profile] as $owner) {
            $upload = $this->upload('x.png', base64_decode(self::PNG), 'image/png');
            $updated = app(ReplaceOwnedAsset::class)($owner, $upload);
            $this->assertNull($updated->getAttribute($owner instanceof Profile ? 'photo_public_path' : 'icon_public_path'));
        }

        $this->assertSame([], Storage::disk('public')->allFiles());
    }

    public function test_returning_a_visible_asset_to_draft_withdraws_its_public_copy(): void
    {
        $technology = Technology::factory()->create();
        $service = app(AssetLifecycleService::class);
        $service->replace($technology, $this->upload('first.png', base64_decode(self::PNG), 'image/png'));
        $technology = $this->published($technology->fresh(), true);
        $service->replace($technology, $this->upload('x.png', base64_decode(self::PNG), 'image/png'));
        $public = $technology->fresh()->icon_public_path;
        $this->assertMatchesRegularExpression('#^technologies/'.self::UUID.'\.png$#', $public);
        Storage::disk('public')->assertExists($public);

        $service->returnToDraft($technology->fresh());

        Storage::disk('public')->assertMissing($public);
        $this->assertNull($technology->fresh()->icon_public_path);
        // The private original is retained for the editor.
        Storage::disk('local')->assertExists($technology->fresh()->icon_private_path);
    }

    public function test_cv_pdfs_never_get_a_public_copy_even_when_published_and_visible(): void
    {
        $service = app(AssetLifecycleService::class);
        $document = CvDocument::factory()->create(['label' => 'CV']);
        $service->replace($document, $this->upload('cv.pdf', '%PDF-1.4
%first
', 'application/pdf'));
        $document = $this->published($document->fresh(), true);

        $service->replace($document, $this->upload('cv.pdf', '%PDF-1.4
%second
', 'application/pdf'));

        $this->assertSame([], Storage::disk('public')->allFiles());
        $this->assertCount(1, Storage::disk('local')->allFiles());
    }

    // ---------------------------------------------------------------- CV privacy and headers

    public function test_unpublished_cvs_are_not_served_and_look_identical_to_a_missing_cv(): void
    {
        $missing = $this->get('/cv/luciano-gonzalez-es.pdf');
        $missing->assertNotFound();

        foreach (['draft' => null, 'published but hidden' => false] as $label => $visible) {
            Storage::disk('local')->put('cv/synthetic-technical-cv.pdf', '%PDF-1.4
%secret draft
');
            $cv = CvDocument::factory()->spanish()->create(['private_path' => 'cv/synthetic-technical-cv.pdf', 'mime' => 'application/pdf', 'size' => 24, 'label' => 'x']);
            if ($visible !== null) {
                $this->published($cv, $visible);
            }

            $response = $this->get('/cv/luciano-gonzalez-es.pdf');

            // The code answers 404 (never 403) for every non-public state: existence is not disclosed.
            $this->assertSame(404, $response->getStatusCode(), $label);
            $this->assertSame($missing->getContent(), $response->getContent(), $label);
            $this->assertStringNotContainsString('secret draft', (string) $response->getContent(), $label);
            DB::table('cv_documents')->where('id', $cv->getKey())->delete();
        }
    }

    public function test_a_visible_cv_whose_private_file_is_missing_is_a_plain_404(): void
    {
        $this->published(CvDocument::factory()->create(['private_path' => 'cv/gone.pdf', 'mime' => 'application/pdf', 'size' => 3, 'label' => 'CV']), true);

        $this->get('/cv/luciano-gonzalez-en.pdf')->assertNotFound();
    }

    public function test_a_cv_is_only_served_under_its_own_locale_route(): void
    {
        Storage::disk('local')->put('cv/synthetic-technical-cv.pdf', "%PDF-1.4\n%synthetic\n");
        $this->published(CvDocument::factory()->spanish()->create(['private_path' => 'cv/synthetic-technical-cv.pdf', 'mime' => 'application/pdf', 'size' => 3, 'label' => 'CV']), true);

        $this->get('/cv/luciano-gonzalez-en.pdf')->assertNotFound();
        $this->get('/cv/luciano-gonzalez-es.pdf')->assertOk();
    }

    public function test_the_published_cv_download_carries_safe_response_headers(): void
    {
        Storage::disk('local')->put('cv/synthetic-technical-cv.pdf', "%PDF-1.4\n%synthetic\n");
        $this->published(CvDocument::factory()->create(['private_path' => 'cv/synthetic-technical-cv.pdf', 'mime' => 'application/pdf', 'size' => 3, 'label' => 'CV']), true);

        $response = $this->get('/cv/luciano-gonzalez-en.pdf');

        $response->assertOk();
        $this->assertSame('application/pdf', $response->headers->get('Content-Type'));
        $this->assertSame('nosniff', $response->headers->get('X-Content-Type-Options'));
        $this->assertStringContainsString('attachment', (string) $response->headers->get('Content-Disposition'));
        $this->assertStringContainsString('luciano-gonzalez-en.pdf', (string) $response->headers->get('Content-Disposition'));
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $this->assertStringContainsString('private', (string) $response->headers->get('Cache-Control'));
    }

    public function test_the_cv_download_filename_is_fixed_and_independent_of_stored_data(): void
    {
        Storage::disk('local')->put('cv/odd-name.pdf', "%PDF-1.4\n%synthetic\n");
        $this->published(CvDocument::factory()->create(['private_path' => 'cv/odd-name.pdf', 'mime' => 'application/pdf', 'size' => 3, 'label' => '../../evil"; filename="x.exe']), true);

        $disposition = (string) $this->get('/cv/luciano-gonzalez-en.pdf')->headers->get('Content-Disposition');

        $this->assertStringContainsString('filename=luciano-gonzalez-en.pdf', $disposition);
        $this->assertStringNotContainsString('evil', $disposition);
        $this->assertStringNotContainsString('odd-name', $disposition);
    }

    public function test_there_is_no_route_that_serves_the_private_disk_or_arbitrary_cv_paths(): void
    {
        Storage::disk('local')->put('cv/synthetic-technical-cv.pdf', "%PDF-1.4\n%synthetic\n");
        $this->published(CvDocument::factory()->create(['private_path' => 'cv/synthetic-technical-cv.pdf', 'mime' => 'application/pdf', 'size' => 3, 'label' => 'CV']), true);

        foreach (['/cv/synthetic-technical-cv.pdf', '/cv/../cv/synthetic-technical-cv.pdf', '/storage/cv/synthetic-technical-cv.pdf', '/cv/luciano-gonzalez-fr.pdf'] as $uri) {
            $this->get($uri)->assertNotFound();
        }
    }

    // ---------------------------------------------------------------- Livewire temporary uploads

    public function test_the_livewire_temporary_upload_endpoint_refuses_unsigned_requests(): void
    {
        $this->post(route('livewire.upload-file', [], false), ['files' => [$this->upload('a.png', base64_decode(self::PNG), 'image/png')]], ['Accept' => 'application/json'])
            ->assertUnauthorized();
        $this->assertSame([], Storage::disk('tmp-for-tests')->allFiles());
    }

    #[DataProvider('temporaryUploadRejections')]
    public function test_the_livewire_temporary_upload_endpoint_only_accepts_files_the_panel_can_use(string $name, string $bytes, string $clientMime): void
    {
        $response = $this->post(
            URL::signedRoute('livewire.upload-file', [], null, false),
            ['files' => [$this->upload($name, $bytes, $clientMime)]],
            ['Accept' => 'application/json'],
        );

        $response->assertUnprocessable();
        $this->assertSame([], Storage::disk('tmp-for-tests')->allFiles());
    }

    /** @return array<string, array{string, string, string}> */
    public static function temporaryUploadRejections(): array
    {
        return [
            'php payload' => ['shell.php', '<?php system($_GET["c"]); ?>', 'application/x-php'],
            'html renamed .png' => ['page.png', '<html><script>alert(1)</script></html>', 'image/png'],
            'svg' => ['logo.svg', '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml'],
            'archive' => ['bundle.zip', "PK\x03\x04".str_repeat("\0", 64), 'application/zip'],
            'larger than the biggest allowed asset' => ['big.png', base64_decode(self::PNG).str_repeat('x', 8 * 1024 * 1024), 'image/png'],
        ];
    }

    #[DataProvider('temporaryUploadAcceptances')]
    public function test_the_livewire_temporary_upload_endpoint_still_accepts_every_allowed_asset_type(string $name, string $bytes, string $clientMime): void
    {
        $response = $this->post(
            URL::signedRoute('livewire.upload-file', [], null, false),
            ['files' => [$this->upload($name, $bytes, $clientMime)]],
            ['Accept' => 'application/json'],
        );

        $response->assertOk();
        $this->assertCount(1, $response->json('paths'));
    }

    /** @return array<string, array{string, string, string}> */
    public static function temporaryUploadAcceptances(): array
    {
        return [
            'png' => ['a.png', base64_decode(self::PNG), 'image/png'],
            'jpeg' => ['a.jpg', "\xFF\xD8\xFF\xE0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xFF\xD9", 'image/jpeg'],
            'webp' => ['a.webp', 'RIFF'.pack('V', 12).'WEBPVP8 '.str_repeat("\0", 16), 'image/webp'],
            'pdf' => ['a.pdf', "%PDF-1.4\n%synthetic\n", 'application/pdf'],
            'png at the 8 MiB project-image limit' => ['b.png', base64_decode(self::PNG).str_repeat('x', 8 * 1024 * 1024 - strlen(base64_decode(self::PNG))), 'image/png'],
        ];
    }

    // ---------------------------------------------------------------- helpers

    /**
     * The editorial guard forbids inserting already-published rows, so (as
     * CvDownloadTest does) publish with a raw update after creating the draft.
     */
    private function published(Model $model, bool $visible): Model
    {
        DB::table($model->getTable())->where($model->getKeyName(), $model->getKey())->update([
            'status' => PublicationStatus::Published->value,
            'is_visible' => $visible,
            'published_at' => now(),
            ...($model instanceof Technology ? ['key_locked' => true] : []),
        ]);

        return $model->fresh();
    }

    private function owner(string $kind): Model
    {
        return match ($kind) {
            'profile' => Profile::query()->firstOrFail(),
            'project' => new ProjectImage,
            'technology' => Technology::factory()->create(),
            'cv' => CvDocument::factory()->create(),
        };
    }

    private function assertNoStoredReference(?Model $owner): void
    {
        if ($owner === null || ! $owner->exists) {
            return;
        }

        foreach (['photo_private_path', 'icon_private_path', 'private_path'] as $column) {
            if (array_key_exists($column, $owner->getAttributes())) {
                $this->assertNull($owner->getAttribute($column));
            }
        }
    }

    private function draftProject(): Project
    {
        return Project::factory()->create();
    }

    private function upload(string $clientName, string $bytes, string $clientMime): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'upl');
        file_put_contents($path, $bytes);
        $this->temporaryFiles[] = $path;

        return new UploadedFile($path, $clientName, $clientMime, null, true);
    }

    private function sized(string $type, int $bytes): UploadedFile
    {
        $head = $type === 'pdf' ? "%PDF-1.4\n" : base64_decode(self::PNG);

        return $this->upload($type === 'pdf' ? 'cv.pdf' : 'img.png', str_pad($head, $bytes, 'x'), $type === 'pdf' ? 'application/pdf' : 'image/png');
    }
}
