<script lang="ts" module>
  export type ReservationDetails = {
    id: string;
    userId: string;
    username: string;
    owner?: string;
    displayName?: string;
    workstationName: string;
    gpuIndex: number;
    gpuModel?: string;
    startAt: Date;
    endAt: Date;
    quotaKind?: string;
    overnightSlot?: boolean;
    isAdminOverride: boolean;
  };
</script>

<script lang="ts">
  import { enhance } from '$app/forms';
  import { Badge } from '$lib/components/ui/badge/index.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Dialog from '$lib/components/ui/dialog/index.js';

  let {
    booking,
    open = $bindable(false),
    timeZone,
    viewerId,
    cancelAction = '?/cancel'
  }: {
    booking: ReservationDetails | null;
    open?: boolean;
    timeZone: string;
    viewerId: string;
    cancelAction?: string | null;
  } = $props();
  let dateTime = $derived(
    new Intl.DateTimeFormat('en-MY', { timeZone, dateStyle: 'medium', timeStyle: 'short' })
  );
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>Reservation details</Dialog.Title>
      {#if booking}
        <Dialog.Description>
          {booking.workstationName} · GPU {booking.gpuIndex}
        </Dialog.Description>
      {/if}
    </Dialog.Header>
    {#if booking}
      <dl class="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-sm">
        <dt class="text-muted-foreground">Booked by</dt>
        <dd>
          {booking.displayName ?? booking.owner ?? booking.username}
          <span class="text-muted-foreground">({booking.username})</span>
        </dd>
        <dt class="text-muted-foreground">GPU</dt>
        <dd>
          {booking.workstationName} · GPU {booking.gpuIndex}{booking.gpuModel
            ? ` · ${booking.gpuModel}`
            : ''}
        </dd>
        <dt class="text-muted-foreground">Starts</dt>
        <dd>{dateTime.format(booking.startAt)}</dd>
        <dt class="text-muted-foreground">Ends</dt>
        <dd>{dateTime.format(booking.endAt)}</dd>
        <dt class="text-muted-foreground">Timezone</dt>
        <dd>{timeZone}</dd>
        <dt class="text-muted-foreground">Slot</dt>
        <dd class="flex flex-wrap gap-2">
          <Badge variant="outline"
            >{booking.isAdminOverride
              ? 'Admin bypass'
              : booking.quotaKind === 'dynamic'
                ? 'Dynamic'
                : booking.quotaKind === 'standard'
                  ? 'Standard'
                  : 'Existing booking'}</Badge
          >{#if booking.overnightSlot}<Badge variant="secondary">Overnight</Badge>{/if}
        </dd>
      </dl>
      <Dialog.Footer>
        {#if cancelAction && booking.userId === viewerId && booking.endAt.getTime() > Date.now()}
          <form
            method="POST"
            action={cancelAction}
            use:enhance={() =>
              async ({ result, update }) => {
                if (result.type === 'success') open = false;
                await update();
              }}
          >
            <input type="hidden" name="reservationId" value={booking.id} />
            <Button type="submit" variant="destructive">Cancel reservation</Button>
          </form>
        {/if}
        <Button type="button" variant="outline" onclick={() => (open = false)}>Close</Button>
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>
