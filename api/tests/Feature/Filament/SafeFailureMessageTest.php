<?php

namespace Tests\Feature\Filament;

use App\Domain\Assets\AssetOperationException;
use App\Domain\Assets\AssetValidationException;
use App\Domain\Content\Actions\ChangePublicKey;
use App\Domain\Content\Actions\PublishContent;
use App\Domain\Content\Actions\ReorderContent;
use App\Domain\Content\EditorFacingLogicException;
use App\Filament\Resources\Technologies\Pages\EditTechnology;
use App\Filament\Resources\Technologies\Pages\ListTechnologies;
use App\Filament\Support\SafeFailureMessage;
use App\Models\Technology;
use App\Models\User;
use Filament\Facades\Filament;
use Filament\Notifications\Livewire\Notifications;
use Filament\Notifications\NotificationMailbox;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Validation\ValidationException;
use Livewire\Livewire;
use Tests\TestCase;

final class SafeFailureMessageTest extends TestCase
{
    use RefreshDatabase;

    private const RAW = 'SQLSTATE[42S02] /var/www/html/secret/path';

    public function test_a_query_exception_is_reported_and_replaced_by_the_generic_message(): void
    {
        Exceptions::fake();
        $raw = new QueryException('mysql', 'select * from secrets where token = ?', ['abc'], new \RuntimeException(self::RAW));

        $this->assertSame(SafeFailureMessage::GENERIC, SafeFailureMessage::for($raw));
        Exceptions::assertReported(QueryException::class);
    }

    public function test_a_runtime_exception_with_a_path_is_replaced(): void
    {
        Exceptions::fake();

        $this->assertSame(SafeFailureMessage::GENERIC, SafeFailureMessage::for(new \RuntimeException('/var/www/html/secret/path')));
        Exceptions::assertReported(\RuntimeException::class);
    }

    public function test_a_plain_logic_exception_is_not_trusted(): void
    {
        Exceptions::fake();

        $this->assertSame(SafeFailureMessage::GENERIC, SafeFailureMessage::for(new \LogicException('internal guard detail')));
    }

    public function test_curated_messages_pass_through_unreported(): void
    {
        Exceptions::fake();

        $this->assertSame('Only draft content can be published.', SafeFailureMessage::for(new EditorFacingLogicException('Only draft content can be published.')));
        $this->assertSame('asset op', SafeFailureMessage::for(new AssetOperationException('asset op')));
        $this->assertSame('asset invalid', SafeFailureMessage::for(new AssetValidationException('asset invalid')));
        Exceptions::assertNothingReported();
    }

    public function test_validation_messages_are_joined(): void
    {
        $exception = ValidationException::withMessages(['a' => ['First.'], 'b' => ['Second.']]);

        $this->assertSame("First.\nSecond.", SafeFailureMessage::for($exception));
    }

    public function test_publish_action_shows_the_generic_body_for_an_unexpected_failure(): void
    {
        $this->bindThrowing(PublishContent::class);
        $technology = Technology::factory()->create(['name' => 'Synthetic Technical Component']);

        Livewire::test(EditTechnology::class, ['record' => $technology->getKey()])->callAction('publish');

        $this->assertGenericNotification('Publish failed');
    }

    public function test_reorder_action_shows_the_generic_body_for_an_unexpected_failure(): void
    {
        $this->bindThrowing(ReorderContent::class);
        $technology = Technology::factory()->create(['position' => 0]);

        Livewire::test(ListTechnologies::class)->callTableAction('reorder', $technology, data: ['position' => 3]);

        $this->assertGenericNotification('Reorder failed');
    }

    public function test_change_key_action_shows_the_generic_body_for_an_unexpected_failure(): void
    {
        $this->bindThrowing(ChangePublicKey::class);
        $technology = Technology::factory()->create(['key' => 'synthetic-before']);

        Livewire::test(EditTechnology::class, ['record' => $technology->getKey()])
            ->callAction('change_key', data: ['key' => 'synthetic-after']);

        $this->assertGenericNotification('Change key failed');
    }

    public function test_change_key_action_still_shows_its_curated_message(): void
    {
        $this->app->bind(ChangePublicKey::class, fn () => new class
        {
            public function __invoke(mixed ...$args): never
            {
                throw new EditorFacingLogicException('A locked public key requires explicit confirmation.');
            }
        });
        $technology = Technology::factory()->create(['key' => 'synthetic-before']);

        Livewire::test(EditTechnology::class, ['record' => $technology->getKey()])
            ->callAction('change_key', data: ['key' => 'synthetic-after']);

        $this->assertSame('A locked public key requires explicit confirmation.', $this->lastNotificationBody());
    }

    public function test_no_admin_code_renders_a_raw_exception_message(): void
    {
        $offenders = [];
        $root = dirname(__DIR__, 3).'/app/Filament';
        $files = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root, \FilesystemIterator::SKIP_DOTS));

        foreach ($files as $file) {
            if ($file->getExtension() !== 'php' || $file->getFilename() === 'SafeFailureMessage.php') {
                continue;
            }
            if (str_contains((string) file_get_contents($file->getPathname()), 'getMessage()')) {
                $offenders[] = $file->getPathname();
            }
        }

        $this->assertSame([], $offenders, 'Route exception text through SafeFailureMessage::for().');
    }

    protected function setUp(): void
    {
        parent::setUp();

        Filament::setCurrentPanel(Filament::getPanel('admin'));
        $this->actingAs(User::factory()->create(['is_admin' => true]));
    }

    private function bindThrowing(string $action): void
    {
        $this->app->bind($action, fn () => new class
        {
            public function __invoke(mixed ...$args): never
            {
                throw new \RuntimeException('SQLSTATE[42S02] /var/www/html/secret/path');
            }
        });
    }

    private function assertGenericNotification(string $title): void
    {
        $body = $this->lastNotificationBody();

        $this->assertSame(SafeFailureMessage::GENERIC, $body);
        $this->assertStringNotContainsString('SQLSTATE', (string) $body);
        $this->assertStringNotContainsString('/var/www', (string) $body);
        $this->assertNotNull($title);
    }

    private function lastNotificationBody(): ?string
    {
        app(NotificationMailbox::class)->flush();

        $component = new Notifications;
        $component->mount();
        $component->pullNotifications();

        return $component->notifications->last()?->getBody();
    }
}
