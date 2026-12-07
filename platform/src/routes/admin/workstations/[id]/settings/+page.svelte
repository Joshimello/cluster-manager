<script lang="ts">
  import CredentialDisplay from '$lib/components/credential-display.svelte';
  import DeleteConfirmation from '$lib/components/delete-confirmation.svelte';
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import StatusBadge from '$lib/components/status-badge.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';

  let { data, form } = $props();
  let ws = $derived(data.workstation);
  let sshValues = $derived(
    form?.action === 'setSshAddress' && form && 'values' in form && form.values
      ? (form.values as { sshAddress: string; sshPort: string })
      : null
  );
  let dateTime = $derived(
    new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: data.user.timeZone ?? 'UTC'
    })
  );
</script>

<svelte:head><title>Settings · {data.workstation.name}</title></svelte:head>

<div class="grid min-w-0 content-start gap-6">
  {#if form?.message}<FeedbackAlert message={form.message} success={form.success} />{/if}
  {#if form?.enrollmentToken}
    <CredentialDisplay
      title="Copy this enrollment token now"
      description={`It is shown only in this response and expires at ${dateTime.format(new Date(form.enrollmentExpiresAt))}.`}
      entries={[
        { label: 'Workstation', value: form.enrollmentName },
        { label: 'Enrollment token', value: form.enrollmentToken }
      ]}
    />
  {/if}
  <Card.Root>
    <Card.Header>
      <Card.Title>SSH instructions</Card.Title>
      <Card.Description>
        Users see this address and port in their SSH command. This only changes the instructions; it
        does not change networking or SSH configuration.
      </Card.Description>
    </Card.Header>
    <Card.Content>
      <form method="POST" action="?/setSshAddress" class="grid gap-4">
        <dl class="bg-muted/40 grid gap-3 rounded-lg border p-4 text-sm sm:grid-cols-3">
          <div class="grid gap-1">
            <dt class="text-muted-foreground">Detected IP addresses</dt>
            <dd class="font-mono break-all">
              {ws.ipAddresses.length ? ws.ipAddresses.join(', ') : 'Not reported yet'}
            </dd>
          </div>
          <div class="grid gap-1">
            <dt class="text-muted-foreground">Address shown to users</dt>
            <dd class="font-mono break-all">{ws.sshAddress ?? 'Not available'}</dd>
          </div>
          <div class="grid gap-1">
            <dt class="text-muted-foreground">Port shown to users</dt>
            <dd class="font-mono">{ws.sshPort}</dd>
          </div>
        </dl>
        <div class="grid gap-2">
          <Label for="ssh-address">Address override (optional)</Label>
          <Input
            id="ssh-address"
            name="sshAddress"
            maxlength={253}
            placeholder={ws.ipAddresses[0] ?? '192.168.1.50'}
            value={sshValues ? sshValues.sshAddress : (ws.sshAddressOverride ?? '')}
            aria-describedby="ssh-address-help"
          />
          <p id="ssh-address-help" class="text-muted-foreground text-sm">
            Enter an IP address or hostname reachable by your users. Leave blank to use the first
            detected IP automatically. New node heartbeats update detection and keep your override.
          </p>
        </div>
        <div class="grid gap-2">
          <Label for="ssh-port">Port override (optional)</Label>
          <Input
            id="ssh-port"
            name="sshPort"
            type="number"
            min={1}
            max={65535}
            step={1}
            placeholder="22"
            value={sshValues ? sshValues.sshPort : (ws.sshPortOverride ?? '')}
            aria-describedby="ssh-port-help"
          />
          <p id="ssh-port-help" class="text-muted-foreground text-sm">
            Leave blank to use port 22. For a forwarded SSH port, enter the port users connect to.
          </p>
        </div>
        <div><Button type="submit">Save SSH instructions</Button></div>
      </form>
    </Card.Content>
  </Card.Root>

  <Card.Root>
    <Card.Header>
      <Card.Title>Enrollment</Card.Title>
      <Card.Description>Node enrollment tokens and the active node credential.</Card.Description>
    </Card.Header>
    <Card.Content class="grid gap-3">
      <div class="flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4">
        <div class="grid gap-1">
          <strong>Enrollment token</strong>
          <p class="text-muted-foreground text-sm">
            Issuing a new token revokes the current node credential. Copy the token before leaving
            this page.
          </p>
          <div><StatusBadge status={ws.enrolled ? 'enrolled' : 'not enrolled'} /></div>
        </div>
        <form method="POST" action="?/issueEnrollment">
          <Button variant="outline" type="submit"
            >{ws.enrolled ? 'Rotate token' : 'Issue token'}</Button
          >
        </form>
      </div>

      {#if ws.enrolled}
        <div class="flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4">
          <div class="grid gap-1">
            <strong>Node credential</strong>
            <p class="text-muted-foreground text-sm">
              Revoke this workstation’s credential to disconnect it until it enrolls again.
            </p>
          </div>
          <form method="POST" action="?/revoke">
            <Button variant="destructive" type="submit">Revoke credential</Button>
          </form>
        </div>
      {/if}
    </Card.Content>
  </Card.Root>

  <Card.Root class="border-destructive/30">
    <Card.Header>
      <Card.Title>Danger zone</Card.Title>
      <Card.Description>Availability and removal of {ws.name}.</Card.Description>
    </Card.Header>
    <Card.Content class="grid gap-3">
      <div class="flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4">
        <div class="grid gap-1">
          <strong>Availability</strong>
          <p class="text-muted-foreground text-sm">
            {ws.status === 'active'
              ? 'Disable this workstation to stop new work from being assigned.'
              : 'Enable this workstation for new work.'}
          </p>
          <div><StatusBadge status={ws.status} /></div>
        </div>
        <form method="POST" action="?/setStatus">
          <input
            type="hidden"
            name="status"
            value={ws.status === 'active' ? 'disabled' : 'active'}
          />
          <Button variant={ws.status === 'active' ? 'destructive' : 'outline'} type="submit">
            {ws.status === 'active' ? 'Disable workstation' : 'Enable workstation'}
          </Button>
        </form>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4">
        <div class="grid gap-1">
          <strong>Delete workstation</strong>
          <p class="text-muted-foreground text-sm">
            Remove this machine from management permanently.
          </p>
        </div>
        <DeleteConfirmation
          kind="workstation"
          name={ws.name}
          targetId={ws.id}
          field="workstationId"
          description="This removes the workstation from management, revokes its credentials and enrollment tokens, removes assignments, and cancels current and upcoming reservations. The node service, local accounts, processes, and files remain on the machine. History and the workstation name are retained."
        />
      </div>
    </Card.Content>
  </Card.Root>
</div>
