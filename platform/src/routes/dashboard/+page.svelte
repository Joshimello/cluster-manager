<script lang="ts">
  import { resolve } from '$app/paths';
  import { onMount } from 'svelte';
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { invalidateAll } from '$app/navigation';
  import { allocateReservationSlots, dynamicAllowance, quotaWeek } from '$lib/reservation-limits';
  import GpuAvailabilityBoard, {
    type BoardDay,
    type BoardGpu,
    type BoardSlot
  } from '$lib/components/gpu-availability-board.svelte';
  import PageHeader from '$lib/components/page-header.svelte';
  import ReservationDetailsDialog, {
    type ReservationDetails
  } from '$lib/components/reservation-details-dialog.svelte';
  import * as Empty from '$lib/components/ui/empty/index.js';
  import { Switch } from '$lib/components/ui/switch/index.js';
  import * as ToggleGroup from '$lib/components/ui/toggle-group/index.js';
  import FeedbackAlert from '$lib/components/feedback-alert.svelte';
  import StatusBadge from '$lib/components/status-badge.svelte';
  import { Badge } from '$lib/components/ui/badge/index.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import * as Select from '$lib/components/ui/select/index.js';
  import * as Table from '$lib/components/ui/table/index.js';

  let { data, form } = $props();
  let availableOnly = $state(false);
  let workstationFilter = $state('all');
  let detailsOpen = $state(false);
  let detailsBooking = $state<ReservationDetails | null>(null);
  let workstationOptions = $derived(
    [...new Map(data.gpus.map((gpu) => [gpu.workstationId, gpu])).values()].map((gpu) => ({
      id: gpu.workstationId,
      label: gpu.workstationDisplayName
    }))
  );
  let visibleGpus = $derived(
    data.gpus.filter(
      (gpu) => workstationFilter === 'all' || gpu.workstationId === workstationFilter
    )
  );
  let selectedGpu = $derived(data.gpus.find((gpu) => gpu.id === selectedGpuId));
  function freeSlotsOn(day: BoardDay) {
    return day.slots.reduce(
      (total, slot) =>
        total +
        (Date.parse(slot.endAt) <= nowMs
          ? 0
          : visibleGpus.filter(
              (gpu) =>
                !data.schedule.some(
                  (booking) =>
                    booking.gpuId === gpu.id &&
                    booking.startAt.getTime() < Date.parse(slot.endAt) &&
                    booking.endAt.getTime() > Date.parse(slot.startAt)
                )
            ).length),
      0
    );
  }
  function showBooking(booking: ReservationDetails) {
    detailsBooking = booking;
    detailsOpen = true;
  }
  function boardToggle(gpu: BoardGpu, slot: BoardSlot) {
    nowMs = Date.now();
    if (gpu.id !== selectedGpuId) {
      gpuChoice = gpu.id;
      slotChoices = [slot.startAt];
      return;
    }
    toggleSlot(slot);
  }
  let gpuChoice = $state<string | null>(null);
  let dayChoice = $state<string | null>(null);
  let slotChoices = $state<string[] | null>(null);
  let bypass = $state(false);
  let submitting = $state(false);
  let nowMs = $state(Date.now());
  let selectedGpuId = $derived(
    gpuChoice ??
      (form?.action === 'create' ? form.values?.gpuId : undefined) ??
      data.gpus[0]?.id ??
      ''
  );
  let selectedDayKey = $derived(
    dayChoice ??
      data.calendarDays.find(
        (day) => day.key === (form?.action === 'create' ? form.values?.dayKey : null)
      )?.key ??
      data.calendarDays.find((day) =>
        day.slots.some((slot) => selectedStarts.includes(slot.startAt))
      )?.key ??
      data.todayKey
  );
  let currentDay = $derived(data.calendarDays.find((day) => day.key === selectedDayKey));
  let selectedStarts = $derived(
    slotChoices ?? (form?.action === 'create' ? form.values?.startAts : undefined) ?? []
  );
  let selectedSlots = $derived(
    data.calendarDays.flatMap((day) =>
      day.slots
        .filter((slot) => selectedStarts.includes(slot.startAt))
        .map((slot) => ({ ...slot, date: day.key, dayLabel: day.label }))
    )
  );
  let allocation = $derived(
    selectedSlots.length
      ? allocateReservationSlots(selectedSlots, data.todayKey, data.usage, data.policy)
      : null
  );
  let selectedValid = $derived(
    selectedSlots.length > 0 &&
      selectedSlots.length === selectedStarts.length &&
      selectedSlots.every(slotAvailable) &&
      ((data.user.role === 'admin' && bypass) || (!!allocation && !('error' in allocation)))
  );
  let unavailableSelection = $derived(selectedSlots.some((slot) => !slotAvailable(slot)));
  let dynamicCount = $derived(
    allocation && 'kinds' in allocation
      ? allocation.kinds.filter((kind) => kind === 'dynamic').length
      : 0
  );
  let standardCount = $derived(
    allocation && 'kinds' in allocation
      ? allocation.kinds.filter((kind) => kind === 'standard').length
      : 0
  );
  let week = $derived(quotaWeek(selectedDayKey));
  let currentWeek = $derived(quotaWeek(data.todayKey));
  let quotas = $derived([
    {
      label: week === currentWeek ? 'Standard this week' : 'Standard that week',
      left: Math.max(0, data.policy.standardSlotsPerWeek - (data.usage.standardByWeek[week] ?? 0)),
      total: data.policy.standardSlotsPerWeek
    },
    ...data.calendarDays.slice(0, 3).map((day, index) => {
      const total = dynamicAllowance(day.key, data.todayKey, data.policy);
      return {
        label: `Dynamic ${['today', 'tomorrow', day.label][index]}`,
        left: Math.max(0, total - (data.usage.dynamicByDate[day.key] ?? 0)),
        total
      };
    }),
    {
      label: week === currentWeek ? 'Overnight this week' : 'Overnight that week',
      left: Math.max(
        0,
        data.policy.overnightSlotsPerWeek - (data.usage.overnightByWeek[week] ?? 0)
      ),
      total: data.policy.overnightSlotsPerWeek
    }
  ]);
  const stateOrder = { current: 0, upcoming: 1, completed: 2, cancelled: 2 } as const;
  let reservationRows = $derived(
    data.myReservations.toSorted((left, right) => {
      const byState = stateOrder[left.state] - stateOrder[right.state];
      if (byState) return byState;
      const delta = left.startAt.getTime() - right.startAt.getTime();
      return left.state === 'upcoming' ? delta : -delta;
    })
  );
  const stateLabels = {
    current: 'In progress',
    upcoming: 'Upcoming',
    completed: 'Completed',
    cancelled: 'Cancelled'
  } as const;
  let dayFormat = $derived(
    new Intl.DateTimeFormat('en-MY', {
      timeZone: data.timeZone,
      weekday: 'short',
      day: 'numeric',
      month: 'short'
    })
  );
  const shortDay = new Intl.DateTimeFormat('en-MY', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric'
  });
  let timeFormat = $derived(
    new Intl.DateTimeFormat('en-MY', {
      timeZone: data.timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    })
  );
  const submitReservation: SubmitFunction = () => {
    submitting = true;
    nowMs = Date.now();
    return async ({ result, update }) => {
      if (result.type === 'success') {
        slotChoices = [];
        bypass = false;
      }
      await update({ reset: false });
      submitting = false;
    };
  };
  const reservationAt = (slot: { startAt: string; endAt: string }) =>
    data.schedule.find(
      (booking) =>
        booking.gpuId === selectedGpuId &&
        booking.startAt.getTime() < Date.parse(slot.endAt) &&
        booking.endAt.getTime() > Date.parse(slot.startAt)
    );
  function slotAvailable(slot: { startAt: string; endAt: string }) {
    return Date.parse(slot.endAt) > nowMs && !reservationAt(slot);
  }
  function toggleSlot(slot: { startAt: string; endAt: string }) {
    if (selectedStarts.includes(slot.startAt))
      slotChoices = selectedStarts.filter((start) => start !== slot.startAt);
    else if (slotAvailable(slot)) slotChoices = [...selectedStarts, slot.startAt];
  }
  $effect(() => {
    if (form?.action === 'create' && !form.success) bypass = form.values?.adminOverride ?? false;
  });
  // Remember the viewer's filters in this browser so the board opens the way they left it.
  const filterStorageKey = 'cluster-manager.dashboard-filters';
  let filtersRestored = false;
  onMount(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(filterStorageKey) ?? '{}');
      if (workstationOptions.some((option) => option.id === saved.workstation))
        workstationFilter = saved.workstation;
      if (typeof saved.availableOnly === 'boolean') availableOnly = saved.availableOnly;
    } catch {
      // Storage can be unavailable (private mode, blocked site data); defaults are fine.
    }
    filtersRestored = true;
  });
  $effect(() => {
    const filters = { workstation: workstationFilter, availableOnly };
    if (!filtersRestored) return;
    try {
      localStorage.setItem(filterStorageKey, JSON.stringify(filters));
    } catch {
      // Ignore storage failures; filters simply will not persist.
    }
  });
  onMount(() => {
    const timer = window.setInterval(() => {
      nowMs = Date.now();
      if (!submitting && !document.querySelector('[role="dialog"]')) void invalidateAll();
    }, 30_000);
    return () => window.clearInterval(timer);
  });
