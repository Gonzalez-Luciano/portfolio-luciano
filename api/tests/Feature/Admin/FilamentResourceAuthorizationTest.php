<?php

namespace Tests\Feature\Admin;

use App\Filament\Resources\CvDocuments\CvDocumentResource;
use App\Filament\Resources\EducationEntries\EducationEntryResource;
use App\Filament\Resources\Experiences\ExperienceResource;
use App\Filament\Resources\ExpertiseAreas\ExpertiseAreaResource;
use App\Filament\Resources\Languages\LanguageResource;
use App\Filament\Resources\ProfessionalLinks\ProfessionalLinkResource;
use App\Filament\Resources\Projects\ProjectResource;
use App\Filament\Resources\Technologies\TechnologyResource;
use App\Filament\Resources\WorkCases\WorkCaseResource;
use App\Filament\Resources\WorkPrinciples\WorkPrincipleResource;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class FilamentResourceAuthorizationTest extends TestCase
{
    use RefreshDatabase;

    /** @return list<class-string<\Filament\Resources\Resource>> */
    private function resources(): array
    {
        return [
            CvDocumentResource::class, EducationEntryResource::class, ExperienceResource::class,
            ExpertiseAreaResource::class, LanguageResource::class, ProfessionalLinkResource::class,
            ProjectResource::class, TechnologyResource::class, WorkCaseResource::class,
            WorkPrincipleResource::class,
        ];
    }

    public function test_every_resource_and_page_is_closed_to_guests_and_non_administrators_but_open_to_administrators(): void
    {
        $urls = [];
        foreach ($this->resources() as $resource) {
            $urls[] = $resource::getUrl('index');
            $urls[] = $resource::getUrl('create');
        }
        $urls[] = url('/admin/edit-profile');
        $urls[] = url('/admin/edit-site-configuration');

        foreach ($urls as $url) {
            $this->get($url)->assertRedirect(route('filament.admin.auth.login'));
        }

        $this->actingAs(User::factory()->create(['is_admin' => false]));
        foreach ($urls as $url) {
            $this->get($url)->assertForbidden();
        }

        $this->actingAs(User::factory()->create(['is_admin' => true]));
        foreach ($this->resources() as $resource) {
            $this->get($resource::getUrl('index'))->assertOk();
        }
    }
}
