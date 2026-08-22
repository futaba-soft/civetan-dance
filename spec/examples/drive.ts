// A parameter property (`constructor(private readonly x: T)`) has no JS spelling, so
// Node's strip-only mode rejects it. This file's constructor declares the field for that
// reason, not as a design choice.
export type DriverState =
  | { readonly type: "free" }
  | { readonly type: "arrested"; readonly arrestedBy: Cop };

export type DrivingOutcome =
  | { readonly type: "pending" }
  | { readonly type: "safe"; readonly inspectedBy?: Cop }
  | { readonly type: "arrested"; readonly arrestedBy: Cop }
  | { readonly type: "accident" };

export class Driver {
  private state: DriverState = { type: "free" };
  private readonly drunk: boolean;

  constructor({ drunk }: { drunk: boolean }) {
    this.drunk = drunk;
  }

  driveOn(street: Street): DrivingAttempt {
    this.ensureCanDrive();

    return new DrivingAttempt(this, street).execute();
  }

  isDrunk(): boolean {
    return this.drunk;
  }

  currentState(): DriverState {
    return this.state;
  }

  beArrestedBy(cop: Cop): void {
    if (this.state.type === "arrested") {
      throw new Error("The driver is already arrested.");
    }

    this.state = {
      type: "arrested",
      arrestedBy: cop,
    };
  }

  private ensureCanDrive(): void {
    if (this.state.type === "arrested") {
      throw new Error("An arrested driver cannot drive.");
    }
  }
}

export class Street {
  private readonly cop?: Cop;

  constructor(cop?: Cop) {
    this.cop = cop;
  }

  accept(attempt: DrivingAttempt): void {
    if (this.cop) {
      this.cop.inspect(attempt);
      return;
    }

    attempt.proceedUnobserved();
  }
}

export class Cop {
  inspect(attempt: DrivingAttempt): void {
    if (attempt.isDrunkDriving()) {
      this.arrest(attempt);
      return;
    }

    attempt.passInspection(this);
  }

  private arrest(attempt: DrivingAttempt): void {
    attempt.endWithArrestBy(this);
  }
}

export class DrivingAttempt {
  private outcome: DrivingOutcome = { type: "pending" };
  private readonly driver: Driver;
  private readonly street: Street;

  constructor(driver: Driver, street: Street) {
    this.driver = driver;
    this.street = street;
  }

  execute(): this {
    this.ensurePending();
    this.street.accept(this);

    return this;
  }

  currentOutcome(): DrivingOutcome {
    return this.outcome;
  }

  isDrunkDriving(): boolean {
    return this.driver.isDrunk();
  }

  proceedUnobserved(): void {
    this.ensurePending();

    if (this.isDrunkDriving()) {
      this.haveAccident();
      return;
    }

    this.finishSafely();
  }

  passInspection(cop: Cop): void {
    this.ensurePending();

    this.outcome = {
      type: "safe",
      inspectedBy: cop,
    };
  }

  endWithArrestBy(cop: Cop): void {
    this.ensurePending();

    this.driver.beArrestedBy(cop);

    this.outcome = {
      type: "arrested",
      arrestedBy: cop,
    };
  }

  private haveAccident(): void {
    this.ensurePending();
    this.outcome = { type: "accident" };
  }

  private finishSafely(): void {
    this.ensurePending();
    this.outcome = { type: "safe" };
  }

  private ensurePending(): void {
    if (this.outcome.type !== "pending") {
      throw new Error("This driving attempt has already finished.");
    }
  }
}
