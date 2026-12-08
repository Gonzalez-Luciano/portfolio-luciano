<?php

/*
 * Synthetic, clearly FAKE published content for DISPOSABLE runtimes only.
 *
 * Executed by infra/validation/seed-synthetic.sh inside the api container via
 * `php artisan tinker --execute="require '/tmp/b11/synthetic-content.php';"`.
 * Everything is created and published through the same domain actions the
 * Filament panel uses, so PublicationValidator runs on every publication.
 * No content here belongs to a real person, employer or client.
 *
 * Environment: SYNTHETIC_ASSET_DIR (directory made by make-assets.sh),
 * SYNTHETIC_MODE=check|seed. `check` only reports existing content.
 */

use App\Domain\Content\Actions\PublishContent;
use App\Domain\Content\Actions\ReplaceOwnedAsset;
use App\Domain\Content\Actions\ShowContent;
use App\Domain\Content\Actions\SyncProjectImages;
use App\Domain\Content\Actions\UpdateContent;
use App\Domain\Content\Actions\UpdateContentWithTechnologies;
use App\Domain\Content\Actions\UpdateExperienceAggregate;
use App\Domain\Content\Actions\UpdateOwnedAssetAltText;
use App\Enums\ProfessionalLinkType;
use App\Enums\ProjectDeliveryStatus;
use App\Enums\ProjectKind;
use App\Enums\PublicationStatus;
use App\Enums\SupportedLocale;
use App\Enums\TechnologyCategory;
use App\Enums\WorkMode;
use App\Models\CvDocument;
use App\Models\EducationEntry;
use App\Models\Experience;
use App\Models\ExpertiseArea;
use App\Models\Language;
use App\Models\ProfessionalLink;
use App\Models\Profile;
use App\Models\Project;
use App\Models\SiteConfiguration;
use App\Models\Technology;
use App\Models\WorkCase;
use App\Models\WorkPrinciple;
use Illuminate\Http\UploadedFile;

