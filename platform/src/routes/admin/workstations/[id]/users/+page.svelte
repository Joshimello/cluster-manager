<script lang="ts">
  import AccountOperations from '$lib/components/account-operations.svelte';
  import CredentialDisplay from '$lib/components/credential-display.svelte';
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import WorkstationAccountsTable from '$lib/components/workstation-accounts-table.svelte';

  let { data, form } = $props();
  let ws = $derived(data.workstation);
  let dateTime = $derived(
    new Intl.DateTimeFormat(undefined, {
      timeZone: data.user.timeZone ?? 'UTC',
      dateStyle: 'medium',
      timeStyle: 'short'
    })
  );
</script>

<svelte:head><title>Users · {data.workstation.name}</title></svelte:head>

<div class="grid min-w-0 content-start gap-6">
  {#if form?.message}<FeedbackAlert message={form.message} success={form.success} />{/if}
  {#if form?.temporaryPassword}<CredentialDisplay
      title="Copy this temporary password now"
      description="Shown only in this response. The user must change it at first platform login."
      entries={[
        { label: 'Username', value: form.credentialUsername },
        { label: 'Temporary password', value: form.temporaryPassword }
      ]}
    />{/if}
  <WorkstationAccountsTable
    rows={data.rows}
    workstationName={ws.name}
    supported={data.accountManagement.supported}
    fresh={data.accountManagement.fresh}
    disk={ws.inventory?.storage ?? null}
    simulated={ws.inventory?.operatingSystem.startsWith('Simulated') ?? false}
  />
  <div class="text-muted-foreground grid gap-2 text-xs">
    <p>
      {data.userUsageStartedAt
        ? `Usage tracking started ${dateTime.format(data.userUsageStartedAt)}.`
        : 'Usage tracking begins with the next accepted heartbeat.'}
    </p>
    <details>
      <summary class="w-fit cursor-pointer font-medium">How these metrics are measured</summary>
      <p class="mt-2 max-w-3xl leading-relaxed">
        Totals estimate time between heartbeats using the previous observation and persist across
        telemetry cleanup. Login time counts overlapping sessions once; GPU time counts each
        occupied GPU, not compute utilization. Booked use compares only intervals with GPU
        telemetry. Gaps beyond three expected heartbeats (at least two minutes), reboots, and
        activity before tracking are excluded. Home storage is scanned in the background, one home
        at a time; a failed scan keeps the last measured size. Symlinks and other filesystems are
        excluded.
      </p>
    </details>
    {#if data.operations.length}
      <details>
        <summary class="w-fit cursor-pointer font-medium"
          >Account operation history ({data.operations.length})</summary
        >
        <div class="text-foreground mt-3">
          <AccountOperations operations={data.operations} />
        </div>
      </details>
    {/if}
  </div>
</div>
