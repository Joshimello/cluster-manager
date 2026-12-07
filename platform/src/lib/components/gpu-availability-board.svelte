<script lang="ts" module>
  export type BoardGpu = {
    id: string;
    index: number;
    model: string;
    workstationId: string;
    workstationName: string;
    workstationDisplayName: string;
  };
  export type BoardSlot = {
    startAt: string;
    endAt: string;
    label: string;
    overnight: boolean;
    startHour: number;
    endHour: number;
  };
  export type BoardDay = { key: string; label: string; slots: BoardSlot[] };
</script>

<script lang="ts">
  import CheckIcon from '@lucide/svelte/icons/check';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import { bookingStyle } from '$lib/reservation-colors';
  import { untrack } from 'svelte';
  import { cn } from '$lib/utils';
  import type { ReservationDetails } from './reservation-details-dialog.svelte';

  type Booking = ReservationDetails & { gpuId: string; mine?: boolean };

  let {
    gpus,
    bookings,
    day,
    nowMs,
    availableOnly = false,
    selectedGpuId,
    selectedStarts,
    onToggleSlot,
    onShowBooking
  }: {
    gpus: BoardGpu[];
    bookings: Booking[];
    day: BoardDay;
    nowMs: number;
    availableOnly?: boolean;
    selectedGpuId: string;
    selectedStarts: string[];
    onToggleSlot: (gpu: BoardGpu, slot: BoardSlot) => void;
    onShowBooking: (booking: Booking) => void;
  } = $props();

  const bookingFor = (gpuId: string, slot: BoardSlot) =>
    bookings.find(
      (booking) =>
        booking.gpuId === gpuId &&
        booking.startAt.getTime() < Date.parse(slot.endAt) &&
        booking.endAt.getTime() > Date.parse(slot.startAt)
    );
  const isPast = (slot: BoardSlot) => Date.parse(slot.endAt) <= nowMs;

  let rows = $derived(
    gpus.map((gpu) => {
      const cells = day.slots.map((slot) => ({ slot, booking: bookingFor(gpu.id, slot) }));
      const free = cells.filter((cell) => !cell.booking && !isPast(cell.slot)).length;
      return { gpu, cells, free };
    })
  );
  let visibleRows = $derived(
    rows
      .filter((row) => !availableOnly || row.free > 0)
      .toSorted((left, right) => {
        return (
          left.gpu.workstationName.localeCompare(right.gpu.workstationName) ||
          left.gpu.index - right.gpu.index
        );
      })
  );
  let groups = $derived.by(() => {
    const result: { key: string; label: string | null; rows: typeof visibleRows }[] = [];
    for (const row of visibleRows) {
      const last = result.at(-1);
      if (last?.key === row.gpu.workstationId) last.rows.push(row);
      else
        result.push({
          key: row.gpu.workstationId,
          label: row.gpu.workstationDisplayName,
          rows: [row]
        });
    }
    return result;
  });
  let dayStart = $derived(day.slots[0] ? Date.parse(day.slots[0].startAt) : 0);
  let dayEnd = $derived(day.slots.at(-1) ? Date.parse(day.slots.at(-1)!.endAt) : 0);
  let nowOffset = $derived(
    nowMs > dayStart && nowMs < dayEnd ? ((nowMs - dayStart) / (dayEnd - dayStart)) * 100 : null
  );
  let scroller = $state<HTMLDivElement>();
  // On narrow screens, bring the current time into view when the day changes.
  $effect(() => {
    void day.key;
    const element = scroller;
    const offset = untrack(() => nowOffset);
    if (!element || offset === null || element.scrollWidth <= element.clientWidth) return;
    const labelWidth = element.querySelector<HTMLElement>('[data-board-label]')?.offsetWidth ?? 0;
    const track = element.scrollWidth - labelWidth;
    element.scrollLeft = Math.max(0, (offset / 100) * track - 24);
  });
  const span = (slot: BoardSlot) => `grid-column: ${slot.startHour + 1} / ${slot.endHour + 1};`;
  const owner = (booking: Booking) =>
    booking.mine ? 'You' : (booking.owner ?? booking.displayName ?? booking.username);
</script>

<div
  bind:this={scroller}
  class="min-w-0 overflow-x-auto rounded-lg border"
  role="region"
  aria-label="GPU availability"
