import { eventsBundle } from './events-family.ts';

export const { ServiceClaims, sweepClaims } = eventsBundle;
export type ServiceClaims = InstanceType<typeof ServiceClaims>;
