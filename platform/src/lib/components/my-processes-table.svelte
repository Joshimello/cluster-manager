<script lang="ts">
  import * as Table from '$lib/components/ui/table/index.js';
  import { storageSize } from '$lib/user-usage';
  import type { PageData } from '../../routes/dashboard/$types';

  let { running, timeZone }: { running: PageData['running']; timeZone: string } = $props();
  let timeFormat = $derived(
    new Intl.DateTimeFormat('en-MY', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    })
  );
</script>

{#if running.processes.length > 0}
  <div class="overflow-hidden rounded-lg border">
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.Head class="pl-4">GPU</Table.Head>
          <Table.Head>Process</Table.Head>
          <Table.Head>PID</Table.Head>
          <Table.Head>GPU memory</Table.Head>
          <Table.Head class="pr-4">Booking</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each running.processes as process (process.id)}
          <Table.Row>
            <Table.Cell class="pl-4 font-medium"
              >{process.workstationName} · GPU {process.gpuIndex}</Table.Cell
            >
            <Table.Cell
              ><code class="block max-w-80 truncate text-sm" title={process.command}
                >{process.command}</code
              ></Table.Cell
            >
            <Table.Cell class="tabular-nums">{process.pid}</Table.Cell>
            <Table.Cell class="tabular-nums">{storageSize(process.memoryUsedBytes)}</Table.Cell>
            <Table.Cell class="pr-4">
              {#if process.booking === 'mine' && process.bookingEndsAt}
                Yours until {timeFormat.format(process.bookingEndsAt)}
              {:else}
                <span class="text-amber-700 dark:text-amber-400"
                  >{process.booking === 'other' ? 'Booked by someone else' : 'Not booked'}</span
                >
              {/if}
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </div>
{:else if running.unknownWorkstations.length === 0}
  <p class="text-muted-foreground text-sm">Nothing running.</p>
{/if}
{#if running.unknownWorkstations.length > 0}
  <p class="text-muted-foreground text-sm">
    No current data from {running.unknownWorkstations.join(', ')}.
  </p>
{/if}
