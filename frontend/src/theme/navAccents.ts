/**
 * Per-route accent language: the sidebar row lights in this colour when
 * selected (or hovered), and the page adopts the same colour for its
 * primary actions — one source of truth for both sides.
 */
export type RouteAccent = {
  /** Deep solid — icon glyph on white, gradient end. */
  solid: string;
  /** Bright end — gradient start, ring lights. */
  light: string;
  /** Row body gradient (left → right). */
  grad: string;
  /** Hover halo rgba. */
  halo: string;
};

const make = (solid: string, light: string): RouteAccent => ({
  solid,
  light,
  grad: `linear-gradient(90deg, ${solid} 0%, ${light} 100%)`,
  halo: `${light}73`,
});

const TEAL = make('#0E9384', '#4FC1B7');

const MAP: Record<string, RouteAccent> = {
  // Overview
  '/dashboard': TEAL,
  '/analytics': make('#047857', '#34D399'),
  '/reports': make('#1D4ED8', '#60A5FA'),
  // Manage
  '/subscriptions': make('#6D28D9', '#A78BFA'),
  '/wallet': make('#B45309', '#FBBF24'),
  '/budgets': make('#BE123C', '#FB7185'),
  '/renewals': make('#0E7490', '#67E8F9'),
  '/categories': make('#4338CA', '#818CF8'),
  // Account
  '/profile': make('#6D28D9', '#A78BFA'),
  '/settings': make('#6D28D9', '#A78BFA'),
  // Admin
  '/admin': TEAL,
  '/admin/system-health': make('#047857', '#34D399'),
  '/admin/users': make('#6D28D9', '#A78BFA'),
  '/admin/subscriptions': make('#1D4ED8', '#60A5FA'),
  '/admin/categories': make('#4338CA', '#818CF8'),
  '/admin/wallet': make('#B45309', '#FBBF24'),
  '/admin/broadcasts': make('#BE123C', '#FB7185'),
  '/admin/security': make('#0E7490', '#67E8F9'),
  '/admin/audit-logs': make('#B45309', '#FBBF24'),
  '/admin/settings': make('#6D28D9', '#A78BFA'),
  '/admin/profile': make('#6D28D9', '#A78BFA'),
};

/** Longest matching route prefix wins; unknown routes fall back to teal. */
export function accentForPath(pathname: string): RouteAccent {
  let best = TEAL;
  let bestLen = -1;
  for (const [path, accent] of Object.entries(MAP)) {
    if ((pathname === path || pathname.startsWith(`${path}/`)) && path.length > bestLen) {
      best = accent;
      bestLen = path.length;
    }
  }
  return best;
}
