// Adds jest-dom's DOM matchers, such as toBeInTheDocument() and toHaveTextContent(), to Vitest's expect.
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Testing Library unmounts after each test by itself only when the test functions are globals.
afterEach(() => cleanup());
