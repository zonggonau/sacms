// site-settings → theme as CSS. Pure functions: every value is validated
// (strict hex, clamped numbers, fixed lists, font names [A-Za-z0-9 ]) before
// it reaches CSS. Empty fields emit nothing, so the template's own look stays.
export * from "./brand"
export * from "./settings"
