<script lang="ts">
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import NodeUpdateControl from '$lib/components/node-update-control.svelte';
  import StatusBadge from '$lib/components/status-badge.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Table from '$lib/components/ui/table/index.js';

  let { data, form } = $props();
  let pending = $derived(data.updates.find((update) => update.status === 'pending'));
  let dateTime = $derived(
    new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: data.user.timeZone ?? 'UTC'
    })
  );
</script>

<svelte:head><title>Software updates · {data.workstation.name}</title></svelte:head>

<div class="grid min-w-0 content-start gap-6">
  {#if form?.message}<FeedbackAlert message={form.message} success={form.success} />{/if}

  <div class="flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4">
    <div class="grid gap-0.5">
      <span class="text-muted-foreground text-sm">Installed</span>
      <strong class="text-lg">{data.node.version ?? 'Unknown'}</strong>
    </div>
    <div class="flex items-center gap-3">
      <NodeUpdateControl node={data.node} />
      {#if pending}
        <form method="POST" action="?/cancelUpdate">
          <input type="hidden" name="updateId" value={pending.id} />
          <Button type="submit" size="sm" variant="outline">Cancel</Button>
        </form>
      {/if}
    </div>
  </div>
  {#if !data.node.supported}
    <p class="text-muted-foreground text-sm">
      Run <code>sudo /usr/local/sbin/cluster-node upgrade</code> on the machine once. Later updates can
      be installed here.
    </p>
  {/if}

  {#if data.updates.length > 0}
    <section class="grid gap-3" aria-labelledby="node-update-history">
      <h2 id="node-update-history" class="font-medium">History</h2>
      <div class="overflow-hidden rounded-lg border">
        <Table.Root>
          <Table.Header>
            <Table.Row>
              <Table.Head class="pl-4">Release</Table.Head>
              <Table.Head>Status</Table.Head>
              <Table.Head class="pr-4">Requested</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each data.updates as update (update.id)}
              <Table.Row>
                <Table.Cell class="pl-4 font-medium"
                  >{update.sourceVersion} → {update.targetVersion}</Table.Cell
                >
                <Table.Cell>
                  <StatusBadge status={update.status} />
                  {#if ['failed', 'rolled_back', 'expired'].includes(update.status) && update.detail}
                    <span
                      class="text-muted-foreground mt-1 block max-w-md text-xs whitespace-normal"
                      >{update.detail}</span
                    >
                  {/if}
                </Table.Cell>
                <Table.Cell class="pr-4">{dateTime.format(update.createdAt)}</Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </div>
    </section>
  {/if}
</div>
