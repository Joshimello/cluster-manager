<script lang="ts">
  import CalendarCogIcon from '@lucide/svelte/icons/calendar-cog';
  import ClipboardListIcon from '@lucide/svelte/icons/clipboard-list';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import MonitorCogIcon from '@lucide/svelte/icons/monitor-cog';
  import ShieldAlertIcon from '@lucide/svelte/icons/shield-alert';
  import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
  import UsersIcon from '@lucide/svelte/icons/users';
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import { cn } from '$lib/utils';
  import type { Component } from 'svelte';

  type NavItem = { href: string; label: string; icon: Component };

  const groups = [
    {
      label: 'Compute',
      items: [
        { href: resolve('/admin/workstations'), label: 'Workstations', icon: MonitorCogIcon },
        { href: resolve('/admin/reservations'), label: 'Reservations', icon: CalendarCogIcon },
        { href: resolve('/admin/stop-requests'), label: 'Stop requests', icon: ShieldAlertIcon }
      ]
    },
    {
      label: 'People',
      items: [{ href: resolve('/admin/users'), label: 'Users', icon: UsersIcon }]
    },
    {
      label: 'Platform',
      items: [
        { href: resolve('/admin/settings'), label: 'Settings', icon: SlidersHorizontalIcon },
        { href: resolve('/admin/audit'), label: 'Audit history', icon: ClipboardListIcon },
        { href: resolve('/admin/updates'), label: 'Updates', icon: DownloadIcon }
      ]
    }
  ] satisfies { label: string; items: NavItem[] }[];
  const sections = groups.flatMap((group) => group.items);

  let { children, data } = $props();
  const isActive = (href: string) =>
    page.url.pathname === href || page.url.pathname.startsWith(`${href}/`);
</script>

{#snippet navItem(item: NavItem, compact: boolean)}
  {@const active = isActive(item.href)}
  <!-- Hrefs are built with resolve() in the groups definition. -->
  <!-- eslint-disable svelte/no-navigation-without-resolve -->
  <a
    href={item.href}
    aria-current={active ? 'page' : undefined}
    class={cn(
      'focus-visible:ring-ring/50 flex shrink-0 items-center gap-2 rounded-md text-sm font-medium transition-colors outline-none focus-visible:ring-3',
      compact ? 'h-8 px-3' : 'h-9 px-2.5',
      active
        ? 'bg-muted text-foreground'
        : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
    )}
  >
    <item.icon class="size-4" aria-hidden="true" />
    <span class="truncate">{item.label}</span>
    {#if item.href === resolve('/admin/updates') && data.platformUpdateAvailable}
      <span class="bg-primary ml-auto size-2 rounded-full" aria-label="Update available"></span>
    {/if}
  </a>
  <!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}

<div class="border-b lg:hidden">
  <nav
    class="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 py-2 sm:px-6"
    aria-label="Administration"
  >
    {#each sections as item (item.href)}
      {@render navItem(item, true)}
    {/each}
  </nav>
</div>

<div class="mx-auto flex w-full max-w-7xl gap-8 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
  <aside class="hidden w-52 shrink-0 lg:block">
    <nav class="sticky top-20 grid gap-5" aria-label="Administration">
      {#each groups as group (group.label)}
        <div class="grid gap-1">
          <span class="text-muted-foreground px-2.5 text-xs font-medium">{group.label}</span>
          {#each group.items as item (item.href)}
            {@render navItem(item, false)}
          {/each}
        </div>
      {/each}
    </nav>
  </aside>
  <div class="flex min-w-0 flex-1">
    {@render children()}
  </div>
</div>
