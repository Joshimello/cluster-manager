<script lang="ts">
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import PageHeader from '$lib/components/page-header.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { maximumHomeStorageWarningGib } from '$lib/home-storage';

  let { data, form } = $props();
</script>

<svelte:head><title>Settings · Administration</title></svelte:head>

<main class="grid w-full min-w-0 content-start gap-6">
  <PageHeader title="Settings" description="Platform-wide options." />

  {#if form?.message}
    <FeedbackAlert message={form.message} success={form.success} />
  {/if}

  <Card.Root>
    <Card.Header>
      <Card.Title>Home storage warning</Card.Title>
      <Card.Description>
        Shown on a user's dashboard, per workstation. 0 turns it off.
      </Card.Description>
    </Card.Header>
    <Card.Content>
      <form method="POST" action="?/storage" class="grid gap-4">
        <div class="grid gap-2">
          <Label for="home-storage-warning">Warn above (GiB)</Label>
          <Input
            id="home-storage-warning"
            name="homeStorageWarningGib"
            type="number"
            class="max-w-48"
            min="0"
            max={maximumHomeStorageWarningGib}
            step="1"
            required
            value={data.homeStorageWarningGib}
          />
        </div>
        <div><Button type="submit">Save</Button></div>
      </form>
    </Card.Content>
  </Card.Root>
</main>
