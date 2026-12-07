<script lang="ts">
  import FlameIcon from '@lucide/svelte/icons/flame';
  import { resolve } from '$app/paths';
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import StatusBadge from '$lib/components/status-badge.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import * as Select from '$lib/components/ui/select/index.js';
  import * as Table from '$lib/components/ui/table/index.js';

  let { data, form } = $props();
  let ws = $derived(data.workstation);
  let supportsGpuDiagnostics = $derived(
    ws.nodeCapabilities.includes(data.gpuDiagnosticsCapability)
  );
  let activeDiagnostic = $derived(
    data.diagnostics.find((run) =>
      ['pending', 'dispatched', 'running', 'cancel_requested'].includes(run.status)
    )
  );
  let dateTime = $derived(
    new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: data.user.timeZone ?? 'UTC'
    })
  );
</script>

<svelte:head><title>GPU diagnostics · {data.workstation.name}</title></svelte:head>

<div class="grid min-w-0 content-start gap-6">
  {#if form?.message}<FeedbackAlert message={form.message} success={form.success} />{/if}
  <section class="grid gap-3" aria-labelledby="gpu-diagnostics-heading">
    <div>
      <h2
        id="gpu-diagnostics-heading"
        class="flex items-center gap-2 text-xl font-semibold tracking-tight"
      >
        <FlameIcon class="size-5" aria-hidden="true" />
        GPU diagnostics
      </h2>
      <p class="text-muted-foreground text-sm">
        Run a guarded gpu-burn stress test. The node refuses to start when a target has a process,
        reservation, stale identity, untrusted image, or unsafe temperature.
      </p>
    </div>
    <Card.Root>
      <Card.Content class="grid gap-5">
        <div class="bg-muted/50 grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
          <div class="grid gap-1">
            <span class="text-muted-foreground text-sm">Diagnostics</span>
            <strong>{supportsGpuDiagnostics ? 'Ready' : 'Not configured'}</strong>
          </div>
          <div class="grid gap-1">
            <span class="text-muted-foreground text-sm">Target availability</span>
            <strong
              >{data.gpus.filter((gpu) => gpu.processCount === 0).length} of {data.gpus.length} idle</strong
            >
          </div>
          <div class="grid gap-1">
            <span class="text-muted-foreground text-sm">Test state</span>
            {#if activeDiagnostic}
              <StatusBadge status={activeDiagnostic.status} />
            {:else}
              <strong>Idle</strong>
            {/if}
          </div>
        </div>

        {#if activeDiagnostic}
          <div class="grid gap-3 rounded-lg border p-4 sm:grid-cols-[1fr_auto] sm:items-center">
            <div class="grid gap-1">
              <strong>
                {activeDiagnostic.scope === 'all' ? 'All GPUs' : 'Single GPU'} ·
                {activeDiagnostic.durationSeconds}s · {activeDiagnostic.memoryPercent}% VRAM
              </strong>
              <p class="text-muted-foreground text-sm">
                {activeDiagnostic.detail ?? 'Waiting for the node to report progress.'}
              </p>
              <Button
                variant="link"
                class="h-auto w-fit p-0"
                href={resolve(`/admin/workstations/${ws.id}/diagnostics/${activeDiagnostic.id}`)}
                >View live diagnostic</Button
              >
            </div>
            <form method="POST" action="?/cancelDiagnostic">
              <input type="hidden" name="runId" value={activeDiagnostic.id} />
              <Button type="submit" variant="destructive">Cancel test</Button>
            </form>
          </div>
        {:else if supportsGpuDiagnostics && data.gpus.length > 0}
          <form method="POST" action="?/queueDiagnostic" class="grid gap-4">
            <div class="grid gap-4 md:grid-cols-2 lg:grid-cols-5 [&>*]:min-w-0">
              <div class="grid gap-2">
                <Label for="diagnostic-target">GPU target</Label>
                <Select.Root
                  type="single"
                  name="target"
                  value="all"
                  items={[
                    { value: 'all', label: 'All GPUs' },
                    ...data.gpus.map((gpu) => ({
                      value: gpu.id,
                      label: `GPU ${gpu.index} · ${gpu.model}`
                    }))
                  ]}
                >
                  <Select.Trigger id="diagnostic-target" class="w-full min-w-0"
                    ><Select.Value /></Select.Trigger
                  >
                  <Select.Content>
                    <Select.Item value="all">All GPUs</Select.Item>
                    {#each data.gpus as gpu (gpu.id)}
                      <Select.Item value={gpu.id}>GPU {gpu.index} · {gpu.model}</Select.Item>
                    {/each}
                  </Select.Content>
                </Select.Root>
              </div>
              <div class="grid gap-2">
                <Label for="diagnostic-duration">Duration (seconds)</Label>
                <Input
                  id="diagnostic-duration"
                  name="durationSeconds"
                  type="number"
                  min="10"
                  max="1800"
                  value="60"
                  required
                />
              </div>
              <div class="grid gap-2">
                <Label for="diagnostic-memory">VRAM (%)</Label>
                <Input
                  id="diagnostic-memory"
                  name="memoryPercent"
                  type="number"
                  min="50"
                  max="90"
                  value="90"
                  required
                />
              </div>
              <div class="grid gap-2">
                <Label for="diagnostic-workload">Workload</Label>
                <Select.Root
                  type="single"
                  name="workload"
                  value="fp32"
                  items={[
                    { value: 'fp32', label: 'FP32' },
                    { value: 'fp64', label: 'FP64' },
                    { value: 'tensor', label: 'Tensor Core' }
                  ]}
                >
                  <Select.Trigger id="diagnostic-workload" class="w-full min-w-0"
                    ><Select.Value /></Select.Trigger
                  >
                  <Select.Content>
                    <Select.Item value="fp32">FP32</Select.Item>
                    <Select.Item value="fp64">FP64</Select.Item>
                    <Select.Item value="tensor">Tensor Core</Select.Item>
                  </Select.Content>
                </Select.Root>
              </div>
              <div class="grid gap-2">
                <Label for="diagnostic-temperature">Stop at (°C)</Label>
                <Input
                  id="diagnostic-temperature"
                  name="temperatureCutoffC"
                  type="number"
                  min="70"
                  max="90"
                  value="85"
                  required
                />
              </div>
            </div>
            <div class="grid items-end gap-4 sm:grid-cols-[1fr_auto]">
              <div class="grid gap-2">
                <Label for="diagnostic-confirmation"
                  >Type {ws.name} to confirm this intensive test</Label
                >
                <Input
                  id="diagnostic-confirmation"
                  name="confirmation"
                  required
                  autocomplete="off"
                />
              </div>
              <Button
                type="submit"
                variant="destructive"
                disabled={ws.connectionState !== 'online'}
              >
                Start stress test
              </Button>
            </div>
          </form>
        {:else}
          <p class="text-muted-foreground text-sm">
            {supportsGpuDiagnostics
              ? 'No active NVIDIA GPU is available.'
              : 'Run sudo /usr/local/sbin/cluster-node diagnostics setup on the workstation, then re-run node doctor.'}
          </p>
        {/if}

        {#if data.diagnostics.length > 0}
          <div class="grid gap-3">
            <h3 class="font-medium">Recent diagnostic history</h3>
            <div class="overflow-hidden rounded-lg border">
              <Table.Root>
                <Table.Header>
                  <Table.Row>
                    <Table.Head class="pl-4">Target</Table.Head>
                    <Table.Head>Status</Table.Head>
                    <Table.Head>Settings</Table.Head>
                    <Table.Head class="pr-4">Requested</Table.Head>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {#each data.diagnostics as diagnostic (diagnostic.id)}
                    <Table.Row>
                      <Table.Cell class="pl-4 font-medium">
                        <a
                          class="hover:underline"
                          href={resolve(
                            `/admin/workstations/${ws.id}/diagnostics/${diagnostic.id}`
                          )}
                        >
                          {diagnostic.scope === 'all' ? 'All GPUs' : 'Single GPU'}
                        </a>
                      </Table.Cell>
                      <Table.Cell><StatusBadge status={diagnostic.status} /></Table.Cell>
                      <Table.Cell class="text-sm"
                        >{diagnostic.durationSeconds}s · {diagnostic.memoryPercent}% · {diagnostic.workload.toUpperCase()}</Table.Cell
                      >
                      <Table.Cell class="pr-4 text-sm"
                        >{dateTime.format(diagnostic.createdAt)}</Table.Cell
                      >
                    </Table.Row>
                  {/each}
                </Table.Body>
              </Table.Root>
            </div>
          </div>
        {/if}
      </Card.Content>
    </Card.Root>
  </section>
</div>
