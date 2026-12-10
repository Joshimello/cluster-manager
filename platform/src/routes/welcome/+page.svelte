<script lang="ts">
  import UserPlusIcon from '@lucide/svelte/icons/user-plus';
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';

  let { data, form } = $props();
  // HTML pattern attributes use the regex v flag, where a literal '-' must be escaped.
  const usernamePattern = '[a-z][a-z0-9_\\-]{2,31}';
</script>

<svelte:head><title>Set up your account</title></svelte:head>

<main class="mx-auto flex min-h-[calc(100vh-3.5rem)] w-full max-w-md items-center px-4 py-12">
  <Card.Root class="w-full">
    <Card.Header>
      <Card.Description>Signed in to IGVI as {data.igviUsername}</Card.Description>
      <Card.Title class="text-2xl">Welcome, {data.displayName}</Card.Title>
      <Card.Description>
        Choose the username and password you will use to SSH into GPU workstations. The username
        cannot be changed later.
      </Card.Description>
    </Card.Header>
    <Card.Content class="grid gap-4">
      {#if form?.message}<FeedbackAlert message={form.message} />{/if}
      <form class="grid gap-4" method="POST">
        <div class="grid gap-2">
          <Label for="username">Workstation username</Label>
          <Input
            id="username"
            name="username"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            pattern={usernamePattern}
            required
            value={form?.username ?? ''}
            aria-invalid={form?.field === 'username' || undefined}
          />
          <p class="text-xs text-muted-foreground">
            3–32 characters: lowercase letters, numbers, _ or -, starting with a letter.
          </p>
        </div>
        <div class="grid gap-2">
          <Label for="password">SSH password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autocomplete="new-password"
            minlength={8}
            maxlength={128}
            required
            aria-invalid={form?.field === 'password' || undefined}
          />
        </div>
        <div class="grid gap-2">
          <Label for="confirmation">Confirm SSH password</Label>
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
          ><UserPlusIcon data-icon="inline-start" />Create account</Button
        >
      </form>
    </Card.Content>
  </Card.Root>
</main>
