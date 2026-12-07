<script lang="ts">
  let { title, description }: { title: string; description: string } = $props();
</script>

<header class="grid gap-1">
  <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
  <p class="text-muted-foreground max-w-3xl text-sm">{description}</p>
</header>
