import { beforeEach, expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ThemeToggle from "./ThemeToggle";
import { themeStorageKey } from "../../helpers/theme";

beforeEach(() => {
	window.localStorage.clear();
	delete document.documentElement.dataset.theme;
});

test("starts light when nothing is stored and the system preference is unknown", () => {
	render(<ThemeToggle />);

	expect(screen.getByRole("button", { name: "Dark mode" })).toHaveAttribute("aria-pressed", "false");
	expect(document.documentElement.dataset.theme).toBe("light");
});

test("switches theme, applies it to the page and remembers it", () => {
	render(<ThemeToggle />);
	const toggle = screen.getByRole("button", { name: "Dark mode" });

	userEvent.click(toggle);
	expect(toggle).toHaveAttribute("aria-pressed", "true");
	expect(document.documentElement.dataset.theme).toBe("dark");
	expect(window.localStorage.getItem(themeStorageKey)).toBe("dark");

	userEvent.click(toggle);
	expect(toggle).toHaveAttribute("aria-pressed", "false");
	expect(document.documentElement.dataset.theme).toBe("light");
	expect(window.localStorage.getItem(themeStorageKey)).toBe("light");
});

test("uses the stored theme", () => {
	window.localStorage.setItem(themeStorageKey, "dark");
	render(<ThemeToggle />);

	expect(screen.getByRole("button", { name: "Dark mode" })).toHaveAttribute("aria-pressed", "true");
	expect(document.documentElement.dataset.theme).toBe("dark");
});
