<script lang="ts">
  import CheckIcon from '@lucide/svelte/icons/check';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import StatusBadge from '$lib/components/status-badge.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Table from '$lib/components/ui/table/index.js';
  import { relativeTime } from '$lib/format';
  import { storageSize } from '$lib/user-usage';
  import type { PageData } from '../../routes/dashboard/$types';

  let { assignments }: { assignments: PageData['assignments'] } = $props();
  let copiedId = $state<string | null>(null);

  async function copy(id: string, command: string) {
    try {
      await navigator.clipboard.writeText(command);
      copiedId = id;
      setTimeout(() => {
        if (copiedId === id) copiedId = null;
      }, 2000);
    } catch {
      // Clipboard access can be blocked; the command stays selectable.
    }
  }
</script>

<div class="overflow-hidden rounded-lg border">
  <Table.Root>
    <Table.Header>
      <Table.Row>
        <Table.Head class="pl-4">Workstation</Table.Head>
        <Table.Head>SSH command</Table.Head>
        <Table.Head>Home storage</Table.Head>
        <Table.Head>Disk free</Table.Head>
        <Table.Head class="pr-4">Account</Table.Head>
      </Table.Row>
    </Table.Header>
    <Table.Body>
      {#each assignments as assignment (assignment.workstationId)}
        <Table.Row>
          <Table.Cell class="pl-4">
            <span class="font-medium">{assignment.workstationDisplayName}</span>
            {#if assignment.workstationName !== assignment.workstationDisplayName}
              <span class="text-muted-foreground block text-xs">{assignment.workstationName}</span>
            {/if}
          </Table.Cell>
          <Table.Cell>
            {#if assignment.provisioningStatus !== 'applied'}
              <span class="text-muted-foreground text-xs">Setting up</span>
            {:else if assignment.sshCommand}
              {@const command = assignment.sshCommand}
              <div class="flex items-center gap-1">
                <code class="text-sm">{command}</code>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={copiedId === assignment.workstationId
                    ? 'Copied'
                    : `Copy SSH command for ${assignment.workstationDisplayName}`}
                  onclick={() => copy(assignment.workstationId, command)}
                >
                  {#if copiedId === assignment.workstationId}<CheckIcon />{:else}<CopyIcon />{/if}
                </Button>
              </div>
            {:else}
              <span class="text-muted-foreground text-xs">No address yet</span>
            {/if}
          </Table.Cell>
          <Table.Cell>
            {#if assignment.storageBytes !== null}
              <span
                title={`Measured ${relativeTime(assignment.storageObservedAt)}`}
                class={[
                  'tabular-nums',
                  assignment.storageOverLimit && 'font-medium text-amber-700 dark:text-amber-400'
                ]}>{storageSize(assignment.storageBytes)}</span
              >
            {:else}
              <span class="text-muted-foreground">—</span>
            {/if}
          </Table.Cell>
          <Table.Cell>
            {#if assignment.disk}
              <span
                class={[
                  'tabular-nums',
                  assignment.disk.freeBytes < assignment.disk.totalBytes * 0.1 &&
                    'font-medium text-amber-700 dark:text-amber-400'
                ]}>{storageSize(assignment.disk.freeBytes)}</span
              >
              <span class="text-muted-foreground">of {storageSize(assignment.disk.totalBytes)}</span
              >
            {:else}
              <span class="text-muted-foreground">—</span>
            {/if}
          </Table.Cell>
          <Table.Cell class="pr-4">
            <StatusBadge
              status={assignment.provisioningStatus === 'applied'
                ? 'active'
                : assignment.provisioningStatus}
            />
            {#if assignment.provisioningStatus !== 'applied' && assignment.provisioningMessage}
              <span class="text-muted-foreground mt-1 block max-w-64 text-xs whitespace-normal"
                >{assignment.provisioningMessage}</span
              >
            {/if}
          </Table.Cell>
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>
</div>
