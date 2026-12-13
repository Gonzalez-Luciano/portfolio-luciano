<?php

namespace Tests\Feature\Api\V1;

use App\Models\Experience;
use App\Models\Profile;
use App\Models\Project;
use App\Models\SiteConfiguration;
use App\Models\Technology;
use App\Models\WorkCase;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** Every public endpoint exposes only published AND visible rows. */
final class PublicApiDraftExclusionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();
    }

    /** @return array<string, array{class-string<Model>, string}> */
    public static function collections(): array
    {
        return [
            'experiences' => [Experience::class, 'experiences'],
            'work-cases' => [WorkCase::class, 'work-cases'],
            'projects' => [Project::class, 'projects'],
            'technologies' => [Technology::class, 'technologies'],
        ];
    }

    #[DataProvider('collections')]
    public function test_collection_excludes_drafts_and_published_hidden_rows(string $model, string $endpoint): void
    {
        $model::factory()->create(['key' => 'row-draft']);
        $this->setState($model::factory()->create(['key' => 'row-hidden']), visible: false);
        $this->setState($model::factory()->create(['key' => 'row-visible']), visible: true);

        foreach (['es', 'en'] as $locale) {
            $keys = array_column($this->getJson("/api/v1/{$locale}/{$endpoint}")->assertOk()->json('data'), 'key');
            $this->assertSame(['row-visible'], $keys);
        }
    }

    /** @return array<string, array{class-string<Model>, string, string}> */
    public static function singletons(): array
    {
        return [
            'profile' => [Profile::class, 'profiles', 'profile'],
            'site' => [SiteConfiguration::class, 'site_configurations', 'site'],
        ];
    }

    #[DataProvider('singletons')]
    public function test_singleton_is_not_found_while_draft_or_published_hidden_and_served_when_visible(string $model, string $table, string $endpoint): void
    {
        $row = $model::query()->where('singleton_key', 'default')->firstOrFail();

        foreach (['es', 'en'] as $locale) {
            $this->getJson("/api/v1/{$locale}/{$endpoint}")->assertNotFound()->assertJsonPath('error.code', 'not_found');
        }

        $this->setState($row, visible: false);
        Cache::flush();
        foreach (['es', 'en'] as $locale) {
            $this->getJson("/api/v1/{$locale}/{$endpoint}")->assertNotFound();
        }

        $this->setState($row, visible: true);
        Cache::flush();
        foreach (['es', 'en'] as $locale) {
            $this->getJson("/api/v1/{$locale}/{$endpoint}")->assertOk();
        }
    }

    /** Publishes through the raw table, as the other API tests do (the editorial guard blocks direct model writes). */
    private function setState(Model $row, bool $visible): void
    {
        $values = ['status' => 'published', 'is_visible' => $visible, 'published_at' => now()];

        if (array_key_exists('key_locked', $row->getAttributes())) {
            $values['key_locked'] = true;
        }

        DB::table($row->getTable())->where('id', $row->getKey())->update($values);
    }
}
