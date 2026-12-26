export interface RouteDataScope {
  isPlanDetail: boolean;
  needsAllPlans: boolean;
  needsTables: boolean;
}

export function getRouteDataScope(pathname: string): RouteDataScope {
  const isPlanDetail = /^\/plans\/[^/]+$/.test(pathname);
  const needsTables =
    pathname === '/' ||
    pathname.startsWith('/schedule') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/settings');
  const needsAllPlans =
    !isPlanDetail &&
    !pathname.startsWith('/login') &&
    !pathname.startsWith('/feedback');

  return { isPlanDetail, needsAllPlans, needsTables };
}
