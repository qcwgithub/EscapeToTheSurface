export type GuardTutorialHint = 'patrol' | 'discovered';

export class GuardTutorial {
  private sawPickup = false;
  private sawDiscovery = false;
  private pendingPatrol = false;
  private current: GuardTutorialHint | null = null;
  private expiresAt = 0;

  reset(): void {
    this.sawPickup = false;
    this.sawDiscovery = false;
    this.pendingPatrol = false;
    this.current = null;
    this.expiresAt = 0;
  }

  update(now: number, collectedCount: number, detected: boolean): GuardTutorialHint | null {
    const firstPickup = collectedCount > 0 && !this.sawPickup;
    const firstDiscovery = detected && !this.sawDiscovery;
    if (firstPickup) this.sawPickup = true;
    if (firstDiscovery) this.sawDiscovery = true;

    if (firstDiscovery) {
      if (firstPickup) this.pendingPatrol = true;
      return this.show('discovered', now);
    }
    if (firstPickup) {
      if (this.current === 'discovered' && now < this.expiresAt) {
        this.pendingPatrol = true;
      } else {
        return this.show('patrol', now);
      }
    }
    if (this.current && now >= this.expiresAt) {
      if (this.pendingPatrol) {
        this.pendingPatrol = false;
        return this.show('patrol', now);
      }
      this.current = null;
    }
    return this.current;
  }

  private show(hint: GuardTutorialHint, now: number): GuardTutorialHint {
    this.current = hint;
    this.expiresAt = now + 6000;
    return hint;
  }
}
