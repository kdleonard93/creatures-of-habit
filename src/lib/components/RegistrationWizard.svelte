<script lang="ts">
  import Button from "$lib/components/ui/button/button.svelte";
  import Card from "$lib/components/ui/card/card.svelte";
  import Input from "$lib/components/ui/input/input.svelte";
  import Progress from "$lib/components/ui/progress/progress.svelte";
  import Label from "$lib/components/ui/label/label.svelte";
  import { CreatureClass, CreatureRace } from "$lib/types";
  import type { CreatureRaceType, RegistrationData, CreatureStats } from "$lib/types";
  import { raceDefinitions } from "$lib/data/races";
  import { classIcons } from "$lib/assets/classIcons";
  import { raceIcons } from "$lib/assets/raceIcons";
  import PasswordStrengthIndicator from "$lib/components/PasswordStrengthIndicator.svelte";
  import {
    allocateStatPoints,
    getTotalStatPoints,
    INITIAL_STAT_POINTS,
    STAT_MIN,
    STAT_MAX,
  } from "$lib/shared/stats";
  import { validateNewPassword } from "$lib/shared/validation/password";
  import { toast } from "svelte-sonner";

  type AvailabilityField = "email" | "username";

  const TAKEN_MESSAGES: Record<AvailabilityField, string> = {
    email: "👎 This email is already registered. Please use a different email or try logging in.",
    username: "👎 This username is already taken. Please choose a different username.",
  };

  // State management with runes
  let currentStep = $state(1);
  let isSubmitting = $state(false);
  const totalSteps = 3;
  let statsWarning = $state("");
  let statsWarningConfirmed = $state(false);
  let checking = $state<Record<AvailabilityField, boolean>>({ email: false, username: false });
  // null means "not checked yet" or "the check failed", so Next will try again.
  let available = $state<Record<AvailabilityField, boolean | null>>({ email: null, username: null });

  let formData = $state<RegistrationData>({
    email: "",
    username: "",
    password: "",
    confirmPassword: "",
    age: 0,
    creature: {
      name: "",
      class: CreatureClass.WARRIOR,
      race: CreatureRace.HUMAN,
      stats: {
        strength: 10,
        dexterity: 10,
        constitution: 10,
        intelligence: 10,
        wisdom: 10,
        charisma: 10,
      },
      background: undefined,
      customBackground: undefined,
    },
    general: "",
  });

  let remainingStatPoints = $derived(
    INITIAL_STAT_POINTS - getTotalStatPoints(formData.creature.stats)
  );

  // Update the stat modification function
  function modifyStat(stat: keyof CreatureStats, increment: boolean): void {
    const result = allocateStatPoints(formData.creature.stats, stat, increment);
    formData.creature.stats = result.stats;
    statsWarningConfirmed = false;
    if (result.remainingPoints === 0) {
      statsWarning = "";
    }
  }

  const emptyErrors = () => ({
    email: "",
    username: "",
    password: "",
    confirmPassword: "",
    age: "",
    creature: "",
    customBackground: "",
    general: "",
  });

  let errors = $state(emptyErrors());

  let completionPercentage = $derived((currentStep / totalSteps) * 100);

  const creatureClasses = [
    CreatureClass.WARRIOR,
    CreatureClass.BRAWLER,
    CreatureClass.WIZARD,
    CreatureClass.CLERIC,
    CreatureClass.ASSASSIN,
    CreatureClass.ARCHER,
    CreatureClass.ALCHEMIST,
    CreatureClass.ENGINEER,
  ] as const;

  const creatureRaces = [
    CreatureRace.HUMAN,
    CreatureRace.ORC,
    CreatureRace.ELF,
    CreatureRace.DWARF,
  ];

  /** Format problem to show for a field, or an empty string when it looks right. */
  function getFormatError(field: AvailabilityField): string {
    if (field === "email") {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)
        ? ""
        : "Please enter a valid email address";
    }
    if (formData.username.length < 3) {
      return "Username must be at least 3 characters";
    }
    return /^[a-zA-Z0-9_-]{3,30}$/.test(formData.username)
      ? ""
      : "Use up to 30 letters, numbers, hyphens, or underscores";
  }

  function validateCurrentStep(): boolean {
    errors = emptyErrors();

    switch (currentStep) {
      case 1:
        if (checking.email || checking.username) {
          errors.general = "Please wait for validation to complete";
          return false;
        }

        for (const field of ["email", "username"] as const) {
          errors[field] = getFormatError(field);
          if (!errors[field] && available[field] === false) {
            errors[field] = TAKEN_MESSAGES[field];
          }
          if (!errors[field] && available[field] === null) {
            errors[field] = `Could not check this ${field}. Please wait a moment and try again.`;
          }
          if (errors[field]) return false;
        }

        errors.password = validateNewPassword(formData.password) ?? "";
        if (errors.password) return false;

        if (formData.password !== formData.confirmPassword) {
          errors.confirmPassword = "Passwords do not match";
          return false;
        }
        
        return true;

      case 2:
        if (!formData.age || formData.age < 13) {
          errors.age = "You must be at least 13 years old";
          return false;
        }
        if (!Number.isInteger(formData.age) || formData.age > 120) {
          errors.age = "Please enter your age as a whole number";
          return false;
        }
        return true;

      case 3:
        if (!formData.creature.name) {
          errors.creature = "Your creature needs a name";
          return false;
        }
        if (formData.creature.name.length < 2) {
          errors.creature = "Creature name must be at least 2 characters";
          return false;
        }
        if (!/^[a-zA-Z0-9 '.,-]{2,50}$/.test(formData.creature.name)) {
          errors.creature =
            "Use up to 50 letters, numbers, spaces, apostrophes, periods, commas, or hyphens";
          return false;
        }
        if (formData.creature.background === "custom") {
            if (!formData.creature.customBackground || formData.creature.customBackground.trim().length < 10) {
                errors.customBackground = "Custom background must be at least 10 characters long";
                return false;
            }
        }
        if (remainingStatPoints > 0 && !statsWarningConfirmed) {
          statsWarning = `You have ${remainingStatPoints} unused stat points. Click "Create Account" again to continue anyway.`;
        } else {
          statsWarning = "";
        }
        return true;

      default:
        return false;
    }
  }

  async function handleSubmit(formData: RegistrationData) {
    try {
      errors = emptyErrors();

      const response = await fetch("/api/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(formData),
      });

      const data = await response.json();
      
      if (response.ok && data.success) {
        toast.success('Account created successfully!', { duration: 4000 });
        window.location.href = "/dashboard";
        return;
      }
      
      const message = String(data.error ?? "");
      const takenField = message.includes("email already exists")
        ? "email"
        : message.includes("username is already taken")
          ? "username"
          : null;

      if (takenField) {
        // Taken while the user was on a later step, so go back to where the field is shown.
        currentStep = 1;
        available[takenField] = false;
        errors[takenField] = TAKEN_MESSAGES[takenField];
        toast.error(`That ${takenField} is already taken`, { duration: 4000 });
      } else {
        errors.general = message || "Registration failed";
        toast.error(message ? `Registration failed: ${message}` : "Registration failed", {
          duration: 4000,
        });
      }
    } catch (error) {
      console.error("Registration error:", error);
      errors.general = "An unexpected error occurred. Please try again.";
      toast.error('An unexpected error occurred. Please try again.', { duration: 4000 });
    }
  }

  function resetAvailability(field: AvailabilityField): void {
    available[field] = null;
    checking[field] = false;
    errors[field] = "";
  }

  async function checkAvailability(field: AvailabilityField): Promise<void> {
    const value = formData[field];
    resetAvailability(field);
    if (!value) return;

    errors[field] = getFormatError(field);
    if (errors[field]) return;

    checking[field] = true;
    let isAvailable: boolean | null = null;
    try {
      const response = await fetch(`/api/validate?type=${field}&value=${encodeURIComponent(value)}`);
      if (!response.ok) {
        throw new Error("API request failed");
      }
      isAvailable = Boolean((await response.json()).available);
    } catch (error) {
      console.error(`Error checking ${field}:`, error);
    }

    // The user kept typing while this was in flight, so the answer is for an old value.
    if (formData[field] !== value) return;

    checking[field] = false;
    available[field] = isAvailable;
    if (isAvailable === false) {
      errors[field] = TAKEN_MESSAGES[field];
    } else if (isAvailable === null) {
      errors[field] = `Could not check this ${field}. Please try again.`;
    }
  }

  function selectRace(race: CreatureRaceType): void {
    if (formData.creature.race === race) return;
    formData.creature.race = race;
    // Preset backgrounds belong to a race; a custom story works for any of them.
    if (formData.creature.background !== "custom") {
      formData.creature.background = undefined;
    }
  }

  async function nextStep() {
    const requestedStep = currentStep;
    if (currentStep === 1) {
      for (const field of ["email", "username"] as const) {
        if (available[field] === null && !checking[field]) {
          await checkAvailability(field);
        }
      }
    }
    if (currentStep !== requestedStep) {
      return;
    }

    if (validateCurrentStep()) {
      if (currentStep === totalSteps) {
        if (remainingStatPoints > 0 && !statsWarningConfirmed) {
          statsWarningConfirmed = true;
          return;
        }
        if (isSubmitting) return;
        isSubmitting = true;
        handleSubmit(formData).finally(() => {
          isSubmitting = false;
        });
      } else if (currentStep < totalSteps) {
        currentStep++;
      }
    }
  }

  function previousStep() {
    if (currentStep > 1) {
      statsWarning = "";
      statsWarningConfirmed = false;
      currentStep--;
    }
  }
