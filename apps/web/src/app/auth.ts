import { HttpContext, HttpContextToken, HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';

const ADMIN_KEY = 'octo.adminToken';
// Per tab: lets you be the owner in one tab and a supervisor in another.
const USER_KEY = 'octo.userToken';
// Dashboard session (from the WhatsApp magic link or OTP): kept across tabs.
const DASH_KEY = 'octo.dashToken';

/** Marks a request as an admin-console call (uses the admin token instead of the user one). */
export const AS_ADMIN = new HttpContextToken<boolean>(() => false);
export const adminCtx = () => ({ context: new HttpContext().set(AS_ADMIN, true) });

@Injectable({ providedIn: 'root' })
export class Auth {
  get adminToken(): string | null {
    return localStorage.getItem(ADMIN_KEY);
  }
  set adminToken(t: string | null) {
    t ? localStorage.setItem(ADMIN_KEY, t) : localStorage.removeItem(ADMIN_KEY);
  }
  get userToken(): string | null {
    return sessionStorage.getItem(USER_KEY);
  }
  set userToken(t: string | null) {
    t ? sessionStorage.setItem(USER_KEY, t) : sessionStorage.removeItem(USER_KEY);
  }

  get dashToken(): string | null {
    return localStorage.getItem(DASH_KEY);
  }
  set dashToken(t: string | null) {
    t ? localStorage.setItem(DASH_KEY, t) : localStorage.removeItem(DASH_KEY);
  }

  /** Phone the user token belongs to (read from the unsigned payload; the server re-verifies). */
  get userPhone(): string | null {
    try {
      return JSON.parse(atob(this.userToken!.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).phone;
    } catch {
      return null;
    }
  }

  /** `/chat#token=…` (from the admin "Open as" button) logs this tab in as that phone. */
  adoptToken(fragment: string | null): boolean {
    const m = fragment?.match(/token=([^&]+)/);
    if (!m) return false;
    this.userToken = decodeURIComponent(m[1]);
    return true;
  }
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(Auth);
  const router = inject(Router);
  const admin = req.context.get(AS_ADMIN);
  const dash = req.url.startsWith('/api/dash/') && !/\/dash\/(magic|otp)/.test(req.url);
  const token = admin ? auth.adminToken : dash ? auth.dashToken : auth.userToken;
  const r = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
  return next(r).pipe(
    catchError((e) => {
      if (dash && (e?.status === 401 || e?.status === 403)) {
        auth.dashToken = null;
        router.navigateByUrl('/dash/login');
      } else if (e?.status === 401 && !req.url.includes('/login') && !req.url.startsWith('/api/public/') && !req.url.startsWith('/api/dash/')) {
        if (admin) {
          auth.adminToken = null;
          router.navigateByUrl('/admin/login');
        } else {
          auth.userToken = null;
          router.navigateByUrl('/login');
        }
      }
      return throwError(() => e);
    }),
  );
};

export const userGuard: CanActivateFn = (route) => {
  const auth = inject(Auth);
  const router = inject(Router);
  // Token handed over in the fragment: keep it, then reload /chat without it in the URL.
  if (auth.adoptToken(route.fragment)) return router.parseUrl('/chat');
  return auth.userToken ? true : router.parseUrl('/login');
};

export const adminGuard: CanActivateFn = () => (inject(Auth).adminToken ? true : inject(Router).parseUrl('/admin/login'));

export const dashGuard: CanActivateFn = () => (inject(Auth).dashToken ? true : inject(Router).parseUrl('/dash/login'));
