<script lang="ts">
  import GpuMonitor from '$lib/components/gpu-monitor.svelte';
  import HostMonitor from '$lib/components/host-monitor.svelte';
  import MonitoringHistoryProvider from '$lib/components/monitoring-history-provider.svelte';
  import MonitoringRangeSelector from '$lib/components/monitoring-range-selector.svelte';
  import * as Empty from '$lib/components/ui/empty/index.js';

  let { data } = $props();
  let ws = $derived(data.workstation);
</script>

<svelte:head><title>Monitoring · {data.workstation.name}</title></svelte:head>

<MonitoringHistoryProvider workstationIds={[ws.id]} range={data.range}>
  <div class="grid min-w-0 content-start gap-6">
    {#if ws.inventory}
      <section class="grid gap-3" aria-labelledby="resource-monitoring-heading">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="resource-monitoring-heading" class="text-xl font-semibold tracking-tight">
              Resource monitoring
            </h2>
            <p class="text-muted-foreground text-sm">
              Current values and recent history from the node.
            </p>
          </div>
          <MonitoringRangeSelector range={data.range} />
        </div>
        <HostMonitor
          workstationId={ws.id}
          inventory={ws.inventory}
          observedAt={ws.inventoryObservedAt}
          telemetryState={ws.connectionState}
          timeZone={data.user.timeZone ?? 'UTC'}
        />
      </section>

      <section class="grid gap-3" aria-labelledby="gpu-monitoring-heading">
        <div>
          <h2 id="gpu-monitoring-heading" class="text-xl font-semibold tracking-tight">
            GPU monitoring
          </h2>
          <p class="text-muted-foreground text-sm">
            Current NVIDIA telemetry refreshes every 10 seconds.
          </p>
        </div>
        <GpuMonitor
          workstationId={ws.id}
          gpus={data.gpus}
          gpuStatus={ws.inventory.gpuStatus}
          autoRefresh={false}
          timeZone={data.user.timeZone ?? 'UTC'}
        />
      </section>
    {:else}
      <Empty.Root class="border">
        <Empty.Header>
          <Empty.Title>Waiting for inventory</Empty.Title>
          <Empty.Description
            >Enroll and start this node to receive its first report.</Empty.Description
          >
        </Empty.Header>
      </Empty.Root>
    {/if}
  </div>
</MonitoringHistoryProvider>
