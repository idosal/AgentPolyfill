export type Approval = (message: string) => Promise<boolean>;
export type PublisherLogin = {
    readonly active: boolean;
    readonly notice?: string;
    fetch: typeof fetch;
    manage(action: unknown, approve?: Approval): Promise<{text: string; isError?: boolean; unchanged?: boolean}>;
};
export function eligibleResource(url: string): boolean;
export function publisherLogin(options: {
    sdk: Record<string, Function>; home: string; plugin: string; resource: string; label: string;
    protect?: (secret: string) => void;
}): PublisherLogin;