(function (): void {
    // Collection tables: ANY row, whatever its status, is existing content.
    $collections = [
        Experience::class, ExperienceHighlight::class, WorkCase::class, Project::class, ProjectImage::class,
        Technology::class, ExpertiseArea::class, WorkPrinciple::class, EducationEntry::class,
        Language::class, ProfessionalLink::class, CvDocument::class,
    ];
    // Singletons: the migration creates one empty draft row each. They only
    // count as "empty" while that row is pristine (every editorial/asset
    // column null, still a hidden draft).
    $singletons = [Profile::class, SiteConfiguration::class];
    $structural = ['id', 'singleton_key', 'status', 'is_visible', 'published_at', 'created_at', 'updated_at'];

    $found = [];
    foreach ($collections as $model) {
        $count = $model::query()->count();
        if ($count > 0) {
            $found[] = class_basename($model)." ({$count} row(s))";
        }
    }
    foreach ($singletons as $model) {
        $rows = $model::query()->get();
        $pristine = $rows->count() === 1;
        foreach ($rows as $row) {
            $attributes = $row->getAttributes();
            $pristine = $pristine
                && ($attributes['status'] ?? null) === PublicationStatus::Draft->value
                && ! (bool) ($attributes['is_visible'] ?? false)
                && ($attributes['published_at'] ?? null) === null
                && array_filter(array_diff_key($attributes, array_flip($structural)), static fn ($value): bool => $value !== null && $value !== '') === [];
        }
        if (! $pristine) {
            $found[] = class_basename($model).' (not a pristine empty singleton)';
        }
    }

    if (getenv('SYNTHETIC_MODE') === 'check') {
        echo 'SYNTHETIC_EXISTING_CONTENT='.count($found).' '.implode(', ', $found)."
";

        return;
    }

    if ($found !== []) {
        fwrite(STDERR, 'REFUSED: the database already holds content ('.implode(', ', $found)."); the synthetic fixture only runs on a freshly migrated, empty disposable database.
");
        exit(3);
    }

    $assets = rtrim((string) getenv('SYNTHETIC_ASSET_DIR'), '/');
    $upload = static function (string $file, string $mime) use ($assets): UploadedFile {
        $path = "{$assets}/{$file}";
        if (! is_file($path)) {
            throw new RuntimeException("Missing synthetic asset {$file}.");
        }

        return new UploadedFile($path, $file, $mime, null, true);
    };

    $update = app(UpdateContent::class);
    $publish = app(PublishContent::class);
    $show = app(ShowContent::class);
    $replace = app(ReplaceOwnedAsset::class);
    $alt = app(UpdateOwnedAssetAltText::class);
    $withTechnologies = app(UpdateContentWithTechnologies::class);
    $aggregate = app(UpdateExperienceAggregate::class);
    $gallery = app(SyncProjectImages::class);

    // Draft -> published (hidden) -> visible, exactly like the admin flow.
    $go = static function ($model) use ($publish, $show) {
        return $show($publish($model));
    };

    // Technology with icon.
    $technology = Technology::query()->create(['key' => 'synthetic-tech', 'position' => 0, 'name' => 'Synthetic Tech', 'category' => TechnologyCategory::Backend]);
    $technology = $replace($technology, $upload('icon.png', 'image/png'));
    $technology = $go($technology);
    $techRef = [['technology_id' => $technology->id, 'position' => 0]];

    // Experience.
    $experience = Experience::query()->create(['key' => 'synthetic-experience', 'position' => 0, 'start_year' => 2020, 'start_month' => 1]);
    $experience = $aggregate($experience, [
        'role_es' => 'Rol sintético', 'role_en' => 'Synthetic Role',
        'summary_es' => 'Experiencia sintética solo para pruebas.', 'summary_en' => 'Synthetic experience for tests only.',
        'organization_label_es' => 'Organización sintética', 'organization_label_en' => 'Synthetic Organization',
    ], [['content_es' => 'Hito sintético.', 'content_en' => 'Synthetic highlight.', 'position' => 0]], $techRef);
    $experience = $go($experience);

    // Work case linked to the experience.
    $workCase = WorkCase::query()->create(['key' => 'synthetic-work-case', 'position' => 0, 'experience_id' => $experience->id]);
    $workCase = $withTechnologies($workCase, [
        'title_es' => 'Caso sintético', 'title_en' => 'Synthetic Work Case',
        'context_es' => 'Contexto sintético.', 'context_en' => 'Synthetic context.',
        'problem_es' => 'Problema sintético.', 'problem_en' => 'Synthetic problem.',
        'contribution_es' => 'Aporte sintético.', 'contribution_en' => 'Synthetic contribution.',
        'technical_approach_es' => 'Enfoque sintético.', 'technical_approach_en' => 'Synthetic approach.',
        'outcome_es' => 'Resultado sintético.', 'outcome_en' => 'Synthetic outcome.',
    ], $techRef);
    $workCase = $go($workCase);

    // Project with a gallery image.
    $project = Project::query()->create(['key' => 'synthetic-project', 'position' => 0, 'kind' => ProjectKind::Personal, 'featured' => true, 'delivery_status' => ProjectDeliveryStatus::PublicDemo]);
    $project = $withTechnologies($project, [
        'title_es' => 'Proyecto Sintético', 'title_en' => 'Synthetic Project',
        'role_es' => 'Rol sintético', 'role_en' => 'Synthetic role',
        'summary_es' => 'Resumen sintético.', 'summary_en' => 'Synthetic summary.',
        'problem_es' => 'Problema sintético.', 'problem_en' => 'Synthetic problem.',
        'solution_es' => 'Solución sintética.', 'solution_en' => 'Synthetic solution.',
        'result_es' => 'Resultado sintético.', 'result_en' => 'Synthetic result.',
        'repository_url' => 'https://github.com/example-synthetic/synthetic-project',
    ], $techRef);
    $project = $gallery($project, [[
        'id' => null, 'upload' => $upload('gallery.png', 'image/png'),
        'alt_es' => 'Imagen sintética de galería', 'alt_en' => 'Synthetic gallery image',
    ]]);
    $project = $go($project);

    // Profile singleton (migration already created the draft row).
    $profile = Profile::query()->where('singleton_key', 'default')->firstOrFail();
    $profile = $update($profile, [
        'name' => 'Synthetic Profile', 'location' => 'Example City', 'work_modes' => [WorkMode::Remote->value],
        'headline_es' => 'Perfil sintético', 'headline_en' => 'Synthetic profile headline',
        'short_summary_es' => 'Resumen sintético del perfil.', 'short_summary_en' => 'Synthetic profile summary.',
        'introduction_es' => 'Introducción sintética.', 'introduction_en' => 'Synthetic introduction.',
        'availability_es' => 'Disponibilidad sintética.', 'availability_en' => 'Synthetic availability.',
        'cta_es' => 'Contacto sintético', 'cta_en' => 'Synthetic contact',
    ]);
    $profile = $replace($profile, $upload('photo.png', 'image/png'));
    $profile = $alt($profile, 'Foto de perfil sintética', 'Synthetic profile photo');
    $go($profile);

    // Site settings.
    $site = SiteConfiguration::query()->where('singleton_key', 'default')->firstOrFail();
    $site = $update($site, [
        'projects_empty_message_es' => 'Sin proyectos sintéticos.', 'projects_empty_message_en' => 'No synthetic projects.',
        'contact_intro_es' => 'Contacto sintético.', 'contact_intro_en' => 'Synthetic contact.',
        'technology_backend_label_es' => 'Backend', 'technology_backend_label_en' => 'Backend',
        'technology_data_label_es' => 'Datos', 'technology_data_label_en' => 'Data',
        'technology_integration_label_es' => 'Integración', 'technology_integration_label_en' => 'Integration',
        'technology_collaboration_label_es' => 'Colaboración', 'technology_collaboration_label_en' => 'Collaboration',
    ]);
    $go($site);

    // Professional links (email destination is a bare address, no mailto:).
    foreach ([
        [ProfessionalLinkType::GitHub, 'https://github.com/example-synthetic', 'GitHub sintético', 'Synthetic GitHub'],
        [ProfessionalLinkType::LinkedIn, 'https://www.linkedin.com/in/example-synthetic', 'LinkedIn sintético', 'Synthetic LinkedIn'],
        [ProfessionalLinkType::Email, 'synthetic@example.test', 'Correo sintético', 'Synthetic email'],
    ] as $position => [$type, $destination, $labelEs, $labelEn]) {
        $link = ProfessionalLink::query()->create(['type' => $type, 'position' => $position, 'destination' => $destination]);
        $link = $update($link, ['label_es' => $labelEs, 'label_en' => $labelEn]);
        $go($link);
    }

    // CV documents.
    foreach ([[SupportedLocale::Spanish, 'cv-es.pdf', 'CV sintético'], [SupportedLocale::English, 'cv-en.pdf', 'Synthetic CV']] as [$locale, $file, $label]) {
        $cv = CvDocument::query()->create(['locale' => $locale, 'label' => $label]);
        $cv = $replace($cv, $upload($file, 'application/pdf'));
        $go($cv);
    }

    $visible = static fn (string $model): int => $model::query()->where('status', PublicationStatus::Published)->where('is_visible', true)->count();

    echo 'SYNTHETIC_COUNTS='.json_encode([
        'projects' => $visible(Project::class),
        'technologies' => $visible(Technology::class),
        'experiences' => $visible(Experience::class),
        'work_cases' => $visible(WorkCase::class),
        'cv' => $visible(CvDocument::class),
        'profile_photo' => Profile::query()->publiclyAvailable()->whereNotNull('photo_public_path')->exists(),
    ])."\n";
})();
