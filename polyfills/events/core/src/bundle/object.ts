export function plainObject(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    if (prototype === null || prototype === Object.prototype) return true;
    // A JSON object from another realm has that realm's Object.prototype.
    const constructor = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
    return Object.getPrototypeOf(prototype) === null && typeof constructor === 'function' &&
        constructor.prototype === prototype && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(Object);
}
