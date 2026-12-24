/** Si lo principal es el dedo: cambia lo que se le dice al usuario. Sin matchMedia (jsdom), como con ratón. */
export const esTactil = (): boolean => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false
