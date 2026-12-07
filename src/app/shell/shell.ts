import { AfterViewInit, Component, HostListener, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { supabase } from '../supabase';
import { CommandPalette } from '../command-palette/command-palette';
import { Notifications } from '../notifications/notifications';
import { ProfileService } from '../profile.service';
import { AnimationService } from '../animation.service';
import { ThemeService } from '../theme.service';

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, CommandPalette, Notifications],
  selector: 'app-shell',
  styleUrl: './shell.scss',
  templateUrl: './shell.html',
})
export class Shell implements OnInit, AfterViewInit {
  private router = inject(Router);
  private anim = inject(AnimationService);
  profile = inject(ProfileService);

  userEmail = signal('');
  sidebarOpen = signal(false);
  masterOpen = signal(true);
  opsOpen = signal(true);
  paletteOpen = signal(false);
  themeService = inject(ThemeService);

  pwOpen = signal(false);
  pwBaru = signal('');
  pwKonfirmasi = signal('');
  pwSaving = signal(false);
  pwError = signal('');
  pwSukses = signal(false);

  openPw() {
    this.pwBaru.set('');
    this.pwKonfirmasi.set('');
    this.pwError.set('');
    this.pwSukses.set(false);
    this.pwOpen.set(true);
  }

  async gantiPassword() {
    this.pwError.set('');
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      this.pwError.set('Sesi login berakhir. Keluar lalu login lagi, baru ganti password.');
      return;
    }
    if (this.pwBaru().length < 8) {
      this.pwError.set('Password minimal 8 karakter.');
      return;
    }
    if (this.pwBaru() !== this.pwKonfirmasi()) {
      this.pwError.set('Konfirmasi password tidak sama.');
      return;
    }
    this.pwSaving.set(true);
    const { error } = await supabase.auth.updateUser({ password: this.pwBaru() });
    this.pwSaving.set(false);
    if (error) {
      this.pwError.set('Gagal: ' + error.message);
      return;
    }
    this.pwSukses.set(true);
  }

  @HostListener('window:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.paletteOpen.update((v) => !v);
    }
  }

  openPalette() {
    this.closeSidebar();
    this.paletteOpen.set(true);
  }

  async ngOnInit() {
    const { data } = await supabase.auth.getSession();
    this.userEmail.set(data.session?.user.email ?? '');
    await this.profile.loadRole();
  }

  ngAfterViewInit() {
    this.anim.init();
    this.anim.animateNavItems();
  }

  toggleSidebar() {
    this.sidebarOpen.update((v) => !v);
  }

  closeSidebar() {
    this.sidebarOpen.set(false);
  }

  async onLogout() {
    await supabase.auth.signOut();
    this.router.navigate(['/login']);
  }
}