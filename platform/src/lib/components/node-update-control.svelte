<script lang="ts">
  import { enhance } from '$app/forms';
  import LoaderIcon from '@lucide/svelte/icons/loader-circle';
  import { Button } from '$lib/components/ui/button/index.js';
  import type { NodeUpdateView } from '$lib/server/nodes/request-update';

  let { node }: { node: NodeUpdateView } = $props();
  let submitting = $state(false);
</script>

{#if node.updatingTo}
  <span class="inline-flex items-center gap-2 text-sm">
    <LoaderIcon class="size-4 animate-spin" aria-hidden="true" />Updating to {node.updatingTo}
  </span>
{:else if !node.supported}
  <span class="text-muted-foreground text-sm">Needs a manual upgrade</span>
{:else if node.available}
  <form
    method="POST"
    action="?/updateNodes"
    class="inline-flex items-center gap-3"
    use:enhance={() => {
      submitting = true;
      return async ({ update }) => {
        await update();
        submitting = false;
      };
    }}
  >
    <input type="hidden" name="workstationId" value={node.workstationId} />
    <input type="hidden" name="version" value={node.available} />
    {#if node.problem}
      <span class="text-destructive text-sm" title={node.problem}>Last try failed</span>
    {/if}
    <Button type="submit" size="sm" variant="outline" disabled={submitting || !node.online}
      >{node.online ? `Update to ${node.available}` : 'Offline'}</Button
    >
  </form>
{:else}
  <span class="text-muted-foreground text-sm"
    >{node.releaseKnown && node.version ? 'Up to date' : '—'}</span
  >
{/if}
