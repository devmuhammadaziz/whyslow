/**
 * Normalize a request path into a route pattern for grouping.
 * Examples:
 *   /api/users/123          -> /api/users/:id
 *   /api/users/a1b2c3d4...  -> /api/users/:id
 *   /products/550e8400-e29b-... -> /products/:id
 */
export function groupRoute(pathname: string): string {
  const pathOnly = pathname.split("?")[0] ?? pathname;
  const normalized = pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`;
  if (normalized === "/") {
    return "/";
  }

  const parts = normalized.split("/").filter((p, i) => !(i === 0 && p === ""));
  const grouped = parts.map((segment) => {
    if (!segment) {
      return segment;
    }
    if (/^\d+$/.test(segment)) {
      return ":id";
    }
    if (
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(segment)
    ) {
      return ":id";
    }
    if (/^[0-9a-f]{16,}$/i.test(segment)) {
      return ":hash";
    }
    if (/^[A-Z0-9]{8,}$/.test(segment) && /\d/.test(segment)) {
      return ":id";
    }
    // Mongo-like ObjectId
    if (/^[0-9a-f]{24}$/i.test(segment)) {
      return ":id";
    }
    return segment;
  });

  return `/${grouped.join("/")}`;
}

export function matchesOnlyPrefix(pathname: string, only?: string): boolean {
  if (!only) {
    return true;
  }
  const prefix = only.startsWith("/") ? only : `/${only}`;
  const pathOnly = (pathname.split("?")[0] ?? pathname).startsWith("/")
    ? (pathname.split("?")[0] ?? pathname)
    : `/${pathname.split("?")[0] ?? pathname}`;
  return pathOnly === prefix || pathOnly.startsWith(`${prefix}/`) || pathOnly.startsWith(prefix);
}
