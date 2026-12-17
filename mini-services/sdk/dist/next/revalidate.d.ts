import "server-only";
export declare function verifyWebhookSignature(rawBody: string, header: string | null, secret: string): boolean;
export declare function isContentChangeEvent(event: string | null): boolean;
/**
 * Route handler for the SaCMS webhook. In app/api/revalidate/route.ts:
 *
 *   export const POST = createRevalidateHandler()
 */
export declare function createRevalidateHandler(): (request: Request) => Promise<Response>;
