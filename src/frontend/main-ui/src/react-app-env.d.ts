/// <reference types="react-scripts" />

// Plain (non-module) stylesheet imports, e.g. `import "./Header.scss";`.
// react-scripts only declares `*.module.scss`, so newer TypeScript versions
// (noUncheckedSideEffectImports) report these imports as unresolved.
declare module "*.scss";
