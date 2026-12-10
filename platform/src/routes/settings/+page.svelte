<script lang="ts">
  import ClockIcon from '@lucide/svelte/icons/clock';
  import KeyRoundIcon from '@lucide/svelte/icons/key-round';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import UserRoundIcon from '@lucide/svelte/icons/user-round';
  import { resolve } from '$app/paths';
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import PageHeader from '$lib/components/page-header.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { defaultTimeZone } from '$lib/time-zone';

  let { data, form } = $props();
  let selectedTimeZone = $derived(form?.timeZone ?? data.user.timeZone ?? defaultTimeZone);
</script>

<svelte:head><title>Account</title></svelte:head>

<main class="mx-auto grid w-full max-w-2xl gap-6 px-4 py-8 sm:px-6 lg:px-8">
  <div class="flex flex-wrap items-start justify-between gap-4">
    <PageHeader title="Account" description="Your identity, password, and time zone." />
    <form method="POST" action={resolve('/logout')}>
      <Button variant="outline" type="submit">
        <LogOutIcon data-icon="inline-start" />Log out
      </Button>
    </form>
  </div>

  <Card.Root>
    <Card.Header>
      <Card.Title class="flex items-center gap-2"
        ><UserRoundIcon class="size-5" />Identity</Card.Title
      >
    </Card.Header>
    <Card.Content class="grid gap-5 sm:grid-cols-2">
      <div class="grid gap-1">
        <span class="text-muted-foreground text-sm">Username</span>
        <strong>{data.user.username}</strong>
      </div>
      <div class="grid gap-1">
        <span class="text-muted-foreground text-sm">POSIX UID:GID</span>
        <strong class="font-mono">{data.user.posixUid}:{data.user.posixGid}</strong>
      </div>
      <div class="grid gap-1 sm:col-span-2">
        <span class="text-muted-foreground text-sm">Display name</span>
        <strong>{data.user.displayName}</strong>
        <span class="text-muted-foreground text-xs"
          >{data.user.localAccount
            ? 'Set by an administrator.'
            : 'Updated from your IGVI profile when you sign in.'}</span
        >
      </div>
    </Card.Content>
  </Card.Root>

  <Card.Root>
    <Card.Header>
      <Card.Title class="flex items-center gap-2"><ClockIcon class="size-5" />Time zone</Card.Title>
      <Card.Description>
        Dates and reservation inputs are shown in this time zone. Timestamps remain stored as UTC.
      </Card.Description>
    </Card.Header>
    <Card.Content class="gap-4">
      {#if form?.action === 'timeZone' && form?.message}<FeedbackAlert
          message={form.message}
          success={form.success}
        />{/if}
      <form
        method="POST"
        action="?/timeZone"
        class="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end"
      >
        <div class="grid gap-2">
          <Label for="time-zone">IANA time zone</Label>
          <Input
            id="time-zone"
            name="timeZone"
            list="time-zone-options"
            value={selectedTimeZone}
            required
          />
          <datalist id="time-zone-options">
            {#each data.timeZones as timeZone (timeZone)}
              <option value={timeZone}></option>
            {/each}
          </datalist>
        </div>
        <Button type="submit">Save time zone</Button>
      </form>
    </Card.Content>
  </Card.Root>

  <Card.Root size="sm">
    <Card.Header>
      <Card.Title>{data.user.localAccount ? 'Password' : 'SSH password'}</Card.Title>
      <Card.Description
        >{data.user.localAccount
          ? 'Signs you in to this site and to your assigned GPU workstations over SSH.'
          : 'Used to SSH into your assigned GPU workstations. You sign in to this site with IGVI.'}</Card.Description
      >
    </Card.Header>
    <Card.Footer>
      <Button href={resolve('/change-password')} variant="outline">
        <KeyRoundIcon data-icon="inline-start" />Change {data.user.localAccount
          ? 'password'
          : 'SSH password'}
      </Button>
    </Card.Footer>
  </Card.Root>
</main>