</script>

<Card class="mx-auto w-full max-w-xl p-6 sm:p-8">
  <div class="mb-6 space-y-2">
    <div class="flex items-center justify-between gap-2">
      <h1 class="font-display text-2xl font-bold text-foreground">
        {#if currentStep === 1}
          Create your account
        {:else if currentStep === 2}
          A quick detail
        {:else}
          Create your creature
        {/if}
      </h1>
      <span class="font-mono text-xs font-semibold text-muted-foreground tabular-nums">
        Step {currentStep} of {totalSteps}
      </span>
    </div>
    <Progress value={completionPercentage} class="w-full" />
  </div>

  <form
    novalidate
    onsubmit={(event) => {
      event.preventDefault();
      void nextStep();
    }}
  >
  {#if currentStep === 1}
    <div class="space-y-4">
      <div class="space-y-1.5">
        <Label for="email">Email</Label>
        <Input
          id="email"
          type="email"
          bind:value={formData.email}
          on:input={() => resetAvailability("email")}
          on:blur={() => checkAvailability("email")}
          placeholder="Enter your email"
          class={errors.email ? "border-destructive" : available.email === true ? "border-success" : ""}
        />
        {#if checking.email}
          <p class="text-xs text-muted-foreground">
            <span class="inline-block animate-pulse">Checking availability...</span>
          </p>
        {:else if errors.email}
          <p class="text-xs font-medium text-destructive">{errors.email}</p>
        {:else if available.email === true}
          <p class="text-xs font-medium text-success">Email is available!</p>
        {/if}
      </div>
      <div class="space-y-1.5">
        <Label for="username">Username</Label>
        <Input
          id="username"
          type="text"
          bind:value={formData.username}
          on:input={() => resetAvailability("username")}
          on:blur={() => checkAvailability("username")}
          placeholder="Choose a username"
          class={errors.username ? "border-destructive" : available.username === true ? "border-success" : ""}
        />
        {#if checking.username}
          <p class="text-xs text-muted-foreground">
            <span class="inline-block animate-pulse">Checking availability...</span>
          </p>
        {:else if errors.username}
          <p class="text-xs font-medium text-destructive">{errors.username}</p>
        {:else if available.username === true}
          <p class="text-xs font-medium text-success">Username is available!</p>
        {/if}
      </div>
      <div class="space-y-1.5">
        <Label for="password">Password</Label>
        <Input
          id="password"
          type="password"
          bind:value={formData.password}
          placeholder="Create a password"
          class={errors.password ? "border-destructive" : ""}
        />
        <PasswordStrengthIndicator password={formData.password} />
        {#if errors.password}
          <p class="text-xs font-medium text-destructive">{errors.password}</p>
        {/if}
      </div>
      <div class="space-y-1.5">
        <Label for="confirmPassword">Confirm Password</Label>
        <Input
          id="confirmPassword"
          type="password"
          bind:value={formData.confirmPassword}
          placeholder="Confirm your password"
          class={errors.confirmPassword ? "border-destructive" : ""}
        />
        {#if errors.confirmPassword}
          <p class="text-xs font-medium text-destructive">{errors.confirmPassword}</p>
        {/if}
      </div>
    </div>
  {:else if currentStep === 2}
    <div class="space-y-4">
      <div class="space-y-1.5">
        <Label for="age">Age</Label>
        <Input
          id="age"
          type="number"
          bind:value={formData.age}
          min="13"
          placeholder="Enter your age"
          class={errors.age ? "border-destructive" : ""}
        />
        {#if errors.age}
          <p class="text-xs font-medium text-destructive">{errors.age}</p>
        {/if}
      </div>
    </div>
  {:else if currentStep === 3}
    <div class="space-y-5">
      <div class="space-y-1.5">
        <Label for="creatureName">Creature Name</Label>
        <Input
          id="creatureName"
          type="text"
          bind:value={formData.creature.name}
          placeholder="Name your creature"
          class={errors.creature ? "border-destructive" : ""}
        />
        {#if errors.creature}
          <p class="text-xs font-medium text-destructive">{errors.creature}</p>
        {/if}
      </div>
      <div class="space-y-2">
        <Label>Choose Your Creature's Race</Label>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {#each creatureRaces as creatureRace}
            <button
              type="button"
              class="flex flex-col items-center gap-2 rounded-xl border p-3.5 text-center text-sm font-medium transition-all
                {formData.creature.race === creatureRace
                ? 'border-primary bg-primary/15 text-foreground ring-1 ring-primary/40'
                : 'border-border bg-surface/50 text-muted-foreground hover:border-foreground/25 hover:text-foreground'}"
              aria-pressed={formData.creature.race === creatureRace}
              onclick={() => selectRace(creatureRace)}
            >
              {@html raceIcons[creatureRace]}
              <span class="capitalize">{creatureRace}</span>
            </button>
          {/each}
        </div>
      </div>
      <div class="space-y-2">
        <Label>Choose Your Creature's Class</Label>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {#each creatureClasses as creatureClass}
            <button
              type="button"
              class="flex flex-col items-center gap-2 rounded-xl border p-3.5 text-center text-sm font-medium transition-all
              {formData.creature.class === creatureClass
                ? 'border-primary bg-primary/15 text-foreground ring-1 ring-primary/40'
                : 'border-border bg-surface/50 text-muted-foreground hover:border-foreground/25 hover:text-foreground'}"
              aria-pressed={formData.creature.class === creatureClass}
              onclick={() => (formData.creature.class = creatureClass)}
            >
              {@html classIcons[creatureClass]}
              <span class="capitalize">{creatureClass}</span>
            </button>
          {/each}
        </div>
      </div>
      <div class="space-y-2.5">
        <div class="flex items-center justify-between">
          <Label>Allocate Stats</Label>
          <span class="font-mono text-xs font-semibold tabular-nums {remainingStatPoints > 0 ? 'text-primary' : 'text-success'}">
            Remaining: {remainingStatPoints}
          </span>
        </div>
        {#if statsWarning}
          <div class="rounded-xl border border-medium/40 bg-medium/15 p-3 text-xs font-medium text-foreground">
            {statsWarning}
          </div>
        {/if}
        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {#each Object.entries(formData.creature.stats) as [stat, value]}
            <div class="flex items-center justify-between rounded-xl border border-border/80 bg-surface/60 p-3">
              <div class="min-w-0 flex-shrink">
                <span class="block text-sm font-semibold capitalize text-foreground">{stat}</span>
              </div>
              <div class="ml-2 flex flex-shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  class="h-8 w-8 p-0 font-mono"
                  aria-label={`Decrease ${stat}`}
                  disabled={value <= STAT_MIN}
                  on:click={() =>
                    modifyStat(stat as keyof CreatureStats, false)}
                >
                  -
                </Button>
                <span class="w-8 text-center font-mono text-sm font-bold text-foreground tabular-nums">{value}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  class="h-8 w-8 p-0 font-mono"
                  aria-label={`Increase ${stat}`}
                  disabled={value >= STAT_MAX || remainingStatPoints <= 0}
                  on:click={() => modifyStat(stat as keyof CreatureStats, true)}
                >
                  +
                </Button>
              </div>
            </div>
          {/each}
        </div>
      </div>
      {#if raceDefinitions[formData.creature.race]?.backgroundOptions}
        <div class="space-y-2">
          <Label>Choose Background</Label>
          <div class="grid gap-3">
            {#each raceDefinitions[formData.creature.race].backgroundOptions as background}
              <button
                type="button"
                class="rounded-xl border p-4 text-left transition-all
                        {formData.creature.background === background.title
                  ? 'border-primary bg-primary/15 ring-1 ring-primary/40'
                  : 'border-border bg-surface/50 hover:border-foreground/25'}"
                aria-pressed={formData.creature.background === background.title}
                onclick={() => {
                  formData.creature.background = background.title;
                  formData.creature.customBackground = undefined;
              }}
              >
                <span class="font-semibold text-foreground">{background.title}</span>
                <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {background.description}
                </p>
              </button>
            {/each}
            <button type="button" class="rounded-xl border p-4 text-left transition-all
                    {formData.creature.background === 'custom'
                        ? 'border-primary bg-primary/15 ring-1 ring-primary/40'
                        : 'border-border bg-surface/50 hover:border-foreground/25'}"
                aria-pressed={formData.creature.background === "custom"}
                onclick={() => {
                    formData.creature.background = "custom";
                }}
            >
                <span class="font-semibold text-foreground">Write Your Own</span>
                <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Create a custom background story for your creature.
                </p>
            </button>
            {#if formData.creature.background === "custom"}
                <div class="space-y-1.5 pt-1">
                    <Label for="customBackground">Write Your Background Story</Label>
                    <textarea
                        id="customBackground"
                        bind:value={formData.creature.customBackground}
                        placeholder="Tell us about your creature's origins..."
                        class="min-h-[120px] w-full resize-y rounded-lg border border-input bg-surface/60 p-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        maxlength="1000"
                    ></textarea>
                    <p class="font-mono text-xs text-muted-foreground tabular-nums">
                        {formData.creature.customBackground?.trim().length || 0}/1000 characters (minimum 10)
                    </p>
                    {#if errors.customBackground}
                        <p class="text-xs font-medium text-destructive">{errors.customBackground}</p>
                    {/if}
                </div>
            {/if}
          </div>
        </div>
      {/if}
    </div>
  {/if}

  {#if errors.general}
    <div class="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
      {errors.general}
    </div>
  {/if}

  <div class="mt-6 flex justify-between border-t border-border/70 pt-5">
    <Button
      type="button"
      variant="outline"
      on:click={previousStep}
      disabled={currentStep === 1}>Previous</Button
    >
    <Button type="submit" disabled={isSubmitting}>
      {#if isSubmitting}
        <div
          class="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        ></div>
        {currentStep === totalSteps ? "Creating Account..." : "Processing..."}
      {:else}
        {currentStep === totalSteps ? "Create Account" : "Next"}
      {/if}
    </Button>
  </div>
  </form>
</Card>
