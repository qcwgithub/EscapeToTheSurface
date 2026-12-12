export function joystickVector(offsetX: number, offsetY: number, radius: number): { x: number; z: number } {
  const distance = Math.hypot(offsetX, offsetY);
  const deadZone = radius * 0.12;
  if (distance <= deadZone) return { x: 0, z: 0 };
  const strength = Math.min(1, (distance - deadZone) / (radius - deadZone));
  return { x: offsetX / distance * strength, z: offsetY / distance * strength };
}

export class Joystick {
  private readonly element: HTMLElement;
  private readonly knob: HTMLElement;
  private pointerId: number | null = null;
  private value = { x: 0, z: 0 };

  constructor(element: HTMLElement, knob: HTMLElement) {
    this.element = element;
    this.knob = knob;
    element.addEventListener('pointerdown', event => {
      if (this.pointerId !== null || event.button !== 0) return;
      event.preventDefault();
      this.pointerId = event.pointerId;
      element.setPointerCapture(event.pointerId);
      element.dataset.active = 'true';
      this.update(event);
    });
    element.addEventListener('pointermove', event => {
      if (event.pointerId === this.pointerId) this.update(event);
    });
    element.addEventListener('pointerup', event => {
      if (event.pointerId === this.pointerId) this.reset();
    });
    element.addEventListener('pointercancel', event => {
      if (event.pointerId === this.pointerId) this.reset();
    });
    element.addEventListener('lostpointercapture', event => {
      if (event.pointerId === this.pointerId) this.reset();
    });
  }

  get direction(): Readonly<{ x: number; z: number }> {
    return this.value;
  }

  setEnabled(enabled: boolean): void {
    if (!enabled) this.reset();
    this.element.hidden = !enabled;
  }

  reset(): void {
    const pointerId = this.pointerId;
    this.pointerId = null;
    this.value = { x: 0, z: 0 };
    delete this.element.dataset.active;
    this.knob.style.transform = 'translate(-50%, -50%)';
    if (pointerId !== null && this.element.hasPointerCapture(pointerId)) {
      this.element.releasePointerCapture(pointerId);
    }
  }

  private update(event: PointerEvent): void {
    const bounds = this.element.getBoundingClientRect();
    const radius = (bounds.width - this.knob.getBoundingClientRect().width) / 2;
    if (radius <= 0) {
      this.reset();
      return;
    }
    const x = event.clientX - (bounds.left + bounds.width / 2);
    const y = event.clientY - (bounds.top + bounds.height / 2);
    const distance = Math.hypot(x, y);
    const scale = distance > radius ? radius / distance : 1;
    this.value = joystickVector(x, y, radius);
    this.knob.style.transform = `translate(-50%, -50%) translate(${x * scale}px, ${y * scale}px)`;
  }
}
