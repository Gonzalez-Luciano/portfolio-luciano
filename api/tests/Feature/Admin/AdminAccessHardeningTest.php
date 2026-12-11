<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use Filament\Auth\Pages\Login;
use Filament\Facades\Filament;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Livewire\Livewire;
use Tests\TestCase;

/**
 * Hardening of the administration entry points. Guest redirect and the
 * non-administrator 403 are already covered by PanelAccessTest.
 */
final class AdminAccessHardeningTest extends TestCase
{
    use RefreshDatabase;

    public function test_public_registration_is_not_available(): void
    {
        $this->get('/admin/register')->assertNotFound();
    }

    public function test_password_reset_is_not_available(): void
    {
        $this->get('/admin/password-reset/request')->assertNotFound();
        $this->get('/admin/password-reset/reset')->assertNotFound();
    }

    public function test_logout_invalidates_the_session(): void
    {
        $admin = User::factory()->create(['is_admin' => true]);

        $this->actingAs($admin)->get('/admin')->assertOk();
        $before = session()->getId();

        $this->post(route('filament.admin.auth.logout'))->assertRedirect();

        $this->assertGuest();
        $this->assertNotSame($before, session()->getId());

        $this->get('/admin')->assertRedirect(route('filament.admin.auth.login'));
    }

    public function test_repeated_failed_logins_are_throttled(): void
    {
        Filament::setCurrentPanel(Filament::getPanel('admin'));

        $admin = User::factory()->create([
            'is_admin' => true,
            'password' => Hash::make('the-correct-password'),
        ]);

        $component = Livewire::test(Login::class)
            ->set('data.email', $admin->email)
            ->set('data.password', 'wrong-password');

        for ($attempt = 1; $attempt <= 5; $attempt++) {
            $component->call('authenticate')->assertHasErrors(['data.email']);
        }

        $component->call('authenticate')->assertNotified();

        $this->assertGuest();

        // Even the right password is refused while throttled.
        $component->set('data.password', 'the-correct-password')->call('authenticate');
        $this->assertGuest();
    }
}