>
  <div class="min-w-[56rem]">
    <div
      class="bg-muted/40 grid grid-cols-[8.5rem_minmax(0,1fr)] sm:grid-cols-[13rem_minmax(0,1fr)] border-b"
    >
      <div
        class="text-muted-foreground bg-muted sticky left-0 z-20 border-r px-3 py-2 text-xs font-medium"
      >
        GPU
      </div>
      <div class="grid grid-cols-24">
        {#each day.slots as slot (slot.startAt)}
          <div
            class="text-muted-foreground border-l px-1.5 py-2 text-[11px] tabular-nums"
            style={span(slot)}
          >
            {slot.label.split('–')[0]}
          </div>
        {/each}
      </div>
    </div>

    {#if visibleRows.length === 0}
      <p class="text-muted-foreground px-4 py-10 text-center text-sm">
        {availableOnly ? 'No GPU has a free slot left on this day.' : 'No GPUs to show.'}
      </p>
    {/if}

    {#each groups as group (group.key)}
      {#if group.label}
        <div
          class="bg-muted/20 text-muted-foreground flex items-center justify-between border-b px-3 py-1.5 text-xs font-medium"
        >
          <span class="sticky left-3">{group.label}</span>
          <span class="tabular-nums"
            >{group.rows.reduce((total, row) => total + row.free, 0)} free</span
          >
        </div>
      {/if}
      {#each group.rows as row (row.gpu.id)}
        <div
          class="grid grid-cols-[8.5rem_minmax(0,1fr)] sm:grid-cols-[13rem_minmax(0,1fr)] border-b last:border-b-0"
        >
          <div
            data-board-label
            class="bg-background sticky left-0 z-20 grid min-w-0 content-center gap-0.5 border-r px-3 py-2"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="truncate text-sm font-medium">
                {#if group.label}GPU {row.gpu.index}{:else}{row.gpu.workstationName} · GPU {row.gpu
                    .index}{/if}
              </span>
              <span
                class={cn(
                  'shrink-0 rounded-full px-1.5 text-[11px] tabular-nums',
                  row.free > 0
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                    : 'bg-muted text-muted-foreground'
                )}>{row.free} free</span
              >
            </div>
            <span class="text-muted-foreground truncate text-xs" title={row.gpu.model}
              >{row.gpu.model}</span
            >
          </div>
          <div class="relative grid grid-cols-24 gap-1 p-1">
            {#each row.cells as cell (cell.slot.startAt)}
              {@const past = isPast(cell.slot)}
              {@const selected =
                row.gpu.id === selectedGpuId && selectedStarts.includes(cell.slot.startAt)}
              {#if cell.booking}
                {@const booking = cell.booking}
                <button
                  type="button"
                  style={`${span(cell.slot)} ${bookingStyle(booking.userId)}`}
                  class={cn(
                    'focus-visible:ring-ring/60 h-10 min-w-0 rounded-md border px-1.5 text-left text-xs transition outline-none hover:brightness-95 focus-visible:ring-2',
                    booking.mine && 'ring-foreground/70 ring-1',
                    past && 'opacity-50'
                  )}
                  title={`${owner(booking)} · ${cell.slot.label}`}
                  aria-label={`${cell.slot.label} booked by ${owner(booking)}. Show details.`}
                  onclick={() => onShowBooking(booking)}
                >
                  <span class="block truncate font-medium">{owner(booking)}</span>
                </button>
              {:else if past}
                <div
                  style={span(cell.slot)}
                  class="bg-muted/50 h-10 rounded-md bg-[repeating-linear-gradient(135deg,transparent_0,transparent_6px,var(--border)_6px,var(--border)_7px)]"
                  aria-label={`${cell.slot.label} has passed`}
                ></div>
              {:else}
                <button
                  type="button"
                  style={span(cell.slot)}
                  aria-pressed={selected}
                  aria-label={`${selected ? 'Deselect' : 'Select'} ${row.gpu.workstationName} GPU ${row.gpu.index}, ${day.label} ${cell.slot.label}`}
                  title={`${cell.slot.label} · ${cell.slot.overnight ? '4h overnight' : '2h'} · free`}
                  class={cn(
                    'group focus-visible:ring-ring/60 flex h-10 min-w-0 items-center justify-center gap-1 rounded-md border text-xs transition outline-none focus-visible:ring-2',
                    selected
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'text-muted-foreground hover:border-foreground/40 hover:bg-muted border-dashed'
                  )}
                  onclick={() => onToggleSlot(row.gpu, cell.slot)}
                >
                  {#if selected}
                    <CheckIcon class="size-3.5" aria-hidden="true" />
                  {:else}
                    <PlusIcon
                      class="size-3.5 opacity-0 transition group-hover:opacity-100"
                      aria-hidden="true"
                    />
                  {/if}
                </button>
              {/if}
            {/each}
            {#if nowOffset !== null}
              <div
                class="pointer-events-none absolute inset-y-0 w-px bg-red-500/70"
                style={`left: ${nowOffset}%`}
                aria-hidden="true"
              ></div>
            {/if}
          </div>
        </div>
      {/each}
    {/each}
  </div>
</div>
