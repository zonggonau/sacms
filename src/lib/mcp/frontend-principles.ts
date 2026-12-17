// What SaCMS says about building a frontend, shared by both MCP servers. SaCMS
// supplies the content, the SDK and the default schema; everything else is the
// agent's choice, unless the user's prompt says otherwise.
export const FRONTEND_PRINCIPLES =
  "SaCMS does not choose the stack or the look: framework, packages, styling, components and layout are yours to decide, and when the user's prompt is detailed you follow it. " +
  "SaCMS supplies the default schema, `@sacms/sdk` (typed client for any JavaScript framework), `@sacms/sdk/next` (server helpers for Next.js) and the public REST/GraphQL API for every other stack."
