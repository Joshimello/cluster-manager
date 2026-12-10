<script lang="ts">
  import LogInIcon from '@lucide/svelte/icons/log-in';
  import { resolve } from '$app/paths';
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';

  let { data, form } = $props();
</script>

<svelte:head><title>Log in</title></svelte:head>

<main class="mx-auto flex min-h-[calc(100vh-3.5rem)] w-full max-w-md items-center px-4 py-12">
  <Card.Root class="w-full">
    <Card.Header>
      <Card.Title class="text-2xl">Log in</Card.Title>
      <Card.Description>Sign in with your IGVI account.</Card.Description>
    </Card.Header>
    <Card.Content class="gap-4">
      {#if data.message}<FeedbackAlert message={data.message} />{/if}
      {#if data.configured}
        <!-- A full-page navigation: the identity provider must receive the browser. -->
        <Button class="w-full" href={resolve('/login/start')} data-sveltekit-reload>
          <LogInIcon data-icon="inline-start" />Sign in with IGVI
        </Button>
      {:else if !data.message}
        <FeedbackAlert
          message="IGVI sign-in is not configured on this platform. Contact an administrator."
        />
      {/if}

      <details class="group rounded-lg border" open={Boolean(form?.message) || !data.configured}>
        <summary
          class="text-muted-foreground hover:text-foreground cursor-pointer px-4 py-3 text-sm select-none"
        >
          Sign in with a local account
        </summary>
        <form class="grid gap-4 border-t p-4" method="POST">
          <p class="text-muted-foreground text-sm">
            For accounts an administrator created for you without IGVI.
          </p>
          {#if form?.message}<FeedbackAlert message={form.message} />{/if}
          <div class="grid gap-2">
            <Label for="username">Username</Label>
            <Input
              id="username"
              name="username"
              autocomplete="username"
              autocapitalize="none"
              required
              value={form?.username ?? ''}
            />
          </div>
          <div class="grid gap-2">
            <Label for="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autocomplete="current-password"
              required
            />
          </div>
          <Button class="w-full" type="submit" variant="outline">Log in</Button>
        </form>
      </details>
    </Card.Content>
  </Card.Root>
</main>
