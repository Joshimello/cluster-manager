<script lang="ts">
  import KeyRoundIcon from '@lucide/svelte/icons/key-round';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import { resolve } from '$app/paths';
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';

  let { data, form } = $props();

  // Local accounts use one password for platform sign-in and SSH; IGVI accounts only for SSH.
  const local = $derived(data.user.localAccount);
  const noun = $derived(local ? 'password' : 'SSH password');
  const requiresCurrent = $derived(local && !data.user.mustChangePassword);
</script>

<svelte:head><title>{local ? 'Password' : 'SSH password'}</title></svelte:head>

<main class="mx-auto flex min-h-[calc(100vh-3.5rem)] w-full max-w-md items-center px-4 py-12">
  <Card.Root class="w-full">
    <Card.Header>
      <Card.Description>Signed in as {data.user.username}</Card.Description>
      <Card.Title class="text-2xl"
        >{data.user.mustChangePassword ? `Choose your ${noun}` : `Change ${noun}`}</Card.Title
      >
      <Card.Description>
        {#if local}
          {data.user.mustChangePassword
            ? 'Replace your temporary password before you continue. You will use it to sign in here and to SSH into GPU workstations.'
            : 'This password signs you in here and to GPU workstations over SSH. Your assigned workstations update automatically.'}
        {:else}
          {data.user.mustChangePassword
            ? 'Set the password you will use to SSH into GPU workstations before you continue.'
            : 'This is the password for SSH into GPU workstations. Your assigned workstations update automatically.'}
        {/if}
      </Card.Description>
    </Card.Header>
    <Card.Content class="gap-4">
      {#if form?.message}<FeedbackAlert message={form.message} />{/if}
      <form class="grid gap-4" method="POST">
        {#if requiresCurrent}
          <div class="grid gap-2">
            <Label for="current-password">Current password</Label>
            <Input
              id="current-password"
              name="currentPassword"
              type="password"
              autocomplete="current-password"
              required
            />
          </div>
        {/if}
        <div class="grid gap-2">
          <Label for="new-password">New password</Label>
          <Input
            id="new-password"
            name="newPassword"
            type="password"
            autocomplete="new-password"
            minlength={8}
            maxlength={128}
            required
          />
        </div>
        <div class="grid gap-2">
          <Label for="confirmation">Confirm new password</Label>
          <Input
            id="confirmation"
            name="confirmation"
            type="password"
            autocomplete="new-password"
            minlength={8}
            maxlength={128}
            required
          />
        </div>
        <Button class="w-full" type="submit"
          ><KeyRoundIcon data-icon="inline-start" />Save {noun}</Button
        >
      </form>
    </Card.Content>
    {#if data.user.mustChangePassword}
      <Card.Footer>
        <form method="POST" action={resolve('/logout')}>
          <Button variant="ghost" type="submit">
            <LogOutIcon data-icon="inline-start" />Log out
          </Button>
        </form>
      </Card.Footer>
    {/if}
  </Card.Root>
</main>
