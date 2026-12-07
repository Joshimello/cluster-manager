<script lang="ts">
  import CredentialDisplay from '$lib/components/credential-display.svelte';
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import WorkstationAccounts from '$lib/components/workstation-accounts.svelte';
  import WorkstationUsers from '$lib/components/workstation-users.svelte';

  let { data, form } = $props();
  let ws = $derived(data.workstation);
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
  <WorkstationAccounts management={data.accountManagement} />
  <WorkstationUsers
    users={data.managedUsers}
    workstationName={ws.name}
    accountManagementSupported={data.accountManagement.supported}
    startedAt={data.userUsageStartedAt}
    timeZone={data.user.timeZone ?? 'UTC'}
    simulated={ws.inventory?.operatingSystem.startsWith('Simulated') ?? false}
  />
</div>