</script>

<svelte:head><title>Dashboard</title></svelte:head>
<main class="mx-auto grid w-full max-w-7xl gap-6 px-4 py-8 sm:px-6 lg:px-8">
  <div class="flex flex-wrap items-end justify-between gap-4">
    <PageHeader
      title="Dashboard"
      description={`Book GPUs and find your workstation access. Times are shown in ${data.timeZone}.`}
    />
  </div>

  {#if form?.message && !(form.action === 'create' && !form.success)}
    <FeedbackAlert message={form.message} success={form.success} />
  {/if}

  {#if data.gpus.length === 0}
    <Empty.Root class="border">
      <Empty.Header>
        <Empty.Title>No GPUs available to you</Empty.Title>
        <Empty.Description>
          GPUs appear here once an administrator assigns you to a workstation.
        </Empty.Description>
      </Empty.Header>
    </Empty.Root>
  {:else}
    <section class="grid min-w-0 gap-3" aria-label="GPU availability">
      <div class="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <ToggleGroup.Root
          type="single"
          variant="outline"
          spacing={1}
          value={selectedDayKey}
          onValueChange={(value) => {
            if (value) dayChoice = value;
          }}
          class="flex max-w-full min-w-0 justify-start overflow-x-auto"
          aria-label="Day"
        >
          {#each data.calendarDays as day, index (day.key)}
            {@const free = freeSlotsOn(day)}
            <ToggleGroup.Item
              value={day.key}
              title={day.label}
              class="h-auto min-w-16 flex-col items-start gap-0 px-2.5 py-1"
            >
              <span class="text-sm font-medium whitespace-nowrap"
                >{index === 0 ? 'Today' : shortDay.format(new Date(`${day.key}T12:00:00Z`))}</span
              >
              <span
                class={[
                  'text-[11px] tabular-nums',
                  free === 0 ? 'text-muted-foreground' : 'text-emerald-700 dark:text-emerald-400'
                ]}>{free} free</span
              >
            </ToggleGroup.Item>
          {/each}
        </ToggleGroup.Root>
        <div class="flex min-w-0 items-center gap-2">
          {#if workstationOptions.length > 1}
            <Select.Root
              type="single"
              bind:value={workstationFilter}
              items={[
                { value: 'all', label: 'All workstations' },
                ...workstationOptions.map((option) => ({ value: option.id, label: option.label }))
              ]}
            >
              <Select.Trigger class="w-56 max-w-[60vw]" aria-label="Filter by workstation"
                ><Select.Value /></Select.Trigger
              >
              <Select.Content>
                <Select.Item value="all">All workstations</Select.Item>
                {#each workstationOptions as option (option.id)}
                  <Select.Item value={option.id}>{option.label}</Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
          {/if}
          <Label
            class="flex h-9 shrink-0 items-center gap-2 rounded-md border px-2.5 text-sm font-normal"
          >
            <Switch bind:checked={availableOnly} size="sm" />Free only
          </Label>
        </div>
      </div>
      {#if currentDay}
        <GpuAvailabilityBoard
          gpus={visibleGpus}
          bookings={data.schedule}
          day={currentDay}
          {nowMs}
          {availableOnly}
          {selectedGpuId}
          {selectedStarts}
          onToggleSlot={boardToggle}
          onShowBooking={showBooking}
        />
      {/if}
      <div class="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span class="flex items-center gap-1.5"
          ><span class="size-3 rounded border border-dashed"></span>Free — click to select</span
        >
        <span class="flex items-center gap-1.5"
          ><span class="bg-primary size-3 rounded"></span>Selected</span
        >
        <span class="flex items-center gap-1.5"
          ><span class="ring-foreground/70 size-3 rounded border bg-sky-500/20 ring-1"></span>Your
          booking</span
        >
        <span class="flex items-center gap-1.5"
          ><span class="size-3 rounded border bg-violet-500/20"></span>Booked (colour per person)</span
        >
        <span class="flex items-center gap-1.5"><span class="h-3 w-px bg-red-500"></span>Now</span>
      </div>
    </section>
  {/if}

  {#if selectedSlots.length > 0 && selectedGpu}
    <form
      method="POST"
      action="?/create"
      use:enhance={submitReservation}
      class="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky bottom-4 z-40 grid gap-3 rounded-xl border p-3 shadow-lg backdrop-blur"
      aria-live="polite"
    >
      <input type="hidden" name="gpuId" value={selectedGpuId} />
      <input type="hidden" name="dayKey" value={selectedDayKey} />
      {#each selectedSlots as slot (slot.startAt)}
        <input type="hidden" name="startAt" value={slot.startAt} />
        <input type="hidden" name="endAt" value={slot.endAt} />
      {/each}
      {#if bypass}<input type="hidden" name="adminOverride" value="true" />{/if}

      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="grid min-w-0 gap-0.5 text-sm">
          <strong
            >{selectedSlots.length}
            {selectedSlots.length === 1 ? 'slot' : 'slots'} on {selectedGpu.workstationName} · GPU {selectedGpu.index}</strong
          >
          <span class="text-muted-foreground truncate text-xs"
            >{selectedSlots.map((slot) => `${slot.dayLabel} ${slot.label}`).join(', ')}</span
          >
          <span class="text-xs">
            {#if unavailableSelection}<span class="text-destructive"
                >Some selected slots are no longer available.</span
              >{:else if data.user.role === 'admin' && bypass}Admin bypass — no allowance used.{:else if allocation && 'kinds' in allocation}Uses
              {dynamicCount} dynamic · {standardCount} standard{:else if allocation && 'error' in allocation}<span
                class="text-destructive">{allocation.error}</span
              >{/if}
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          {#if data.user.role === 'admin'}
            <Label class="flex h-9 items-center gap-2 px-1 text-sm font-normal">
              <Switch bind:checked={bypass} size="sm" />Bypass limits
            </Label>
          {/if}
          <Button type="button" variant="ghost" onclick={() => (slotChoices = [])}>Clear</Button>
          <Button type="submit" disabled={!selectedValid || submitting}
            >{submitting
              ? 'Reserving…'
              : selectedSlots.length > 1
                ? `Reserve ${selectedSlots.length} slots`
                : 'Reserve slot'}</Button
          >
        </div>
      </div>
      <div
        class="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 border-t pt-2 text-xs"
        aria-label="Booking allowances remaining"
      >
        <span>Remaining:</span>
        {#each quotas as quota (quota.label)}
          <span
            >{quota.label}
            <strong
              class={['tabular-nums', quota.left === 0 ? 'text-destructive' : 'text-foreground']}
              >{quota.left}/{quota.total}</strong
            ></span
          >
        {/each}
      </div>
      {#if data.user.role === 'admin' && bypass}
        <Input
          name="overrideReason"
          aria-label="Bypass reason"
          placeholder="Reason for bypassing limits"
          required
          minlength={3}
          maxlength={500}
          value={form?.action === 'create' ? (form.values?.overrideReason ?? '') : ''}
        />
      {/if}
      {#if form?.action === 'create' && !form.success && form.message}
        <p class="text-destructive text-sm">{form.message}</p>
      {/if}
    </form>
  {/if}

  <ReservationDetailsDialog
    booking={detailsBooking}
    bind:open={detailsOpen}
    timeZone={data.timeZone}
    viewerId={data.user.id}
  />
  {#if data.assignments.length > 0}
    <section class="grid gap-3" aria-labelledby="workstation-access-heading">
      <div>
        <h2 id="workstation-access-heading" class="text-xl font-semibold tracking-tight">
          Workstation access
        </h2>
        <p class="text-muted-foreground text-sm">
          Your assigned Linux workstations. Log in with your SSH password, which you can change in <a
            class="underline underline-offset-4"
            href={resolve('/settings')}>account settings</a
          >.
        </p>
      </div>
      <div class="grid gap-4 md:grid-cols-2">
        {#each data.assignments as assignment (assignment.workstationId)}
          <Card.Root>
            <Card.Header>
              <Card.Title>{assignment.workstationDisplayName}</Card.Title>
              <Card.Description>{assignment.workstationName}</Card.Description>
            </Card.Header>
            <Card.Content class="grid gap-3">
              <div><StatusBadge status={assignment.provisioningStatus} /></div>
              {#if assignment.provisioningStatus === 'applied' && assignment.sshAddress}
                <code class="bg-muted block overflow-x-auto rounded-md border p-3 text-sm">
                  {assignment.sshCommand}
                </code>
              {:else if assignment.provisioningStatus === 'applied'}
                <p class="text-muted-foreground text-sm">
                  The SSH address is not available yet. Ask an administrator to set it in
                  workstation settings.
                </p>
              {:else}
                <p class="text-muted-foreground text-sm">
                  SSH access will be available after your account is applied to this workstation.
                </p>
              {/if}
              {#if assignment.provisioningMessage}
                <p class="text-muted-foreground text-sm">{assignment.provisioningMessage}</p>
              {/if}
            </Card.Content>
          </Card.Root>
        {/each}
      </div>
    </section>
  {:else}
    <Card.Root class="border-dashed" size="sm">
      <Card.Header>
        <Card.Title>No workstation assignment</Card.Title>
        <Card.Description>
          An administrator must assign your account before SSH access is available. Administrators
          can reserve any active GPU without an assignment.
        </Card.Description>
      </Card.Header>
    </Card.Root>
  {/if}
  <Card.Root>
    <Card.Header>
      <Card.Title>Your reservations</Card.Title>
      <Card.Description
        >Current and upcoming bookings, plus the past 7 days. Select one for details or to cancel
        it.</Card.Description
      >
    </Card.Header>
    <Card.Content class={reservationRows.length > 0 ? 'px-0' : undefined}>
      {#if reservationRows.length === 0}
        <p class="text-muted-foreground text-sm">No reservations in the past week.</p>
      {:else}
        <Table.Root>
          <Table.Header>
            <Table.Row>
              <Table.Head class="pl-6">GPU</Table.Head>
              <Table.Head>Day</Table.Head>
              <Table.Head>Time</Table.Head>
              <Table.Head class="pr-6">Status</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each reservationRows as reservation (reservation.id)}
              <Table.Row
                class={[
                  'cursor-pointer',
                  (reservation.state === 'completed' || reservation.state === 'cancelled') &&
                    'text-muted-foreground'
                ]}
                onclick={() => showBooking(reservation)}
              >
                <Table.Cell class="pl-6 font-medium"
                  >{reservation.workstationName} · GPU {reservation.gpuIndex}</Table.Cell
                >
                <Table.Cell>{dayFormat.format(reservation.startAt)}</Table.Cell>
                <Table.Cell class="tabular-nums"
                  >{timeFormat.format(reservation.startAt)}–{timeFormat.format(
                    reservation.endAt
                  )}</Table.Cell
                >
                <Table.Cell class="pr-6">
                  <Badge
                    variant={reservation.state === 'current'
                      ? 'default'
                      : reservation.state === 'upcoming'
                        ? 'outline'
                        : 'secondary'}>{stateLabels[reservation.state]}</Badge
                  >
                </Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      {/if}
    </Card.Content>
  </Card.Root>
</main>
