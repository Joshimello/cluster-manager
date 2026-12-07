import { parseMonitoringRange } from '$lib/monitoring-history';
import { requireAdmin } from '$lib/server/auth/guards';

import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  requireAdmin(locals);
  return { range: parseMonitoringRange(url.searchParams.get('range')) };
};
