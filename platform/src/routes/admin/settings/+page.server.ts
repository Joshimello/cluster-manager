import { fail } from '@sveltejs/kit';
import { parseHomeStorageWarningGib } from '$lib/home-storage';
import { requireAdmin } from '$lib/server/auth/guards';
import {
  loadHomeStorageWarningGib,
  saveHomeStorageWarningGib
} from '$lib/server/platform-settings';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals);
  return { homeStorageWarningGib: await loadHomeStorageWarningGib() };
};

export const actions: Actions = {
  storage: async ({ locals, request }) => {
    const actor = requireAdmin(locals);
    const value = (await request.formData()).get('homeStorageWarningGib');
    const gib = parseHomeStorageWarningGib(value);
    if (gib === null)
      return fail(400, { message: 'Enter a whole number of GiB from 0 to 1,000,000.' });
    await saveHomeStorageWarningGib(actor.id, gib);
    return {
      success: true,
      message: gib
        ? `Users are now warned when a home folder goes over ${gib} GiB.`
        : 'The home storage warning is off.'
    };
  }
};
