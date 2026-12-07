<script lang="ts">
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import StatusBadge from '$lib/components/status-badge.svelte';
  import { plural, relativeTime } from '$lib/format';
  import { cn } from '$lib/utils';

  let { data, children } = $props();
  let ws = $derived(data.workstation);
  let base = $derived(resolve('/admin/workstations/[id]', { id: ws.id }));
  let tabs = $derived([
    { href: base, label: 'Overview', exact: true },
    { href: `${base}/monitoring`, label: 'Monitoring' },
    { href: `${base}/users`, label: 'Users' },
    { href: `${base}/diagnostics`, label: 'GPU diagnostics' },
    { href: `${base}/updates`, label: 'Software updates' },
    { href: `${base}/settings`, label: 'Settings' }
  ]);
  const isActive = (tab: { href: string; exact?: boolean }) =>
    tab.exact
      ? page.url.pathname === tab.href
      : page.url.pathname === tab.href || page.url.pathname.startsWith(`${tab.href}/`);
  let nowMs = $state(Date.now());

  onMount(() => {
    const timer = window.setInterval(() => {
      nowMs = Date.now();
      const form = page.form as Record<string, unknown> | null;
      const active = document.activeElement;
      // Pause refresh while a one-time credential is on screen, a dialog is
      // open, or the admin is typing, so polling never clobbers their work.
      if (
        form?.enrollmentToken ||
        form?.temporaryPassword ||
        document.querySelector('dialog[open], [role="dialog"]') ||
        (active instanceof HTMLElement &&
          active.closest('form') &&
          active.matches('input, textarea'))
      )
        return;
      void invalidateAll();
    }, 10_000);
    return () => window.clearInterval(timer);
  });
</script>

<main class="grid w-full min-w-0 content-start gap-6">
  <div class="grid gap-4">
    <nav class="text-muted-foreground flex items-center gap-1 text-sm" aria-label="Breadcrumb">
      <a class="hover:text-foreground" href={resolve('/admin/workstations')}>Workstations</a>
      <ChevronRightIcon class="size-3.5" aria-hidden="true" />
      <span class="text-foreground truncate font-medium" aria-current="page">{ws.name}</span>
    </nav>

    <div class="flex flex-wrap items-end justify-between gap-4">
      <div class="grid min-w-0 gap-1">
        <h1 class="truncate text-2xl font-semibold tracking-tight sm:text-3xl">
          {ws.displayName}
        </h1>
        <p class="text-muted-foreground flex flex-wrap items-center gap-x-2 text-sm">
          <span class="font-mono">{ws.name}</span>
          <span aria-hidden="true">·</span>
          <span>{plural(data.gpus.length, 'GPU')}</span>
          <span aria-hidden="true">·</span>
          <span
            title={ws.lastHeartbeatAt ? new Date(ws.lastHeartbeatAt).toLocaleString() : undefined}
            >Heartbeat {relativeTime(ws.lastHeartbeatAt, nowMs)}</span
          >
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <StatusBadge status={ws.connectionState} />
        {#if ws.status !== 'active'}<StatusBadge status={ws.status} />{/if}
        {#if !ws.enrolled}<StatusBadge status="not enrolled" />{/if}
      </div>
    </div>

    <nav
      class="flex gap-1 overflow-x-auto overflow-y-hidden border-b [scrollbar-width:none]"
      aria-label="Workstation sections"
    >
      {#each tabs as tab (tab.href)}
        {@const active = isActive(tab)}
        <!-- Tab hrefs extend the resolved workstation route. -->
        <!-- eslint-disable svelte/no-navigation-without-resolve -->
        <a
          href={tab.href}
          aria-current={active ? 'page' : undefined}
          data-sveltekit-noscroll
          class={cn(
            'focus-visible:ring-ring/50 shrink-0 px-3 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-inset',
            active
              ? 'text-foreground shadow-[inset_0_-2px_0_currentColor]'
              : 'text-muted-foreground hover:text-foreground'
          )}>{tab.label}</a
        >
      {/each}
    </nav>
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
  </div>

  {@render children()}
</main>
