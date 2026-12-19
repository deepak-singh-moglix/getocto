import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Auth } from '../auth';
import { Icon } from '../ui/icon';
import type { TokenResponse } from '@octo/shared';

@Component({
  selector: 'octo-admin-login',
  imports: [FormsModule, RouterLink, Icon],
  host: { class: 'o-admin' },
  templateUrl: './admin-login.html',
  styleUrl: './admin-login.scss',
})
export class AdminLogin {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly show = signal(false);
  readonly caps = signal(false);
  readonly year = new Date().getFullYear();
  username = 'admin';
  password = '';

  constructor() {
    if (this.auth.adminToken) this.router.navigateByUrl('/admin');
  }

  async submit() {
    if (!this.username || !this.password) return;
    this.error.set('');
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.http.post<TokenResponse>('/api/auth/admin/login', { username: this.username, password: this.password }));
      this.auth.adminToken = r.token;
      await this.router.navigateByUrl('/admin');
    } catch (e: any) {
      this.error.set(e?.status === 401 ? 'Incorrect username or password.' : 'Could not reach the server. Try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
