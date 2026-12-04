import { AfterViewInit, Component, HostListener, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { supabase } from '../supabase';
import { CommandPalette } from '../command-palette/command-palette';
import { ProfileService } from '../profile.service';
import { AnimationService } from '../animation.service';
import { ThemeService } from '../theme.service';

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, CommandPalette],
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